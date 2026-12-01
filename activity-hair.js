// A photographed fiber is a rigid cutout. Its pore and skin move under the
// jaw, while its length, taper and curl are fixed throughout a pull.
const cellWidth=208, cellHeight=400, sourceRoot=370, sourceTip=12;
const sourceLength=sourceRoot-sourceTip;
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const materials = {
  dark: {cell:0,width:15,spine:[0,-.003,0,-.002,-.005,-.010,-.015,-.021,-.028,-.033,-.039,-.041,-.041,-.039,-.032,-.019,0]},
  coarse: {cell:1,width:26,spine:[0,-.003,-.003,-.004,-.006,-.008,-.008,-.009,-.010,-.013,-.016,-.017,-.019,-.015,-.011,-.008,0]},
  short: {cell:2,width:36,spine:[0,-.002,-.002,-.004,-.006,-.007,-.007,-.008,-.009,-.011,-.014,-.015,-.016,-.013,-.010,-.007,0]},
  bent: {cell:3,width:19,spine:[0,.005,.010,.014,.019,.026,.025,-.006,-.059,-.099,-.104,-.093,-.080,-.064,-.048,-.027,0]},
  curly: {cell:4,width:21,spine:[0,.009,.038,.075,.099,.096,.058,-.017,-.091,-.124,-.118,-.084,-.033,.017,.036,.031,0]},
  white: {cell:5,width:19,spine:[0,-.009,-.019,-.028,-.037,-.045,-.053,-.060,-.066,-.070,-.072,-.071,-.066,-.058,-.046,-.028,0]},
  'white-coarse': {cell:6,width:27,spine:[0,-.009,-.019,-.028,-.037,-.045,-.053,-.060,-.066,-.070,-.072,-.071,-.066,-.058,-.046,-.028,0]}
};

// Offsets are sampled on the *real alpha centerline* at equal longitudinal
// intervals from the pore to the tip, in units of exposed shaft length.
export function hairPoint(mark,index,root,scale,t) {
  const {spine}=materials[mark.material];
  const k=clamp(t,0,1)*(spine.length-1),lo=Math.floor(k),hi=Math.min(lo+1,spine.length-1);
  const flip=index%2 ? -1 : 1, span=mark.h*scale;
  const bend=(spine[lo]+(spine[hi]-spine[lo])*(k-lo))*span*flip;
  return {x:root.x+span*t*mark.dirX-bend*mark.dirY,y:root.y+span*t*mark.dirY+bend*mark.dirX};
}

export function hairHitDistance(mark,index,root,scale,tool) {
  const halfJaw=(tool.flatHalfWidth ?? 4.1*(tool.scale||scale));
  const tips=tool.jawTips;
  const center=tips?.length===2 ? {x:(tips[0].x+tips[1].x)/2,y:(tips[0].y+tips[1].y)/2} : tool;
  const thick=materials[mark.material].width*mark.h*scale/sourceLength;
  let best=Infinity;
  for(let i=0;i<=40;i++){
    const t=i/40, p=hairPoint(mark,index,root,scale,t);
    const dx=Math.max(0,Math.abs(center.x-p.x)-halfJaw);
    const radius=Math.max(.8,thick*.65*(1-.69*t))+.83*scale;
    best=Math.min(best,Math.hypot(dx,center.y-p.y)/radius);
  }
  return best;
}

// Both halves of the atlas share the same contact landmarks. The second row
// is the optically softened silhouette used for the shadow on the skin.
function stamp(ctx,image,mark,index,root,scale,showBulb,shadow) {
  const t=materials[mark.material], factor=scale*mark.h/sourceLength;
  const height=showBulb?cellHeight:sourceRoot;
  ctx.save();
  ctx.translate(root.x,root.y);
  ctx.rotate(Math.atan2(mark.dirY,mark.dirX)+Math.PI/2);
  ctx.scale(index%2 ? -factor : factor, factor);
  ctx.drawImage(image,t.cell*cellWidth,shadow?cellHeight:0,cellWidth,height,
    -cellWidth/2,-sourceRoot,cellWidth,height);
  ctx.restore();
}

export function drawHairSpecimen(ctx,image,mark,index,width,height) {
  const scale=height*.87/mark.h;
  const root={x:0,y:height*.395};
  const vertical={...mark,dirX:0,dirY:-1};
  ctx.save(); ctx.globalAlpha=.31;
  stamp(ctx,image,vertical,index,{x:.75,y:root.y+1.1},scale,true,true);
  ctx.restore();
  stamp(ctx,image,vertical,index,root,scale,true,false);
}

const textureWidth=120, sourceCrop=160;

// A displacement map advects the *photographed local pores*: displacement is
// strongest at the follicle and falls to zero at the unaltered outer boundary.
function skinSample(photo,mark){
  const tile=document.createElement('canvas');
  tile.width=tile.height=textureWidth;
  const c=tile.getContext('2d',{willReadFrequently:true});
  c.drawImage(photo,(mark.x??mark.u)*photo.width-sourceCrop/2,(mark.y??mark.v)*photo.height-sourceCrop/2,
    sourceCrop,sourceCrop,0,0,textureWidth,textureWidth);
  return {tile,c,source:c.getImageData(0,0,textureWidth,textureWidth).data,
    warped:c.createImageData(textureWidth,textureWidth), key:''};
}

