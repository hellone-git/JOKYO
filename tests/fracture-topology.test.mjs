import test from 'node:test';
import assert from 'node:assert/strict';
import {HEIGHT_PROJECTION, PeelSheet} from '../physics.js';

// Two broad irregular patches, and a tiny spot touching the first only at a corner.
function irregularSheet() {
  const width=22,height=13;
  const mask=Uint8Array.from({length:width*height},(_,i)=>{
    const x=i%width,y=Math.floor(i/width);
    return (x<10 && y<10 && !(x<3 && y<2)) ||
      (x>=13 && x<21 && y>=1 && y<11 && !(x>=19 && y<3)) ||
      (x===10 && y===10);
  });
  return new PeelSheet({width,height,mask,seed:7,thicknessAt:()=>.62});
}

function components(sheet) {
  const active=new Set(sheet.triangles.keys());
  for(const i of active)if(!sheet.triangles[i].active)active.delete(i);
  const groups=[];
  for(const first of active){
    const group=sheet._component(first);
    for(const i of group)active.delete(i);
    groups.push(group);
  }
  return groups;
}

function atFace(sheet,group,u,v) {
  const face=group.map(i=>sheet.triangles[i]).reduce((a,b)=>
    Math.hypot(a.u-u,a.v-v)<Math.hypot(b.u-u,b.v-v)?a:b);
  const nodes=face.i.map(i=>sheet.nodes[i]);
  const x=nodes.reduce((sum,n)=>sum+n.x/3,0);
  const y=nodes.reduce((sum,n)=>sum+(n.y-HEIGHT_PROJECTION*n.z)/3,0);
  assert(sheet.grab(x,y,0));
  return {x,y};
}

function drag(sheet,p,count,dx,dy,grip,fragments) {
  for(let i=0;i<count && sheet.held;i++){
    p.x+=dx;p.y+=dy;
    fragments.push(...sheet.move(p.x,p.y,grip,{du:dx,dv:dy,width:150,height:110}).fragments);
  }
}

function sourceTriangle(sheet,i) {
  return sheet.triangles[i].i.map(id=>{const n=sheet.nodes[id];return [n.u,n.v];});
}
const uvKey=triangle=>triangle.map(p=>p.join(',')).sort().join('/');

function checkCapture(sheet,piece) {
  const {drape,triangles}=piece;
  assert.equal(drape.projected.length,triangles.length);
  assert.equal(drape.heights.length,triangles.length);
  assert.equal(drape.vertexIds.length,triangles.length);
  const owners=new Map(),neighbors=triangles.map(()=>[]);
  for(let f=0;f<triangles.length;f++){
    const xy=drape.projected[f],z=drape.heights[f];
    assert.equal(xy.length,6);assert.equal(z.length,3);
    assert(xy.every(Number.isFinite) && z.every(Number.isFinite));
    assert.deepEqual(drape.vertexIds[f].map(i=>{
      const n=sheet.nodes[i];return [n.u,n.v];
    }),triangles[f]);
    for(let j=0;j<3;j++){
      const ids=drape.vertexIds[f],a=ids[j],b=ids[(j+1)%3];
      const key=a<b?[a,b].join(','):[b,a].join(',');
      if(owners.has(key)){
        const other=owners.get(key);
        neighbors[f].push(other);neighbors[other].push(f);
      }else owners.set(key,f);
    }
  }
  const seen=new Set([0]);
  for(const f of seen)for(const neighbor of neighbors[f])seen.add(neighbor);
  assert.equal(seen.size,triangles.length,'a single captured mesh must be connected along actual rendered sides');
  assert.equal(piece.uvArea,triangles.length/(2*sheet.width*sheet.height));
}

