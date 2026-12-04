import assert from 'node:assert/strict';
import test from 'node:test';
import {ACTIVITY_STAGES} from '../activity-stages.js';
import {startActivity} from '../activity-play.js';
import {createActivityArt} from '../activity-art.js';
import {getIdleTool} from '../activity-tool.js';
import {CLOSED_SPACING} from '../tweezers.js';

const noop=()=>{};
class Surface extends EventTarget {
  clientWidth=390;clientHeight=700;width=390;height=700;
  getBoundingClientRect() {return {width:this.clientWidth,height:this.clientHeight,left:0,top:0};}
  getContext() {
    const pixels=(...args) => ({data:new Uint8ClampedArray(4*args.at(-1)*args.at(-2)),width:args.at(-2),height:args.at(-1)});
    return new Proxy({createLinearGradient:()=>({addColorStop:noop}),createRadialGradient:()=>({addColorStop:noop}),
      getImageData:pixels,createImageData:pixels,getTransform:()=>({a:1,b:0,c:0,d:1,e:0,f:0})},
    {get:(o,k)=>k in o?o[k]:noop});
  }
  send(phase,id,p,pointerType='touch') {
    const e=new Event('pointer'+phase,{cancelable:true});
    Object.assign(e,{clientX:p.x,clientY:p.y,pointerId:id,pointerType,button:0});
    this.dispatchEvent(e);
  }
  pair(phase,points) {points.forEach((p,i)=>this.send(phase,i+1,p));}
}
function setup(t) {
  class Photo {
    width=768;height=1152;naturalWidth=768;naturalHeight=1152;
    set src(value) {this.path=value;queueMicrotask(()=>this.onload?.());}
    async decode(){}
  }
  const win=new EventTarget(),doc=new EventTarget();
  win.devicePixelRatio=1;win.matchMedia=()=>({matches:false});doc.hidden=false;
  doc.createElement=()=>new Surface();
  const g={Image:Photo,window:win,document:doc,requestAnimationFrame:()=>1,cancelAnimationFrame:noop,
    Path2D:class {constructor(){return new Proxy({},{get:()=>noop});}}};
  for(const [name,value] of Object.entries(g)){
    const prior=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,writable:true,value});
    t.after(()=>{if(prior)Object.defineProperty(globalThis,name,prior);else delete globalThis[name];});
  }
  return new Surface();
}
function point(canvas,mark) {return {x:canvas.clientWidth*mark.x,y:canvas.clientHeight*mark.y};}
function offset(p,x,y) {return {x:p.x+x,y:p.y+y};}

function opaqueMaterial(t) {
  // Nail picking samples material alpha, so supply a painted fixture surface.
  const getContext=Surface.prototype.getContext;
  t.mock.method(Surface.prototype,'getContext',function(){
    const ctx=getContext.call(this),read=ctx.getImageData;
    ctx.getImageData=(...args)=>{const pixels=read(...args);pixels.data.fill(255);return pixels;};
    return ctx;
  });
}

function animationClock(t) {
  let time=0,id=0;
  const callbacks=new Map();
  t.mock.method(performance,'now',()=>time);
  t.mock.method(globalThis,'requestAnimationFrame',fn=>{callbacks.set(++id,fn);return id;});
  t.mock.method(globalThis,'cancelAnimationFrame',key=>callbacks.delete(key));
  return (frames,step=16)=>{
    for(let i=0;i<frames;i++){
      time+=step;
      const current=[...callbacks.values()];callbacks.clear();
      for(const draw of current)draw(time);
    }
  };
}

test('a pair of contacts at the target cannot grasp with metal jaws elsewhere; actual grip contacts can',async t=>{
  const canvas=setup(t),stage=ACTIVITY_STAGES.hair[0],kind=stage.kind;
  const art=await createActivityArt(kind,canvas,stage);
  const at=point(canvas,art.getGripPoint(0,0));
  const jaw=getIdleTool(kind,canvas.clientWidth,canvas.clientHeight,at);
  const parts=[];let latest;
  const game=await startActivity({kind,stage,canvas,vibrate:noop,onSave:(s,newParts)=>{latest=s;parts.push(...newParts);}});
  const blank=[offset(at,-16,0),offset(at,16,0)];
  canvas.pair('down',blank);
  canvas.pair('move',[offset(at,-9,0),offset(at,9,0)]);
  canvas.pair('up',[offset(at,-9,0),offset(at,9,0)]);
  assert.ok(!latest || latest.progress[0]===0);
  game.destroy();

  const resumed=await startActivity({kind,stage,canvas,saved:latest,vibrate:noop,onSave:(s,newParts)=>{latest=s;parts.push(...newParts);}});
  canvas.pair('down',jaw.handles);
  let closed;
  for(let i=1;i<=20;i++){
    const ratio=1-.56*i/20;
    closed=jaw.handles.map(p=>({x:jaw.center.x+(p.x-jaw.center.x)*ratio,y:jaw.center.y+(p.y-jaw.center.y)*ratio}));
    canvas.pair('move',closed);
  }
  canvas.send('up',2,closed[1]);
  const target=art.targets[0], end=offset(closed[0],target.dirX*130,target.dirY*130);
  canvas.send('move',1,end);
  assert.equal(latest?.pendingChip?.fragment.index,0);
  assert.deepEqual(parts,[]);
  canvas.send('up',1,end);
  assert.equal(parts.length,1);assert.ok(latest.done);resumed.destroy();
});

