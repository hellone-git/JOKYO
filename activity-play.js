import { createActivityArt } from './activity-art.js';
import {getIdleTool, matchHandles, positionPads, positionTool, shiftTool} from './activity-tool.js';

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));

const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const plus=(a,dx,dy)=>({x:a.x+dx,y:a.y+dy});

const PRESS_PHASE = .64;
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
  pimple: '白いふくらみを長押しし、芯が出たらドラッグしてください。'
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
  const away=Math.min(35,width*.09)*slide, target=tool.center;
  const dots=mouse?[{x:tool.x,y:tool.y}]:tool.handles;
  ctx.save();ctx.setTransform(canvas.width/width,0,0,canvas.height/height,0,0);
  ctx.globalAlpha=clamp(Math.min(phase/.1,(1-phase)/.13))*.83;
  ctx.strokeStyle='#6c493a';ctx.fillStyle='rgba(255,248,230,.56)';ctx.lineWidth=1.5;
  for(const p of dots){
    const amount=mouse?0:close*.53;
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
  kind, stage, canvas, saved, onSave, onStatus, onComplete, onViewChange, showGuide = false,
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
  const mouseMode = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches === true;
  const compatible = saved?.kind === kind && (!stage || saved.level == null || saved.level === stage.id);
  // The renderer supplies a stable target order independent of screen size.
  const count = art.targets.length;
  const collected = Array.from({length:count}, (_, i) =>
    compatible && (saved.done === true || saved.collected?.[i] === true));
  const chipped = Array.from({length:count}, (_,i) => compatible && saved.chipped?.[i] === true);
  const progress = collected.map((done, i) =>
    done ? 1 : clamp(compatible && Number.isFinite(saved.progress?.[i]) ? saved.progress[i] : 0));
  let pending = compatible ? saved?.pendingChip?.fragment : null;
  if (pending && (pending.kind !== kind || !Number.isInteger(pending.index) ||
      pending.index < 0 || pending.index >= count)) pending = null;
  let disposed = false, paused = false, finished = false, dirty = false;
  let active=null, tool=null, binding=null, previousStatus, tap=null;
  let recentPop=null;
  let jawsClosed=false, mousePress=null;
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
  function idle() {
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
    const centered=shiftTool(tool,p.x-tool.x,p.y-tool.y);
    const gap=closed ? centered.closeSpan*.96 : centered.restSpan;
    const nx=-Math.sin(centered.angle), ny=Math.cos(centered.angle), mid=centered.center;
    return positionTool(kind,[plus(mid,nx*gap/2,ny*gap/2),plus(mid,-nx*gap/2,-ny*gap/2)],centered);
  }
  function setBinding(pickup=false) {
    const touches=samples();
    binding=null;
    ensureTool();
    if(!tool || !touches.length)return;
    const slots=matchHandles(touches,tool.handles);
    // Only a new pickup repositions the instrument. Align both metal rails
    // exactly to the measured touches, including a slightly off-center landing.
    if(kind!=='pimple' && !active && touches.length===2 && pickup) {
      const hs=tool.handles.slice();
      touches.forEach((p,i)=>hs[slots[i]]={x:p.x,y:p.y});
      const wide=Math.max(0,distance(...hs)-tool.restSpan);
      tool=positionTool(kind,hs,{...tool,restSpan:tool.restSpan+wide,closeSpan:tool.closeSpan+wide});
    }
    binding={touches,slots,base:tool,
      moveSingle:!!active || (kind==='pimple' ? !pickup : distance(touches[0],tool.handles[slots[0]])<29*tool.scale)};
  }
  function moveTool(now) {
    if(!binding || !tool)return;
    const current=samples(), {touches,base,slots}=binding;
    if(!current.length || current.length!==touches.length)return;
    const p=current[0], u=touches[0];
    if(p.mouse) {
      if(kind!=='pimple')tool=aimMouse(p,true);
      else if(mousePress) {
        const dx=p.x-mousePress.x,dy=p.y-mousePress.y,travel=Math.hypot(dx,dy);
        const closure=clamp(Math.max((now-mousePress.at)/465,travel/32));

        const start=mousePress.pads,mid=midpoint(...start);
        const shift=active?.pressed && mousePress.liftAt ? {x:p.x-mousePress.liftAt.x,y:p.y-mousePress.liftAt.y} : {x:0,y:0};
        tool=positionPads(start.map(v=>plus(mid,(v.x-mid.x)*(1-closure*.96)+shift.x,(v.y-mid.y)*(1-closure*.96)+shift.y)),base);
      }
      return;
    }
    if(current.length===1) {
      if(binding.moveSingle)tool=shiftTool(base,p.x-u.x,p.y-u.y);
      return;
    }
    const q=current[1],v=touches[1];
    if(kind!=='pimple') {
      const hs=base.handles.slice();
      current.forEach((t,i)=>hs[slots[i]]=plus(base.handles[slots[i]],t.x-touches[i].x,t.y-touches[i].y));
      tool=positionTool(kind,hs,base,tool.angle);
      return;
    }
    // Map changes in each touch relative to touchdown; the initial distance
    // and absolute position of the two real fingers never set pad pressure.
    const before=midpoint(u,v),after=midpoint(p,q);
    const padA=base.padTips[slots[0]],padB=base.padTips[slots[1]];
    const rotation=Math.atan2(padB.y-padA.y,padB.x-padA.x)-Math.atan2(v.y-u.y,v.x-u.x);
    const cos=Math.cos(rotation),sin=Math.sin(rotation);
    // Compact starts leave little physical travel before the digitizer merges.
    // Calibrate inward travel only; raw distance never initiates a squeeze.
    const gain=clamp((base.gap-2.4*base.scale)/Math.max(3,distance(u,v)-8),1,8);
    const axisX=Math.sin(base.angle),axisY=-Math.cos(base.angle);
    const center=plus(base.center,after.x-before.x,after.y-before.y);
    const hs=base.handles.slice();
    current.forEach((t,i)=>{
      const dx=t.x-after.x-(touches[i].x-before.x),dy=t.y-after.y-(touches[i].y-before.y);
      const vx=cos*dx-sin*dy,vy=sin*dx+cos*dy;
      const along=vx*axisX+vy*axisY;
      const boost=(slots[i]===0?along>0:along<0)?(gain-1)*along:0;
      hs[slots[i]]=plus(base.padTips[slots[i]],center.x-base.center.x+vx+boost*axisX,center.y-base.center.y+vy+boost*axisY);
    });
    // Finger pads meet instead of passing through one another and swapping sides.
    const ax=Math.sin(base.angle),ay=-Math.cos(base.angle);
    if((hs[1].x-hs[0].x)*ax+(hs[1].y-hs[0].y)*ay<1.4){
      hs[0]=plus(center,-ax*.7,-ay*.7);hs[1]=plus(center,ax*.7,ay*.7);
    }
    tool=positionPads(hs,base);
  }
  function pressContact(index) {
    const at=gripPoint(index);
    const radius=art.targets[index].contactRadius || 10*tool.scale;
    const reach=radius+3*tool.scale;
    const d=Math.max(...tool.padTips.map(p=>distance(p,at)));
    // Both edges of the displayed pads need to contact the same whitehead.
    // Translating a closed pair across other skin produces no pressure.
    return d>reach ? null : clamp((reach-d)/Math.max(.1,reach-2.7*tool.scale));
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
  function detach(brokenEdge = false) {
    const index = active.index;
    if(kind==='hair'){
      const shift=hairExcursion();
      recentPop={index,time:performance.now(),dx:shift.x,dy:shift.y};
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
    fx('break', kind === 'ear' ? 9 : 13);
    say(brokenEdge ? '薄い縁が欠けました。指を離すと、残りをつまみ直せます。'
      : label(index)+'が取れました。指を離すと引き出しに入ります。');
  }
  function begin(index,now) {
    const start={x:tool.x,y:tool.y};
    const t=art.targets[index], anchor=gripPoint(index);
    active={index,point:{...start},start,base:progress[index],pressed:progress[index]>=PRESS_PHASE,
      gripOffset:{x:start.x-anchor.x,y:start.y-anchor.y},tension:0,
      liftStart:{...start},liftBase:Math.max(progress[index],PRESS_PHASE),lastPulse:now,detached:false,
      variant:kind==='ear' && chipped[index]?'remainder':undefined};
    fx('catch',kind==='hair'?0:5);
    if(kind==='pimple' && mousePress && active.pressed)mousePress.liftAt={x:mousePress.x,y:mousePress.y};
    if(kind==='pimple')say(active.pressed?'芯を挟んだまま、少しずらしてください。':'指を寄せると、白い芯が出てきます。');
    else say(label(index)+'をつまみました。'+directionWord(t.dirX,t.dirY)+'へ引いてください。');
  }
  function squeeze() {
    const g=active, touchPress=pressContact(g.index);
    if(!g.pressed){
      if(touchPress===null)return;
      const resistance=clamp(stage?.targets[g.index]?.resistance || 1,.55,1.8);
      const pressure=clamp(touchPress**resistance);
      markProgress(g.index,PRESS_PHASE*pressure);
      if(progress[g.index]<PRESS_PHASE)return;
      g.pressed=true;
      g.liftStart={...g.point};
      if(mousePress){
        const cursor=samples()[0], dx=cursor.x-mousePress.x,dy=cursor.y-mousePress.y;
        const spent=Math.min(1,32/(Math.hypot(dx,dy)||1));
        mousePress.liftAt={x:mousePress.x+dx*spent,y:mousePress.y+dy*spent};
      }
      fx('drag',6);
      say('芯が出ました。挟んだまま、少しずらしてください。');
    }
    const shift=distance(g.point,g.liftStart);
    const next=g.liftBase+(1-PRESS_PHASE)*shift/(35*tool.scale);
    if(next>=1)detach();
    else markProgress(g.index,next);
  }

  function pull(now) {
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
      const alignment=outward/(Math.hypot(dx,dy)||1);
      const needed=(wet?57:47)*scale;
      next=g.base+outward*(.74+.26*alignment)/needed;
      // A tangential drag can shear a brittle lip, but the adhesion to the canal
      // wall releases only with an outward component in its local normal cone.
      if(next>=1 && (alignment<.62 || outward<2*scale))next=Math.max(g.base,.965);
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
    if (kind === 'ear' && progress[g.index] - before > .002 && now-g.lastPulse > 104) {
      g.lastPulse = now;
      buzz(5);
    }
  }
  function advance(now) {
    if(!active)return;
    active.point={x:tool.x,y:tool.y};
    if(!active.detached) {
      if(kind==='pimple'){
        const wasPressed=active.pressed;
        squeeze();
        if(mousePress && !wasPressed && active.pressed && !active.detached){
          // A single fast drag can contain both the press and the extraction.
          moveTool(now);active.point={x:tool.x,y:tool.y};squeeze();
        }
      }
      else pull(now);
    }
    if(dirty){
      const wait=100-(now-lastWrite);
      if(wait<=0)save();
      else if(!saveTimer)saveTimer=setTimeout(()=>save(),wait);
    }
  }
  function update(now=performance.now()) {
    if(paused||disposed||finished||!contacts.size||!binding)return;
    moveTool(now);
    const touches=samples(), mouse=touches[0]?.mouse;
    if(!active && tool) {
      if(kind==='pimple') {
        if((mousePress || touches.length===2) && focusIndex!==null && available(focusIndex) && pressContact(focusIndex)!==null)begin(focusIndex,now);
      } else {
        if(tool.gap>3.8*tool.scale)jawsClosed=false;
        if((mouse || touches.length===2) && !jawsClosed && tool.gap<=1.4*tool.scale){
          jawsClosed=true;
          const i=nearestJaw();
          if(i>=0)begin(i,now);
        }
      }
    }
    if(active && kind!=='pimple'){
      // A compact grip can be reported as one or two contacts. Keep the spring
      // engaged around the specimen as both underlying handles track the hand.
      const bite=(kind==='hair'?.5:1.3)*tool.scale, nx=-Math.sin(tool.angle),ny=Math.cos(tool.angle);
      tool={...tool,gap:bite,jawTips:[plus(tool,nx*bite/2,ny*bite/2),plus(tool,-nx*bite/2,-ny*bite/2)]};
    }
    advance(now);
    requestPaint();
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
    settle();active=null;binding=null;mousePress=null;jawsClosed=false;
    if(hadDetached && hasOverview)focus(null);
    else if(kind==='pimple'){tool=null;ensureTool();}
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
    const ids=[...contacts.keys()];contacts.clear();
    for(const id of ids)if(canvas.hasPointerCapture?.(id))canvas.releasePointerCapture(id);
  }
  function resetInput() {clearContacts();tap=null;release();}
  function backToOverview() {
    if(!hasOverview||focusIndex===null||disposed)return false;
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
    if(paused||finished||contacts.has(e.pointerId)||contacts.size>=2||(e.pointerType!=='touch'&&e.button!==0))return;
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
    }
    contacts.delete(e.pointerId);
    // Rebase on the exact rendered pose when a touchscreen merges, restores,
    // or reassigns one contact; the remaining material never jumps to that finger.
    if(contacts.size){setBinding(false);requestPaint();}
    else release();
  }
  function resize() {
    const next=canvas.getBoundingClientRect();
    if(!next.width||!next.height)return;
    const changed=next.width!==rect.width||next.height!==rect.height||next.left!==rect.left||next.top!==rect.top;
    if(changed){
      const sx=next.width/(rect.width||next.width),sy=next.height/(rect.height||next.height);
      if(active)for(const p of [active.point,active.start,active.liftStart,active.gripOffset]){p.x*=sx;p.y*=sy;}
      if(tool){
        const hs=tool.handles.map(p=>({x:p.x*sx,y:p.y*sy}));
        if(kind==='pimple')tool=positionPads(hs,tool);
        else {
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
    if(mousePress && !active?.pressed)update(now);
    const g=active;
    ensureTool();
    let held=null, visibleTool=tool;
    if(g){
      if(kind==='hair' && !g.detached){
        const shift=hairExcursion(), x=g.start.x+shift.x, y=g.start.y+shift.y;
        visibleTool={...tool,x,y,jawTips:tool.jawTips.map(p=>plus(p,x-tool.x,y-tool.y))};
      }
      const t=art.targets[g.index],x=visibleTool.x/rect.width,y=visibleTool.y/rect.height;
      const exposure=clamp(progress[g.index]/PRESS_PHASE);
      held={index:g.index,x,y,dx:x-t.x,dy:y-t.y,grip:kind==='pimple'?exposure:1,
        startX:g.start.x/rect.width,startY:g.start.y/rect.height,gripOffset:g.gripOffset,base:g.base,
        inputX:g.point.x/rect.width,inputY:g.point.y/rect.height,tension:g.tension,
        exposed:exposure,detached:g.detached,variant:g.variant};
    }
    if(recentPop && now-recentPop.time>260)recentPop=null;
    art.draw({progress,collected,chipped,active:held,tool:visibleTool,recentPop,focusIndex,leftHanded,time:now});
    if(recentPop)requestPaint();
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
  if(hasOverview)onViewChange?.(focusIndex===null?'overview':'detail');
  idle();
  announceDone();
  resize();
  return {save, destroy, pause, resume,backToOverview};
}
