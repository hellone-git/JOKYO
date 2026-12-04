import assert from 'node:assert/strict';
import test from 'node:test';
import {PeelSheet} from '../physics.js';

function pullSheet(gauge,scale,grip,turn,returnLength) {
  const width=24,height=18,mask=new Uint8Array(width*height).fill(1);
  const sheet=new PeelSheet({width,height,mask,thicknessAt:()=>gauge});
  let u=.48,v=.47;
  const fragments=[];
  assert(sheet.grab(u,v,0));

  function leg(direction,distance,pressure=grip) {
    const samples=Math.ceil(distance/.006);
    const du=distance*Math.cos(direction)/samples,dv=distance*Math.sin(direction)/samples;
    for(let sample=0;sample<samples&&sheet.held;sample++){
      u+=du;v+=dv;
      const result=sheet.move(u,v,pressure,{du,dv,width:scale,height:scale*.75});
      fragments.push(...result.fragments);
    }
  }
  leg(0,.21);
  assert(sheet.held,'the initial straight movement should leave a gripped flap');
  assert(!sheet.edges.some(e=>e.broken));
  assert.equal(sheet.serialize().fractured,false);
  leg(turn,returnLength);
  return {sheet,fragments,leg};
}

test('an ordinary reversal, a change of heading, or a small correction under firm pressure leaves the sheet intact',()=>{
  for(const [gauge,scale,grip,angle,distance] of [
    [.32,130,1,Math.PI,.25], [.82,600,1.72,Math.PI/6,.22], [1.24,300,1.72,Math.PI,.018],
  ]){
    const {sheet,fragments}=pullSheet(gauge,scale,grip,angle,distance);
    assert.equal(sheet.serialize().fractured,false);
    assert(!sheet.edges.some(e=>e.broken));
    assert.deepEqual(fragments.map(f=>f.triangles.length),sheet.done?[sheet.total]:[]);
  }
});

test('tightening the grip well after a gentle reversal does not turn the current straight pull into a tear',()=>{
  const {sheet,fragments,leg}=pullSheet(.82,160,.95,Math.PI,.22);
  assert(sheet.held);
  leg(Math.PI,.25,1);
  assert.equal(sheet.serialize().fractured,false);
  assert(!sheet.edges.some(e=>e.broken));
  assert.deepEqual(fragments.map(f=>f.triangles.length),sheet.done?[sheet.total]:[]);
});

test('a sustained back-pull with fully closed jaws can separate the held flap while a bonded portion stays on the skin',()=>{
  for(const [gauge,scale] of [[.32,130],[.82,600],[1.24,300]]){
    const {sheet,fragments}=pullSheet(gauge,scale,1,Math.PI,.36);
    assert.equal(sheet.serialize().fractured,true);
    assert.equal(fragments.length,1);
    assert(!sheet.done);
    assert(sheet.triangles.some(t=>t.active&&t.bond>0));
    assert.equal(sheet.remaining+fragments[0].triangles.length,sheet.total);
  }
});

test('pressure above a fully closed grip cannot change adhesion, strain or the tear outcome',()=>{
  for(const reverse of [.025,.36]){
    const exact=pullSheet(.82,320,1,Math.PI,reverse);
    const tighter=pullSheet(.82,320,1.75,Math.PI,reverse);
    assert.deepEqual(tighter.sheet.serialize(),exact.sheet.serialize());
    assert.deepEqual(tighter.fragments,exact.fragments);
  }
});

test('sustained straight tension tears near a fork, hairpin or folded crease while a flat sheet holds',()=>{
  const width=24,height=24;
  for(const [shape,u,v,dx,dy] of [
    ['fork',.39,.35,0,-1],['hairpin',.31,.62,0,-1],
    ['fold',.6,.5,1,0],['flat',.6,.5,1,0]
  ]){
    const mask=Uint8Array.from({length:width*height},(_,i)=>{
      const x=i%width,y=Math.floor(i/width);
      if(shape==='fork')return y>=11 ? Math.abs(x-12)<=1 : Math.abs(Math.abs(x-12)-(11-y))<=1;
      if(shape==='hairpin')return y>=5&&y<=19&&x>=7&&x<=14&&(x<=8||x>=13||y>=18);
      return true;
    });
    let sheet=new PeelSheet({width,height,mask,thicknessAt:()=>.62});
    if(shape==='fold'){
      const saved=sheet.serialize();
      saved.positions=sheet.nodes.filter(n=>n.u<.5).map(n=>
        [n.id,.5+(.5-n.u)*.95,n.v,(.5-n.u)*.32]);
      saved.bonds=sheet.triangles.map((t,i)=>t.u<.5?0:saved.bonds[i]);
      sheet=PeelSheet.restore(saved);
    }
    assert(sheet.grab(u,v,0),shape);
    const fragments=[];
    for(let step=1;step<=64&&sheet.held;step++){
      const motion=sheet.move(u+.005*step*dx,v+.005*step*dy,1,
        {du:.005*dx,dv:.005*dy,width:180,height:180,directPinch:true});
      fragments.push(...motion.fragments);
      if(step<=8)assert(!sheet.fractured,'initial contact and small motions must hold');
    }
    assert.equal(sheet.fractured,shape!=='flat',shape);
    if(shape==='flat')continue;
    const seam=sheet.edges.filter(e=>e.broken);
    assert(seam.some(e=>{
      const t=sheet.triangles[e.f];
      if(shape==='fork')return Math.hypot(t.u-.5,t.v-11/24)<.12;
      if(shape==='hairpin')return t.u>6/24&&t.u<15/24&&Math.abs(t.v-18/24)<.12;
      return Math.abs(t.u-.5)<.06;
    }),shape+' should tear at its weak section');
    assert.equal(fragments.length,1);
    assert.equal(sheet.remaining+fragments[0].triangles.length,sheet.total);
    assert(sheet.triangles.some(t=>t.active&&t.bond>0));
  }
});
