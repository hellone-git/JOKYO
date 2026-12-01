import {HAIR_RELEASE_MS, hairReleasePose} from './activity-hair.js';
import {waxPeelProgress,waxExcursion,waxEdgePulse} from './activity-ear.js';
import { createActivityArt } from './activity-art.js';
import {getIdleTool, matchHandles, positionPads, positionTool, shiftTool, fromTweezersPose, usesScabTweezers} from './activity-tool.js';
import {CLOSED_SPACING, REST_SPACING, MAX_SPACING, createTweezersControl, gripForSpacing} from './tweezers.js';

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));

const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const plus=(a,dx,dy)=>({x:a.x+dx,y:a.y+dy});

const OLD_PRESS_PHASE=.64;
const FULL_CORE_HOLD_MS=180;
const idleCue = {
  ear: '耳垢にピンセットの先を合わせ、持ち手の2本指を寄せてください。',
  nail: '2本指で持ち手を動かし、ピンセットの先で爪の端のゴミを挟んでください。',
  hair: '幅の広い毛抜きの先を毛に合わせ、2本指を寄せてください。',
  pimple: '画面のどこかに2本指を置き、画面上の指で白いふくらみを左右から押してください。'
};
const mouseCue = {
  ear: '耳垢を押したまま、壁から浮かせる向きに引いてください。',
  nail: '爪の端のゴミを押したまま、爪先の外へ引いてください。',
  hair: '毛を押したまま、生えている向きに引いてください。',
  pimple: '白いふくらみを長押しすると、芯が出て取れます。'
};
const materialName = {ear:'薄片', nail:'繊維', hair:'毛', pimple:'芯'};

function directionWord(x, y) {
  const directions = ['右','右下','下','左下','左','左上','上','右上'];
  return directions[(Math.round(Math.atan2(y,x) * 4 / Math.PI) + 8) % 8];
}

function drawGuide(canvas, tool, direction, phase, mouse) {
  if (!tool) return;
  const {width,height}=canvas.getBoundingClientRect();
  if (!width || !height) return;
  const ctx=canvas.getContext('2d'), close=clamp((phase-.1)/.31), slide=clamp((phase-.52)/.30);
  const away=tool.kind==='pimple'?0:Math.min(35,width*.09)*slide, target=tool.center;
  const dots=mouse?[{x:tool.x,y:tool.y}]:tool.handles;
  ctx.save();ctx.setTransform(canvas.width/width,0,0,canvas.height/height,0,0);
  ctx.globalAlpha=clamp(Math.min(phase/.1,(1-phase)/.13))*.83;
  ctx.strokeStyle='#6c493a';ctx.fillStyle='rgba(255,248,230,.56)';ctx.lineWidth=1.5;
  for(const p of dots){
    const amount=mouse?0:close*(tool.kind==='pimple'?.96:.53);
    const x=p.x+(target.x-p.x)*amount+direction.dirX*away;
    const y=p.y+(target.y-p.y)*amount+direction.dirY*away;
    ctx.beginPath();ctx.ellipse(x,y,8,11,-.2,0,2*Math.PI);ctx.fill();ctx.stroke();
  }
  ctx.restore();
}
/** The supplied canvas has CSS sizing and touch-action:none; renderer owns backing pixels.
 * onSave is synchronous and records snapshot and all newly collected pieces together.
 */
