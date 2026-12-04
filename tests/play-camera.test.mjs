import {openStore} from '../storage.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mountPlay} from '../play.js';
import {PeelSheet} from '../physics.js';

class Events {
  listeners=new Map();
  addEventListener(name,fn){if(!this.listeners.has(name))this.listeners.set(name,new Set());this.listeners.get(name).add(fn);}
  removeEventListener(name,fn){this.listeners.get(name)?.delete(fn);}
  emit(type,values={}){for(const fn of this.listeners.get(type)||[])fn({type,preventDefault(){},...values});}
}

const noop=()=>{};
const pixels=(w,h)=>({data:new Uint8ClampedArray(w*h*4).fill(255),width:w,height:h});

// Record the image and tool transforms at the actual pointer-event entry point.
// The fixture texture is an opaque rectangle so every central grip is reproducible.
class Surface extends Events {
  style={};
  width=390;
  height=740;
  viewport={width:390,height:740,left:0,top:0};
  constructor(){
    super();
    let stack=[{a:1,b:0,e:0,f:0}];
    this.ctx=new Proxy({
      setTransform:(a,b,c,d,e,f)=>{stack=[{a,b,e,f}];},getTransform:()=>stack.at(-1),
      save:()=>stack.push({...stack.at(-1)}),
      restore:()=>stack.pop(),
      translate:(x,y)=>{stack.at(-1).origin={x,y};},
      drawImage:(img,...rect)=>{
        if(img.src==='photo')this.photo=rect;
        if(rect.length===8 && img.ctx){
          const transform=img.ctx.getTransform();
          this.tool={x:rect[4]+transform.e,y:rect[5]+transform.f,width:rect[6],height:rect[7]};
        }
      },
      getImageData:(x,y,w,h)=>pixels(w,h),createImageData:pixels,
      createLinearGradient:()=>({addColorStop:noop}),
    },{get:(object,k)=>k in object?object[k]:noop});
  }
  getContext(){return this.ctx;}
  getBoundingClientRect(){return this.viewport;}
  setPointerCapture(){}
}

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6, a+' differs from '+b);
function covers([x,y,w,h],view){
  assert(x<=.001&&y<=.001&&x+w>=view.width-.001&&y+h>=view.height-.001);
}