test('each metal-tool removal vibrates once at detachment, survives denied haptics and stays silent on restore',async t=>{
  const canvas=setup(t);
  opaqueMaterial(t);
  for(const kind of ['ear','nail','hair'])for(const denied of [false,true]){
    const art=await createActivityArt(kind,canvas);
    if(kind==='ear')art.setDepth(art.depthStops[0]);
    const tip=point(canvas,art.getGripPoint(0));
    const tool=getIdleTool(kind,canvas.clientWidth,canvas.clientHeight,tip);
    const pulses=[],parts=[];let latest;
    const options={kind,canvas,vibrate:ms=>{
      pulses.push(ms);
      if(denied)throw new Error('Vibration unavailable');
    },onSave:(s,items)=>{latest=s;parts.push(...items);}};
    const game=await startActivity(options);
    let pendingSnapshot;
    try{
      if(kind==='ear')game.setDepth(art.depth);
      const closed=tool.handles.map(p=>offset(tool.center,(p.x-tool.center.x)*.43,(p.y-tool.center.y)*.43));
      canvas.pair('down',tool.handles);canvas.pair('move',closed);
      canvas.send('up',2,closed[1]);
      assert.equal(pulses.filter(ms=>ms===45).length,0,'gripping alone is not removal');
      const target=art.targets[0],end=offset(closed[0],target.dirX*2000,target.dirY*2000);
      canvas.send('move',1,end);
      assert.equal(latest?.pendingChip?.fragment.index,0,kind+' denied='+denied);
      pendingSnapshot=latest;
      assert.equal(parts.length,0,'the piece is still held');
      assert.equal(pulses.filter(ms=>ms===45).length,1,kind);
      canvas.send('move',1,offset(end,10,10));canvas.send('up',1,end);
      assert.equal(parts.length,1);
      assert.equal(pulses.filter(ms=>ms===45).length,1,'moving and dropping must not repeat feedback');
    }finally{game.destroy();}
    const before=pulses.length;
    const resumed=await startActivity({...options,saved:pendingSnapshot});
    resumed.destroy();
    assert.equal(pulses.length,before,'restoring a detached piece is silent');
  }
});

test('fingers catch near misses only on visible contact and still reject distant objects',async t=>{
  const canvas=setup(t);opaqueMaterial(t);
  for(const kind of ['ear','nail','hair']){
    const art=await createActivityArt(kind,canvas);
    if(kind==='ear')art.setDepth(art.depthStops[0]);
    const tip=point(canvas,art.getGripPoint(0));
    let near;
    for(let radius=8;radius<=40&&!near;radius+=2)for(let n=0;n<16&&!near;n++){
      const at=offset(tip,radius*Math.cos(n*Math.PI/8),radius*Math.sin(n*Math.PI/8));
      const model=getIdleTool(kind,390,700,at);
      if(art.hitDistance(0,model,0,false)<=1 && art.hitDistance(0,{...model,hitPadding:0},0,false)>1)near=at;
    }
    assert(near,kind+' exposes the added grasp margin');
    for(const [at,expected] of [[near,1],[offset(tip,-180,-160),0]]){
      const model=getIdleTool(kind,390,700,at),statuses=[];
      const game=await startActivity({kind,canvas,vibrate:noop,onStatus:message=>statuses.push(message)});
      try{
        if(kind==='ear')game.setDepth(art.depth);
        const start=getIdleTool(kind,390,700,tip);
        const pair=span=>[offset(model.center,-span/2,0),offset(model.center,span/2,0)];
        canvas.pair('down',[offset(start.center,-77,0),offset(start.center,77,0)]);
        canvas.pair('move',pair(154));canvas.pair('move',pair(CLOSED_SPACING+8));
        assert.equal(statuses.filter(s=>s.includes('つまみました')).length,0,'a visible gap cannot catch');
        canvas.pair('move',pair(CLOSED_SPACING+4));
        assert.equal(statuses.filter(s=>s.includes('つまみました')).length,expected,kind+' catches when pads first meet');
        canvas.pair('move',pair(2));
        assert.equal(statuses.filter(s=>s.includes('つまみました')).length,expected,'squeezing further does not catch twice');
        canvas.pair('up',pair(2));
      }finally{game.destroy();}
    }
  }
});

