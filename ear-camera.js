import {waxPose,waxHitDistance,waxLift,drawWaxContact} from './activity-ear.js';

const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n));
function smooth(a,b,x) { const t=clamp((x-a)/(b-a));return t*t*(3-2*t); }

// Only v29 drawer pieces use these rectangles. New games have a clean outer ear.
export const coatBands=[
  [.065,.092,.707,.390], [.065,.325,.758,.665], [.117,.599,.764,.904]
];
const coats=new Map(), loads=new Map();
function seam(row,x) {
  return (row===0?.357:.632)+.016*Math.sin(x*17+(row?4:0))+.007*Math.sin(x*37+row*2.4)+.003*Math.sin(93*x);
}
export async function prepareEarCoat(type,load) {
  if(!loads.has(type))loads.set(type,load(type).then(image=>{
    const sw=image.naturalWidth,sh=image.naturalHeight;
    const tiles=coatBands.map(([l,t,r,b],i)=>{
      const tile=document.createElement('canvas');tile.width=Math.ceil((r-l)*sw);tile.height=Math.ceil((b-t)*sh);
      const pen=tile.getContext('2d',{willReadFrequently:true});
      pen.setTransform(sw,0,0,sh,-l*sw,-t*sh);
      pen.beginPath();
      for(let k=0;k<=100;k++){const x=l+(r-l)*k/100,y=i?seam(i-1,x):t;k?pen.lineTo(x,y):pen.moveTo(x,y);}
      for(let k=100;k>=0;k--){const x=l+(r-l)*k/100;pen.lineTo(x,i<2?seam(i,x):b);}
      pen.closePath();pen.clip();pen.drawImage(image,0,0,1,1);
      return tile;
    });
    coats.set(type,tiles);
  }).catch(error=>{loads.delete(type);throw error;}));
  await loads.get(type);
}
const plugs=new Map();
export async function prepareEarPlug(type,load){
  if(plugs.has(type))return;
  const image=await load(type);
  if(plugs.has(type))return;
  const tile=document.createElement('canvas');
  tile.width=image.naturalWidth;tile.height=image.naturalHeight;
  const ctx=tile.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(image,0,0);
  plugs.set(type,{tile,data:ctx.getImageData(0,0,tile.width,tile.height).data});
}

export function drawLargeEarPiece(ctx,mark,w,h,variant,legacy){
  const image=legacy?coats.get(mark.material)?.[mark.legacyCoatBand]:plugs.get(mark.material)?.tile;
  if(!image)return;
  ctx.save();ctx.scale(w,h);
  if(variant){
    const chip=variant==='chip';
    ctx.translate(chip?-.25:.13,0);
    ctx.beginPath();ctx.moveTo(.10,-.51);
    for(let k=1;k<=25;k++)ctx.lineTo(.08+.032*Math.sin(k*.77)+.016*Math.sin(k*1.85),-.51+k*.041);
    ctx.lineTo(chip?.52:-.52,.52);ctx.lineTo(chip?.52:-.52,-.52);ctx.closePath();ctx.clip();
  }
  ctx.drawImage(image,-.5,-.5,1,1);ctx.restore();
}
function plugHit(mark,pose,tip,chipped,sizing) {
  const tile=plugs.get(mark.material);
  if(!tile)return Infinity;
  const dx=tip.x-pose.x,dy=tip.y-pose.y,c=Math.cos(pose.angle),s=Math.sin(pose.angle);
  const localX=(dx*c+dy*s)/pose.width-(chipped?.13:0),localY=(dy*c-dx*s)/pose.height;
  const tolerance=clamp(10*sizing,8,15)+(tip.hitPadding??0);
  const wx=tile.tile.width,hy=tile.tile.height;
  const ix=Math.round((localX+.5)*wx),iy=Math.round((localY+.5)*hy);
  const rx=Math.max(1,Math.ceil(tolerance*wx/pose.width)),ry=Math.max(1,Math.ceil(tolerance*hy/pose.height));
  if(ix< -rx||ix>=wx+rx||iy< -ry||iy>=hy+ry)return Infinity;
  let best=Infinity;
  for(let y=Math.max(0,iy-ry);y<Math.min(hy,iy+ry+1);y+=2){
    for(let x=Math.max(0,ix-rx);x<Math.min(wx,ix+rx+1);x+=2){
      if(tile.data[4*(y*wx+x)+3]<64 || (chipped&&x/wx>.60))continue;
      best=Math.min(best,Math.hypot((x-ix)/rx,(y-iy)/ry));
    }
  }
  return best;
}

