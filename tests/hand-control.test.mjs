import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandControl} from '../hand-control.js';
import {getIdleTool,fromTweezersPose,isToolClosed,aimAtContact} from '../activity-tool.js';

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} differs from ${b}`);
const bounds={width:390,height:700};
const plus=(p,x,y)=>({...p,x:p.x+x,y:p.y+y});
const tip=(pose,slot)=>plus(pose,pose.handOffsets[slot].x,pose.handOffsets[slot].y);
const previous=()=>getIdleTool('ear',390,700,{x:310,y:290});

test('each finger follows only its own pointer 1:1, with either touch order and handedness',()=>{
  for(const left of [false,true])for(const reverse of [false,true]){
    const control=createHandControl(left),model=previous();
    const thumb={id:7,x:70,y:510},index={id:9,x:170,y:350};
    const pair=(a,b)=>reverse?[b,a]:[a,b];
    const placed=control.start(...pair(thumb,index),bounds,model);
    for(let slot=0;slot<2;slot++){
      close(tip(placed,slot).x,model.jawTips[slot].x);
      close(tip(placed,slot).y,model.jawTips[slot].y);
    }
    const moved=control.pose(...pair(plus(thumb,35,22),index),bounds);
    close(tip(moved,0).x,model.jawTips[0].x+35);
    close(tip(moved,0).y,model.jawTips[0].y+22);
    close(tip(moved,1).x,model.jawTips[1].x);
    close(tip(moved,1).y,model.jawTips[1].y);
    const both=control.pose(...pair(plus(thumb,35,22),plus(index,-31,-20)),bounds);
    close(tip(both,1).x,model.jawTips[1].x-31);
    close(tip(both,1).y,model.jawTips[1].y-20);
    close(tip(both,0).x,tip(moved,0).x);
    close(tip(both,0).y,tip(moved,0).y);
  }
});

test('parallel dragging is 1:1 beyond screen edges and does not resize the opening',()=>{
  const control=createHandControl(),model=previous();
  const pair=[{x:330,y:550},{x:350,y:420}];
  control.start(...pair,bounds,model);
  const moved=control.pose(...pair.map(p=>plus(p,180,-200)),bounds);
  close(moved.x,model.x+180);close(moved.y,model.y-200);close(moved.handGap,model.gap);
});

test('pads close on contact, do not cross, and sideways misses cannot grip',()=>{
  const control=createHandControl(),model=previous();
  const a={id:1,x:230,y:500},b={id:2,x:230,y:350};
  control.start(a,b,bounds,model);
  for(const amount of [0,model.gap-1,model.gap+1,model.gap+70]){
    const pose=control.pose(plus(a,0,-amount),b,bounds);
    const tool=fromTweezersPose('ear',pose,model);
    assert.equal(isToolClosed(tool),amount>=model.gap);
    assert.ok(tool.jawTips[0].y>=tool.jawTips[1].y);
  }
  const missed=fromTweezersPose('ear',control.pose(plus(a,100,-100),b,bounds),model);
  assert.equal(isToolClosed(missed),false);
});

test('replacing a pointer preserves both fingertips and the surviving pointer identity',()=>{
  const control=createHandControl(),model=previous();
  const a={id:1,x:230,y:500},b={id:2,x:230,y:350};
  const first=fromTweezersPose('ear',control.start(a,b,bounds,model),model);
  // The surviving thumb is now above the new pointer: do not swap their roles.
  const c={id:3,x:250,y:600};
  const placed=control.start(a,c,bounds,first,true);
  for(let i=0;i<2;i++){
    close(tip(placed,i).x,first.jawTips[i].x);close(tip(placed,i).y,first.jawTips[i].y);
  }
  const moved=control.pose(plus(a,12,14),c,bounds);
  close(tip(moved,0).x,first.jawTips[0].x+12);close(tip(moved,0).y,first.jawTips[0].y+14);
  close(tip(moved,1).x,first.jawTips[1].x);close(tip(moved,1).y,first.jawTips[1].y);
  const held=aimAtContact(fromTweezersPose('ear',moved,model),{x:100,y:160});
  for(let i=0;i<2;i++){
    close(held.jawTips[i].x-100,moved.handOffsets[i].x);
    close(held.jawTips[i].y-160,moved.handOffsets[i].y);
  }
});