test('both simulated pads must reach the selected whitehead, for narrow and wide remote touch starts',async t=>{
  const canvas=setup(t),stage=ACTIVITY_STAGES.pimple[0],kind=stage.kind;
  const advance=animationClock(t);
  const art=await createActivityArt(kind,canvas,stage), spot=point(canvas,art.overviewTargets[0]);
  for (const gap of [24,140]) {
    const parts=[];let latest,view;
    const game=await startActivity({kind,stage,canvas,vibrate:noop,onViewChange:v=>view=v,
      onSave:(s,newParts)=>{latest=s;parts.push(...newParts);}});
    try {
      canvas.send('down',8,spot);canvas.send('up',8,spot);
      assert.equal(view,'detail');
      const middle={x:150,y:570};
      const fingers=spacing=>[offset(middle,-spacing/2,0),offset(middle,spacing/2,0)];
      const open=fingers(gap);
      const idleSpan=getIdleTool('pimple',canvas.clientWidth,canvas.clientHeight,{x:0,y:0}).gap;
      // Each real finger travels the same distance on narrow, wide or crossed starts.
      const travel=(idleSpan-2)/2;
      const closed=[offset(open[0],travel,0),offset(open[1],-travel,0)];
      canvas.pair('down',open);
      assert.equal(latest.progress[0],0);
      // Move the rendered fingers away from the selected pore before closing.
      canvas.pair('move',open.map(p=>offset(p,78,0)));
      canvas.pair('move',closed.map(p=>offset(p,78,0)));
      // An already-closed pair can be swept onto the pore and then opened.
      // Neither translation nor widening the opening applies fresh pressure.
      canvas.pair('move',closed);
      for(let n=1;n<=12;n++)canvas.pair('move',[
        offset(closed[0],-travel*n/12,0),offset(closed[1],travel*n/12,0)
      ]);
      game.save();
      assert.equal(latest.progress[0],0);
      canvas.pair('up',open);
      assert.equal(latest.progress[0],0);
      assert.equal(parts.length,0);

      canvas.pair('down',open);
      art.setFocus(0);
      const shape=stage.targets[0], tool=getIdleTool('pimple',canvas.clientWidth,canvas.clientHeight,point(canvas,art.getGripPoint(0)));
      const reach=art.targets[0].contactRadius+3*tool.scale, seam=2.7*tool.scale;
      function atPressure(amount){
        const radius=reach-(reach-seam)*amount**(1/shape.resistance);
        const inward=tool.gap/2-radius;
        return [offset(open[0],inward,0),offset(open[1],-inward,0)];
      }
      canvas.pair('move',atPressure(.55));
      game.save();
      assert.ok(latest.progress[0]>0 && !latest.done);
      assert.equal(parts.length,0);
      const pressed=atPressure(.96);
      canvas.pair('move',pressed);
      assert.equal(parts.length,0,'finish the visible extrusion before removing it');
      advance(50);
      assert.equal(parts.length,0,'keep the core in detail view throughout its fade');
      advance(30);
      assert.equal(parts.length,1,'a straight squeeze must store the core before either finger lifts');
      assert.deepEqual(latest.collected,[true]);
      assert.equal(latest.done,true);
      assert.equal(latest.pendingChip,undefined);
      for(let n=0;n<3;n++)canvas.pair('move',pressed);
      canvas.pair('up',pressed);
      assert.equal(parts.length,1);
      art.setFocus(null);
    } finally {game.destroy();}
  }
});

test('parallel pads can squeeze at different heights while gross misses and closed sweeps stay idle',async t=>{
  const canvas=setup(t),advance=animationClock(t),stage=ACTIVITY_STAGES.pimple[0];
  for(const [w,h] of [[390,700],[518,290]]){
    canvas.clientWidth=w;canvas.clientHeight=h;
    const tool=getIdleTool('pimple',w,h,{x:0,y:0}),s=tool.scale;
    const fingers=[{x:w*.27,y:h*.65},{x:w*.72,y:h*.65}];
    for(const [dyLeft,dyRight,dx,expected] of [
      [-14,14,0,true],[14,-14,0,true],[12,8,0,true],[-12,-8,0,true],
      [-65,65,0,false],[0,65,0,false],[50,50,0,false],[-14,14,48,false]
    ]){
      const parts=[];let latest;
      const game=await startActivity({kind:'pimple',stage,canvas,vibrate:noop,
        saved:{kind:'pimple',level:1,selectedIndex:0,whiteheadVersion:2,progress:[0],collected:[false]},
        onSave:(state,fragments)=>{latest=state;parts.push(...fragments);}});
      try{
        const open=[offset(fingers[0],dx*s,dyLeft*s),offset(fingers[1],dx*s,dyRight*s)];
        canvas.pair('down',fingers);canvas.pair('move',open);
        const closed=[offset(open[0],tool.gap/2-s,0),offset(open[1],-tool.gap/2+s,0)];
        canvas.pair('move',closed);
        if(!expected){
          // Slide the already compressed pair back over the pore without
          // opening the pads for another stroke.
          const centered=[offset(fingers[0],tool.gap/2-s,0),offset(fingers[1],-tool.gap/2+s,0)];
          canvas.pair('move',centered);
        }
        advance(80);game.save();
        assert.equal(parts.length,expected?1:0,JSON.stringify({w,h,dyLeft,dyRight,dx}));
        if(!expected)assert.equal(latest?.progress[0]||0,0);
      }finally{game.destroy();}
    }
  }
});

