import test from 'node:test';
import assert from 'node:assert/strict';
import {PeelSheet} from '../physics.js';

function material(hardness=.85){
  const width=24,height=18;
  return new PeelSheet({width,height,mask:new Uint8Array(width*height).fill(1),thicknessAt:()=>hardness});
}
function pin(fragment,ids,weights){
  const f=fragment.drape.vertexIds.findIndex(face=>face.every((id,k)=>id===ids[k]));
  if(f<0)return null;
  const p=fragment.drape.projected[f];let u=0,v=0;
  for(let i=0;i<3;i++){u+=p[2*i]*weights[i];v+=p[2*i+1]*weights[i];}
  return {u,v};
}

test('a hard central grasp lifts an intact flap, stays at the jaw and hands off the entire sheet',()=>{
  const s=material(1.24),x=.45,y=.54;
  assert(s.grab(x,y,0));
  const distant=s.triangles.filter(t=>Math.hypot(t.u-x,t.v-y)>.43);
  const before=distant.map(t=>t.bond);
  const deflection=distant.map(()=>0);
  for(let i=1;i<=16;i++){
    const u=x+i*.007,v=y-i*.001;
    const out=s.move(u,v);s.tick(1/60);
    for(const [index,face] of distant.entries()){
      for(const id of face.i){
        const n=s.nodes[id];
        deflection[index]=Math.max(deflection[index],Math.hypot(n.x-n.u,n.y-n.v,n.z));
      }
    }
    assert.ok(s.held,'a normal short pull must not instantly break off a tiny piece');
    assert.equal(out.fragments.length,0);
    assert(Math.hypot(s.contact.u-u,s.contact.v-v)<1e-6);
  }
  for(const [index,face] of distant.entries()){
    const ahead=(face.u-x)*.007-(face.v-y)*.001>0;
    if(ahead||deflection[index]<.03)assert.equal(face.bond,before[index],
      'a leading or unloaded remote skin bond must remain intact');
  }
  assert(s.triangles.some(t=>t.active&&t.bond===0));
  assert(s.triangles.some(t=>t.active&&t.bond>0));
  assert(!s.edges.some(e=>e.broken));
  const held=s.held;
  for(let i=1;i<=80;i++){
    const u=x+.112+i*.076,v=y-.016-i*.008;
    const out=s.move(u,v);
    if(s.held){assert(Math.hypot(s.contact.u-u,s.contact.v-v)<1e-6);continue;}
    assert(s.done,'a straight pull releases one whole sheet');
    assert.deepEqual(out.fragments.map(f=>f.triangles.length),[s.total]);
    assert.equal(s.serialize().fractured,false);
    const ids=s.triangles[held.face].i;
    const where=out.fragments.map(f=>pin(f,ids,held.weights)).find(Boolean);
    assert(where,'a stable grasp must detach with its own material fragment');
    assert(Math.hypot(where.u-u,where.v-v)<1e-6,'handoff includes remaining motion within a long pointer sample');
    return;
  }
  assert.fail('the final skin bond did not release under continuing pull');
});

test('each separated fan survives reloading, while residual elastic skin motion returns without an instantaneous jump',()=>{
  const separate=new PeelSheet({width:2,height:2,mask:[1,0,0,1]});
  const common=separate.nodes.filter(n=>n.u===.5&&n.v===.5);
  assert.equal(common.length,2);
  assert.deepEqual(PeelSheet.restore(separate.serialize()).triangles.map(t=>t.i),separate.triangles.map(t=>t.i));
  const s=material();
  s.grab(.47,.5,0);for(let i=1;i<=14;i++)s.move(.47+i*.006,.5+i*.0008);
  assert(s.held);
  assert.equal(s.nodes.length,s.gridNodes,'an ordinary partial peel does not split the mesh');
  assert(!s.edges.some(e=>e.broken));
  const before=s.nodes.map(n=>[n.x,n.y,n.z]);s.release();
  assert.deepEqual(s.nodes.map(n=>[n.x,n.y,n.z]),before);
  const save=s.serialize(),r=PeelSheet.restore(JSON.parse(JSON.stringify(save)));
  assert.deepEqual(r.serialize(),save);
  const displacement=()=>Math.max(...r.nodes.filter(n=>n.attached).map(n=>Math.hypot(n.x-n.u,n.y-n.v,n.z)));
  const start=displacement();assert(start>.001);
  r.tick(1/60);assert(displacement()>start*.5);
  for(let i=0;i<100;i++)r.tick(1/60);
  assert(displacement()<.0001);
  assert.deepEqual(r.serialize().bonds,save.bonds);
  assert.deepEqual(r.serialize().forks,save.forks);
});

test('a bare-skin miss or an unreachable jump cannot tear distant material',()=>{
  const s=material();
  assert.equal(s.grab(-.001,.5,0),false);
  assert(s.grab(.4,.5,0));
  const bonds=s.serialize().bonds;
  const result=s.move(2.2,1.5);
  assert.equal(result.slip,1);assert.equal(s.held,null);
  assert.deepEqual(result.fragments,[]);assert.deepEqual(s.serialize().bonds,bonds);
});
