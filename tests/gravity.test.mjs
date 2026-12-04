import test from 'node:test';
import assert from 'node:assert/strict';
import { PeelSheet, HEIGHT_PROJECTION } from '../physics.js';

const shape = (n) => [n.x,n.y,n.z];
const projectedY = (n) => n.y-HEIGHT_PROJECTION*n.z;
function partial() {
  const width=26,height=18;
  const sheet=new PeelSheet({width,height,mask:new Uint8Array(width*height).fill(1)});
  assert(sheet.grab(.08,.45));
  for(let i=1;i<=33;i++){
    sheet.move(.08+i*.025,.45-i*.0035,1);
    sheet.tick(1/60);
  }
  return sheet;
}
function settle(sheet) {
  let frames=0;
  while(sheet.tick(1/60) && ++frames<240) {}
  assert(frames<240,'motion must sleep');
  return frames;
}

test('gravity lowers unsupported material while the grip, skin bonds and material seams stay fixed',()=>{
  const sheet=partial(),before=sheet.serialize();
  const pin=sheet.contact,indices=sheet.triangles[sheet.held.face].i;
  const fixed=sheet.nodes.filter(n=>n.attached || indices.includes(n.id));
  const support=fixed.map(shape);
  const free=sheet.nodes.filter(n=>!n.attached && !indices.includes(n.id));
  const priorY=free.map(projectedY);
  assert(free.length>20);
  assert(settle(sheet)>10,'the flap must continue moving when the finger stops');
  assert.deepEqual(sheet.contact,pin);
  assert.deepEqual(fixed.map(shape),support);
  const change=free.reduce((sum,n,i)=>sum+projectedY(n)-priorY[i],0)/free.length;
  assert(change>.012,'visible mean downward sag in sprite coordinates');
  assert.deepEqual(sheet.serialize().bonds,before.bonds);
  assert.deepEqual(sheet.serialize().seams,before.seams);
  assert(sheet.nodes.every(n=>n.z>=-1e-8 && Number.isFinite(n.x+n.y+n.z)));
  const resting=sheet.serialize();
  assert.equal(sheet.tick(.02),false);
  assert.deepEqual(sheet.serialize(),resting);
});

test('release preserves the free geometry on its first frame and resumes a partial drape from its save',()=>{
  const sheet=partial();
  const loose=sheet.nodes.filter(n=>!n.attached);
  const first=loose.map(shape);
  sheet.release();
  assert.deepEqual(loose.map(shape),first);
  const save=sheet.serialize();
  const restored=PeelSheet.restore(JSON.parse(JSON.stringify(save)));
  assert.equal(restored.contact,null);
  assert.deepEqual(restored.serialize(),save);
  assert(settle(restored)>3);
  assert.deepEqual(restored.serialize().bonds,save.bonds);
  assert.deepEqual(restored.serialize().seams,save.seams);
  assert(restored.nodes.some(n=>loose.some((p,i)=>n.id===p.id && Math.abs(n.y-first[i][1])>.01)));
  const face=restored.triangles.find(t=>t.active);
  const points=face.i.map(i=>restored.nodes[i]);
  assert(restored.grab(points.reduce((s,n)=>s+n.x/3,0),points.reduce((s,n)=>s+projectedY(n)/3,0)));
});

test('a legacy partial save resumes with the same mesh, peeling and cracks when there is no motion field',()=>{
  const source=partial(),old=source.serialize();
  delete old.motion;
  old.seams=[[4,.4],[7,1]];
  const r=PeelSheet.restore(old);
  assert.equal(r.held,null);
  const before=r.serialize();
  assert.deepEqual(before.mask,old.mask);
  assert.deepEqual(before.bonds,old.bonds);
  assert.deepEqual(before.seams,old.seams);
  settle(r);
  assert.deepEqual(r.serialize().bonds,old.bonds);
  assert.deepEqual(r.serialize().seams,old.seams);
});

test('a detached chip carries the live projected vertices in exactly the same order as its drawer UVs',()=>{
  const s=partial(),detached=[];
  for(let k=34;k<260 && !s.done;k++){
    detached.push(...s.move(.08+k*.025,.45-k*.0035,1).fragments);
    s.tick(1/60);
  }
  assert.equal(s.done,true);
  assert.equal(detached.length,1);
  const [{triangles,drape}]=detached;
  for(const attr of ['heights','projected','velocities'])assert.equal(drape[attr].length,triangles.length);
  for(let i=0;i<triangles.length;i++){
    assert.equal(drape.heights[i].length,3);
    assert.equal(drape.projected[i].length,6);
    assert.equal(drape.velocities[i].length,6);
    assert(drape.projected[i].every(Number.isFinite));
    assert(drape.velocities[i].every(Number.isFinite));
  }
  assert(drape.heights.some(tri=>tri.some(z=>z>.025)));
  assert(!('drape' in s.serialize()));
});
