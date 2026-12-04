import test from 'node:test';
import assert from 'node:assert/strict';
import {captureFallingChip,drawFallingChips,fallingPose} from '../falling-chips.js';

const fixture={x:50,y:65,left:-5,top:-3,w:15,h:11,vx:22,vy:-19,spin:.7,roll:5,
  phase:.6,flutter:12,frequency:5,front:{name:'front'},back:{name:'back'},first:null};

test('each bitmap starts at the tear transform, inherits velocity, then tumbles and accelerates down',()=>{
  const start=fallingPose(fixture,0);
  assert.deepEqual([start.a,start.b,start.c,start.d,start.x,start.y],[1,0,0,1,50,65]);
  const near=fallingPose(fixture,.00001);
  assert.ok(Math.abs((near.x-start.x)/.00001-22)<.1);
  assert.ok(Math.abs((near.y-start.y)/.00001+19)<.1);
  const turn=fallingPose(fixture,.6);
  assert(turn.back);assert(turn.y>start.y+100);
  assert.ok(Math.abs(turn.x-(50+22*(-Math.expm1(-1.34*.6)/1.34)))>1,'sways relative to mean drift');
  assert.notEqual(turn.b,0);
  const later=fallingPose(fixture,1.2);
  assert(later.y-turn.y>turn.y-start.y);
});

test('collection-independent painting retains a partially visible piece and stops after the last corner exits',()=>{
  const seen=[],matrices=[];
  const ctx={save(){},restore(){},transform(...m){matrices.push(m);},drawImage(image){seen.push(image);}};
  const pieces=[{...fixture}],screen=75;
  drawFallingChips(ctx,pieces,1000,screen);
  assert.deepEqual(matrices[0],[1,0,0,1,50,65]);assert.equal(seen[0],fixture.front);
  let partly=false,frame=1;
  for(;frame<300&&pieces.length;frame++){
    const t=frame/120,p=fallingPose(fixture,t);
    const ys=[0,1,2,3].map(i=>p.y+p.b*(fixture.left+(i&1)*fixture.w)+p.d*(fixture.top+(i>>1)*fixture.h));
    drawFallingChips(ctx,pieces,1000+t*1000,screen);
    if(p.y>screen&&Math.min(...ys)<=screen){partly=true;assert.equal(pieces.length,1);}
    if(!pieces.length)assert(Math.min(...ys)>screen);
  }
  assert(partly);assert(!pieces.length);
  const before=seen.length;drawFallingChips(ctx,pieces,5000,screen);assert.equal(seen.length,before);
});

test('a single material capture crops only empty pixels and restores the original on-screen location',t=>{
  const old=globalThis.document;
  t.after(()=>{if(old)globalThis.document=old;else delete globalThis.document;});
  const surfaces=[];
  globalThis.document={createElement(){
    const ctx={setTransform(...m){this.matrix=m;},drawImage(){},fillRect(){},
      getImageData(x,y,w,h){
        const data=new Uint8ClampedArray(w*h*4);
        for(let yy=3;yy<9;yy++)for(let xx=8;xx<18;xx++)data[(yy*w+xx)*4+3]=255;
        return {data};
      }};
    const c={getContext(){return ctx;}};surfaces.push(c);return c;
  }};
  let paints=0;
  const chip=captureFallingChip({left:20,top:30,right:45,bottom:63},ctx=>{
    paints++;assert.deepEqual(ctx.matrix,[2,0,0,2,-40,-60]);
  },{x:0,y:0},2);
  assert.equal(paints,1);assert.equal(surfaces.length,3);
  assert.equal(chip.x+chip.left,24);assert.equal(chip.y+chip.top,31.5);
  assert.equal(chip.w,5);assert.equal(chip.h,3);
  const ctx={save(){},restore(){},transform(){},drawImage(){}};
  for(let i=0;i<100;i++)drawFallingChips(ctx,[chip],i*16,1000);
  assert.equal(surfaces.length,3);assert.equal(paints,1);
});