// Each camera always approaches an anatomical landmark in the photograph.
// During a transition both lenses place the dark canal opening at the same
// screen coordinate. The outer ridges pass out of frame as magnification rises.
export function earView(plane,d,w,h,image) {
  const sw=image.naturalWidth,sh=image.naturalHeight;
  const fit=Math.min(Math.max(w/sw,h/sh),w/(sw*.88),h/(sh*.86));
  let scale,tx=.5,ty=.49,aimY=.50;
  if(plane==='outer'){
    scale=fit*Math.exp(3.72*Math.min(d,.52));
    const q=smooth(0,.31,d);tx=.5+.127*q;ty=.5+.008*q;
  }else if(plane==='entry'){
    scale=fit*Math.exp(2.15*(Math.min(d,.84)-.43));tx=.469;ty=.485;
  }else{
    const adjusted=Math.min(Math.max(w/sw,h/sh),w/(sw*.69),h/(sh*.76));
    scale=adjusted*Math.exp(1.14*(d-.81));tx=.495;ty=.50;
  }
  return {x:w*.5-tx*sw*scale,y:h*aimY-ty*sh*scale,w:sw*scale,h:sh*scale};
}
const edgeSamples=new WeakMap();
function paintPlate(ctx,img,v,w,h) {
  // When a landscape display extends past the photograph, extend only its
  // low-frequency edge colours. No other ear or ear opening is reflected.
  const right=v.x+v.w,bottom=v.y+v.h;
  if(v.x>0||v.y>0||right<w||bottom<h) {
    if(!edgeSamples.has(img)){
      const sample=document.createElement('canvas');sample.width=12;sample.height=18;
      sample.getContext('2d').drawImage(img,0,0,12,18);edgeSamples.set(img,sample);
    }
    const edge=edgeSamples.get(img), cols=[Math.max(v.x,0),v.w,Math.max(0,w-right)],
      rows=[Math.max(v.y,0),v.h,Math.max(0,h-bottom)];
    const ox=[0,v.x,right],oy=[0,v.y,bottom],sx=[0,0,11],sy=[0,0,17];
    for(let r=0;r<3;r++)for(let c=0;c<3;c++) {
      if((r!==1||c!==1)&&rows[r]>0&&cols[c]>0)
        ctx.drawImage(edge,sx[c],sy[r],c===1?12:1,r===1?18:1,ox[c],oy[r],cols[c],rows[r]);
    }
  }
  ctx.drawImage(img,v.x,v.y,v.w,v.h);
}
export function earDepthOpacity(mark,d) {
  const entry=smooth(.28,.47,d),canal=smooth(.59,.78,d);
  // The real membrane is on the canal plate. Its obstruction enters with
  // that same plate, so there is no glimpse of a clear drum behind the plug.
  if(mark.plug)return canal;
  const layer=mark.plane==='entry'?entry*(1-canal):canal;
  const radius=mark.plane==='entry'?.24:.28;
  return layer*(1-smooth(radius*.49,radius,Math.abs(d-mark.depth)));
}