test('the free core stays at its exit and fades over one second while fingers move and lift',async t=>{
  const canvas=setup(t),advance=animationClock(t),stage=ACTIVITY_STAGES.pimple[0];
  const ctx=canvas.getContext('2d');canvas.getContext=()=>ctx;
  const draws=[],stack=[];let x=0,y=0;
  ctx.globalAlpha=1;
  ctx.save=()=>stack.push([x,y,ctx.globalAlpha]);
  ctx.restore=()=>{[x,y,ctx.globalAlpha]=stack.pop();};
  ctx.translate=(dx,dy)=>{x+=dx;y+=dy;};
  // Only the ivory core is rotated on this face. Sample its draw position
  // and inherited opacity after all canvas transforms from the skin and pads.
  ctx.rotate=angle=>{if(angle===-.19)draws.push({x,y,opacity:ctx.globalAlpha,time:performance.now()});};
  const parts=[],pulses=[];let completions=0;
  const game=await startActivity({kind:'pimple',stage,canvas,vibrate:ms=>pulses.push(ms),
    saved:{kind:'pimple',level:1,selectedIndex:0,whiteheadVersion:2,progress:[0],collected:[false]},
    onSave:(_s,fragments)=>parts.push(...fragments),onComplete:()=>completions++});
  try{
    const open=[{x:100,y:570},{x:270,y:570}];
    const span=getIdleTool('pimple',canvas.clientWidth,canvas.clientHeight,{x:0,y:0}).gap;
    const closed=[offset(open[0],span/2-1,0),offset(open[1],-span/2+1,0)];
    canvas.pair('down',open);canvas.pair('move',closed);
    assert.equal(pulses.filter(ms=>ms===45).length,0,'the core must fully emerge before removal feedback');
    for(let i=0;i<35 && !(draws.at(-1)?.opacity<1);i++)advance(1,10);
    assert.ok(draws.at(-1)?.opacity<1,'the first translucent frame follows full emergence');
    assert.equal(pulses.filter(ms=>ms===45).length,1);
    const full=draws.at(-2);
    assert.equal(full.opacity,1);
    const moved=closed.map(p=>offset(p,72,-80));
    canvas.pair('move',moved);
    for(const ms of [250,500,750,990]){
      if(ms===500)canvas.pair('up',moved);
      advance(1,full.time+ms-performance.now());
      const last=draws.at(-1);
      assert.equal(last.time,full.time+ms);
      assert.equal(last.x,full.x);assert.equal(last.y,full.y);
      assert.ok(Math.abs(last.opacity-(1-ms/1000))<.001,`core opacity at ${ms}ms was ${last.opacity}`);
      assert.equal(parts.length,0);assert.equal(completions,0);
    }
    advance(1,10);
    assert.deepEqual(parts.map(p=>p.index),[0]);assert.equal(completions,1);
    advance(10);assert.equal(parts.length,1);assert.equal(completions,1);
    assert.equal(pulses.filter(ms=>ms===45).length,1,'fading and collection must not vibrate again');
  }finally{game.destroy();}
});

test('a squeeze returns to the face and ignores held contacts until the next lesion is selected',async t=>{
  const canvas=setup(t),stage=ACTIVITY_STAGES.pimple[1],kind='pimple';
  const advance=animationClock(t);
  const art=await createActivityArt(kind,canvas,stage);
  const sites=art.overviewTargets.map(mark=>point(canvas,mark));
  const fingers=[{x:100,y:570},{x:270,y:570}];
  const span=getIdleTool(kind,canvas.clientWidth,canvas.clientHeight,{x:0,y:0}).gap;
  const pressed=[offset(fingers[0],span/2-2,0),offset(fingers[1],-span/2+2,0)];
  const parts=[];let latest,view,completions=0;
  const game=await startActivity({kind,stage,canvas,vibrate:noop,
    onSave:(state,fragments)=>{latest=state;parts.push(...fragments);},
    onViewChange:mode=>view=mode,onComplete:()=>completions++});
  try{
    for(const i of [1,0]){
      canvas.send('down',9,sites[i]);canvas.send('up',9,sites[i]);
      assert.equal(view,'detail');
      canvas.pair('down',fingers);
      canvas.pair('move',pressed);
      advance(80);
      assert.deepEqual(parts.map(p=>p.index),i===1?[1]:[1,0]);
      assert.equal(latest.collected[i],true);
      assert.equal(completions,i===1?0:1);
      if(i===1){
        assert.equal(latest.done,false);
        assert.equal(view,'overview');
      }
      // These held contacts pass over the other visible lesion and lift there.
      // Neither operation is a new selection.
      canvas.pair('move',[sites[0],sites[0]]);
      canvas.pair('up',[sites[0],sites[0]]);
      assert.equal(parts.length,i===1?1:2);
      if(i===1)assert.equal(view,'overview');
    }
    assert.equal(latest.done,true);
    game.pause();game.resume();
    assert.equal(parts.length,2);assert.equal(completions,1);
  }finally{game.destroy();}
});

test('holding the mouse over a whitehead succeeds without moving it or releasing it',async t=>{
  const canvas=setup(t),stage=ACTIVITY_STAGES.pimple[0],kind='pimple';
  const art=await createActivityArt(kind,canvas,stage),spot=point(canvas,art.overviewTargets[0]);
  let time=0,next=0,completions=0,latest;
  const callbacks=new Map(),parts=[];
  t.mock.method(performance,'now',()=>time);
  t.mock.method(globalThis,'requestAnimationFrame',fn=>{callbacks.set(++next,fn);return next;});
  t.mock.method(globalThis,'cancelAnimationFrame',id=>callbacks.delete(id));
  function paint(ms) {
    time=ms;
    const pending=[...callbacks.values()];callbacks.clear();for(const draw of pending)draw(time);
  }
  const game=await startActivity({kind,stage,canvas,vibrate:noop,onComplete:()=>completions++,
    onSave:(s,fragments)=>{latest=s;parts.push(...fragments);}});
  try{
    canvas.send('down',9,spot,'mouse');canvas.send('up',9,spot,'mouse');
    art.setFocus(0);
    const target=point(canvas,art.getGripPoint(0)), miss=offset(target,80,-70);
    canvas.send('down',7,miss,'mouse');
    for(let ms=0;ms<=600;ms+=16)paint(ms);
    assert.equal(parts.length,0);
    canvas.send('up',7,miss,'mouse');
    canvas.send('down',7,target,'mouse');
    assert.equal(parts.length,0);
    for(let ms=600;ms<2400;ms+=16)paint(ms);
    assert.equal(parts.length,1);
    assert.equal(latest.done,true);assert.equal(completions,1);
    canvas.send('up',7,target,'mouse');game.pause();game.resume();
    assert.equal(parts.length,1);assert.equal(completions,1);
  }finally{game.destroy();}
});

