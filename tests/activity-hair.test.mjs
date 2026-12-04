import assert from 'node:assert/strict';
import test from 'node:test';
import {ACTIVITY_STAGES} from '../activity-stages.js';
import {createHairField,drawHairSpecimen,hairPoint,hairHitDistance,hairPhotoLayout,hairReleasePose} from '../activity-hair.js';

test('a pulled hair keeps the same photographed shaft, taper and length through the root release',()=>{
  const atlas={},viewport={width:390,height:700},scale=viewport.width/380;
  const root={x:158,y:320};
  for(const stage of ACTIVITY_STAGES.hair) {
    const renderer=createHairField(null,atlas,stage.targets);
    for(const [index,mark] of stage.targets.entries()){
      const contact=hairPoint(mark,index,root,scale,.73), lengths=[], crops=[];
      const calls=[];
      const noop=()=>{};
      const ctx={save:noop,restore:noop,translate:noop,rotate:noop,transform:noop,fillRect:noop,
        createRadialGradient:()=>({addColorStop:noop}),
        scale:(x,y)=>{ctx.sy=y;},
        drawImage:(image,...args)=>{if(image===atlas && args[1]===0)calls.push({args,scale:ctx.sy});}};
      for(const [offset,detached] of [[0,false],[7,false],[22,true]]){
        const active={index,detached,startX:contact.x/viewport.width,startY:contact.y/viewport.height,tension:offset?1:0};
        renderer.strand(ctx,index,root,scale,viewport,{active,tool:{x:contact.x+offset,y:contact.y+offset}});
        const {args,scale:stampScale}=calls.findLast(call=>call.args[0]!==7*208);
        // The source tip and pore are at longitudinal pixels 12 and 370.
        lengths.push(358*stampScale);
        crops.push([args[0],args[2],args[6]]);
        assert.equal(args[3],370,'only the photographed external shaft is drawn from this cell');
        const sleeve=calls.filter(call=>call.args[0]===7*208);
        assert.equal(sleeve.length,detached?1:0);
        if(detached) assert.equal(sleeve[0].args[3],400,'a fully extracted follicle keeps the entire white sleeve');
      }
      assert.equal(calls.length,4);
      assert.ok(lengths.every(length=>Math.abs(length-mark.h*scale)<1e-7));
      assert.deepEqual(crops[1],crops[0]);assert.deepEqual(crops[2],crops[0]);
      for(let i=0;i<=16;i++){
        const at=hairPoint(mark,index,root,scale,i/16);
        assert.ok(hairHitDistance(mark,index,root,scale,{...at,scale})<=1);
      }
    }
  }
});


test('the translucent root emerges from the same pore, follows the rigid shaft, then appears in the drawer',()=>{
  const pop={time:1000,dx:5,dy:-8,exitX:3,exitY:-9,freeX:65,freeY:-107,released:false};
  const age=[0,42,88,125,175,275,340,360];
  const phases=age.map(ms=>hairReleasePose(pop,1000+ms,pop.freeX,pop.freeY));
  assert.equal(phases[0].reveal,0);
  assert.ok(phases[1].reveal>0 && phases[2].reveal>phases[1].reveal && phases[3].reveal>phases[2].reveal && phases[3].reveal<1);
  assert.equal(phases[4].reveal,1);
  for(let i=0;i<5;i++){
    const phase=phases[i],recoil=Math.exp(-age[i]/54)*Math.cos(age[i]/36);
    assert.ok(Math.abs(phase.x-phase.reveal*pop.exitX-pop.dx*recoil)<1e-6);
    assert.ok(Math.abs(phase.y-phase.reveal*pop.exitY-pop.dy*recoil)<1e-6);
  }
  assert.equal(phases[5].x,pop.freeX);
  assert.equal(phases[5].y,pop.freeY);
  assert.ok(phases[6].alpha>0 && phases[6].alpha<1);
  assert.equal(phases[7].alpha,0);
  const atlas={},draws=[],noop=()=>{};
  const ctx={save:noop,restore:noop,rotate:noop,translate:noop,scale:noop,
    drawImage:(image,...params)=>{if(image===atlas && params[1]===0)draws.push(params);}};
  drawHairSpecimen(ctx,atlas,ACTIVITY_STAGES.hair[0].targets[0],0,9,38);
  assert.equal(draws.length,2);
  assert.equal(draws[1][0],7*208,'same sleeve atlas as the plucked strand');
  assert.equal(draws[1][3],400);
  assert.equal(draws[1][7],112);
});

test('the ten regional portraits keep each follicle and recognizable anatomy on screen',()=>{
  const stages=ACTIVITY_STAGES.hair;
  assert.equal(new Set(stages.map(s=>s.image)).size,10);
  const regions=[['shin','すね',2],['forearm','前腕',2],['foot','足の甲',1],
    ['abdomen','腹',2],['axilla','脇',2],['knee','ひざ',1]];
  for(const [site,name,count] of regions) {
    const portraits=stages.filter(s=>s.image.includes('hair-'+site));
    assert.equal(portraits.length,count);
    assert.ok(portraits.every(s=>s.name.includes(name)));
  }

  const photo={width:764,height:1024};
  for(const stage of stages) {
    const [x0,y0,x1,y1]=stage.hairFrame;
    for(const mark of stage.targets) {
      assert.ok(x0<=mark.x && mark.x<=x1 && y0<=mark.y && mark.y<=y1);
    }
    for(const [w,h] of [[300,760],[390,710],[376,334],[820,320],[1280,720]]) {
      const {left,top,zoom}=hairPhotoLayout(photo,w,h,stage.hairFrame);
      assert.ok(left+x0*photo.width*zoom>=-1e-5 && left+x1*photo.width*zoom<=w+1e-5);
      assert.ok(top+y0*photo.height*zoom>=-1e-5 && top+y1*photo.height*zoom<=h+1e-5);
      const scale=Math.max(.72,Math.min(1.75,Math.min(w,h)/380));
      for(const [index,mark] of stage.targets.entries()) {
        const root={x:left+mark.x*photo.width*zoom,y:top+mark.y*photo.height*zoom};
        const tip=hairPoint(mark,index,root,scale,1);
        assert.ok(tip.x>=5 && tip.x<=w-5 && tip.y>=5 && tip.y<=h-5,
          stage.name+' at '+w+'×'+h+' must show a fully grippable fiber');
      }
    }
  }
});
