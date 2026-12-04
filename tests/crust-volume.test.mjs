import assert from 'node:assert/strict';
import test from 'node:test';
import {STAGES} from '../stages.js';
import {crustDepthPx,FLAT_CAST_X,FLAT_CAST_Y,outlineFromAlpha} from '../crust-volume.js';
import {drawFallingChips} from '../falling-chips.js';

test('the nominal 2 mm section calibrates to each photograph and scales with camera magnification',()=>{
  for(const stage of STAGES){
    const photoWidth=670,span=photoWidth*stage.box.w;
    const mmPerCssPixel=stage.photoSpanMm/photoWidth;
    assert(Math.abs(crustDepthPx(span,stage.id)*mmPerCssPixel-2)<1e-8);
    assert(Math.abs(crustDepthPx(5*span,stage.id)-5*crustDepthPx(span,stage.id))<1e-8);
    const rim=crustDepthPx(span,stage.id)*Math.hypot(FLAT_CAST_X,FLAT_CAST_Y);
    assert(rim>.4*crustDepthPx(span,stage.id) && rim<.65*crustDepthPx(span,stage.id));
  }
});

test('a tumbling chip keeps its physical section when the face turns edge-on',t=>{
  const old=globalThis.Path2D;
  class Path {points=[];moveTo(x,y){this.points.push([x,y]);}lineTo(x,y){this.points.push([x,y]);}closePath(){};}
  globalThis.Path2D=Path;t.after(()=>{if(old)globalThis.Path2D=old;else delete globalThis.Path2D;});
  const w=50,h=30,rgba=new Uint8ClampedArray(w*h*4);
  for(let y=3;y<h-3;y++)for(let x=4;x<w-4;x++)rgba[4*(y*w+x)+3]=255;
  const depth=7.6,chip={x:0,y:0,left:0,top:0,w,h,depth,stageId:1,
    first:0,phase:0,spin:0,roll:Math.PI/2,frequency:0,flutter:0,vx:0,vy:0,
    outline:outlineFromAlpha(rgba,w,h),front:{},back:{}};
  const fills=[],ctx={save(){},restore(){},transform(){},fill(path){fills.push(path);},drawImage(){}};
  drawFallingChips(ctx,[chip],1000,2000);assert.equal(fills.length,2);
  const ys=fills[0].points.map(([x,y])=>y);
  const sideHeight=Math.max(...ys)-Math.min(...ys);
  assert(Math.abs(sideHeight-depth)<.05,`edge-on silhouette was ${sideHeight} for a ${depth} px section`);
});