function deformSkin(ctx,sample,root,shift,zoom,strain) {
  const w=textureWidth, half=w*.5, span=sourceCrop*zoom;
  const dx=Math.round(shift.x*w/span*3)/3,dy=Math.round(shift.y*w/span*3)/3;
  const q=Math.round(strain*32)/32;
  if (Math.abs(dx)+Math.abs(dy)<.15 && q<.01) return;
  const key=[dx,dy,q].join(',');
  if (sample.key!==key) {
    sample.key=key;
    const dst=sample.warped.data, src=sample.source;
    for(let y=0;y<w;y++){
      for(let x=0;x<w;x++){
        const off=(y*w+x)*4;
        const rx=(x-half-dx)/half, ry=(y-half-dy)/half, r2=rx*rx+ry*ry;
        const edge=1-r2, rim=1-((x-half)**2+(y-half)**2)/(half*half);
        if (edge<=0 || rim<=0){dst[off+3]=0;continue;}
        const inside=edge**3;
        const gain=1-q*.27*(rx*.65+ry)*inside+q*.075*inside;
        const sx=clamp(x-dx*inside,0,w-1.01),sy=clamp(y-dy*inside,0,w-1.01);
        const ix=Math.floor(sx),iy=Math.floor(sy),fx=sx-ix,fy=sy-iy,n=(iy*w+ix)*4;
        for(let k=0;k<3;k++){
          const a=src[n+k]+fx*(src[n+4+k]-src[n+k]);
          const b=src[n+w*4+k]+fx*(src[n+w*4+4+k]-src[n+w*4+k]);
          dst[off+k]=(a+fy*(b-a))*gain;
        }
        dst[off+3]=255*Math.min(1,edge*6,rim*6);
      }
    }
    sample.c.putImageData(sample.warped,0,0);
  }
  ctx.drawImage(sample.tile,root.x-span*.5,root.y-span*.5,span,span);
}

function pore(ctx,point,size,strain,direction) {
  ctx.save();
  ctx.translate(point.x,point.y);ctx.rotate(direction);ctx.scale(1+strain*.36,.78);
  const r=Math.max(1.2,size);
  const color=ctx.createRadialGradient(0,.15*r,0,0,0,r*2.6);
  color.addColorStop(0,'rgba(75,43,29,.72)');
  color.addColorStop(.19,'rgba(117,72,50,.42)');
  color.addColorStop(.4,'rgba(155,100,78,.19)');
  color.addColorStop(1,'rgba(173,106,81,0)');
  ctx.fillStyle=color;ctx.fillRect(-r*3,-r*3,r*6,r*6);ctx.restore();
}

export function createHairField(photo,atlas,marks) {
  const samples=new Map();
  function activeShift(frame,i,root,scale,view) {
    const a=frame.active;
    if (!a || a.index!==i || !frame.tool) return {x:0,y:0};
    const def=hairPoint(marks[i],i,root,scale,.73);
    const x=Number.isFinite(a.startX)?a.startX*view.width:def.x;
    const y=Number.isFinite(a.startY)?a.startY*view.height:def.y;
    return {x:frame.tool.x-x,y:frame.tool.y-y};
  }
  function skin(ctx,i,root,scale,view,frame) {
    const a=frame.active?.index===i ? frame.active : null;
    const pop=frame.recentPop?.index===i ? frame.recentPop : null;
    let shift, tension;
    if (a && !a.detached) {
      shift=activeShift(frame,i,root,scale,view);
      tension=clamp(a.tension ?? Math.hypot(shift.x,shift.y)/(12*scale),0,1);
    } else if(pop) {
      const age=Math.max(0,frame.time-pop.time);
      const decay=Math.exp(-age/54)*Math.cos(age/36);
      shift={x:pop.dx*decay,y:pop.dy*decay};
      tension=Math.abs(decay);
    } else return;
    if (tension<.008 && Math.abs(shift.x)+Math.abs(shift.y)<.1) return;
    if (!samples.has(i)) samples.set(i,skinSample(photo,marks[i]));
    deformSkin(ctx,samples.get(i),root,shift,view.zoom,tension);
    if (!a || a.detached) {
      const m=marks[i];
      pore(ctx,{x:root.x+shift.x,y:root.y+shift.y},m.w*scale*.35,tension,Math.atan2(m.dirY,m.dirX));
    }
  }
  function strand(ctx,i,root,scale,view,frame) {
    const a=frame.active?.index===i ? frame.active : null;
    if (frame.collected?.[i] && !a?.detached) return;
    const m=marks[i], shift=activeShift(frame,i,root,scale,view);
    const visibleRoot={x:root.x+shift.x,y:root.y+shift.y};
    const detached=Boolean(a?.detached), tension=clamp(a?.tension||0,0,1);
    if (!detached) pore(ctx,visibleRoot,m.w*scale*.43,tension,Math.atan2(m.dirY,m.dirX));
    ctx.save(); ctx.globalAlpha=detached?.25:.42;
    if (!detached) {
      // The root touches the skin. Only the raised end projects a longer shadow.
      const spread=(1.4+1.35*tension)*scale;
      const shearX=spread/(scale*m.h),shearY=shearX*1.6;
      const x=m.dirX,y=m.dirY;
      ctx.translate(visibleRoot.x,visibleRoot.y);
      ctx.transform(1+shearX*x,shearY*x,shearX*y,1+shearY*y,0,0);
      stamp(ctx,atlas,m,i,{x:0,y:0},scale,false,true);
    } else {
      stamp(ctx,atlas,m,i,{x:visibleRoot.x+2.8*scale,y:visibleRoot.y+3.6*scale},scale,true,true);
    }
    ctx.restore();
    stamp(ctx,atlas,m,i,visibleRoot,scale,detached,false);
  }
  return {skin,strand};
}
