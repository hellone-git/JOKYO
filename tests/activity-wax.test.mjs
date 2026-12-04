import assert from 'node:assert/strict';
import test from 'node:test';
import {waxPose,waxHitDistance,waxPeelProgress,waxExcursion,waxEdgePulse} from '../activity-ear.js';
import {ACTIVITY_STAGES} from '../activity-stages.js';

test('wet and dry wax keep physical width and height, and the jaw can hold the body as well as the lip',()=>{
  for(const {targets} of ACTIVITY_STAGES.ear) {
    for(const mark of targets) {
      const scale=1.15, start={x:117,y:254};
      const resting=waxPose(mark,scale,start.x,start.y,0);
      for(const [u,v] of [[0,0],[.41,.10],[-.39,-.10],[.04,.39]]){
        const dx=resting.width*u,dy=resting.height*v;
        const x=resting.x+dx*Math.cos(resting.angle)-dy*Math.sin(resting.angle);
        const y=resting.y+dx*Math.sin(resting.angle)+dy*Math.cos(resting.angle);
        assert.ok(waxHitDistance(resting,{x,y},false,scale)<=1);
        const held={gripOffset:{x:x-start.x,y:y-start.y},base:0};
        const picked=waxPose(mark,scale,x,y,0,held);
        assert.ok(Math.hypot(picked.x-resting.x,picked.y-resting.y)<.001);
        const moved=waxPose(mark,scale,x+50,y-31,.91,held);
        assert.equal(moved.width,resting.width);assert.equal(moved.height,resting.height);
      }
      assert.ok(waxHitDistance(resting,{x:resting.x+3*resting.width+30,y:resting.y},false,scale)>1);
    }
  }
});

test('wet wax stays pinned under a first pull and releases its contact patch in stages',()=>{
  const wet={w:42,h:22,material:'wet'},dry={...wet,material:'dry'};
  const progress=(m,work,base=0)=>waxPeelProgress(m,base,work,0,1);
  assert.ok(progress(wet,13)<.02);
  assert.ok(progress(dry,13)>progress(wet,13));
  assert.ok(progress(dry,50)<1);
  assert.equal(progress(dry,70),1);
  assert.ok(progress(wet,70)<1);
  assert.equal(progress(wet,100),1);
  const patchRelease=progress(wet,30)-progress(wet,21);
  const stuckAgain=progress(wet,40)-progress(wet,31);
  assert.ok(patchRelease>stuckAgain*3);
  assert.equal(waxEdgePulse(true,.05,.09),true);
  assert.equal(waxEdgePulse(true,.09,.10),false);
  assert.equal(waxEdgePulse(false,.05,.09),false);
  assert.equal(waxPeelProgress(wet,0,0,130,1),0);
  assert.ok(waxPeelProgress(wet,0,65,148,1)<1);
});

test('release work survives a saved partial pull and the rigid material barely travels during loading',()=>{
  for(const wet of [false,true]){
    const m={w:58,h:31,material:wet?'wet':'dry'};
    const empty=waxPeelProgress(m,0,10,0,1);
    const continued=waxPeelProgress(m,empty,34,0,1);
    assert.ok(Math.abs(waxPeelProgress(m,0,44,0,1)-continued)<1e-8);
    assert.ok(Math.abs(waxPeelProgress(m,empty,0,0,1)-empty)<1e-8);
    const shift=waxExcursion(m,0,empty,10,0,1);
    assert.ok(shift.x<4&&shift.x>0);
    assert.equal(shift.y,0);
    const remaining=waxExcursion(m,empty,continued,34,0,1);
    assert.ok(remaining.x>0&&remaining.x<13);
  }
});
