import assert from 'node:assert/strict';
import test from 'node:test';
import {PeelSheet} from '../physics.js';

function splitSquare(){
  const s=new PeelSheet({width:1,height:1,mask:[1]});
  const id=s.edges.findIndex(e=>e.g>=0),seam=s.edges[id];
  seam.broken=true;seam.damage=1;s._splitFans(s.nodes);
  const lips=s.triangles.map(t=>{
    const j=t.edges.indexOf(id);
    return [s.nodes[t.i[j]],s.nodes[t.i[(j+1)%3]],s.nodes[t.i[(j+2)%3]]];
  });
  return {s,lips};
}

const length=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const original=(a,b)=>Math.hypot(a.u-b.u,a.v-b.v);
function target([a,b,c]){
  // Keep both legs of this right triangle at their original lengths. Only
  // its diagonal lip would become overextended without its own constraint.
  const radius=original(a,c)/original(b,c);
  return [c.x+(c.x-b.x)*radius,c.y+(c.y-b.y)*radius];
}

test('each side of a forked tear remains a structural side of its own triangle',()=>{
  const {s,lips}=splitSquare();assert.equal(s.nodes.length,6);
  for(const lip of lips){
    const [a,b]=lip,[x,y]=target(lip),other=lips.find(q=>q!==lip);
    const before=other.map(n=>[n.x,n.y,n.z]);
    for(let i=0;i<20;i++)s._stepVertex(a,(x-a.x)*.2,(y-a.y)*.2,0);
    assert(length(a,b)<=original(a,b)*1.06401,'broken connection removed the triangle’s own lip');
    assert.deepEqual(other.map(n=>[n.x,n.y,n.z]),before,'the opposite lip received load through the crack');
  }
});

test('an overstretched lip in a saved free triangle recovers without moving the other lip',()=>{
  const {s,lips}=splitSquare(),lip=lips[0],[a,b]=lip,[x,y]=target(lip);
  const saved=s.serialize();saved.bonds=[0,1];saved.positions=[[a.id,x,y,0]];
  const resumed=PeelSheet.restore(saved),left=resumed.nodes[a.id],right=resumed.nodes[b.id];
  assert(length(left,right)>original(left,right)*1.3);
  assert(resumed._repairing);
  for(let k=0;k<230;k++)resumed.tick(1/60);
  assert(length(left,right)<=original(left,right)*1.065);
  for(const n of resumed.triangles[1].i.map(i=>resumed.nodes[i]))assert.deepEqual([n.x,n.y,n.z],[n.u,n.v,0]);
  assert.deepEqual(resumed.serialize().seams,saved.seams);assert.deepEqual(resumed.serialize().bonds,saved.bonds);
});
