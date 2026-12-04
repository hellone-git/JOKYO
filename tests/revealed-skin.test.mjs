import assert from 'node:assert/strict';
import test from 'node:test';
import {drawRevealedSkin} from '../healed-skin.js';

test('exposed skin follows released original material triangles through partial peel, restore and reset', t => {
  class TestPath {
    vertices = [];
    moveTo(x,y) { this.vertices.push([x,y]); }
    lineTo(x,y) { this.vertices.push([x,y]); }
    closePath() {}
  }
  const original = globalThis.Path2D;
  globalThis.Path2D = TestPath;
  t.after(() => {
    if (original) globalThis.Path2D = original;
    else delete globalThis.Path2D;
  });

  const clips = [], draws = [], image = {};
  const context = {
    save() {}, restore() {}, translate() {}, scale() {},
    clip(path) { clips.push(structuredClone(path.vertices)); },
    drawImage(...args) { draws.push(args); }
  };
  const sheet = {
    nodes: [
      {u:0,v:0,x:3,y:4}, {u:1,v:0,x:5,y:6},
      {u:0,v:1,x:7,y:8}, {u:1,v:1,x:9,y:10}
    ],
    triangles: [{i:[0,1,2],active:true,bond:.12}, {i:[1,3,2],active:true,bond:.9}]
  };
  const rect = {x:14,y:25,w:140,h:92};
  drawRevealedSkin(context,image,sheet,rect);
  assert.equal(draws.length,0);
  const reset = structuredClone(sheet);
  sheet.triangles[0].bond = 0;
  const save = structuredClone(sheet);
  drawRevealedSkin(context,image,sheet,rect);
  assert.deepEqual(clips.at(-1),[[0,0],[1,0],[0,1]]);
  drawRevealedSkin(context,image,sheet,rect);
  drawRevealedSkin(context,image,structuredClone(save),rect);
  assert.deepEqual(clips[0],clips[1]);
  assert.deepEqual(clips[1],clips[2]);
  assert.deepEqual(sheet,save);

  sheet.triangles[1].active = false;
  drawRevealedSkin(context,image,sheet,rect);
  assert.deepEqual(clips.at(-1),[[0,0],[1,0],[0,1],[1,0],[1,1],[0,1]]);
  drawRevealedSkin(context,image,reset,rect);
  assert.equal(draws.length,4);
  assert.deepEqual(draws[0],[image,0,0,1,1]);
});

test('skin pigmentation follows each island beyond the sprite crop and fades into clear skin',async t=>{
  const {createSkinSurfaces}=await import('../healed-skin.js');
  const width=96,height=64;
  const pixels=new Uint8ClampedArray(width*height*4);
  for(let y=18;y<47;y++)for(let x=0;x<85;x++){
    if(x<26||x>60)pixels[(y*width+x)*4+3]=255;
  }
  const old=Object.getOwnPropertyDescriptor(globalThis,'document');
  t.after(()=>{if(old)Object.defineProperty(globalThis,'document',old);else delete globalThis.document;});
  globalThis.document={createElement(){
    const canvas={getContext:()=>({
      drawImage(){},getImageData:()=>({data:pixels.slice()}),
      createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
      putImageData(img){canvas.pixels=img.data;}
    })};
    return canvas;
  }};
  const rim=createSkinSurfaces({width,height},4).rim;
  const pad=Math.round(rim.padX*width);
  const alpha=(x,y)=>rim.canvas.pixels[((y+pad)*rim.canvas.width+x+pad)*4+3];
  assert(alpha(-1,32)>30,'pigment must continue beyond a cropped silhouette');
  assert(alpha(26,32)>alpha(29,32));
  assert(alpha(60,32)>30,'the second island also has a rim');
  assert.equal(alpha(43,32),0,'clear skin between islands');
  assert.equal(alpha(10,32),0,'the exposed center keeps its own material');
  assert.equal(alpha(-pad,32),0,'no rectangular border');
  assert(new Set(Array.from({length:20},(_,i)=>alpha(26,21+i))).size>4);
});
