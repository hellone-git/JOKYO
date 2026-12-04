import assert from 'node:assert/strict';
import test from 'node:test';
import {PeelSheet,HEIGHT_PROJECTION} from '../physics.js';

const mesh=()=>new PeelSheet({width:18,height:12,mask:new Uint8Array(216).fill(1)});
function worst(sheet){
  let longest=0;
  for(const e of sheet.edges){
    if(e.broken||(!sheet.triangles[e.f].active&&(e.g<0||!sheet.triangles[e.g].active)))continue;
    const a=sheet.nodes[e.a],b=sheet.nodes[e.b];
    longest=Math.max(longest,Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)/e.length);
  }
  return longest;
}
function center(sheet,t){
  const p=t.i.map(i=>sheet.nodes[i]);
  return [p.reduce((s,n)=>s+n.x/3,0),p.reduce((s,n)=>s+(n.y-HEIGHT_PROJECTION*n.z)/3,0)];
}

test('partial peel and regrip retain bounded intact edges as pointer travel continues',()=>{
  const s=mesh();
  assert(s.grab(.1,.5));
  for(let i=1;i<=28;i++){s.move(.1+i*.024,.5-i*.006);s.tick(1/60);assert(worst(s)<1.065);}
  assert(s.remaining>0&&s.triangles.some(t=>t.bond===0));
  s.release();
  const restored=PeelSheet.restore(JSON.parse(JSON.stringify(s.serialize())));
  const t=restored.triangles.filter(t=>t.active&&t.bond===0).sort((a,b)=>
    b.i.reduce((v,i)=>v+restored.nodes[i].z,0)-a.i.reduce((v,i)=>v+restored.nodes[i].z,0))[0];
  const xy=center(restored,t),positions=restored.nodes.map(n=>[n.x,n.y,n.z]);
  assert(restored.grab(...xy));
  assert.deepEqual(restored.nodes.map(n=>[n.x,n.y,n.z]),positions);
  restored.move(xy[0]+.001,xy[1]);
  const jitter=Math.max(...restored.nodes.map((n,i)=>Math.hypot(n.x-positions[i][0],n.y-positions[i][1],n.z-positions[i][2])));
  assert(jitter<.008,'a tiny motion after regripping should retain the existing fold: '+jitter);
  for(let i=1;i<180&&restored.held;i++){
    restored.move(xy[0]+i*.038,xy[1]+i*.002);
    restored.tick(1/60);
    assert(worst(restored)<1.065);
  }
  assert(restored.done||restored.remaining<s.remaining);
});

test('a severely distorted older pose opens intact and contracts gradually without changing any skin bonds',()=>{
  const s=mesh(),saved=s.serialize();
  saved.bonds=s.triangles.map(t=>t.u>.53?t.bond:0);
  const i=s.nodes.findIndex(n=>n.u<.45&&n.u>.40&&n.v===.5);
  saved.positions=[[i,1.21,.64,.43]];
  const r=PeelSheet.restore(saved);assert(worst(r)>10);
  assert.deepEqual([r.nodes[i].x,r.nodes[i].y,r.nodes[i].z],saved.positions[0].slice(1));
  for(let k=0;k<220;k++){
    const n=r.nodes[i],before=[n.x,n.y,n.z];r.tick(1/60);
    assert(Math.hypot(n.x-before[0],n.y-before[1],n.z-before[2])<.035);
  }
  assert(worst(r)<1.08);
  assert.deepEqual(r.serialize().bonds,saved.bonds);
});
