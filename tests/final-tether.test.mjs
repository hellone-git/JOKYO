import test from 'node:test';
import assert from 'node:assert/strict';
import {PeelSheet} from '../physics.js';

const width=28, height=18, mask=new Uint8Array(width*height).fill(1);

function remnant(gauge,strength,faceCount=1) {
  const seed=new PeelSheet({width,height,mask,thicknessAt:()=>gauge});
  const center=seed.triangles.map((f,i)=>({i,d:Math.hypot(f.u-.5,f.v-.5)})).sort((a,b)=>a.d-b.d);
  const remaining=new Set(center.slice(0,faceCount).map(f=>f.i));
  const snapshot=seed.serialize();
  snapshot.bonds=snapshot.bonds.map((_,i)=>remaining.has(i)?strength:-1);
  const sheet=PeelSheet.restore(snapshot);
  const face=sheet.triangles[center[0].i];
  assert(sheet.grab(face.u,face.v,0));
  return {sheet,u:face.u,v:face.v};
}
function pull(r,distancePx,grip=1) {
  const du=distancePx/100;
  r.u+=du;
  return r.sheet.move(r.u,r.v,grip,{du,dv:0,width:100,height:80});
}
function finish(r) {
  let travel=0;
  while(travel<50){
    const previous=r.sheet.triangles.filter(f=>f.active&&f.bond>0);
    const residual=previous.reduce((sum,f)=>sum+f.bond,0);
    const result=pull(r,.2);
    travel+=.2;
    if(r.sheet.done){
      assert.equal(previous.length,1,'the remaining anchors do not vanish as a batch');
      assert(residual<.12,'only the last increment of adhesion can be spent by the final sample');
      assert.equal(r.sheet.held,null);
      assert.equal(result.fragments.length,1);
      assert.equal(pull(r,2).fragments.length,0);
      return travel;
    }
    assert(r.sheet.held);
  }
  assert.fail('continuing a secure pull must release the final tooth');
}

test('the last anchor of a small remnant takes real work, including when several supports yield together',()=>{
  for(const count of [1,2,8]){
    const r=remnant(.85,1,count);
    assert.equal(pull(r,1.5).fragments.length,0);
    assert(!r.sheet.done);
    assert(r.sheet.triangles.some(t=>t.active&&t.bond>.6));
    const rest=r.sheet.serialize().bonds;
    for(let frame=0;frame<60;frame++){r.sheet.tick(1/60);pull(r,0);}
    assert.deepEqual(r.sheet.serialize().bonds,rest);
    const travel=1.5+finish(r);
    assert(travel>6&&travel<35);
  }
});

test('partly worked adhesion takes less further pulling than an intact last tooth',()=>{
  // A fully bonded medium tooth on a 100px-wide sheet holds for one extra
  // short pull beyond the previous 11.7px breakaway point.
  const last=remnant(.85,1);
  const travel=finish(last);
  assert(travel>13 && travel<16);
  for(const gauge of [.32,1.24]){
    const full=finish(remnant(gauge,1));
    const weakened=finish(remnant(gauge,.2));
    assert(full>weakened*1.7);
    assert(weakened>0&&full<30);
  }
  const weak=remnant(.85,1);
  for(let i=0;i<35&&weak.sheet.held;i++)pull(weak,.4,.82);
  assert(!weak.sheet.held);
  assert(!weak.sheet.done);
  assert(weak.sheet.triangles.some(t=>t.active&&t.bond>0));
});

test('a fresh sheet is flush and an ordinary edge pull in any direction keeps its material intact',()=>{
  const width=24,height=18,mask=new Uint8Array(width*height).fill(1);
  for(const [dx,dy,grip] of [[-1,0,1],[0,1,1],[1,0,1.7]]){
    const s=new PeelSheet({width,height,mask,thicknessAt:()=>.38});
    assert(s.triangles.every(t=>t.active&&t.bond>0));
    assert(s.nodes.every(n=>n.attached&&n.z===0&&n.x===n.u&&n.y===n.v));
    let u=.035,v=.49;
    assert(s.grab(u,v,0));
    const before=s.triangles.map(t=>t.bond), fragments=[];
    for(let i=0;i<100&&s.held;i++){
      const du=dx*.004,dv=dy*.004;u+=du;v+=dv;
      fragments.push(...s.move(u,v,grip,{du,dv,width:180,height:135}).fragments);
    }
    assert(s.triangles.some((t,i)=>t.bond<before[i]),'pulling did work against local skin adhesion');
    assert(!s.edges.some(e=>e.broken));
    assert.equal(s.serialize().fractured,false);
    assert.deepEqual(fragments.map(f=>f.triangles.length),s.done?[s.total]:[]);
  }
});
