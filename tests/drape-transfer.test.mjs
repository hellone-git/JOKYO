import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captureDrape} from '../play.js';
import {PeelSheet} from '../physics.js';

function detachedFixture() {
  const w=12,h=9,mask=new Uint8Array(w*h).fill(1);
  const sheet=new PeelSheet({width:w,height:h,mask,seed:7});
  assert(sheet.grab(.43,.55));
  let released,grasp;
  for(let i=1;i<180&&!released;i++) {
    grasp=sheet.held;
    released=sheet.move(.43+i*.013,.55-i*.004,1).fragments[0];
    if(!released)sheet.tick(1/60);
  }
  assert(released?.drape,'the fixture must physically detach');
  return {sheet,grasp,fragment:{...released,triangles:released.triangles.map(t=>t.flat())}};
}

test('every vertex starts at its exact projected attached position and converges to the free piece',()=>{
  const {sheet,grasp,fragment}=detachedFixture();
  const rect={x:28,y:17,w:174,h:121};
  const gripUV=sheet.triangles[grasp.face].i.flatMap(id=>[sheet.nodes[id].u,sheet.nodes[id].v]);
  const face=fragment.triangles.findIndex(tri=>tri.every((uv,i)=>uv===gripUV[i]));
  const pin=fragment.drape.projected[face];
  const u=grasp.weights.reduce((sum,k,i)=>sum+k*pin[2*i],0);
  const v=grasp.weights.reduce((sum,k,i)=>sum+k*pin[2*i+1],0);
  const pose={x:rect.x+u*rect.w,y:rect.y+v*rect.h,grip:1};
  const bridge=captureDrape(sheet,fragment,fragment.drape,grasp,rect);
  const destination=(u,v)=>({x:(u-grasp.baseU)*115,y:(v-grasp.baseV)*92,z:.09});
  for(const progress of [0,.5,1]) {
    const tip={...pose,x:pose.x+38*progress,y:pose.y-17*progress};
    const frame=bridge.sample(rect,tip,progress,progress*.54,destination);
    const pins=frame.mesh.triangles[face].i.map(i=>frame.mesh.nodes[i]);
    const pinX=pins.reduce((sum,n,i)=>sum+grasp.weights[i]*n.x,0);
    const pinY=pins.reduce((sum,n,i)=>sum+grasp.weights[i]*(n.y-.42*n.z),0);
    assert(Math.abs(frame.rect.x+pinX*frame.rect.w-tip.x)<1e-8);
    assert(Math.abs(frame.rect.y+pinY*frame.rect.h-tip.y)<1e-8);
    assert.equal(frame.mesh.triangles.length,fragment.triangles.length);
    for(let i=0;i<frame.mesh.triangles.length;i++)for(let k=0;k<3;k++){
      const n=frame.mesh.nodes[frame.mesh.triangles[i].i[k]];
      const wx=frame.rect.x+n.x*frame.rect.w,wy=frame.rect.y+(n.y-.42*n.z)*frame.rect.h;
      assert(Number.isFinite(wx+wy+n.z));
      if(progress===0){
        assert(Math.abs(wx-(rect.x+fragment.drape.projected[i][k*2]*rect.w))<1e-8);
        assert(Math.abs(wy-(rect.y+fragment.drape.projected[i][k*2+1]*rect.h))<1e-8);
        assert(Math.abs(n.z-fragment.drape.heights[i][k])<1e-9);
      }else if(progress===1){
        assert(Math.abs(wx-tip.x-destination(n.u,n.v).x)<1e-8);
        assert(Math.abs(wy-tip.y-destination(n.u,n.v).y)<1e-8);
      }
    }
  }
});

test('the two sides of a torn corner keep their own positions during the handoff',()=>{
  const uv=[[0,0],[1,0],[1,1],[0,1],[0,0]];
  const faces=[[0,1,2],[4,2,3]];
  const sheet={width:1,height:1,nodes:uv.map(([u,v])=>({u,v})),
    triangles:faces.map(i=>({i})),edges:[]};
  const fragment={triangles:faces.map(ids=>ids.flatMap(i=>uv[i]))};
  const drape={vertexIds:faces,projected:[[0,0,1,0,1,1],[.2,.15,1,1,0,1]],
    heights:[[0,0,0],[.1,0,0]]};
  const grip={face:1,weights:[1,0,0],baseU:0,baseV:0};
  const rect={x:20,y:30,w:100,h:100},pose={x:40,y:45,grip:1};
  const transfer=captureDrape(sheet,fragment,drape,grip,rect);
  const frame=transfer.sample(rect,pose,0,0,()=>({x:0,y:0,z:0}));
  const corner=face=>frame.mesh.nodes[frame.mesh.triangles[face].i[0]];
  const material=corner(0),held=corner(1);
  assert.notEqual(material,held);
  assert.equal(frame.mesh.triangles[0].i[2],frame.mesh.triangles[1].i[1]);
  assert.equal(frame.rect.x+material.x*rect.w,20);
  assert.equal(frame.rect.x+held.x*rect.w,40);
  assert.equal(frame.rect.y+(held.y-.42*held.z)*rect.h,45);
});

test('final release rotates the free material about its exact grip and settles within 220 ms',t=>{
  const {sheet,grasp,fragment}=detachedFixture();
  const rect={x:20,y:40,w:160,h:95},pose={x:140,y:110,grip:1};
  const previous=Object.getOwnPropertyDescriptor(globalThis,'matchMedia');
  let reduce=false;
  Object.defineProperty(globalThis,'matchMedia',{value:()=>({matches:reduce}),configurable:true});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'matchMedia',previous);else delete globalThis.matchMedia;});
  const baseline=captureDrape(sheet,fragment,fragment.drape,grasp,rect);
  const horizontal=captureDrape(sheet,fragment,fragment.drape,grasp,rect,{x:1,y:0});
  const vertical=captureDrape(sheet,fragment,fragment.drape,grasp,rect,{x:0,y:1});
  reduce=true;
  const reduced=captureDrape(sheet,fragment,fragment.drape,grasp,rect,{x:1,y:0});
  const dest=(u,v)=>({x:(u-grasp.baseU)*150,y:(v-grasp.baseV)*80,z:.06});
  function points(bridge,time){
    const frame=bridge.sample(rect,pose,time/.54,time,dest);
    const pin=frame.mesh.contact,area=frame.rect;
    assert(Math.abs(area.x+pin.u*area.w-pose.x)<1e-8);
    assert(Math.abs(area.y+pin.v*area.h-pose.y)<1e-8);
    return frame.mesh.nodes.map(n=>[area.x+n.x*area.w,area.y+(n.y-.42*n.z)*area.h]);
  }
  for(const time of [0,.045,.22,.5]){
    const flat=points(baseline,time),right=points(horizontal,time),down=points(vertical,time);
    assert.deepEqual(points(reduced,time),flat);
    if(time===.045){
      const shift=other=>Math.max(...flat.map(([x,y],i)=>Math.hypot(x-other[i][0],y-other[i][1])));
      const displacement=Math.max(shift(right),shift(down));
      assert(displacement>.1 && displacement<4,`settling displacement ${displacement} px`);
      for(const pts of [right,down])for(let i=0;i<pts.length;i++){
        const distance=([x,y])=>Math.hypot(x-pose.x,y-pose.y);
        assert(Math.abs(distance(pts[i])-distance(flat[i]))<1e-7,'the freed chip must not stretch');
      }
    }else{assert.deepEqual(right,flat);assert.deepEqual(down,flat);}
  }
});
