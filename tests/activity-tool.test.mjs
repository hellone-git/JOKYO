import assert from 'node:assert/strict';
import test from 'node:test';
import {getIdleTool, matchHandles, positionPads, positionTool, shiftTool, aimAtContact, drawActivityTool} from '../activity-tool.js';
import {CLOSED_SPACING, MAX_SPACING, createToolGesture, createTweezersControl, drawTweezers, jawGapForSpacing}
  from '../tweezers.js';

function close(actual, expected) {
  assert.ok(Math.abs(actual-expected)<1e-7,actual+' differs from '+expected);
}

function registeredGrip(tool,a,b) {
  const x=(a.x+b.x)/2,y=(a.y+b.y)/2;
  close(tool.x-Math.sin(tool.rotation)*tool.reach,x);
  close(tool.y+Math.cos(tool.rotation)*tool.reach,y);
}

test('the shared scab tweezers reach and register at phone edges on all metal-tool stages',()=>{
  for(const kind of ['ear','nail','hair'])for(const left of [false,true]){
    for(const [width,height] of [[390,700],[320,760],[518,290]]){
      const bounds={width,height},native=createToolGesture(left);
      for(const [fx,fy] of [[.17,.24],[.84,.70],[.48,.58],[.23,.91]]){
        const target={x:width*fx,y:height*fy},model=getIdleTool(kind,width,height,target,left);
        const expected=native.pose(...model.handles,bounds);
        close(expected.x,target.x);close(expected.y,target.y);
        registeredGrip(model,...model.handles);
        assert.deepEqual(matchHandles([model.handles[1],model.handles[0]],model.handles),[1,0]);
        close(model.spacing,expected.spacing);close(model.rotation,expected.rotation);
        close(model.reach,54.6);
        for(const span of [68,CLOSED_SPACING,110,154])for(const twist of [0,1.5,3.3]){
          const dx=Math.cos(twist)*span/2,dy=Math.sin(twist)*span/2;
          const handles=[{x:width*.5-dx,y:height*.54-dy},{x:width*.5+dx,y:height*.54+dy}];
          const actual=positionTool(kind,handles,model),canonical=native.pose(...handles,bounds);
          registeredGrip(actual,...handles);
          const held=aimAtContact(actual,{x:target.x+27,y:target.y-16});
          registeredGrip(held,...handles);close(held.x,target.x+27);close(held.y,target.y-16);
          close(actual.x,canonical.x);close(actual.y,canonical.y);close(actual.reach,canonical.reach);
          close(actual.rotation,canonical.rotation);close(actual.gap,jawGapForSpacing(canonical.spacing));
        }
      }
    }
  }
});

test('asymmetric pinches and returning contacts center on the measured pair without reopening the spring',()=>{
  const bounds={width:390,height:700};
  for(const left of [false,true])for(const order of [false,true]){
    const control=createTweezersControl(left);
    const points=(a,b)=>order?[b,a]:[a,b];
    const thumb={x:125,y:390};
    const open=points(thumb,{x:279,y:390}),closed=points(thumb,{x:185,y:390});
    const rest=control.start(...open,bounds);
    registeredGrip(rest,...open);
    const down=control.pose(...closed,bounds);
    registeredGrip(down,...closed);close(down.spacing,CLOSED_SPACING);
    const returned=points({x:90,y:490},{x:260,y:530});
    const replacement=control.start(...returned,bounds,down);
    registeredGrip(replacement,...returned);close(replacement.spacing,CLOSED_SPACING);
    for(const dx of [-8,0,51,180]){
      const moving=points({x:90,y:490},{x:260+dx,y:530});
      registeredGrip(control.pose(...moving,bounds),...moving);
    }
    const beyond=points({x:-20,y:100},{x:3,y:116});
    registeredGrip(control.pose(...beyond,bounds),...beyond);
  }
});

test('all metal-tool stages draw the same slender solid without stretching to follow the fingers',t=>{
  const noop=()=>{}, grad=()=>({addColorStop:noop});
  const context=new Proxy({createLinearGradient:grad,getTransform:()=>({a:1,b:0})},
    {get:(o,k)=>k in o?o[k]:noop});
  const canvas={width:1,height:1,getContext:()=>context};
  const globals={document:{createElement:()=>canvas},Path2D:class {constructor(){return new Proxy({},{get:()=>noop});}}};
  for(const [key,value] of Object.entries(globals)){
    const prior=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
    t.after(()=>{if(prior)Object.defineProperty(globalThis,key,prior);else delete globalThis[key];});
  }
  for(const kind of ['ear','nail','hair']){
    const model=getIdleTool(kind,390,700,{x:190,y:328});
    const calls=[];
    const out={globalAlpha:1,getTransform:()=>({a:1,b:0}),save:noop,restore:noop,drawImage:(...args)=>calls.push(args)};
    drawActivityTool(out,model);drawTweezers(out,model);
    assert.equal(calls.length,2);
    assert.equal(calls[0][0],calls[1][0]);assert.deepEqual(calls[0].slice(1),calls[1].slice(1));
    const open={...model,rotation:0,spacing:MAX_SPACING};
    drawActivityTool(out,open);
    const original=calls.at(-1).slice(1);
    // These include the shadow and cache padding, not just the steel. Even at
    // maximum opening the 35-percent tool must remain narrow and about 105px long.
    assert(calls.at(-1)[7]<28,'wide fingers must not spread the handles');
    assert(calls.at(-1)[8]>98 && calls.at(-1)[8]<126);
    drawActivityTool(out,{...open,reach:780,contacts:[{x:-400,y:900},{x:900,y:900}]});
    assert.deepEqual(calls.at(-1).slice(1),original,'tension and remote contacts must not stretch the solid');
  }
});

test('whitehead pad tips retain their simulated positions independently of any touch locations', () => {
  const model=getIdleTool('pimple',360,690,{x:171,y:313});
  const pads=[{x:142,y:306},{x:177,y:321}];
  const pose=positionPads(pads,model);
  assert.deepEqual(pose.jawTips,pads);
  assert.deepEqual(pose.padTips,pads);
  close(pose.gap,Math.hypot(35,15));
  close(pose.angle,Math.PI/2);
  const translated=shiftTool(pose,28,31);
  assert.deepEqual(translated.padTips,[{x:170,y:337},{x:205,y:352}]);
  close(translated.gap,pose.gap);
});