function playHarness(t){
  const surface=new Surface(),win=new Events(),doc=new Events(),frames=new Map();
  win.devicePixelRatio=1;doc.hidden=false;doc.createElement=()=>new Surface();
  let audioReads=0;const vibrations=[];
  const device={vibrate:ms=>{vibrations.push(ms);return true;}};
  win.navigator=device;
  for(const api of ['AudioContext','webkitAudioContext'])
    Object.defineProperty(win,api,{get(){audioReads++;return undefined;}});
  t.after(()=>assert.equal(audioReads,0,'opening and playing a stage must leave audio inactive'));
  let counter=0,time=100;
  class FixtureImage{
    width=56;height=40;
    set src(url){this._url=url;queueMicrotask(()=>this.onload());}
    get src(){return this._url;}
  }
  class Path {constructor(){return new Proxy({},{get:()=>noop});}}
  const globals={window:win,document:doc,navigator:device,Image:FixtureImage,Path2D:Path,
    requestAnimationFrame:cb=>{frames.set(++counter,cb);return counter;},
    cancelAnimationFrame:id=>frames.delete(id)};
  const original=new Map(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  for(const [name,value] of Object.entries(globals))Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
  function frame(n=1){while(n--){time+=16;const list=[...frames.values()];frames.clear();for(const cb of list)cb(time);}}
  const stage={id:1,width:1024,height:1536,box:{x:.45,y:.47,w:.10,h:.06},base:'photo',sprite:'texture'};
  const restore=()=>{for(const [name,descriptor] of original){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}};
  return {surface,win,doc,stage,frame,restore,vibrations};
}

const loaded=()=>new Promise(resolve=>setImmediate(resolve));
function input(surface,device='touch'){
  return (type,id,x,y)=>surface.emit('pointer'+type,{pointerId:id,pointerType:device,clientX:x,clientY:y,button:0});
}
function picture(surface,stage){
  const [x,y,w,h]=surface.photo,b=stage.box;
  return {x:x+w*b.x,y:y+h*b.y,w:w*b.w,h:h*b.h};
}
test('every playable specimen is centered for either hand, with a fixed camera',async t=>{
  const {surface,frame,restore}=playHarness(t),{STAGES}=await import('../stages.js');
  t.after(restore);
  for(const leftHanded of [false,true])for(const original of STAGES){
    const stage={...original,base:'photo',sprite:'texture'};
    const stop=mountPlay(surface,{stage,leftHanded});
    try{
      await loaded();frame();const r=picture(surface,stage);covers(surface.photo,surface.viewport);
      near(r.x+r.w/2,surface.width/2);near(r.y+r.h/2,surface.height/2);
    }finally{stop();}
  }
});
test('only repeated inward edge strokes prepare a flap; progress survives reopening and pinch uses the first contact',async t=>{
  const {surface,frame,stage,restore,vibrations}=playHarness(t);
  let saved,grabbed,completes=0;const parts=[];
  const grab=PeelSheet.prototype.grabFlap;
  t.mock.method(PeelSheet.prototype,'grabFlap',function(...args){
    const ok=grab.apply(this,args);grabbed=ok?this:null;return ok;
  });
  const open=()=>mountPlay(surface,{stage,saved,onChange:(s,f)=>{saved=s;parts.push(...f);},onComplete:()=>completes++});
  let stop=open();t.after(()=>{stop();restore();});await loaded();frame();
  const r=picture(surface,stage),x=r.x,y=r.y+r.h*.5,send=input(surface);
  const swipe=(start,dx)=>{send('down',1,start,y);send('move',1,start+dx,y);send('up',1,start+dx,y);frame();};
  const pinch=()=>{send('down',1,x,y);send('down',2,x+51,y);send('move',2,x+41,y);frame();};
  const release=()=>{send('up',1,x,y);send('up',2,x+41,y);frame();};
  pinch();release();swipe(x,-19);swipe(r.x+r.w/2,16);
  assert(!grabbed);assert.equal(saved,undefined);assert.deepEqual(vibrations,[]);
  swipe(x,18);assert.equal(saved.starters[0].count,1);assert(saved.bonds.some(b=>b===0));
  assert(saved.bonds.some(b=>b>0));assert.deepEqual(vibrations,[26]);
  pinch();release();assert(!grabbed);
  stop();stop=open();await loaded();frame();
  const need=saved.starters[0].needed;
  for(let i=1;i<need;i++)swipe(x,18);
  pinch();assert(grabbed?.held);assert.equal(completes,0);
  let at=x;
  for(let n=0;n<750&&!completes && grabbed.held;n++){
    at+=r.w*.008;
    send('move',1,at,y);send('move',2,at+41,y);frame();
  }
  assert.equal(completes,1);assert(saved.pendingChip);assert.deepEqual(parts,[]);
  assert(vibrations.includes(18));assert.equal(vibrations.at(-1),45);
  const removalPulses=vibrations.filter(ms=>ms===45).length;
  send('move',1,at+5,y);send('move',2,at+46,y);frame();assert.deepEqual(parts,[]);
  send('up',1,at+5,y);send('up',2,at+46,y);frame();
  assert.equal(parts.length,1);assert(saved.done&&!saved.pendingChip);
  assert.equal(vibrations.filter(ms=>ms===45).length,removalPulses);
});
test('skin-started swipes peel on contact, once per stroke, through reload and the last bond',async t=>{
  const {surface,frame,stage,restore,vibrations}=playHarness(t);
  let saved,clears=0;const pieces=[];
  const open=()=>mountPlay(surface,{stage,saved,onChange:(s,f)=>{saved=s;pieces.push(...f);},onComplete:()=>clears++});
  let stop=open();t.after(()=>{stop();restore();});await loaded();frame();
  const r=picture(surface,stage),x=r.x,y=r.y+r.h/2,send=input(surface);
  const left=x-42,right=x+r.w+30;
  send('down',1,left,y);send('move',1,x-1,y);
  assert.equal(saved,undefined);assert.deepEqual(vibrations,[]);
  send('move',1,x,y);assert.deepEqual(vibrations,[26]);
  const first=saved.bonds;
  send('move',1,right,y);send('move',1,left,y);send('up',1,right,y);
  assert.deepEqual(saved.bonds,first);assert.deepEqual(vibrations,[26]);
  let n=1;
  while(!clears && n<32){
    const bonded=saved.bonds.filter(b=>b>0).length;
    send('down',1,left,y);send('up',1,right,y);frame();n++;
    assert(saved.bonds.filter(b=>b>0).length<bonded,'each new swipe advances the peel');
    assert.equal(vibrations.length,n);
    if(clears)assert.equal(bonded,1,'the last attachment takes a separate stroke');
    if(n===5){stop();stop=open();await loaded();frame();}
  }
  assert.equal(clears,1);assert(saved.done);assert.equal(pieces.length,1);
  assert(vibrations.slice(0,-1).every(ms=>ms===26));
  assert.equal(vibrations.at(-1),45);
  assert.equal(pieces[0].triangles.length,saved.bonds.length);
  stop();stop=open();await loaded();frame();
  send('down',1,left,y);send('up',1,right,y);
  assert.equal(pieces.length,1);assert.equal(clears,1);
  assert.equal(vibrations.filter(ms=>ms===45).length,1,'restoring a cleared stage must not vibrate again');
});

test('a device refusing vibration still commits the swipe',async t=>{
  const {surface,frame,stage,restore}=playHarness(t);
  let saved;
  const stop=mountPlay(surface,{stage,onChange:s=>{saved=s;}});
  t.after(()=>{stop();restore();});await loaded();frame();
  navigator.vibrate=()=>{throw new Error('Device vibration unavailable');};
  const r=picture(surface,stage),send=input(surface),y=r.y+r.h/2;
  send('down',1,r.x-24,y);send('move',1,r.x+16,y);
  assert.equal(saved.starters[0].count,1);
});

test('a folded edge can be pinched between two fingers placed on opposite sides',async t=>{
  const {surface,frame,stage,restore,vibrations}=playHarness(t);
  let saved;
  const stop=mountPlay(surface,{stage,onChange:s=>{saved=s;}});t.after(()=>{stop();restore();});
  await loaded();frame();
  const r=picture(surface,stage),x=r.x,y=r.y+r.h/2,send=input(surface);
  do{
    send('down',1,x-24,y);send('move',1,x+20,y);send('up',1,x+20,y);
  }while(saved.starters[0].count<saved.starters[0].needed);
  const pulses=vibrations.length;
  send('down',1,x-16,y);send('down',2,x+16,y);
  assert.equal(vibrations.length,pulses+1);
  send('move',1,x-12,y);send('move',2,x+20,y);frame();
  assert.equal(vibrations.at(-1),18);
});

test('a direct pinch keeps its original contact through rotation, uneven pointer updates and a fast pull',async t=>{
  const {surface,frame,stage,restore}=playHarness(t);
  const mesh=new PeelSheet({width:24,height:18,mask:new Uint8Array(432).fill(1),thicknessAt:()=>.32});
  const saved=mesh.serialize(),face=mesh.triangles[0];
  saved.bonds[0]=0;
  let now=1000,sheet,snapshot;
  t.mock.method(performance,'now',()=>now);
  const grab=PeelSheet.prototype.grabFlap;
  t.mock.method(PeelSheet.prototype,'grabFlap',function(...args){
    const ok=grab.apply(this,args);if(ok)sheet=this;return ok;
  });
  const collected=[];
  const stop=mountPlay(surface,{stage,saved,onChange:(s,parts)=>{snapshot=s;collected.push(...parts);}});
  t.after(()=>{stop();restore();});await loaded();frame();
  const r=picture(surface,stage),x=r.x+face.u*r.w,y=r.y+face.v*r.h,send=input(surface);
  send('down',1,x,y);send('down',2,x+28,y);
  const grasp=sheet.held,start=sheet.contact;
  assert(grasp);
  send('move',2,x,y+73);frame();
  assert.equal(sheet.held,grasp);
  near(sheet.contact.u,start.u);near(sheet.contact.v,start.v);
  // Only the second finger has reported this diagonal motion so far.
  send('move',2,x+110,y+24);frame();
  now+=500;frame();
  assert.equal(sheet.held,grasp);
  send('move',2,x+30,y);frame();
  assert.equal(sheet.held,grasp);near(sheet.contact.u,start.u);
  send('up',1,x,y);
  send('move',2,x+34,y+1);frame();
  now+=5000;send('down',3,x+5,y+3);frame();
  assert.equal(sheet.held,grasp);near(sheet.contact.u,start.u+4/r.w);
  near(sheet.contact.v,start.v+1/r.h);
  // Both pointers move more than the width of this specimen in a single frame.
  const jump=r.w*1.05;
  send('move',3,x+5+jump,y+3);send('move',2,x+jump+30,y);frame();
  assert.equal(sheet.held,grasp);near(sheet.contact.u,start.u+4/r.w+1.05);
  near(sheet.contact.v,start.v+1/r.h);
  let at=x+jump;
  send('up',2,at+30,y);
  for(let i=0;i<300&&!snapshot?.pendingChip;i++){
    at+=r.w*.02;
    send('move',3,at+5,y+3);frame();
  }
  assert(snapshot?.pendingChip);assert.equal(collected.length,0);
  send('down',2,at+30,y);
  send('move',2,at+160,y);frame();now+=500;frame();
  assert.equal(collected.length,0);
  send('up',2,at+160,y);now+=5000;send('move',3,at+12,y+8);frame();
  assert(snapshot.pendingChip);assert.equal(collected.length,0);
  send('down',4,at+180,y);frame();
  assert(snapshot.pendingChip);assert.equal(collected.length,0);
  send('up',3,at+12,y+8);assert.equal(collected.length,0);send('up',4,at+180,y);
  assert.equal(collected.length,1);assert(!snapshot.pendingChip);
});

test('a merged pinch keeps tracking its remaining contact until that finger lifts',async t=>{
  const {surface,frame,stage,restore}=playHarness(t);
  const mesh=new PeelSheet({width:10,height:8,mask:new Uint8Array(80).fill(1)});
  const saved=mesh.serialize(),face=mesh.triangles[0];saved.bonds[0]=0;
  let sheet;
  const grab=PeelSheet.prototype.grabFlap;
  t.mock.method(PeelSheet.prototype,'grabFlap',function(...args){
    const ok=grab.apply(this,args);if(ok)sheet=this;return ok;
  });
  const stop=mountPlay(surface,{stage,saved});
  t.after(()=>{stop();restore();});await loaded();frame();
  t.mock.timers.enable({apis:['setTimeout']});
  const r=picture(surface,stage),x=r.x+face.u*r.w,y=r.y+face.v*r.h,send=input(surface);
  send('down',1,x,y);send('down',2,x+28,y);send('cancel',2,x+28,y);
  const start=sheet.contact;
  t.mock.timers.tick(5000);assert(sheet.held);
  send('move',1,x+4,y);frame();near(sheet.contact.u,start.u+4/r.w);
  send('up',1,x+4,y);assert.equal(sheet.held,null);
});

test('mouse can start and drag a flap, and hiding a stage interrupts vibratory feedback',async t=>{
  const {surface,doc,frame,stage,restore,vibrations}=playHarness(t);
  let saved;
  const stop=mountPlay(surface,{stage,onChange:s=>{saved=s;}});
  t.after(()=>{stop();restore();});await loaded();frame();
  const r=picture(surface,stage),x=r.x,y=r.y+r.h/2,send=input(surface,'mouse');
  for(let i=0;i<4;i++){
    send('down',1,x,y);send('move',1,x+19,y);send('up',1,x+19,y);frame();
    if(saved.starters[0].count===saved.starters[0].needed)break;
  }
  send('down',1,x,y);send('move',1,x+3,y);frame();
  assert(vibrations.includes(18));doc.hidden=true;doc.emit('visibilitychange');assert.equal(vibrations.at(-1),0);
});
test('the new first-use guide demonstrates lift, pinch and pull without vibrating or writing progress',async t=>{
  const {surface,stage,frame,restore,vibrations}=playHarness(t);
  const steps=[];let finished=0;
  const stop=mountPlay(surface,{stage,demo:true,onGuideStep:s=>steps.push(s),onDemoEnd:()=>finished++,
    onChange:()=>assert.fail('a guide must not save progress')});
  t.after(()=>{stop();restore();});await loaded();frame(560);
  assert.deepEqual(steps,[0,1,2]);assert.equal(finished,1);assert.deepEqual(vibrations,[]);
});

test('ongoing drag renews the vibration during a hard catch and idle frames let it expire',async t=>{
  const {surface,frame,stage,restore,vibrations}=playHarness(t);
  const mesh=new PeelSheet({width:10,height:8,mask:new Uint8Array(80).fill(1)});
  const saved=mesh.serialize();delete saved.starters; // an older, partly peeled run
  saved.bonds[0]=0;
  const face=mesh.triangles[0];
  t.mock.method(PeelSheet.prototype,'move',function(){return {fragments:[],resistance:1};});
  let now=1000;t.mock.method(performance,'now',()=>now);
  const stop=mountPlay(surface,{stage,saved});t.after(()=>{stop();restore();});
  await loaded();frame();
  const r=picture(surface,stage),x=r.x+face.u*r.w,y=r.y+face.v*r.h,send=input(surface);
  send('down',1,x,y);send('down',2,x+28,y);
  const random=[0,.25,.5,.75,.99];let randomAt=0;
  t.mock.method(Math,'random',()=>random[randomAt++%random.length]);
  const starts=[];
  for(let i=1;i<=90;i++){
    const before=vibrations.length;now+=10;
    send('move',1,x+i*.2,y);send('move',2,x+28+i*.2,y);frame();
    if(vibrations.length>before)starts.push(now);
  }
  assert.deepEqual(vibrations,[16,...starts.map(()=>18)]);
  const gaps=starts.slice(1).map((time,i)=>time-starts[i]-18);
  assert(gaps.filter(gap=>gap>=55).length>=2);
  assert(gaps.some(gap=>gap<35));
  assert(new Set(gaps).size>=3);
  const count=vibrations.length;
  now+=300;frame(20);assert.equal(vibrations.length,count);
  send('cancel',1,0,0);assert.equal(vibrations.at(-1),0);
});

test('preparing a flap preserves adhesion on both islands and survives restoring the stage',()=>{
  const w=14,h=8,mask=Uint8Array.from({length:w*h},(_,i)=>i%w===6||i%w===7?0:1);
  const sheet=new PeelSheet({width:w,height:h,mask});
  const e=sheet.edgeAt(0,.5,160,92),untouched=sheet.triangles.filter(t=>t.u>.5).map(t=>t.bond);
  let lift;
  do{lift=sheet.liftEdge(e,160,92);}while(lift.count<lift.needed);
  assert(sheet.nodes.some(n=>n.z>0));
  assert.deepEqual(sheet.triangles.filter(t=>t.u>.5).map(t=>t.bond),untouched);
  assert(!sheet.grabFlap(.9,.5,.01));assert(!sheet.done);
  const restored=PeelSheet.restore(sheet.serialize());
  const before=restored.nodes.map(n=>n.z);for(let i=0;i<60;i++)restored.tick(1/60);
  assert(Math.max(...restored.nodes.map(n=>n.z))>Math.max(...before)*.25);
  assert(restored.triangles.some(t=>t.u<.5&&t.bond>0));
});

test('the last bond announces completion once and release, reset or reload collect the held piece once',async t=>{
  const {surface,win,doc,stage,frame,restore}=playHarness(t);
  const local=new Map();
  const storageDescriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:key=>local.get(key)??null,setItem:(key,value)=>local.set(key,value),removeItem:key=>local.delete(key)
  }});
  t.after(()=>{
    if(storageDescriptor)Object.defineProperty(globalThis,'localStorage',storageDescriptor);
    else delete globalThis.localStorage;
    restore();
  });
  // Start from an ordinary resumable sheet. Use a small mesh so all branches
  // exercise a real final adhesion break without a long stage-sized replay.
  const start=new PeelSheet({width:8,height:6,mask:new Uint8Array(48).fill(1)}).serialize();
  start.bonds[0]=0;
  const ready=()=>new Promise(resolve=>setImmediate(resolve));
  for(const exit of ['open','leave','reset','hide','reload']){
    local.clear();
    const store=await openStore();
    const run=store.startStage(stage.id,start);
    let clears=0,grippedAtClear;
    const unmount=mountPlay(surface,{stage,saved:start,
      onChange:(s,pieces)=>store.savePlay(stage.id,s,pieces,run),
      onComplete(){
        clears++;
        grippedAtClear=store.state.plays[stage.id].pendingChip;
        assert(store.state.plays[stage.id].done);
        assert(store.state.plays[stage.id].bonds.every(b=>b<0));
        assert.equal(store.state.pieces.length,0);
      }});
    let x,y;
    const mouse=(type,extra={})=>surface.emit(type,{pointerId:1,pointerType:'mouse',button:0,clientX:x,clientY:y,...extra});
    try{
      await ready();frame();
      const [px,py,w,h]=surface.photo;
      x=px+(stage.box.x+.08*stage.box.w)*w;y=py+(stage.box.y+.03*stage.box.h)*h;
      mouse('pointerdown');
      for(let i=0;i<200&&!clears;i++){
        x+=stage.box.w*w*.024;mouse('pointermove');
      }
      assert.equal(clears,1,'clear occurs in the move that detaches the last bond, before a frame or release');
      assert(grippedAtClear?.fragment.triangles.length);
      frame();x-=12;y+=20;mouse('pointermove');frame();
      assert.equal(store.state.pieces.length,0,'the detached piece remains held');
      if(exit==='reload'){
        await store.flush();
        const fresh=await openStore();
        assert.equal(fresh.state.pieces.length,1);
        assert.equal(fresh.state.plays[stage.id].done,true);
        assert.equal(fresh.state.plays[stage.id].pendingChip,undefined);
        const restoreStage=mountPlay(new Surface(),{stage,saved:fresh.state.plays[stage.id],onComplete:()=>clears++});
        await ready();frame(50);restoreStage();assert.equal(clears,1);
      }else if(exit==='hide'){
        doc.hidden=true;doc.emit('visibilitychange');win.emit('pagehide');
        doc.hidden=false;doc.emit('visibilitychange');
      }else if(exit==='open'){
        mouse('pointerup');frame();
        assert.equal(store.state.pieces.length,1);
        assert.equal(store.state.plays[stage.id].pendingChip,undefined);
      }else{
        unmount(); // Next, back, and reset all teardown this screen first.
        if(exit==='reset')store.startStage(stage.id);
      }
      unmount();
      await store.flush();
      const reopened=await openStore();assert.equal(reopened.state.pieces.length,1,exit);
      if(exit!=='reset')assert.equal(reopened.state.plays[stage.id].done,true,exit);
      assert.equal(clears,1,exit);
    }finally{unmount();}
  }
});