test('an abnormal reversal divides just one peeled patch, preserving every face through save, regrip and final collection',()=>{
  let sheet=irregularSheet();
  const origin=components(sheet);
  assert.equal(origin.length,3);
  const source=origin.map(group=>new Set(group.map(i=>uvKey(sourceTriangle(sheet,i)))));
  const fragments=[],p=atFace(sheet,origin[0],.24,.43);
  drag(sheet,p,20,.01,0,1,fragments);
  assert(sheet.triangles.some(t=>t.active && t.bond===0));
  assert.equal(sheet.serialize().fractured,false);
  drag(sheet,p,46,-.01,0,1.75,fragments);
  assert.equal(sheet.serialize().fractured,true);
  assert.equal(fragments.length+components(sheet).length,4);
  const seam=sheet.serialize().seams.filter(([,amount])=>amount>=1);
  assert(seam.length>0);
  const seamVertices=new Map(),rim=new Set();
  for(const e of sheet.edges){
    if(e.g<0){rim.add(e.rootA);rim.add(e.rootB);}
    if(!e.broken)continue;
    for(const i of [e.rootA,e.rootB])seamVertices.set(i,1+(seamVertices.get(i)||0));
  }
  const ends=[...seamVertices].filter(([,degree])=>degree===1);
  assert.equal(ends.length,2);
  assert(ends.every(([id])=>rim.has(id)));
  assert([...seamVertices.values()].every(degree=>degree<=2),'a single cut cannot branch');
  for(const part of fragments)checkCapture(sheet,part);
  sheet.release();
  sheet=PeelSheet.restore(JSON.parse(JSON.stringify(sheet.serialize())));
  assert.equal(sheet.serialize().fractured,true);

  // A second genuine patch gets the same severe reversal after a fresh grip.
  const other=components(sheet).find(group=>source[1].has(uvKey(sourceTriangle(sheet,group[0]))));
  const q=atFace(sheet,other,.76,.48);
  drag(sheet,q,20,.01,0,1,fragments);
  drag(sheet,q,46,-.01,0,1.75,fragments);
  sheet.release();
  assert.deepEqual(sheet.serialize().seams.filter(([,amount])=>amount>=1),seam);
  assert.equal(fragments.length+components(sheet).length,4);
  for(let attempt=0;attempt<15 && !sheet.done;attempt++){
    const group=components(sheet)[0],t=sheet.triangles[group[0]];
    const start=atFace(sheet,group,t.u,t.v);
    drag(sheet,start,360,.035,.003,1,fragments);
    sheet.release();
  }
  assert(sheet.done);assert.equal(fragments.length,4);
  const counts=source.map(()=>0),seen=new Set();
  for(const piece of fragments){
    checkCapture(sheet,piece);
    const keys=piece.triangles.map(uvKey);
    const owner=source.findIndex(s=>s.has(keys[0]));
    assert(owner>=0);counts[owner]++;
    if(owner===0)assert(keys.length>=.12*source[owner].size,'each torn side retains visible material');
    for(const k of keys){
      assert(source[owner].has(k),'a fragment cannot bridge separate skin patches');
      assert(!seen.has(k),'a source triangle can appear in the drawer only once');
      seen.add(k);
    }
  }
  assert.deepEqual(counts,[2,1,1]);
  assert.equal(seen.size,sheet.total);
});

test('v9 migration distinguishes incomplete seam damage, past tearing, and collection of an older chip',()=>{
  const sheet=irregularSheet(),state=sheet.serialize(),inner=sheet.edges.findIndex(e=>e.g>=0);
  const old={...state};delete old.fractured;
  for(const [damage,spent] of [[.46,false],[1,true]]){
    const s=PeelSheet.restore({...old,seams:[[inner,damage]]});
    const saved=s.serialize();
    assert.equal(saved.fractured,spent);
    assert.deepEqual(saved.seams,[[inner,damage]]);
    assert.deepEqual(saved.bonds,old.bonds);
    assert.equal(PeelSheet.restore(saved).serialize().fractured,spent);
  }
  // A v9 snapshot can be missing its fracture seam after collecting one side.
  // Its absent faces stay absent even after the new save format round-trips.
  const bonds=old.bonds.slice();
  for(const f of components(sheet)[0].slice(0,2))bonds[f]=-1;
  const previouslyCollected=PeelSheet.restore({...old,bonds});
  assert.equal(previouslyCollected.serialize().fractured,true);
  assert.deepEqual(PeelSheet.restore(previouslyCollected.serialize()).serialize().bonds,bonds);
  // Collecting an entire natural spot is a normal action in both formats.
  const wholeSpot=old.bonds.slice();
  for(const f of components(sheet).at(-1))wholeSpot[f]=-1;
  for(const field of [{},{fractured:false},{fractured:true}]){
    const migrated=PeelSheet.restore({...old,bonds:wholeSpot,...field}).serialize();
    assert.equal(migrated.fractured,field.fractured??false);
    assert.deepEqual(migrated.bonds,wholeSpot);
  }
});
