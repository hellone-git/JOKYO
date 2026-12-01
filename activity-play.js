import { createActivityArt } from './activity-art.js';
import { CLOSED_SPACING, MAX_SPACING, jawGapForSpacing } from './tweezers.js';

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const REOPEN_SPACING = CLOSED_SPACING + 12;
const PRESS_PHASE = .64;
const idleCue = {
  ear: '耳垢の浮いた縁を2本指で挟んでください。',
  nail: '爪先に見える繊維を2本指で挟んでください。',
  hair: '短い毛を2本指で挟んでください。',
  pimple: '白いふくらみの両側に指を置き、間隔を狭めてください。'
};
const mouseCue = {
  ear: '浮いた縁を押したまま、引いてください。',
  nail: '繊維の先を押したまま、爪先の外へ引いてください。',
  hair: '毛を押したまま、生えている向きに引いてください。',
  pimple: '白いふくらみを長押しし、芯が出たらドラッグしてください。'
};
const materialName = {ear:'薄片', nail:'繊維', hair:'毛', pimple:'芯'};

function directionWord(x, y) {
  const directions = ['右','右下','下','左下','左','左上','上','右上'];
  return directions[(Math.round(Math.atan2(y,x) * 4 / Math.PI) + 8) % 8];
}

function drawGuide(canvas, target, phase, isPimple, mouse) {
  if (!target) return;
  const {width, height} = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const ctx = canvas.getContext('2d');
  const x = target.x * width, y = target.y * height;
  const pinch = clamp((phase - .10) / .30);
  const slide = clamp((phase - .49) / .33);
  const reach = Math.min(49, width * .115);
  const offset = (1 - pinch) * 25 + (isPimple ? 12 : 8);
  const dx = target.dirX * slide * reach, dy = target.dirY * slide * reach;
  const fade = Math.min(1, phase / .10, (1-phase) / .13);
  ctx.save();
  ctx.setTransform(canvas.width/width, 0, 0, canvas.height/height, 0, 0);
  ctx.globalAlpha = Math.max(0, fade) * .8;
  ctx.strokeStyle = 'rgba(67,42,30,.75)';
  ctx.fillStyle = 'rgba(255,250,235,.48)';
  ctx.lineWidth = 1.6;
  for (const side of mouse ? [0] : [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(x + dx + side * offset, y + dy, 8, 10, side * .24, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/** The supplied canvas has CSS sizing and touch-action:none; renderer owns backing pixels.
 * onSave is synchronous and records snapshot and all newly collected pieces together.
 */
export async function startActivity({
  kind, canvas, saved, onSave, onStatus, onComplete, showGuide = false,
  onGuideSeen, signal, leftHanded = false, sound, vibrate
}) {
  const art = await createActivityArt(kind, canvas);
  const idleController = {save(){}, destroy(){}, pause(){}, resume(){}};
  if (signal?.aborted) {
    art.destroy?.();
    return idleController;
  }
  const listeners = new AbortController();
  const listen = (element, type, fn) =>
    element.addEventListener(type, fn, {signal:listeners.signal});
  const contacts = new Map();
  const mouseMode = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches === true;
  const compatible = saved?.kind === kind;
  // The renderer supplies a stable target order independent of screen size.
  const count = art.targets.length;
  const collected = Array.from({length:count}, (_, i) => compatible && saved.collected?.[i] === true);
  const chipped = Array.from({length:count}, (_,i) => compatible && saved.chipped?.[i] === true);
  const progress = collected.map((done, i) =>
    done ? 1 : clamp(compatible && Number.isFinite(saved.progress?.[i]) ? saved.progress[i] : 0));
  let pending = compatible ? saved?.pendingChip?.fragment : null;
  if (pending && (pending.kind !== kind || !Number.isInteger(pending.index) ||
      pending.index < 0 || pending.index >= count)) pending = null;
  let disposed = false, paused = false, finished = false, dirty = false;
  let active = null, tool = null, hover = null, previousStatus;
  let jawsClosed = false, spacingOffset = 0;
  let guide = showGuide, guideStart = performance.now();
  let paintId = 0, saveTimer = 0, lastWrite = 0;
  let rect = canvas.getBoundingClientRect();

  function say(text) {
    if (text !== previousStatus) onStatus?.(previousStatus = text);
  }
  function buzz(ms) {
    try {
      if (vibrate) vibrate(ms);
      else navigator.vibrate?.(ms);
    } catch { /* A device can deny haptics even when the API exists. */ }
  }
  function fx(event, ms) {
    if (ms) buzz(ms);
    try { sound?.(event); } catch { /* Optional audio does not interrupt the gesture. */ }
  }
  function idle() { say(mouseMode ? mouseCue[kind] : idleCue[kind]); }
  function save(fragments = []) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = 0;
    if (!dirty && !fragments.length) return;
    dirty = false;
    lastWrite = performance.now();
    const snapshot = {kind, progress:[...progress], collected:[...collected], done:collected.every(Boolean)};
    if (kind === 'ear') snapshot.chipped=[...chipped];
    if (pending) snapshot.pendingChip = {fragment:{...pending}};
    onSave?.(snapshot, fragments);
  }
  function announceDone() {
    if (finished || !collected.every(Boolean)) return;
    finished = true;
    say('すべて取り終わりました。');
    onComplete?.();
  }
  function settle() {
    if (!pending) return;
    const fragment = pending;
    pending = null;
    if (kind === 'ear' && fragment.variant === 'chip') {
      chipped[fragment.index]=true;
      progress[fragment.index]=0;
    } else {
      collected[fragment.index]=true;
      progress[fragment.index]=1;
    }
    dirty = true;
    save([fragment]);
  }
  function gripPoint(i) {
    return art.getGripPoint?.(i, progress[i], chipped[i]) || art.targets[i];
  }
  function tipFor(point) {
    return {x:clamp(point.x / rect.width), y:clamp(point.y / rect.height)};
  }
  function nearest(point) {
    let best = -1, distance = Infinity;
    for (let i=0; i<count; i++) {
      if (collected[i]) continue;
      const pos = gripPoint(i);
      const diff = Math.hypot(point.x - pos.x*rect.width, point.y - pos.y*rect.height);
      if (diff <= (art.targets[i].hitRadius || 29) && diff < distance) {
        best = i;
        distance = diff;
      }
    }
    return best;
  }
  function sample() {
    const firstTwo = Array.from(contacts.values()).slice(0,2);
    if (!firstTwo.length) return null;
    const [a, b] = firstTwo.map(p => ({x:p.clientX-rect.left, y:p.clientY-rect.top}));
    if (!b) return {...a, gap:null, angle:tool?.angle ?? Math.PI/4, mouse:firstTwo[0].pointerType !== 'touch', ends:[a]};
    const dx=b.x-a.x, dy=b.y-a.y;
    let angle = Math.atan2(dy,dx) + Math.PI/2;
    const reference = tool?.angle ?? (leftHanded ? 3*Math.PI/4 : Math.PI/4);
    if (Math.cos(angle-reference) < 0) angle += Math.PI;
    const rawGap = Math.hypot(dx,dy);
    return {x:(a.x+b.x)/2, y:(a.y+b.y)/2, rawGap,
      gap:kind === 'pimple' ? rawGap : Math.max(0,rawGap-spacingOffset), angle, mouse:false, ends:[a,b]};
  }
  function setTool(point, pose) {
    const angle = pose.angle;
    const gap = kind !== 'pimple' && active ? 0 : pose.gap == null
      ? (active ? 0 : 14)
      : kind === 'pimple' ? clamp((pose.gap-24)*.26,0,28) : jawGapForSpacing(pose.gap);
    tool = {...tipFor(point), angle, gap};
  }
  function markProgress(index, next) {
    if (next <= progress[index]) return;
    progress[index] = next;
    dirty = true;
  }
  function detach(brokenEdge = false) {
    const index = active.index;
    active.detached = true;
    if (brokenEdge) {
      chipped[index]=true;
      active.variant='chip';
    }
    const variant=active.variant;
    progress[index]=brokenEdge ? 0 : 1;
    pending={id:[kind,index,variant].filter(v => v !== undefined).join('-'),kind,index};
    if (variant) pending.variant=variant;
    dirty = true;
    save();
    fx('break', kind === 'ear' ? 9 : 13);
    say(brokenEdge ? '薄い縁が欠けました。指を離すと、残りをつまみ直せます。'
      : materialName[kind]+'が取れました。指を離すと引き出しに入ります。');
  }
  function begin(index, pose) {
    const at = gripPoint(index);
    const start = {x:at.x*rect.width, y:at.y*rect.height};
    const t = art.targets[index];
    const now = performance.now();
    active = {
      index, point:{...start}, start, previous:{x:pose.x,y:pose.y}, base:progress[index],
      startGap:pose.gap,
      basePress:Math.min(PRESS_PHASE, progress[index]), pressed:progress[index] >= PRESS_PHASE,
      liftStart:{...start}, liftBase:Math.max(progress[index], PRESS_PHASE),
      started:now, lastPulse:now, caught:false, detached:false, mouse:pose.mouse,
      variant:kind === 'ear' && chipped[index] ? 'remainder' : undefined
    };
    setTool(start,pose);
    fx('catch', kind === 'hair' ? 0 : 5);
    if (kind === 'pimple') {
      say(active.pressed ? '芯をつまんだまま、少しずらしてください。' : (
        pose.mouse ? 'そのまま押して芯を浮かせてください。' : '指を寄せると、白い芯が出てきます。'));
    } else {
      say(materialName[kind]+'をつまみました。'+directionWord(t.dirX,t.dirY)+'へ引いてください。');
    }
    advance(pose,now);
  }

  function squeeze(pose, now) {
    const g=active;
    const distance = Math.hypot(g.point.x-g.start.x, g.point.y-g.start.y);
    if (!g.pressed) {
      let fraction;
      if (pose.mouse) {
        fraction = Math.max((now-g.started)/460, distance/33);
      } else if (pose.gap == null) {
        // Coalesced touch contacts retain the pressure reached just before the merge.
        fraction = 0;
      } else {
        const travel = Math.max(8, Math.min(39, (g.startGap-22)*.8));
        const closure = (g.startGap-pose.gap)/travel;
        const alreadyClose = (42-pose.gap)/16;
        fraction = Math.max(closure,alreadyClose);
      }
      markProgress(g.index, g.basePress+(PRESS_PHASE-g.basePress)*clamp(fraction));
      if (progress[g.index] < PRESS_PHASE) return;
      g.pressed = true;
      const used = pose.mouse && distance > 33 ? 33/distance : 1;
      g.liftStart = {x:g.start.x+(g.point.x-g.start.x)*used, y:g.start.y+(g.point.y-g.start.y)*used};
      fx('drag', 6);
      say('芯が出ました。つまんだまま、少しずらしてください。');
    }
    const shift = Math.hypot(g.point.x-g.liftStart.x, g.point.y-g.liftStart.y);
    const next = g.liftBase + (1-PRESS_PHASE) * shift / 40;
    if (next >= 1) detach();
    else markProgress(g.index,next);
  }

  function pull(now) {
    const g=active, t=art.targets[g.index];
    const dx=g.point.x-g.start.x, dy=g.point.y-g.start.y;
    const along=dx*t.dirX+dy*t.dirY, side=Math.abs(dx*t.dirY-dy*t.dirX);
    const scale=clamp(Math.min(rect.width,rect.height)/380,.76,1.22);
    let next;
    if (kind === 'ear') {
      // A transverse tug breaks the raised lip off this very flake. Its thicker
      // body keeps the same hit target and can subsequently be peeled as one piece.
      const peeled = Math.max(0, along) + side*.38;
      next = g.base + peeled/(92*scale);
      if (!chipped[g.index] && side > 42*scale && side > Math.max(0,along)*1.25 && next >= .20) {
        detach(true);
        return;
      }
    } else if (kind === 'nail') {
      // More travel is needed while the fibers catch against the nail edge.
      const rise=.43, extra=.18;
      const baseWork = g.base <= rise ? g.base : g.base+extra;
      const work = baseWork+Math.max(0,along)/(90*scale);
      next = work <= rise ? work : Math.max(rise,work-extra);
      if (!g.caught && g.base <= rise && work > rise && work < rise+extra) {
        g.caught=true;
        fx('drag',8);
        say('繊維が引っかかりました。そのまま爪先の外へ引いてください。');
      }
    } else {
      // The embedded root first stretches the skin, then gives in a single pop.
      const tension = Math.max(0,along)/(69*scale) + (g.base/.78);
      next = tension >= 1 ? 1 : tension*.78;
    }
    if (next >= 1) { detach(); return; }
    const before=progress[g.index];
    markProgress(g.index, next);
    if (kind !== 'hair' && progress[g.index] - before > .002 && now-g.lastPulse > 104) {
      g.lastPulse = now;
      buzz(5);
    }
  }
  function advance(pose, now) {
    const g=active;
    if (!g) return;
    g.point.x=clamp(g.point.x+pose.x-g.previous.x,0,rect.width);
    g.point.y=clamp(g.point.y+pose.y-g.previous.y,0,rect.height);
    g.previous={x:pose.x,y:pose.y};
    setTool(g.point,pose);
    if (!g.detached) {
      if (kind === 'pimple') squeeze(pose, now);
      else pull(now);
    }
    if (dirty) {
      const wait = 100-(now-lastWrite);
      if (wait <= 0) save();
      else if (!saveTimer) saveTimer=setTimeout(() => save(),wait);
    }
  }
  function update(onDown = false) {
    if (paused || disposed || finished) return;
    const pose=sample();
    if (!pose) return;
    if (active) advance(pose,performance.now());
    else {
      setTool(pose,pose);
      // Closing away from an object consumes this attempt. Sliding closed jaws
      // over adjacent flakes must not start a new grip until they reopen.
      if (pose.gap == null || pose.gap >= REOPEN_SPACING) jawsClosed=false;
      const closing = pose.gap != null && pose.gap <= CLOSED_SPACING && !jawsClosed;
      if (closing) jawsClosed=true;
      const canPinch = kind === 'pimple' ? pose.gap != null && pose.gap <= 154 : closing;
      if ((pose.mouse && onDown) || canPinch) {
        let index=nearest(pose);
        // Placing the first fingertip directly on a target is also a valid anchor.
        if (index < 0 && !pose.mouse) index=nearest(pose.ends[0]);
        if (index >= 0) begin(index,pose);
      }
    }
    requestPaint();
  }
  function release() {
    const hadDetached = Boolean(pending);
    const chipOnly = pending?.variant === 'chip';
    settle();
    active=null;
    tool=null;
    jawsClosed=false;
    spacingOffset=0;
    if (dirty) save();
    if (!collected.every(Boolean)) {
      if (chipOnly) say('欠けた薄片を引き出しに入れました。残った縁をつまみ直してください。');
      else if (hadDetached) say('引き出しに入れました。残りをつまんでください。');
      else idle();
    }
    announceDone();
    requestPaint();
  }
  function clearContacts() {
    const ids = [...contacts.keys()];
    contacts.clear();
    for (const id of ids) if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
  }
  function resetInput() {
    clearContacts();
    hover=null;
    release();
  }
  function rebase(pose, previousGap) {
    if (!active || !pose) return;
    const g=active;
    g.previous={x:pose.x,y:pose.y};
    if (kind !== 'pimple' || g.pressed || g.detached) return;
    g.basePress=Math.min(PRESS_PHASE, progress[g.index]);
    if (pose.gap != null) g.startGap=pose.gap;
    else if (previousGap != null && previousGap <= 46) {
      // Some digitizers merge closely spaced fingertips before a final pinch move.
      markProgress(g.index,PRESS_PHASE);
    }
  }
  function down(e) {
    if (paused || finished || (e.pointerType !== 'touch' && e.button !== 0)) return;
    e.preventDefault();
    if (guide) { guide=false; onGuideSeen?.(); }
    if (contacts.size >= 2 || contacts.has(e.pointerId)) return;
    const previous=sample();
    hover=null;
    contacts.set(e.pointerId,e);
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    if (contacts.size === 2 && kind !== 'pimple') {
      spacingOffset=Math.max(0,sample().rawGap - MAX_SPACING);
    }
    if (active) rebase(sample(),previous?.gap);
    update(true);
  }
  function move(e) {
    if (paused || finished) return;
    if (!contacts.has(e.pointerId)) {
      if (!contacts.size && e.pointerType !== 'touch') {
        hover={x:e.clientX-rect.left,y:e.clientY-rect.top};
        requestPaint();
      }
      return;
    }
    e.preventDefault();
    contacts.set(e.pointerId,e);
    update();
  }
  function up(e) {
    if (!contacts.has(e.pointerId)) return;
    if (e.type === 'pointerup' && active && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
      contacts.set(e.pointerId,e);
      advance(sample(),performance.now());
    }
    const previous=sample();
    contacts.delete(e.pointerId);
    if (contacts.size) {
      jawsClosed=false;
      spacingOffset=0;
      rebase(sample(),previous?.gap);
      update();
    } else release();
  }
  function resize() {
    const next = canvas.getBoundingClientRect();
    if (!next.width || !next.height) return;
    const changed = next.width !== rect.width || next.height !== rect.height ||
      next.left !== rect.left || next.top !== rect.top;
    if (changed && active) {
      const sx=next.width/rect.width, sy=next.height/rect.height;
      for (const point of [active.point,active.start,active.liftStart]) {
        point.x*=sx;
        point.y*=sy;
      }
    }
    rect=next;
    if (changed && active && contacts.size) {
      const pose=sample();
      active.previous={x:pose.x,y:pose.y};
      setTool(active.point,pose);
    }
    requestPaint();
  }
  function paint(now) {
    paintId=0;
    if (disposed || paused || document.hidden) return;
    const g=active;
    if (g?.mouse && kind === 'pimple' && !g.pressed && !g.detached) advance(sample(),now);
    let held=null;
    if (g) {
      const t=art.targets[g.index], tip=tipFor(g.point);
      const exposure=clamp(progress[g.index]/PRESS_PHASE);
      held={index:g.index, ...tip, dx:tip.x-t.x, dy:tip.y-t.y,
        grip:kind === 'pimple' ? exposure : 1, exposed:exposure, detached:g.detached,variant:g.variant};
    }
    const hoverTool=hover ? {...tipFor(hover),angle:(leftHanded?3:1)*Math.PI/4,gap:14} : null;
    art.draw({progress,collected,chipped,active:held,tool:tool || hoverTool,leftHanded,time:now});
    const elapsed=now-guideStart;
    if (guide && !finished && elapsed < 6100) {
      const i=collected.findIndex(done => !done);
      if (i >= 0) {
        const t=art.targets[i];
        drawGuide(canvas,{...t,...gripPoint(i)},(elapsed%2050)/2050,kind === 'pimple',mouseMode);
      }
      requestPaint();
    }
    if (g?.mouse && kind === 'pimple' && !g.pressed && !g.detached) requestPaint();
  }
  function requestPaint() {
    if (!disposed && !paused && !document.hidden && !paintId) paintId=requestAnimationFrame(paint);
  }
  function pause() {
    if (disposed || paused) return;
    paused=true;
    resetInput();
    if (paintId) cancelAnimationFrame(paintId);
    paintId=0;
  }
  function resume() {
    if (disposed) return;
    paused=false;
    resize();
  }
  function destroy() {
    if (disposed) return;
    disposed=true;
    resetInput();
    listeners.abort();
    observer?.disconnect();
    if (paintId) cancelAnimationFrame(paintId);
    art.destroy?.();
  }

  listen(canvas,'pointerdown',down);
  listen(canvas,'pointermove',move);
  for (const type of ['pointerup','pointercancel','lostpointercapture']) listen(canvas,type,up);
  listen(canvas,'pointerleave',() => { hover=null; requestPaint(); });
  listen(canvas,'contextmenu',e => e.preventDefault());
  listen(window,'blur',resetInput);
  listen(window,'pagehide',resetInput);
  listen(document,'visibilitychange',() => { if (document.hidden) resetInput(); else requestPaint(); });
  listen(window,'resize',resize);
  const observer=typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  observer?.observe(canvas);
  if (signal) signal.addEventListener('abort',destroy,{once:true,signal:listeners.signal});
  idle();
  if (pending) settle();
  announceDone();
  resize();
  return {save, destroy, pause, resume};
}
