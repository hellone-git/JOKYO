import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandControl} from '../hand-control.js';
import {CLOSED_SPACING} from '../tweezers.js';

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} differs from ${b}`);
const bounds={width:390,height:700};

test('touching anywhere and closing either finger keeps the current target fixed',()=>{
  for(const left of [false,true])for(const moving of [0,1]){
    const control=createHandControl(left),previous={x:320,y:310,spacing:154};
    const pair=[{x:25,y:510},{x:179,y:510}];
    const placed=control.start(...pair,bounds,previous);
    close(placed.x,320);close(placed.y,310);
    for(let amount=0;amount<=100;amount+=5){
      const current=pair.map(p=>({...p}));current[moving].x+=(moving===0?1:-1)*amount;
      const pose=control.pose(...current,bounds);
      close(pose.x,320);close(pose.y,310);
    }
  }
});

test('paired panning stays 1:1 even when moves arrive separately and cross the screen edge',()=>{
  const control=createHandControl(),a={x:260,y:450},b={x:380,y:450};
  control.start(a,b,bounds,{x:355,y:395,spacing:120});
  let pose=control.pose({x:275,y:434},b,bounds);
  close(pose.x,355);close(pose.y,395);
  pose=control.pose({x:275,y:434},{x:395,y:434},bounds);
  close(pose.x,370);close(pose.y,379);
  pose=control.pose({x:315,y:474},{x:435,y:474},bounds);
  close(pose.x,410);close(pose.y,419);
});

test('symmetric pinching followed by panning and replacing fingers preserves the grip',()=>{
  const control=createHandControl();
  control.start({x:100,y:450},{x:254,y:450},bounds,{x:290,y:310,spacing:154});
  control.pose({x:145,y:450},{x:254,y:450},bounds);
  const pinched=control.pose({x:145,y:450},{x:209,y:450},bounds);
  close(pinched.x,290);close(pinched.y,310);close(pinched.spacing,CLOSED_SPACING);
  const panned=control.pose({x:150,y:430},{x:214,y:430},bounds);
  close(panned.x,295);close(panned.y,290);
  const rebound=control.start({x:20,y:600},{x:290,y:620},bounds,panned,true);
  close(rebound.x,295);close(rebound.y,290);close(rebound.spacing,CLOSED_SPACING);
});
