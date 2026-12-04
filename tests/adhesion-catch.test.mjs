import test from 'node:test';
import assert from 'node:assert/strict';
import {PeelSheet} from '../physics.js';

const x=.455,y=.542;
function surface(thicknessAt) {
  const width=24,height=18;
  const s=new PeelSheet({width,height,mask:new Uint8Array(width*height).fill(1),thicknessAt});
  assert(s.grab(x,y,0));
  return s;
}
function stroke(s,width=180,step=.6) {
  let u=x;
  return {
    get u(){return u;},
    next(distance=step,grip=1){
      const du=distance/width;u+=du;
      return s.move(u,y,grip,{du,dv:0,width,height:width*.7});
    }
  };
}
function catchTooth(s,p) {
  const before=s.serialize().bonds;
  for(let i=0;i<180;i++){
    const contact=s.contact;
    const result=p.next();
    if(result.resistance){
      assert(result.resistance<=1);
      assert.deepEqual(s.contact,contact);
      assert(s.triangles.some((t,i)=>t.active&&t.bond>0&&t.bond<before[i]));
      return contact;
    }
  }
  assert.fail('Hard peel front never resisted the screen drag');
}

test('the hard skin bond arrests jaw and material together, then yields to continued travel',()=>{
  for(const width of [100,500]){
    const s=surface(()=>1.24),p=stroke(s,width,.25);
    const pinned=catchTooth(s,p);
    const bonds=s.serialize().bonds;
    for(let i=0;i<60;i++){
      s.tick(1/60);
      assert(p.next(0).resistance>0);
      assert.deepEqual(s.contact,pinned);
    }
    assert.deepEqual(s.serialize().bonds,bonds);
    let maximumGap=0, released=false;
    for(let i=0;i<50;i++){
      const result=p.next();
      assert(s.held);
      if(result.resistance){
        maximumGap=Math.max(maximumGap,(p.u-s.contact.u)*width);
        assert.deepEqual(s.contact,pinned);
      }else{
        assert(Math.abs(p.u-s.contact.u)<1e-7);
        released=true;
        break;
      }
    }
    assert(released);
    assert(maximumGap>1&&maximumGap<=8,'visible breakaway distance is bounded at both magnifications');
    assert(s.triangles.some((t,i)=>t.bond<bonds[i]));
    assert(s.triangles.filter(t=>Math.hypot(t.u-x,t.v-y)>.35).every(t=>t.bond>0));
  }
});

test('a directly pinched contact follows the fingers while a hard skin bond still resists',()=>{
  const s=surface(()=>1.24),grasp=s.held;
  const input={du:.002,dv:0,width:180,height:126,directPinch:true};
  let resisted=false;
  for(let sample=1;sample<=40;sample++){
    const u=x+sample*input.du,result=s.move(u,y,1,input);
    s.tick(1/60);
    assert.equal(s.held,grasp);
    assert(Math.hypot(s.contact.u-u,s.contact.v-y)<1e-6);
    if(result.resistance){
      resisted=true;
      const bonds=s.serialize().bonds;
      s.move(u,y,1,{...input,du:0});
      assert.deepEqual(s.serialize().bonds,bonds);
    }
  }
  assert(resisted);
});

test('real bond work survives an interrupted catch and its input latch does not',()=>{
  const s=surface(()=>1.24),p=stroke(s);
  const pinned=catchTooth(s,p), before=s.serialize().bonds;
  assert(p.next().resistance);
  const paid=s.serialize().bonds;
  assert(paid.some((value,i)=>value<before[i]));
  const saved=s.serialize();
  const resumed=PeelSheet.restore(JSON.parse(JSON.stringify(saved)));
  assert.equal(resumed.held,null);
  assert.deepEqual(resumed.serialize().bonds,paid);
  assert(resumed.grab(pinned.u,pinned.v,0));
  assert.equal(resumed.move(pinned.u,pinned.v,1,{du:0,dv:0,width:180,height:126}).resistance,0);
  assert.deepEqual(resumed.serialize().bonds,paid);
  assert.equal(p.next(-.6).resistance,0,'withdrawing the pull unloads the tooth');
  assert(Math.abs(s.contact.u-p.u)<1e-7);
  s.release();
  assert.equal(p.next().resistance,0);
});

test('an ordinary or unprofiled surface tracks the target and weak gripping cannot start a catch',()=>{
  for(const [sample,grip] of [[()=>.32,1],[undefined,1],[()=>1.24,.66]]){
    const s=surface(sample),p=stroke(s);
    for(let i=0;i<14;i++){
      assert.equal(p.next(.6,grip).resistance,0);
      if(s.held)assert(Math.abs(s.contact.u-p.u)<1e-7);
    }
  }
});

test('tiny on-screen pulls at high zoom still advance a caught bond without a false slip',()=>{
  const s=surface(()=>1.24),p=stroke(s,700,.15);
  catchTooth(s,p);
  let released=false;
  for(let i=0;i<65;i++){
    const result=p.next();
    assert(s.held);
    if(!result.resistance){released=true;assert(Math.abs(s.contact.u-p.u)<1e-7);break;}
  }
  assert(released);
});