test('old and new partial exposure survive reentry; fully expressed and pending cores are collected just once',async t=>{
  const canvas=setup(t), advance=animationClock(t),kind='pimple',stage=ACTIVITY_STAGES.pimple[0];
  const fragment={id:'pimple-0',kind,index:0,level:1,material:'core'};
  for(const level of [stage,null]){
    for(const [old,progress,pending] of [[true,.38,false],[true,.40,false],[true,.71,false],[true,1,true],
      [false,.72,false],[false,1,false]]){
      const parts=[],pulses=[];let latest,completions=0;
      const saved={kind,done:false,progress:[progress],collected:[false],
        ...(old?{}:{whiteheadVersion:2}),
        ...(level?{level:1,selectedIndex:0}:{}),...(pending?{pendingChip:{fragment}}:{})};
      const opts={kind,stage:level,canvas,vibrate:ms=>pulses.push(ms),onComplete:()=>completions++,
        onSave:(state,fragments)=>{latest=state;parts.push(...fragments);}};
      let game=await startActivity({...opts,saved});
      try{
        if(!pending)assert.equal(parts.length,0);
        const expected=old?Math.min(1,progress/.64):progress;
        if(expected<1){
          advance(28);
          assert.equal(parts.length,0);assert.equal(completions,0);
          if(old)assert.equal(latest.progress[0],expected);
          game.destroy();game=await startActivity({...opts,saved:latest||saved});
          const fingers=[{x:100,y:570},{x:270,y:570}];
          const span=getIdleTool(kind,canvas.clientWidth,canvas.clientHeight,{x:0,y:0}).gap;
          canvas.pair('down',fingers);
          canvas.pair('move',[offset(fingers[0],span/2-1,-8),offset(fingers[1],-span/2+1,8)]);
        }
        if(!pending){
          advance(34);
          assert.equal(parts.length,0,'a partly faded core is still on the skin');
          game.destroy();game=await startActivity({...opts,saved:latest||saved});
          advance(12);
          assert.equal(parts.length,0,'reopening in mid-fade cannot skip the rest');
          advance(40); // Less than a fresh second since reopening.
        }
        assert.deepEqual(parts.map(p=>[p.kind,p.index]),[[kind,0]]);
        assert.equal(completions,1);assert.equal(latest.done,true);
        assert.equal(latest.pendingChip,undefined);assert.equal(latest.whiteheadVersion,2);
      }finally{game.destroy();}
      const reopened=await startActivity({...opts,saved:latest});
      advance(28);reopened.destroy();assert.equal(parts.length,1);
      assert.equal(pulses.filter(ms=>ms===45).length,progress<(old?.64:1)?1:0,
        'only a newly expressed core vibrates, never a resumed fade or completed core');
    }
  }
});

test('a stubborn whitehead requires distinct strokes; an overfull dome expresses from light pressure',async t=>{
  const canvas=setup(t),advance=animationClock(t),kind='pimple';
  for(const stageId of [3,6,9]){
    const stage=ACTIVITY_STAGES.pimple[stageId-1];
    const art=await createActivityArt(kind,canvas,stage);
    const fingers=[{x:90,y:565},{x:270,y:565}];
    for(const [i,mark] of stage.targets.entries()){
      if(!['stubborn','overfull'].includes(mark.pimpleType))continue;
      let latest;const parts=[];
      const game=await startActivity({kind,stage,canvas,vibrate:noop,
        saved:{kind,level:stageId,selectedIndex:i,whiteheadVersion:2,progress:[],collected:[]},
        onSave:(s,fs)=>{latest=s;parts.push(...fs);}});
      try {
        art.setFocus(i);
        const tool=getIdleTool(kind,canvas.clientWidth,canvas.clientHeight,point(canvas,art.getGripPoint(i)));
        const reach=art.targets[i].contactRadius+3*tool.scale, seam=2.7*tool.scale;
        const atPressure=amount=>{
          const travel=tool.gap/2-(reach-(reach-seam)*amount);
          return [offset(fingers[0],travel,12*tool.scale),offset(fingers[1],-travel,-12*tool.scale)];
        };
        canvas.pair('down',fingers);
        if(mark.pimpleType==='overfull'){
          canvas.pair('move',atPressure(.30));advance(8);
          assert.equal(parts.length,0,'burst must still show the full core');
        }else{
          for(let n=1;n<=mark.pressCount;n++){
            canvas.pair('move',atPressure(.98));game.save();
            if(n===mark.pressCount)break;
            const stop=n/mark.pressCount;
            assert.equal(latest.progress[i],stop);
            canvas.pair('move',atPressure(.82));canvas.pair('move',atPressure(.98));
            advance(45);game.save();
            assert.equal(latest.progress[i],stop,'holding or jitter cannot count as a stroke');
            assert.equal(parts.length,0);
            canvas.pair('move',fingers);
          }
        }
        advance(80);
        assert.deepEqual(parts.map(p=>p.index),[i]);
        assert.equal(latest.collected[i],true);
      } finally {game.destroy();}
    }
  }
});

