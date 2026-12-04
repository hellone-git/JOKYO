import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PeelSheet} from '../physics.js';

const width=16,height=12,mask=new Uint8Array(width*height).fill(1);
const sheetWith=thicknessAt=>new PeelSheet({width,height,mask,thicknessAt});

function firstRelease(thickness) {
  const sheet=sheetWith(()=>thickness),x=.46,y=.5;
  assert(sheet.grab(x,y));
  for(let sample=1;sample<=100;sample++){
    sheet.move(x+sample*.0018,y);
    const faces=sheet.triangles.filter(t=>t.bond===0);
    if(faces.length)return {sample,faces,sheet};
  }
  assert.fail('no local peel');
}

test('a thick scale resists the pull and then peels as one small connected patch',()=>{
  const thin=firstRelease(.32),thick=firstRelease(1.24);
  assert(thick.sample>thin.sample);
  assert.equal(thin.faces.length,1);
  assert(thick.faces.length>=2 && thick.faces.length<=4);
  const piece=new Set(thick.faces);
  for(const t of piece){
    const neighbor=t.edges.some(k=>{
      const e=thick.sheet.edges[k];return e.g>=0 && piece.has(thick.sheet.triangles[e.f]) && piece.has(thick.sheet.triangles[e.g]);
    });
    assert(neighbor);assert(Math.hypot(t.u-.46,t.v-.5)<.14);
  }
  const before=thick.sheet.serialize();
  for(let i=0;i<90;i++)thick.sheet.tick(1/60);
  assert.deepEqual(thick.sheet.serialize().bonds,before.bonds);
  assert(thick.sheet.triangles.filter(t=>t.u>.8).every(t=>t.bond>0));
});

test('thicker free material sags less and firm pressure on a straight pull leaves each surface intact',()=>{
  const sag=thickness=>{
    const sheet=sheetWith(()=>thickness);
    for(const t of sheet.triangles)t.bond=t.u<.18?1:0;
    sheet._syncAnchors();
    for(const n of sheet.nodes)if(n.mobile){n.z=.1;n.y=n.v+.042;}
    for(let i=0;i<160;i++)sheet.tick(1/120);
    const outer=sheet.nodes.filter(n=>n.mobile && n.u>.8);
    return outer.reduce((sum,n)=>sum+n.oy,0)/outer.length;
  };
  assert(sag(1.24)<sag(.32)*.84);
  for(const gauge of [.32,1.24]){
    const s=sheetWith(()=>gauge);assert(s.grab(.23,.5));
    let u=.23;
    for(let k=1;k<=90&&s.held;k++){
      u+=.002;
      s.move(u,.5,1.72,{du:.002,dv:0,width:130,height:90});
    }
    assert(!s.edges.some(e=>e.broken),'squeezing firmly without wrenching must preserve the material');
    assert.equal(s.serialize().fractured,false);
  }
});

test('regional properties follow the original UV after a save, a regrip and a v1 upgrade',()=>{
  const sample=(u,v)=>.3+.92*u+.05*v;
  const s=sheetWith(sample);
  const left=s.triangles.find(t=>t.u<.1),right=s.triangles.find(t=>t.u>.90);
  assert(right.adhesion>left.adhesion*1.2);
  assert(s.nodes[left.i[0]].flexibility>s.nodes[right.i[0]].flexibility);
  assert(s.grab(.3,.6));for(let i=1;i<24;i++)s.move(.3+i*.009,.6);
  s.release();const saved=s.serialize();
  const restored=PeelSheet.restore(JSON.parse(JSON.stringify(saved)),()=>0);
  assert.deepEqual(restored.serialize(),saved);
  const target=restored.triangles.find(t=>t.u>.8 && t.v>.65 && t.active);
  assert(restored.grab(target.u,target.v));
  assert(Math.hypot(restored.held.baseU-target.u,restored.held.baseV-target.v)<1e-5);
  assert.deepEqual(restored.serialize().bonds,saved.bonds);
  const legacy={...saved};delete legacy.gauges;
  const migrated=PeelSheet.restore(legacy,sample).serialize();
  assert.deepEqual(migrated.gauges,saved.gauges);
  for(const key of ['mask','bonds','positions','seams','motion'])assert.deepEqual(migrated[key],saved[key]);
});
