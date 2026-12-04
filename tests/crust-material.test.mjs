import assert from 'node:assert/strict';
import {test} from 'node:test';
import {detailedCrust,prepareCrustRelief} from '../crust-relief.js';

// A uniformly colored cutout isolates actual geometric relief from the photo's
// original lighting. Only the pixel operations used in the offline bake are needed.
function canvas() {
  const tile={};
  const copy=buffer=>({data:new Uint8ClampedArray(buffer)});
  const pen={
    drawImage(source){tile.pixels=source.pixels.slice();},
    getImageData(){return copy(tile.pixels);},
    createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)};},
    putImageData(image){tile.pixels=image.data;}
  };
  tile.getContext=()=>pen;
  return tile;
}

test('crust nodules have stable UV heights, shaded normals, a tapered edge and the original outline',t=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{value:{createElement:canvas},configurable:true});
  t.after(()=>{if(original)Object.defineProperty(globalThis,'document',original);else delete globalThis.document;});
  const size=96,pixels=new Uint8ClampedArray(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const distance=Math.hypot(x-48,y-48);
    pixels.set([54,32,33,distance<40?255:distance<41?80:0],(y*size+x)*4);
  }
  const source={width:size,height:size,pixels};
  const material=prepareCrustRelief(source,true,6);
  assert.equal(prepareCrustRelief(source,false,6),material);
  const tops=[],slopes=[],heights=[];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const k=(y*size+x)*4;
    assert.equal(material.top.pixels[k+3],pixels[k+3]);
    for(const layer of [material.lower,material.middle,material.upper])assert(layer.pixels[k+3]<=pixels[k+3]);
    if(Math.hypot(x-48,y-48)>30)continue;
    heights.push(material.thicknessAt(x/(size-1),y/(size-1)));
    tops.push(material.top.pixels[k]);slopes.push(material.raking.pixels[k]-material.top.pixels[k]);
  }
  assert(Math.max(...heights)-Math.min(...heights)>.32);
  assert(Math.max(...tops)-Math.min(...tops)>20);
  assert(Math.max(...slopes)-Math.min(...slopes)>20);
  assert(material.thicknessAt(7/(size-1),.5)<.5*Math.max(...heights));
  const next=prepareCrustRelief(source,false,8);
  assert.notDeepEqual(next.top.pixels,material.top.pixels);
  assert.deepEqual(prepareCrustRelief(source,false,6).top.pixels,material.top.pixels);
});

test('the new contour has stage-specific notches while retaining the area and registering color with alpha',t=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{value:{createElement:canvas},configurable:true});
  t.after(()=>{if(old)Object.defineProperty(globalThis,'document',old);else delete globalThis.document;});
  const size=128, source={width:size,height:size,pixels:new Uint8ClampedArray(size*size*4)};
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    if(Math.hypot(x-64,y-64)<47)source.pixels.set([72,35,28,255],4*(y*size+x));
  }
  function shape(pixels){
    let area=0,edge=0;
    const solid=i=>pixels[i*4+3]>96;
    for(let i=size;i<size*size;i++){
      if(solid(i))area++;
      edge+=Number(solid(i)!==solid(i-1))+Number(solid(i)!==solid(i-size));
      if(pixels[i*4+3])assert.deepEqual(Array.from(pixels.subarray(i*4,i*4+3)),[72,35,28]);
    }
    return {area,edge};
  }
  const oldShape=shape(source.pixels),tile=detailedCrust(source,3),newShape=shape(tile.pixels);
  assert.equal(detailedCrust(source,3),tile);
  assert(Math.abs(newShape.area/oldShape.area-1)<.1);
  assert(newShape.edge>1.1*oldShape.edge);
  assert.notDeepEqual(detailedCrust(source,6).pixels,tile.pixels);
  assert.deepEqual(detailedCrust(source,3).pixels,tile.pixels);
});