test('each photographed finger translates parallel to its own pointer from first touch through a rebind',async t=>{
  const canvas=setup(t), stage=ACTIVITY_STAGES.pimple[0];
  const art=await createActivityArt('pimple',canvas,stage),spot=point(canvas,art.overviewTargets[0]);
  const tips=new Map(),getContext=canvas.getContext.bind(canvas);
  canvas.getContext=()=>{
    const ctx=getContext(),stack=[];
    let pose={x:0,y:0,angle:0};
    ctx.setTransform=()=>{pose={x:0,y:0,angle:0};};
    ctx.save=()=>stack.push({...pose});
    ctx.restore=()=>{pose=stack.pop();};
    ctx.translate=(x,y)=>{pose.x+=x;pose.y+=y;};
    ctx.rotate=angle=>{pose.angle+=angle;};
    ctx.drawImage=(image)=>{
      const match=image?.path?.match(/pimple-(thumb|index)\.webp$/);
      if(match)tips.set(match[1],{...pose});
    };
    return ctx;
  };
  let draw;
  globalThis.requestAnimationFrame=fn=>{draw=fn;return 1;};
  const render=()=>{const fn=draw;draw=null;fn?.(performance.now());};
  const game=await startActivity({kind:'pimple',stage,canvas,vibrate:noop});
  try{
    canvas.send('down',9,spot);canvas.send('up',9,spot);render();
    const left=tips.get('thumb'),right=tips.get('index');
    const first={x:325,y:508}, second={x:341,y:416};
    canvas.send('down',2,first);
    canvas.send('move',2,offset(first,-9,-18));render();
    assert.deepEqual(tips.get('thumb'),left);
    assert.deepEqual(tips.get('index'),{...offset(right,-9,-18),angle:0});
    // Both real touches are on the right; the first keeps the right photo.
    canvas.send('down',7,second);render();
    assert.deepEqual(tips.get('thumb'),left);
    canvas.send('move',7,offset(second,11,33));render();
    assert.deepEqual(tips.get('thumb'),{...offset(left,11,33),angle:0});
    assert.deepEqual(tips.get('index'),{...offset(right,-9,-18),angle:0});
    canvas.send('up',2,offset(first,-9,-18));render();
    canvas.send('move',7,offset(second,17,29));render();
    assert.deepEqual(tips.get('thumb'),{...offset(left,17,29),angle:0});
    assert.deepEqual(tips.get('index'),{...offset(right,-9,-18),angle:0});
    const replacement={x:25,y:100};
    canvas.send('down',13,replacement);render();
    canvas.send('move',13,offset(replacement,12,-21));render();
    assert.deepEqual(tips.get('thumb'),{...offset(left,17,29),angle:0});
    assert.deepEqual(tips.get('index'),{...offset(right,3,-39),angle:0});
  }finally{game.destroy();}
});

test('the ear starts outside, exposes only the current depth and resumes numbered and original sessions',async t=>{
  const canvas=setup(t),kind='ear',one=ACTIVITY_STAGES.ear[0];
  for(const stage of [one,undefined]){
    const art=await createActivityArt(kind,canvas,stage);
    assert.equal(art.depth,0);
    const stops=art.depthStops;
    assert.equal(stops.length,stage?5:3);
    const options={kind,stage,canvas,vibrate:noop};
    let depth,snapshot;
    const callbacks={onDepthChange:d=>depth=d,onSave:s=>snapshot=s};
    const first=await startActivity({...options,...callbacks});
    try{
      assert.equal(depth,0);
      for(let i=0;i<stops.length;i++){
        art.setDepth(0);
        const hidden=point(canvas,art.getGripPoint(i));
        assert.equal(art.depthVisibility(i),0);
        assert.equal(art.hitDistance(i,hidden),Infinity);
        art.setDepth(stops[i]);
        const visible=point(canvas,art.getGripPoint(i));
        assert.ok(art.depthVisibility(i)>.98);
        assert.ok(art.hitDistance(i,visible)<=1);
      }
      first.setDepth(.63);
      assert.equal(depth,.63);assert.equal(snapshot.depth,.63);
    }finally{first.destroy();}
    const resumed=await startActivity({...options,...callbacks,saved:snapshot});
    try{assert.equal(depth,.63);}finally{resumed.destroy();}
    // Saves written before the slider open at the partly peeled specimen.
    const old={...snapshot,progress:stops.map((_,i)=>i===1?.32:0)};
    delete old.depth;
    const migrated=await startActivity({...options,...callbacks,saved:old});
    try{assert.equal(depth,stops[1]);}finally{migrated.destroy();}
  }
  for(const stage of ACTIVITY_STAGES.ear){
    const art=await createActivityArt('ear',canvas,stage);
    assert.ok(stage.targets.every((m,i)=>m.plane!=='outer' && art.depthVisibility(i)===0));
    const plugs=stage.targets.filter(m=>m.plug);
    assert.equal(plugs.length,stage.id>=7?1:0);
    if(plugs.length){
      assert.equal(plugs[0].plane,'canal');assert.equal(plugs[0].depth,.96);
      assert.equal(plugs[0].tenacious,stage.wax==='wet');
      art.setDepth(1);
      assert.equal(art.depthVisibility(stage.targets.indexOf(plugs[0])),1);
    }
  }
});