export async function startActivity({
  kind, stage, canvas, saved, onSave, onStatus, onComplete, onViewChange, onDepthChange, showGuide = false,
  onGuideSeen, signal, leftHanded = false, sound, vibrate
}) {
  const art = await createActivityArt(kind, canvas, stage);
  const idleController = {save(){}, destroy(){}, pause(){}, resume(){},backToOverview(){return false;}};
  if (signal?.aborted) {
    art.destroy?.();
    return idleController;
  }
  const listeners = new AbortController();
  const listen = (element, type, fn) =>
    element.addEventListener(type, fn, {signal:listeners.signal});
  const contacts = new Map();
  const scabTool=usesScabTweezers(kind) ? createTweezersControl(leftHanded) : null;
  let waitingFinger=null, mouseSpacing=CLOSED_SPACING;
  const mouseMode = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches === true;
  const compatible = saved?.kind === kind && (!stage || saved.level == null || saved.level === stage.id);
  // The renderer supplies a stable target order independent of screen size.
  const count = art.targets.length;
  const oldPressure=kind==='pimple' && compatible && saved.whiteheadVersion!==2;
  const collected = Array.from({length:count}, (_, i) =>
    compatible && (saved.done === true || saved.collected?.[i] === true));
  const chipped = Array.from({length:count}, (_,i) => compatible && saved.chipped?.[i] === true);
  const progress = collected.map((done, i) =>
    done ? 1 : clamp(compatible && Number.isFinite(saved.progress?.[i]) ? saved.progress[i]/(oldPressure?OLD_PRESS_PHASE:1) : 0));
  const hasDepth=typeof art.setDepth==='function';
  if(hasDepth){
    const next=progress.findIndex((amount,i)=>amount>0&&!collected[i]);
    const first=collected.findIndex(done=>!done);
    art.setDepth(compatible?(Number.isFinite(saved.depth)?saved.depth:art.depthStops[next>=0?next:Math.max(first,0)]):0);
  }
  let pending = compatible ? saved?.pendingChip?.fragment : null;
  if (pending && (pending.kind !== kind || !Number.isInteger(pending.index) ||
      pending.index < 0 || pending.index >= count)) pending = null;
  let disposed = false, paused = false, finished = false, dirty = false;
  let active=null, tool=null, binding=null, previousStatus, tap=null;
  const hairPops=new Map();
  let expressing=null;
  let jawsClosed=false, mousePress=null, padsBraced=true;
  const hasOverview=kind === 'pimple' && Boolean(stage) && typeof art.setFocus === 'function';
  let focusIndex=hasOverview ? (compatible && Number.isInteger(saved.selectedIndex) &&
    saved.selectedIndex>=0 && saved.selectedIndex<count && !collected[saved.selectedIndex] ? saved.selectedIndex : null) : 0;
  if(hasOverview) art.setFocus(focusIndex);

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
  function reportDepth(){
    if(hasDepth)onDepthChange?.(art.depth,art.depthStops.filter((_,i)=>!collected[i]));
  }
  function idle() {
    if(hasDepth && firstTarget()<0 && !collected.every(Boolean)){
      const ahead=art.depthStops.some((at,i)=>!collected[i]&&at>art.depth);
      say(ahead?'下のバーを奥へ動かして、耳垢を探してください。':'下のバーを外側へ戻すと、取り残した耳垢が見えます。');
      return;
    }
    if(hasOverview && focusIndex === null) say('顔の白ニキビをひとつ選んでください。');
    else say(mouseMode ? mouseCue[kind] : idleCue[kind]);
  }
  function save(fragments = []) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = 0;
    if (!dirty && !fragments.length) return;
    dirty = false;
    lastWrite = performance.now();
    const snapshot = {kind, progress:[...progress], collected:[...collected], done:collected.every(Boolean)};
    if (stage) snapshot.level=stage.id;
    if (hasOverview) snapshot.selectedIndex=focusIndex;
    if (kind === 'pimple') snapshot.whiteheadVersion=2;
    if (kind === 'ear') snapshot.chipped=[...chipped];
    if (hasDepth) snapshot.depth=art.depth;
    if (pending) snapshot.pendingChip = {fragment:{...pending}};
    onSave?.(snapshot, fragments);
  }
  function announceDone() {
    if (finished || expressing || hairPops.size || !collected.every(Boolean)) return;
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
    save([fragment]);reportDepth();
  }
  function gripPoint(index) {
    const p=art.getGripPoint?.(index,progress[index],chipped[index]) || art.targets[index];
    return {x:p.x*rect.width,y:p.y*rect.height};
  }
  function material(index) { return stage?.targets[index]?.material; }
  function label(index) {
    if(kind==='ear' && material(index)==='wet')return '耳垢';
    if(kind!=='nail')return materialName[kind];
    return ({hangnail:'ささくれ',sheet:'薄い皮片',grime:'汚れ',crumb:'細かな粒'})[material(index)] || '繊維';
  }
  function available(index) {
    if(index<0 || index>=count || collected[index])return false;
    if(hasDepth&&art.depthVisibility(index)<.50)return false;
    const cover=stage?.targets[index]?.coveredBy;
    return !Number.isInteger(cover) || collected[cover];
  }
  function firstTarget() {
    return kind==='pimple' && focusIndex!==null ? focusIndex : collected.findIndex((_,i)=>available(i));
  }
  function ensureTool() {
    if(tool || (hasOverview && focusIndex===null))return;
    const i=firstTarget();
    if(i>=0) tool=getIdleTool(kind,rect.width,rect.height,gripPoint(i),leftHanded);
  }
  function nearestJaw() {
    let best=-1,score=Infinity;
    for(let i=0;i<count;i++) {
      if(!available(i))continue;
      // The art knows the visible edge, shaft or silhouette in this exact
      // camera projection. Use the same normalized metric across candidates.
      let proximity=art.hitDistance?.(i,tool,progress[i],chipped[i]);
      if(proximity==null){
        const t=gripPoint(i),flat=kind==='hair'?4.1*tool.scale:0;
        const dx=Math.max(0,Math.abs(tool.x-t.x)-flat);
        const radius=art.targets[i].contactRadius ?? (kind==='ear'?6:4);
        proximity=Math.hypot(dx,tool.y-t.y)/(radius*1.05);
      }
      if(proximity<=1 && proximity<score){best=i;score=proximity;}
    }
    return best;
  }
  function samples() {
    return Array.from(contacts.entries(),([id,e])=>({id,x:e.clientX-rect.left,y:e.clientY-rect.top,mouse:e.pointerType!=='touch'}));
  }
  function aimMouse(p,closed) {
    if(scabTool){
      const at=getIdleTool(kind,rect.width,rect.height,p,leftHanded);
      const spacing=closed?mouseSpacing:Math.max(mouseSpacing,REST_SPACING);
      return fromTweezersPose(kind,{...at,spacing,grip:gripForSpacing(spacing),contacts:at.handles},at);
    }
    const centered=shiftTool(tool,p.x-tool.x,p.y-tool.y);
    const gap=closed ? centered.closeSpan*.96 : centered.restSpan;
    const nx=-Math.sin(centered.angle), ny=Math.cos(centered.angle), mid=centered.center;
    return positionTool(kind,[plus(mid,nx*gap/2,ny*gap/2),plus(mid,-nx*gap/2,-ny*gap/2)],centered);
  }
  function setBinding(pickup=false) {
    const touches=samples(), previous=binding;
    binding=null;
    ensureTool();
    if(!tool || !touches.length)return;
    const slots=matchHandles(touches,tool.handles);
    if(kind==='pimple'){
      // Once a pointer controls the left or right finger, keep that identity
      // when contacts cross, merge or return with a new pointer ID.
      for(const [i,p] of touches.entries()){
        const old=previous?.touches.findIndex(t=>t.id===p.id) ?? -1;
        if(old<0)continue;
        slots[i]=previous.slots[old];
        if(touches.length===2)slots[1-i]=1-slots[i];
        break;
      }
    }
    // Only a new pickup repositions the instrument. Align both metal rails
    // exactly to the measured touches, including a slightly off-center landing.
    if(scabTool && touches.length===2){
      const keep=!!active || previous?.continued || (!pickup && previous);
      const native=scabTool.start(touches[0],touches[1],rect,keep?tool:null);
      tool=fromTweezersPose(kind,native,tool);
    }else if(kind==='hair' && !active && touches.length===2 && pickup) {
      const hs=tool.handles.slice();
      touches.forEach((p,i)=>hs[slots[i]]={x:p.x,y:p.y});
      const wide=Math.max(0,distance(...hs)-tool.restSpan);
      tool=positionTool(kind,hs,{...tool,restSpan:tool.restSpan+wide,closeSpan:tool.closeSpan+wide});
    }
    const continued=!!scabTool && !!previous && touches.length===1 &&
      (previous.touches.length===2 || previous.continued) && tool.spacing<=CLOSED_SPACING;
    binding={touches,slots,base:tool,continued,
      moveSingle:!!active || continued || (!scabTool && (kind==='pimple' ? !pickup : distance(touches[0],tool.handles[slots[0]])<29*tool.scale))};
  }
  function moveTool(now) {
    if(!binding || !tool)return;
    const current=samples(), {touches,base,slots}=binding;
    if(!current.length || current.length!==touches.length)return;
    const p=current[0], u=touches[0];
    if(p.mouse) {
      if(kind!=='pimple')tool=aimMouse(p,true);
      else if(mousePress) {
        const travel=Math.hypot(p.x-mousePress.x,p.y-mousePress.y);
        const closure=clamp(Math.max((now-mousePress.at)/465,travel/32));
        const start=mousePress.pads,mid=midpoint(...start);
        tool=positionPads(start.map(v=>plus(mid,(v.x-mid.x)*(1-closure*.96),(v.y-mid.y)*(1-closure*.96))),base);
      }
      return;
    }
    if(current.length===1 && kind!=='pimple') {
      if(binding.moveSingle){
        const dx=p.x-u.x,dy=p.y-u.y;
        if(scabTool){
          const handles=base.handles.map(tip=>plus(tip,dx,dy));
          tool=fromTweezersPose(kind,scabTool.pose(...handles,rect),base);
        }else tool=shiftTool(base,dx,dy);
      }
      return;
    }
    if(scabTool){
      tool=fromTweezersPose(kind,scabTool.pose(current[0],current[1],rect),base);
      return;
    }
    const handles=base.handles.slice();
    current.forEach((touch,i)=>{
      const slot=slots[i];
      handles[slot]=plus(base.handles[slot],touch.x-touches[i].x,touch.y-touches[i].y);
    });
    tool=kind==='pimple' ? positionPads(handles,base) : positionTool(kind,handles,base,tool.angle);
  }
  function pressContact(index) {
    const at=gripPoint(index), [left,right]=tool.padTips;
    const radius=art.targets[index].contactRadius || 10*tool.scale;
    const reach=radius+3*tool.scale, seam=2.7*tool.scale;
    const d=Math.max(distance(left,at),distance(right,at));
    // Sweeping an already closed pair over a pore does not squeeze it.
    // Approach on opposite sides first, then compress the visible pad tips.
    if(left.x<at.x-seam && right.x>at.x+seam && d<Math.max(34*tool.scale,reach*1.85))padsBraced=true;
    const opposed=left.x<=at.x+seam && right.x>=at.x-seam && left.x<=right.x+seam;
    if(tool.gap<reach*.65 && (d>reach || !opposed))padsBraced=false;
    if(!padsBraced || !opposed || d>reach)return null;
    return clamp((reach-d)/Math.max(.1,reach-seam));
  }
  function markProgress(index, next) {
    if (next <= progress[index]) return;
    progress[index] = next;
    dirty = true;
  }
  // A rooted hair and the plucker tip move with the skin. The handles still
  // follow the actual contacts; strain here never lengthens the hair itself.
  function hairExcursion() {
    const dx=active.point.x-active.start.x,dy=active.point.y-active.start.y;
    const length=Math.hypot(dx,dy);
    const limit=11*tool.scale;
    const ratio=length ? limit*(-Math.expm1(-length/(limit*1.08)))/length : 0;
    return {x:dx*ratio,y:dy*ratio};
  }
  function attachedWaxTip(g,progress) {
    const dx=g.point.x-g.start.x,dy=g.point.y-g.start.y;
    const delta=waxExcursion(stage?.targets[g.index]||{},g.base,progress,dx,dy,tool.scale);
    return plus(g.start,delta.x,delta.y);
  }
  function detach(brokenEdge = false) {
    const index = active.index;
    if(kind==='hair'){
      const shift=hairExcursion();
      const target=art.targets[index];
      hairPops.set(index,{time:performance.now(),dx:shift.x,dy:shift.y,
        exitX:target.dirX*target.rootLength,exitY:target.dirY*target.rootLength,
        freeX:active.point.x-active.start.x,freeY:active.point.y-active.start.y,released:false});
    }
    if(kind==='ear'){
      const releaseTip=attachedWaxTip(active,brokenEdge?progress[index]:1);
      // Preserve the physical grip at separation. Later finger motion carries
      // the fully detached piece one-for-one, with no jump or elastic rebound.
      active.waxCarry={x:releaseTip.x-active.point.x,y:releaseTip.y-active.point.y};
    }
    active.detached = true;
    if (brokenEdge) {
      chipped[index]=true;
      active.variant='chip';
    }
    const variant=active.variant;
    progress[index]=brokenEdge ? 0 : 1;
    pending={id:[kind,index,variant].filter(v => v !== undefined).join('-'),kind,index};
    if (variant) pending.variant=variant;
    if (stage) {pending.level=stage.id;pending.material=material(index);}
    if(kind==='nail' && art.specimenProfile)pending.nailProfile=art.specimenProfile(index);
    dirty = true;
    save();
    fx('break',kind==='ear'&&material(index)!=='wet'?9:13);
    say(brokenEdge ? '薄い縁が欠けました。指を離すと、残りをつまみ直せます。'
      : label(index)+'が取れました。指を離すと引き出しに入ります。');
  }
  function begin(index) {
    const start={x:tool.x,y:tool.y};
    const t=art.targets[index], anchor=gripPoint(index);
    active={index,point:{...start},start,base:progress[index],
      gripOffset:{x:start.x-anchor.x,y:start.y-anchor.y},tension:0,
      detached:false,
      variant:kind==='ear' && chipped[index]?'remainder':undefined};
    fx('catch',kind==='hair'?0:5);
    if(kind==='pimple'){
      const m=stage?.targets[index];
      active.strokes=m?.pressCount || 1;
      active.stroke=Math.min(active.strokes-1,Math.floor(progress[index]*active.strokes+.000001));
      say(m?.pimpleType==='stubborn'?'硬い芯です。指を寄せ、いったんゆるめて押し直します。':
        m?.pimpleType==='overfull'?'ふくらんだ先を、そっと挟みます。':'左右から押して、芯の根元まで出します。');
    }
    else say(label(index)+'をつまみました。'+directionWord(t.dirX,t.dirY)+'へ引いてください。');
  }
  function collectWhitehead(index) {
    collected[index]=true;
    progress[index]=1;
    const fragment={id:'pimple-'+index,kind,index};
    if(stage){fragment.level=stage.id;fragment.material=material(index);}
    return fragment;
  }
  function express(index,from) {
    if(hasOverview&&focusIndex!==index)focus(index,false);
    const burst=stage?.targets[index]?.pimpleType==='overfull';
    expressing={index,burst,from,lastFrame:null,elapsed:0,fullTime:0,showedFull:false};
    markProgress(index,1);
    save();
    fx('break',burst?15:8);
    say(burst?'軽く押すと、芯が飛び出しました。':'芯が根元まで押し出されています。');
    requestPaint();
  }
  function squeeze(closing) {
    if(expressing)return;
    const g=active, paired=mousePress || contacts.size===2;
    const compression=pressContact(g.index);
    g.padPressure=paired ? (compression ?? 0) : 0;
    if(!paired)return;
    // A braced pair must actually open around the pore between strokes. One
    // lost pointer, or shifting the pressed pair away, is not an unloaded stroke.
    if(g.locked){
      const at=gripPoint(g.index), [l,r]=tool.padTips;
      const reach=(art.targets[g.index].contactRadius||10*tool.scale)+3*tool.scale;
      if(l.x<at.x-.80*reach && r.x>at.x+.80*reach && g.padPressure<=.18) {
        g.locked=false;say('もう一度、左右から押してください。');
      }
      return;
    }
    if(!closing || !g.padPressure)return;
    const m=stage?.targets[g.index], burst=m?.pimpleType==='overfull';
    const required=burst ? .26 : g.strokes>1 ? .87+.015*g.strokes : .88;
    const fraction=clamp(g.padPressure/required);
    const exposure=(g.stroke+(burst ? .29 : 1)*fraction)/g.strokes;
    if(fraction>=1 && g.stroke+1>=g.strokes){
      // Animate the last segment even if one input event crosses the entire range.
      express(g.index,Math.min(burst ? .24 : .92,progress[g.index]));
    }else{
      markProgress(g.index,exposure);
      if(fraction>=1){
        g.stroke++;g.locked=true;
        fx('press',6);
        say(mousePress?'芯が少し出ました。いったんボタンを離し、もう一度長押ししてください。':
          '芯が少し出ました。指をゆるめてから、もう一度押してください。');
      }
    }
  }
  function finishExpression() {
    const {index}=expressing;
    expressing=null;active=null;binding=null;mousePress=null;
    const fragment=collectWhitehead(index);
    clearContacts();
    if(hasOverview)focus(null,false);
    save([fragment]);
    const ready=progress.findIndex((p,i)=>p>=1&&!collected[i]);
    if(ready>=0){express(ready,.85);return;}
    if(!collected.every(Boolean))say('芯が取れました。次の白ニキビを選んでください。');
    announceDone();requestPaint();
  }

  function pull() {
    const g=active, t=art.targets[g.index];
    const dx=g.point.x-g.start.x, dy=g.point.y-g.start.y;
    const along=dx*t.dirX+dy*t.dirY, side=Math.abs(dx*t.dirY-dy*t.dirX);
    const meta=stage?.targets[g.index] || {};
    const scale=clamp(Math.min(rect.width,rect.height)/380,.76,1.22)*clamp(meta.resistance || 1,.45,2.5);
    let next;
    if (kind === 'ear') {
      // A transverse tug breaks the raised lip off this very flake. Its thicker
      // body keeps the same hit target and can subsequently be peeled as one piece.
      const wet=meta.material==='wet';
      const outward=Math.max(0,along);
      if(!wet && !chipped[g.index] && side>42*scale && side>outward*1.25 &&
          g.base+(outward+side*.38)/(92*scale)>=.20){
        detach(true);
        return;
      }
      next=waxPeelProgress(meta,g.base,outward,side,scale);
    } else if (kind === 'nail') {
      // Tension starts on the painted, exposed section. The hidden length
      // feeds out continuously, including when the grasp is slightly oblique.
      const outward=Math.max(0,along);
      const work=outward+Math.min(outward*.45,side*.25);
      const length=art.pullDistance?.(g.index);
      const needed=Number.isFinite(length) && length>0 ? length : 30*scale;
      next=g.base+work/needed;
    } else {
      // Only the skin yields while the root is loaded. A single release ends
      // the resistance, and the rigid detached strand then follows the jaws.
      const needed=clamp(28*(meta.resistance || 1),21,36)*tool.scale;
      const work=Math.max(0,along);
      const remaining=Math.max(.06,1-g.base/.90);
      g.tension=clamp(work/(needed*remaining));
      next=g.tension>=1 ? 1 : g.base+work*.90/needed;
    }
    if (next >= 1) { detach(); return; }
    const before=progress[g.index];
    markProgress(g.index, next);
    if (kind==='ear' && waxEdgePulse(meta.material==='wet',before,progress[g.index])) {
      fx('drag',meta.material==='wet'?8:5);
    }
  }
  function advance(now,closing) {
    if(!active)return;
    active.point={x:tool.x,y:tool.y};
    if(!active.detached) {
      if(kind==='pimple')squeeze(closing);
      else pull();
    }
    if(dirty){
      const wait=100-(now-lastWrite);
      if(wait<=0)save();
      else if(!saveTimer)saveTimer=setTimeout(()=>save(),wait);
    }
  }
  function update(now=performance.now()) {
    if(paused||disposed||finished||expressing||!contacts.size||!binding)return;
    const priorPads=tool?.padTips;
    moveTool(now);
    const touches=samples(), mouse=touches[0]?.mouse;
    // Opening or translating horizontally cannot newly express the core.
    // A real converging movement of the displayed, opposed tips is required.
    const closing=priorPads && (priorPads[1].x-priorPads[0].x)-
      (tool.padTips[1].x-tool.padTips[0].x)>.00001;
    if(active && scabTool && tool.grip<.58){
      // The original spring relinquishes the specimen when deliberately opened.
      // Leave both real contacts armed so a subsequent close can pick it up again.
      const openTool=tool, openBinding=binding;
      release();tool=openTool;binding=openBinding;
      return;
    }
    if(!active && tool) {
      if(kind==='pimple') {
        if(focusIndex!==null && available(focusIndex)){
          const compression=pressContact(focusIndex);
          if((mousePress || touches.length===2) && compression!==null && closing)begin(focusIndex);
        }
      } else {
        const closed=scabTool?tool.spacing<=CLOSED_SPACING+1e-6:tool.gap<=1.4*tool.scale;
        if(scabTool?!closed:tool.gap>3.8*tool.scale)jawsClosed=false;
        if((mouse || touches.length===2) && !jawsClosed && closed){
          jawsClosed=true;
          const i=nearestJaw();
          if(i>=0)begin(i);
        }
      }
    }
    if(active && kind==='hair'){
      // A compact grip can be reported as one or two contacts. Keep the spring
      // engaged around the specimen as both underlying handles track the hand.
      const bite=(kind==='hair'?.5:1.3)*tool.scale, nx=-Math.sin(tool.angle),ny=Math.cos(tool.angle);
      tool={...tool,gap:bite,jawTips:[plus(tool,nx*bite/2,ny*bite/2),plus(tool,-nx*bite/2,-ny*bite/2)]};
    }
    advance(now,closing);
    requestPaint();
  }
  function setDepth(value){
    if(!hasDepth||!Number.isFinite(value)||disposed||paused||finished)return;
    const next=clamp(value);if(next===art.depth)return;
    if(contacts.size||active||pending)resetInput();
    if(finished)return;
    tool=null;binding=null;tap=null;jawsClosed=false;
    scabTool?.reset?.();
    art.setDepth(next);dirty=true;save();reportDepth();
    ensureTool();idle();requestPaint();
  }
  function focus(index,persist=true) {
    focusIndex=index;
    art.setFocus?.(index);tool=null;binding=null;tap=null;
    onViewChange?.(index===null?'overview':'detail');
    if(persist){dirty=true;save();}
    ensureTool();idle();requestPaint();
  }
  function release() {
    const hadDetached=Boolean(pending), chipOnly=pending?.variant==='chip';
    if(kind==='ear' && active && tool){
      const held=active.waxCarry?plus(tool,active.waxCarry.x,active.waxCarry.y):attachedWaxTip(active,progress[active.index]);
      tool=shiftTool(tool,held.x-tool.x,held.y-tool.y);
    }
    const pop=active?.detached && hairPops.get(active.index);
    if(pop){
      pop.released=true;
      pop.freeX=active.point.x-active.start.x;
      pop.freeY=active.point.y-active.start.y;
    }
    settle();active=null;binding=null;mousePress=null;jawsClosed=false;
    if(hadDetached && hasOverview)focus(null);
    else if(kind==='pimple'){if(!expressing){tool=null;ensureTool();}}
    else if(scabTool && tool)tool=getIdleTool(kind,rect.width,rect.height,tool,leftHanded);
    else if(tool) {
      const nx=-Math.sin(tool.angle),ny=Math.cos(tool.angle);
      const neutral=getIdleTool(kind,rect.width,rect.height,{x:tool.x,y:tool.y},leftHanded);
      const half=neutral.restSpan/2, mid=tool.center;
      tool=positionTool(kind,[plus(mid,nx*half,ny*half),plus(mid,-nx*half,-ny*half)],{...neutral,angle:tool.angle});
      const points=[...tool.handles,...tool.jawTips], margin=11*tool.scale;
      const fit=(axis,size)=>Math.max(0,margin-Math.min(...points.map(p=>p[axis]))) -
        Math.max(0,Math.max(...points.map(p=>p[axis]))-size+margin);
      tool=shiftTool(tool,fit('x',rect.width),fit('y',rect.height));
    }
    if(dirty)save();
    if(!collected.every(Boolean)){
      if(chipOnly)say('欠けた薄片を引き出しに入れました。残った縁をつまみ直してください。');
      else if(hadDetached && !hasOverview)say('引き出しに入れました。残りをつまんでください。');
      else idle();
    }
    announceDone();requestPaint();
  }
  function clearContacts() {
    waitingFinger=null;
    const ids=[...contacts.keys()];contacts.clear();
    for(const id of ids)if(canvas.hasPointerCapture?.(id))canvas.releasePointerCapture(id);
  }
  function resetInput() {clearContacts();tap=null;release();}
  function backToOverview() {
    if(!hasOverview||focusIndex===null||disposed)return false;
    if(expressing)return true;
    resetInput();if(focusIndex!==null)focus(null);return true;
  }
  function overviewAt(p) {
    const points=art.overviewTargets || [];
    let index=-1,dist=Infinity;
    for(let i=0;i<points.length;i++){
      if(!available(i))continue;
      const t=points[i],d=Math.hypot(p.x-t.x*rect.width,p.y-t.y*rect.height);
      if(d<=(t.hitRadius ?? 21) && d<dist){index=i;dist=d;}
    }
    return index;
  }
  function down(e) {
    if(paused||finished||expressing||contacts.has(e.pointerId)||contacts.size>=2||(e.pointerType!=='touch'&&e.button!==0))return;
    e.preventDefault();
    contacts.set(e.pointerId,e);
    try{canvas.setPointerCapture(e.pointerId);}catch{}
    const touches=samples(),p=touches.at(-1);
    if(hasOverview && focusIndex===null) {
      if(touches.length===1){tap={p,index:overviewAt(p),moved:false};return;}
      const i=overviewAt(p), first=overviewAt(touches[0]);
      const index=i>=0?i:first>=0?first:firstTarget();
      if(index<0)return;
      focus(index);
    }
    ensureTool();if(!tool)return;
    if(guide){guide=false;onGuideSeen?.();}
    if(kind==='pimple' && touches.length===1)padsBraced=true;
    if(p.mouse && kind==='pimple') {
      const hit=distance(p,gripPoint(focusIndex))<=Math.max(25,tool.scale*25) ||
        tool.padTips.some(t=>distance(p,t)<=18*tool.scale);
      if(hit) mousePress={x:p.x,y:p.y,at:performance.now(),pads:tool.padTips.map(v=>({...v}))};
    }
    setBinding(true);update();
  }
  function move(e) {
    if(paused||finished)return;
    if(!contacts.has(e.pointerId)){
      if(kind!=='pimple' && !contacts.size && e.pointerType!=='touch'){
        ensureTool();
        if(tool){tool=aimMouse({x:e.clientX-rect.left,y:e.clientY-rect.top},false);requestPaint();}
      }
      return;
    }
    contacts.set(e.pointerId,e);e.preventDefault();
    if(tap) {
      if(distance(samples()[0],tap.p)>16)tap.moved=true;
      return;
    }
    if(scabTool && contacts.size===2){
      // The two moves from one touch sample arrive separately. Evaluate them
      // together so a symmetric pinch is not mistaken for a planted thumb.
      const previous=waitingFinger;waitingFinger=e.pointerId;
      if(previous===null || previous===e.pointerId){requestPaint();return;}
      waitingFinger=null;
    }
    update();
  }
  function up(e) {
    if(!contacts.has(e.pointerId))return;
    if(tap && hasOverview && focusIndex===null){
      const p={x:e.clientX-rect.left,y:e.clientY-rect.top};
      const picked=e.type==='pointerup' && !tap.moved && distance(p,tap.p)<18 ? tap.index : -1;
      contacts.delete(e.pointerId);tap=null;
      if(picked>=0)focus(picked);
      return;
    }
    if(e.type==='pointerup'&&Number.isFinite(e.clientX)&&Number.isFinite(e.clientY)){
      contacts.set(e.pointerId,e);update();
    }else if(waitingFinger!==null)update();
    waitingFinger=null;
    contacts.delete(e.pointerId);
    // Rebase on the exact rendered pose when a touchscreen merges, restores,
    // or reassigns one contact; the remaining material never jumps to that finger.
    if(contacts.size){
      setBinding(false);requestPaint();
    }
    else release();
  }
  function resize() {
    const next=canvas.getBoundingClientRect();
    if(!next.width||!next.height)return;
    const changed=next.width!==rect.width||next.height!==rect.height||next.left!==rect.left||next.top!==rect.top;
    if(changed){
      const sx=next.width/(rect.width||next.width),sy=next.height/(rect.height||next.height);
      if(active){
        for(const p of [active.point,active.start,active.gripOffset]){p.x*=sx;p.y*=sy;}
        if(active.waxCarry){active.waxCarry.x*=sx;active.waxCarry.y*=sy;}
      }
      for(const pop of hairPops.values()){
        pop.dx*=sx;pop.dy*=sy;pop.exitX*=sx;pop.exitY*=sy;pop.freeX*=sx;pop.freeY*=sy;
      }
      if(tool){
        const hs=tool.handles.map(p=>({x:p.x*sx,y:p.y*sy}));
        if(kind==='pimple')tool=positionPads(hs,tool);
        else if(scabTool){
          const scaled={...tool,x:tool.x*sx,y:tool.y*sy,contacts:hs};
          tool=fromTweezersPose(kind,scaled,{...tool,width:next.width,height:next.height});
        }else {
          const m=getIdleTool(kind,next.width,next.height,{x:tool.x*sx,y:tool.y*sy},leftHanded);
          tool=positionTool(kind,hs,m);
        }
      }
    }
    rect=next;
    ensureTool();
    if(changed && contacts.size)setBinding(false);
    requestPaint();
  }
  function paint(now) {
    paintId=0;
    if (disposed || paused || document.hidden) return;
    if(waitingFinger!==null){waitingFinger=null;update(now);}
    if(mousePress&&!active?.locked)update(now);
    const g=active;
    ensureTool();
    let held=null, visibleTool=tool;
    if(g){
      if(kind==='hair' && (!g.detached || hairPops.has(g.index))){
        const pop=hairPops.get(g.index);
        const shift=pop ? hairReleasePose(pop,now,tool.x-g.start.x,tool.y-g.start.y) : hairExcursion();
        const x=g.start.x+shift.x, y=g.start.y+shift.y;
        visibleTool={...tool,x,y,jawTips:tool.jawTips.map(p=>plus(p,x-tool.x,y-tool.y))};
      }
      if(kind==='ear'){
        const contact=g.detached?plus(tool,g.waxCarry.x,g.waxCarry.y):attachedWaxTip(g,progress[g.index]);
        visibleTool={...tool,...contact,jawTips:tool.jawTips.map(p=>plus(p,contact.x-tool.x,contact.y-tool.y))};
      }
      const t=art.targets[g.index],x=visibleTool.x/rect.width,y=visibleTool.y/rect.height;
      const exposure=clamp(progress[g.index]);
      held={index:g.index,x,y,dx:x-t.x,dy:y-t.y,grip:kind==='pimple'?(g.padPressure||0):1,
        startX:g.start.x/rect.width,startY:g.start.y/rect.height,gripOffset:g.gripOffset,base:g.base,
        inputX:g.point.x/rect.width,inputY:g.point.y/rect.height,tension:g.tension,
        exposed:exposure,detached:g.detached,variant:g.variant};
    }
    for(const [index,pop] of hairPops)if(now-pop.time>=HAIR_RELEASE_MS)hairPops.delete(index);
    let core=null;
    if(expressing){
      const e=expressing;
      // A suspended tab or dropped frame must not skip the visibly free core.
      const dt=e.lastFrame===null ? 0 : clamp(now-e.lastFrame,0,48);
      e.lastFrame=now;e.elapsed+=dt;
      const t=clamp(e.elapsed/(e.burst?95:160));
      const fraction=e.from+(1-e.from)*(1-(1-t)**2);
      if(e.showedFull)e.fullTime+=dt;
      e.showedFull=t===1;
      core={index:e.index,fraction,burst:e.burst};
    }
    art.draw({progress,collected,chipped,active:held,core,tool:visibleTool,hairPops,focusIndex,leftHanded,time:now});
    if(expressing){
      if(expressing.fullTime>=FULL_CORE_HOLD_MS)finishExpression();
      else requestPaint();
    }
    if(hairPops.size)requestPaint();
    else if(kind==='hair')announceDone();
    const elapsed=now-guideStart;
    if(guide && !finished && elapsed<6100 && tool){
      const i=firstTarget();
      if(i>=0)drawGuide(canvas,tool,art.targets[i],(elapsed%2050)/2050,mouseMode);
      requestPaint();
    }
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

  if(scabTool)listen(canvas,'wheel',e=>{
    if(e.ctrlKey || paused || finished || samples().some(touch=>!touch.mouse))return;
    e.preventDefault();ensureTool();if(!tool)return;
    const delta=clamp(e.deltaY*(e.deltaMode===1?.9:e.deltaMode===2?5:.055),-10,10);
    mouseSpacing=clamp(mouseSpacing+delta,CLOSED_SPACING,MAX_SPACING);
    if(contacts.size)update();
    else {
      tool=aimMouse({x:e.clientX-rect.left,y:e.clientY-rect.top},true);
      requestPaint();
    }
  });
  listen(canvas,'pointerdown',down);
  listen(canvas,'pointermove',move);
  for (const type of ['pointerup','pointercancel','lostpointercapture']) listen(canvas,type,up);
  listen(canvas,'contextmenu',e => e.preventDefault());
  listen(window,'blur',resetInput);
  listen(window,'pagehide',resetInput);
  listen(document,'visibilitychange',() => { if (document.hidden) resetInput(); else requestPaint(); });
  listen(window,'resize',resize);
  const observer=typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  observer?.observe(canvas);
  if (signal) signal.addEventListener('abort',destroy,{once:true,signal:listeners.signal});
  if (pending) {
    settle();
    if(hasOverview)focus(null);
  }
  if(kind==='pimple' && compatible){
    // A completed, uncollected core resumes its visible finish before the
    // atomic collection transaction. Partly expressed cores retain their length.
    const ready=progress.findIndex((p,i)=>!collected[i]&&p>=1);
    if(ready>=0)express(ready,.85);
    if(oldPressure){dirty=true;save();}
  }
  reportDepth();
  if(hasOverview)onViewChange?.(focusIndex===null?'overview':'detail');
  idle();
  announceDone();
  resize();
  return {save, destroy, pause, resume,backToOverview,setDepth};
}