export function createEarField(canvas,stage,photos,paintPiece,paintTool) {
  const ctx=canvas.getContext('2d');
  const marks=stage.targets;
  // Side-wall debris sits nearer the camera than the plug against the far rim.
  const drawOrder=marks.map((_,i)=>i).sort((a,b)=>Number(!!marks[b].plug)-Number(!!marks[a].plug));
  let d=0,w=0,h=0,dpr=0,sizing=1,views={},targets=[],geom=[];
  function project(force=false){
    const width=Math.max(1,canvas.clientWidth),height=Math.max(1,canvas.clientHeight),ratio=clamp(window.devicePixelRatio||1,1,2);
    if(!force&&w===width&&h===height&&dpr===ratio)return;
    w=width;h=height;dpr=ratio;sizing=clamp(Math.min(w,h)/380,.72,1.75);
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
      canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    }
    for(const [key,img] of Object.entries(photos))views[key]=earView(key,d,w,h,img);
    geom=marks.map(m=>{
      const view=views[m.plane],ref=earView(m.plane,m.depth,w,h,photos[m.plane]);
      const mag=view.w/ref.w;
      let width=m.w*sizing*mag,height=m.h*sizing*mag;
      if(m.plug){width=m.spanX*view.w;height=m.spanY*view.h;}
      return {...m,w:width/sizing,h:height/sizing};
    });
    targets=marks.map((m,i)=>{
      const v=views[m.plane];
      return {x:(v.x+m.x*v.w)/w,y:(v.y+m.y*v.h)/h,dirX:m.dirX,dirY:m.dirY,
        hitRadius:clamp(30*sizing,26,38),contactRadius:clamp(geom[i].h*.4*sizing,3,10)};
    });
  }
  function setDepth(value){if(!Number.isFinite(value))return;const next=clamp(value);if(next!==d){d=next;project(true);}}
  function visibility(i){
    project();const m=geom[i],t=targets[i];
    if(!m)return 0;
    const x=t.x*w,y=t.y*h,rx=m.w*sizing*.62+8,ry=m.h*sizing*.62+8;
    if(x+rx<0||y+ry<0||x-rx>w||y-ry>h)return 0;
    return earDepthOpacity(m,d);
  }
  function grip(i,p=0,chipped=false){
    project();const m=geom[i],t=targets[i];if(!m)return null;
    const lip=m.plug?m.w*.19:0;
    const lift=(m.plug?0:m.h*.25)+waxLift(m)*p;
    const off=lip-(chipped?m.w*.13:0);
    return {x:t.x+(m.dirX*lift+Math.cos(m.angle)*off)*sizing/w,
      y:t.y+(m.dirY*lift+Math.sin(m.angle)*off)*sizing/h};
  }
  function poseFor(i,p,chipped,held,tool){
    const at=grip(i,p,chipped);
    const m=geom[i], approach=m.plug?1+.09*p:1;
    return waxPose(m,sizing*approach,tool?tool.x:at.x*w,tool?tool.y:at.y*h,p,held);
  }
  function hitDistance(i,tip,p=0,chipped=false){
    if(visibility(i)<.50)return Infinity;
    const pose=poseFor(i,p,chipped),m=geom[i];
    return m.plug?plugHit(m,pose,tip,chipped,sizing):waxHitDistance(pose,tip,chipped,sizing);
  }
  function stamp(i,pose,variant){
    ctx.save();ctx.translate(pose.x,pose.y);ctx.rotate(pose.angle);
    paintPiece(ctx,{kind:'ear',index:i,level:stage.id,variant,canalSpecimen:true},pose.width,pose.height);ctx.restore();
  }
  function attached(i,p,chipped,held,tool){
    const pose=poseFor(i,p,chipped,held,tool),m=geom[i];
    if(m.plug){
      // The inward-curving wall surrounds the far face of the plug. A soft
      // contact shadow follows that fixed rim until the body comes free.
      const base=poseFor(i,0,chipped);
      ctx.save();ctx.translate(base.x,base.y+base.height*.025);ctx.rotate(base.angle);
      ctx.scale(base.width*.63,base.height*.61);
      const rim=ctx.createRadialGradient(0,0,.52,0,0,1);
      rim.addColorStop(0,'rgba(38,19,11,.57)');
      rim.addColorStop(.73,'rgba(48,24,14,.42)');rim.addColorStop(1,'rgba(53,27,14,0)');
      ctx.globalAlpha*=1-p;ctx.fillStyle=rim;ctx.fillRect(-1,-1,2,2);ctx.restore();
    }
    drawWaxContact(ctx,m,poseFor(i,0,chipped),pose,p,sizing,chipped);
    stamp(i,pose,chipped?'remainder':undefined);
  }
  function draw(frame={}){
    project();ctx.setTransform(dpr,0,0,dpr,0,0);
    const entry=smooth(.28,.47,d),canal=smooth(.59,.78,d);
    if(entry<1)paintPlate(ctx,photos.outer,views.outer,w,h);
    if(entry>0&&canal<1){ctx.save();ctx.globalAlpha=entry;paintPlate(ctx,photos.entry,views.entry,w,h);ctx.restore();}
    if(canal>0){ctx.save();ctx.globalAlpha=canal;paintPlate(ctx,photos.canal,views.canal,w,h);ctx.restore();}
    for(const i of drawOrder){
      const alpha=visibility(i);if(alpha<.005)continue;
      const a=frame.active?.index===i?frame.active:null, chip=!!frame.chipped?.[i],p=frame.progress?.[i]||0;
      ctx.save();ctx.globalAlpha=alpha;
      if(a?.detached&&frame.tool){
        if(a.variant==='chip')attached(i,0,true);
        const pose=poseFor(i,1,chip,a,frame.tool);
        if(a.variant==='chip'){pose.x=frame.tool.x;pose.y=frame.tool.y;}
        stamp(i,pose,a.variant);
      }else if(!frame.collected?.[i])attached(i,p,chip,a,a?frame.tool:null);
      ctx.restore();
    }
    if(frame.tool)paintTool(ctx,frame.tool,'ear');
  }
  project();
  return {get targets(){project();return targets;},get depth(){return d;},depthStops:marks.map(m=>m.depth),setDepth,depthVisibility:visibility,
    getGripPoint:grip,hitDistance,draw};
}