test('a transverse tug chips dry wax, while a wet deposit releases whole when pulled away from the wall',async t=>{
  const canvas=setup(t);
  for (const stage of ACTIVITY_STAGES.ear.slice(0,2)) {
    const kind='ear',art=await createActivityArt(kind,canvas,stage);
    art.setDepth(stage.targets[0].depth);
    const at=point(canvas,art.getGripPoint(0,0)), meta=art.targets[0];
    const tool=getIdleTool(kind,canvas.clientWidth,canvas.clientHeight,at);
    let latest;
    const parts=[];
    const game=await startActivity({kind,stage,canvas,vibrate:noop,onSave:(s,fs)=>{latest=s;parts.push(...fs);}});
    try {
      game.setDepth(stage.targets[0].depth);
      canvas.pair('down',tool.handles);
      let closed;
      for(let i=1;i<=20;i++){
        const ratio=1-.57*i/20;
        closed=tool.handles.map(p=>({x:tool.center.x+(p.x-tool.center.x)*ratio,y:tool.center.y+(p.y-tool.center.y)*ratio}));
        canvas.pair('move',closed);
      }
      canvas.send('up',2,closed[1]);
      const side=offset(closed[0],-meta.dirY*75,meta.dirX*75);
      canvas.send('move',1,side);
      if (stage.wax==='dry') {
        assert.equal(latest?.pendingChip?.fragment.variant,'chip');
        canvas.send('up',1,side);
        assert.equal(latest.chipped[0],true);assert.equal(latest.done,false);
      } else {
        assert.equal(latest?.pendingChip,undefined);
        const away=offset(closed[0],meta.dirX*155,meta.dirY*155);
        canvas.send('move',1,away);
        assert.equal(latest?.pendingChip?.fragment.material,'wet');
        assert.equal(latest.pendingChip.fragment.variant,undefined);
        canvas.send('up',1,away);
        assert.equal(latest.collected[0],true);assert.equal(latest.done,stage.targets.length===1);assert.equal(parts.length,1);
      }
    } finally {game.destroy();}
  }
});

test('a nail grip starts at the exposed end and slides outward continuously as the deposit leaves the rim',async t=>{
  const canvas=setup(t);
  for(const stage of [...ACTIVITY_STAGES.nail,undefined]){
    const art=await createActivityArt('nail',canvas,stage);
    for(const [i,root] of art.targets.entries()){
      assert.equal(art.specimenProfile(i).debris,stage?.targets[i].debris,'the drawn material carries into the drawer');
      const start=point(canvas,art.getGripPoint(i,0));
      const rim=point(canvas,root);
      assert.ok(root.dirY<0 && start.y<rim.y,'the exposed tip points away from the viewer over the toe');
      assert.equal(art.hitDistance(i,{x:rim.x,y:rim.y+12}),Infinity,'translucent material under the plate cannot be grabbed there');
      assert.ok(Math.hypot(start.x-rim.x,start.y-rim.y)<9,'only a short tip should initially clear the rim');
      const span=art.pullDistance(i);assert.ok(span>12);
      for(const p of [.15,.5,.8,1]){
        const end=point(canvas,art.getGripPoint(i,p));
        const projected=(end.x-start.x)*root.dirX+(end.y-start.y)*root.dirY;
        assert.ok(Math.abs(projected-p*span)<.001);
      }
    }
  }
});

test('releasing the last hair immediately saves once and draws the emerging sleeve before the result',async t=>{
  const canvas=setup(t),ctx=canvas.getContext('2d');
  canvas.getContext=()=>ctx;
  let time=2000,next=0,completions=0,gameState;
  const callbacks=new Map(),parts=[],exposures=[];
  t.mock.method(performance,'now',()=>time);
  t.mock.method(globalThis,'requestAnimationFrame',fn=>{callbacks.set(++next,fn);return next;});
  t.mock.method(globalThis,'cancelAnimationFrame',id=>callbacks.delete(id));
  ctx.drawImage=(_image,sx,sy,_width,height)=>{
    if(sx===7*208 && sy===0)exposures.push(height/400);
  };
  function paint(ms){
    time=2000+ms;
    const waiting=[...callbacks.values()];callbacks.clear();
    assert.ok(waiting.length>0,'paint scheduled without a further touch');
    for(const fn of waiting)fn(time);
  }
  const stage=ACTIVITY_STAGES.hair[0],kind='hair';
  const art=await createActivityArt(kind,canvas,stage);
  const grip=point(canvas,art.getGripPoint(0)), t0=art.targets[0];
  const tool=getIdleTool(kind,canvas.clientWidth,canvas.clientHeight,grip);
  const opts={kind,stage,canvas,vibrate:noop,onSave:(s,items)=>{gameState=s;parts.push(...items);},
    onComplete:()=>{completions++;}};
  const game=await startActivity(opts);
  const closed=tool.handles.map(p=>offset(tool.center,(p.x-tool.center.x)*.44,(p.y-tool.center.y)*.44));
  canvas.pair('down',tool.handles);canvas.pair('move',closed);
  canvas.send('up',2,closed[1]);
  const end=offset(closed[0],t0.dirX*100,t0.dirY*100);
  canvas.send('move',1,end);
  assert.ok(gameState.pendingChip);
  canvas.send('up',1,end);
  assert.equal(parts.length,1);assert.equal(gameState.done,true);
  assert.equal(completions,0);
  paint(35);paint(95);paint(210);
  assert.equal(exposures.length,3);
  assert.ok(exposures[0]>0 && exposures[0]<exposures[1] && exposures[1]<1);
  assert.equal(exposures[2],1);
  assert.equal(completions,0);
  paint(370);
  assert.equal(completions,1);
  assert.equal(callbacks.size,0);
  game.pause();game.resume();game.destroy();
  assert.equal(parts.length,1);
  const restored=await startActivity({...opts,saved:gameState});
  assert.equal(completions,2);assert.equal(parts.length,1);
  restored.destroy();
});

