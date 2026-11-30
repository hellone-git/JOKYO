import {STAGES} from './stages.js';

// Each photograph has its own estimated horizontal field of view at the skin
// plane. The source has no ruler. Once chosen, this scale stays with its UVs
// through camera zoom, cutting, tumbling and collection magnification.
export const NOMINAL_THICKNESS_MM=2;
export const FLAT_CAST_X=.15, FLAT_CAST_Y=.53;
export function crustDepthPx(fullSpriteWidth,stageId=1){
  const stage=STAGES[stageId-1]||STAGES[0];
  return fullSpriteWidth*NOMINAL_THICKNESS_MM/(stage.photoSpanMm*stage.box.w);
}

// A cached, subpixel alpha contour. A cutout can have several islands or
// holes. Their individual boundaries must remain visible even at an edge-on tilt.
export function outlineFromAlpha(rgba,w,h){
  const step=Math.max(1,Math.ceil(Math.max(w,h)/128)),cut=96,result=[];
  const alpha=(x,y)=>x<0||x>=w||y<0||y>=h?0:rgba[4*(y*w+x)+3];
  const emit=(x,y,a,b,c,d)=>{
    const crossings=[];
    if((a<cut)!==(b<cut))crossings.push(x+step*(cut-a)/(b-a),y);
    if((b<cut)!==(c<cut))crossings.push(x+step,y+step*(cut-b)/(c-b));
    if((c<cut)!==(d<cut))crossings.push(x+step*(cut-d)/(c-d),y+step);
    if((d<cut)!==(a<cut))crossings.push(x,y+step*(cut-a)/(d-a));
    for(let k=0;k+3<crossings.length;k+=4){
      result.push((crossings[k]+.5)/w,(crossings[k+1]+.5)/h,
        (crossings[k+2]+.5)/w,(crossings[k+3]+.5)/h);
    }
  };
  for(let y=-step;y<h;y+=step){
    let a=0,d=0;
    for(let x=-step;x<w;x+=step){
      const b=alpha(x+step,y),c=alpha(x+step,y+step);
      if((a<cut)!==(b<cut)||(a<cut)!==(c<cut)||(a<cut)!==(d<cut))emit(x,y,a,b,c,d);
      a=b;d=c;
    }
  }
  return Float32Array.from(result);
}

// `project` returns a point on the visible face and its thickness vector in
// the current drawing coordinates. At grazing angles the top collapses while
// the wall retains its height. All quads wind alike so adjacent strips unite.
export function wallPaths(){
  const wall=new Path2D(),lip=new Path2D();
  function panel(path,a,b,start,end){
    const ax=a.x+a.dx*start,ay=a.y+a.dy*start,bx=b.x+b.dx*start,by=b.y+b.dy*start;
    const cx=b.x+b.dx*end,cy=b.y+b.dy*end,dx=a.x+a.dx*end,dy=a.y+a.dy*end;
    path.moveTo(ax,ay);
    if((bx-ax)*(cy-ay)-(by-ay)*(cx-ax)>=0){path.lineTo(bx,by);path.lineTo(cx,cy);path.lineTo(dx,dy);}
    else{path.lineTo(dx,dy);path.lineTo(cx,cy);path.lineTo(bx,by);}
    path.closePath();
  }
  return {wall,lip,add(a,b){panel(wall,a,b,0,1);panel(lip,a,b,0,.32);}};
}

export function contourWalls(outline,project){
  const paths=wallPaths();
  for(let i=0;i<outline.length;i+=4)paths.add(project(outline[i],outline[i+1]),project(outline[i+2],outline[i+3]));
  return paths;
}

const pigments=new Map();
const pigmentPatterns=new WeakMap();

// Use a patch of this sprite's own photographic grain for the exposed inside.
// Mirror it across repeat boundaries and retain local luminance, fine fissures
// and small dry flecks. The walls stay darker than the upper clot.
export function prepareWallPigment(stageId,rgba,w,h,heights){
  if(pigments.has(stageId))return;
  let center=0;
  for(let i=1;i<heights.length;i++)if(heights[i]>heights[center])center=i;
  const cx=center%w,cy=Math.floor(center/w),size=80;
  const tile=document.createElement('canvas');tile.width=tile.height=size;
  const pen=tile.getContext('2d'),art=pen.createImageData(size,size);
  const signed=new Float32Array(size*size),color=new Float32Array(size*size);
  const half=Math.max(5,Math.min(28,Math.round(Math.min(w,h)*.075)));
  const at=(x,y)=>4*(Math.max(0,Math.min(h-1,y))*w+Math.max(0,Math.min(w-1,x)));
  let total=0;
  for(let y=0,i=0;y<size;y++)for(let x=0;x<size;x++,i++){
    const mx=Math.min(x,size-1-x),my=Math.min(y,size-1-y);
    const sx=cx-half+Math.round(mx*4*half/size),sy=cy-half+Math.round(my*4*half/size);
    let k=at(sx,sy);if(rgba[k+3]<96)k=at(cx,cy);
    const lum=rgba[k]*.46+rgba[k+1]*.37+rgba[k+2]*.17;
    signed[i]=lum;color[i]=rgba[k]-rgba[k+1];total+=lum;
  }
  const mean=total/signed.length;
  for(let y=0,i=0;y<size;y++)for(let x=0;x<size;x++,i++){
    const k=4*i,left=signed[y*size+(x+size-1)%size],above=signed[((y+size-1)%size)*size+x];
    const rough=(signed[i]-mean)*1.04+(signed[i]-(left+above)*.5)*.7;
    const hue=Math.min(10,color[i]*.20),fleck=Math.max(0,Math.min(7,(rough-4)*.30));
    art.data[k]=59+hue+rough+fleck;art.data[k+1]=32+rough*.72+fleck*.79;
    art.data[k+2]=31+rough*.66+fleck*.63;art.data[k+3]=255;
  }
  pen.putImageData(art,0,0);pigments.set(stageId,tile);
}

export function paintWalls(ctx,paths,stageId,depth){
  const tile=pigments.get(stageId);
  let ink=pigmentPatterns.get(ctx);
  if(tile && (!ink||ink.tile!==tile)){
    ink={tile,pattern:ctx.createPattern?.(tile,'repeat')};pigmentPatterns.set(ctx,ink);
  }
  if(ink?.pattern?.setTransform){
    const scale=Math.max(.18,Math.min(2.8,depth/42));
    ink.pattern.setTransform({a:scale,b:0,c:0,d:scale,e:0,f:0});
  }
  ctx.fillStyle=ink?.pattern||'#402320';ctx.fill(paths.wall);
  ctx.fillStyle='rgba(166,102,77,.12)';ctx.fill(paths.lip);
}