test('the scab spring keeps wax across a merged and rebound touch, then drops it on deliberate opening',async t=>{
  const canvas=setup(t);
  const art=await createActivityArt('ear',canvas);
  art.setDepth(art.depthStops[0]);
  const tip=point(canvas,art.getGripPoint(0)),mark=art.targets[0];
  const jaw=getIdleTool('ear',canvas.clientWidth,canvas.clientHeight,tip);
  const parts=[];let latest;
  const game=await startActivity({kind:'ear',canvas,vibrate:noop,
    onSave:(s,collected)=>{latest=s;parts.push(...collected);}});
  game.setDepth(art.depth);
  const away=(p,amount)=>offset(p,mark.dirX*amount,mark.dirY*amount);
  try{
    const closed=jaw.handles.map(p=>offset(jaw.center,(p.x-jaw.center.x)*.43,(p.y-jaw.center.y)*.43));
    canvas.pair('down',jaw.handles);
    canvas.pair('move',closed);
    canvas.send('up',2,closed[1]);
    const remaining=away(closed[0],15);
    canvas.send('move',1,remaining);game.save();
    const first=latest.progress[0];
    assert.ok(first>0 && first<1);
    const replacement=offset(remaining,110,15);
    canvas.send('down',7,replacement);game.save();
    assert.ok(Math.abs(latest.progress[0]-first)<1e-8,'replacement must not pull the material');
    const end=away(remaining,180),newEnd=away(replacement,180);
    canvas.send('move',1,end);canvas.send('move',7,newEnd);
    assert.ok(latest.pendingChip);
    assert.equal(parts.length,0);
    canvas.send('move',7,offset(newEnd,170,0));canvas.send('move',1,end);
    assert.deepEqual(parts.map(p=>p.index),[0],'the still-touching pair opens to drop the specimen');
    canvas.send('up',7,offset(newEnd,170,0));canvas.send('up',1,end);
    assert.equal(parts.length,1);
  }finally{game.destroy();}
});

test('closing just one finger keeps the visible hand on an ear flake or a hair',async t=>{
  const canvas=setup(t),tick=animationClock(t);
  for(const kind of ['hair','ear']){
    const stage=ACTIVITY_STAGES[kind][0],art=await createActivityArt(kind,canvas,stage);
    if(kind==='ear')art.setDepth(art.depthStops[0]);
    const at=point(canvas,art.getGripPoint(0));
    const {center}=getIdleTool(kind,canvas.clientWidth,canvas.clientHeight,at);
    const side=center.x<canvas.clientWidth/2?1:-1;
    const fixed=offset(center,-side*32,0),moving=offset(center,side*115,0);
    const closed=offset(center,side*32,0);
    const statuses=[];
    const game=await startActivity({kind,stage,canvas,vibrate:noop,onStatus:s=>statuses.push(s)});
    try{
      if(kind==='ear')game.setDepth(art.depth);
      canvas.send('down',2,fixed);canvas.send('down',3,moving);tick(1);
      assert.ok(!statuses.some(s=>s.includes('つまみました')));
      canvas.send('move',3,closed);tick(1);
      assert.ok(statuses.some(s=>s.includes('つまみました')),kind+' must keep the grip on the specimen');
    }finally{game.destroy();}
  }
});

test('stage two visible wax at an intermediate depth can be pinched with one moving finger and removed',async t=>{
  const canvas=setup(t),tick=animationClock(t),kind='ear',stage=ACTIVITY_STAGES.ear[1];
  const art=await createActivityArt(kind,canvas,stage);
  art.setDepth(.74);
  const index=art.targets.findIndex((_,i)=>art.depthVisibility(i)>=.05 && art.depthVisibility(i)<.5);
  assert.ok(index>=0,'fixture reproduces visible wax rejected by the old opacity gate');
  const tip=point(canvas,art.getGripPoint(index));
  const model=getIdleTool(kind,390,700,tip);
  assert.ok(art.hitDistance(index,model)<=1);
  const saved={kind,level:stage.id,depth:.74,collected:art.targets.map((_,i)=>i!==index)};
  const statuses=[],parts=[];let snapshot;
  const game=await startActivity({kind,stage,canvas,saved,vibrate:noop,
    onStatus:s=>statuses.push(s),onSave:(s,items)=>{snapshot=s;parts.push(...items);}});
  try{
    const fixed={x:200,y:420},moving={x:354,y:420},closed={x:264,y:420};
    canvas.send('down',1,fixed);canvas.send('down',2,moving);tick(1);
    canvas.send('move',2,closed);tick(1);
    assert.ok(statuses.some(s=>s.includes('つまみました')));
    canvas.send('up',2,closed);
    const target=art.targets[index],end=offset(fixed,target.dirX*2000,target.dirY*2000);
    canvas.send('move',1,end);tick(1);canvas.send('up',1,end);
    assert.equal(parts.length,1);
    assert.equal(parts[0].index,index);
    assert.equal(snapshot.collected[index],true);
  }finally{game.destroy();}
});
