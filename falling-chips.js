import {outlineFromAlpha,contourWalls,paintWalls} from './crust-volume.js';

// Capture the actual deformed face and its silhouette once. During tumbling,
// the thin face foreshortens while the physical section rotates into view.
export function captureFallingChip(bounds,paint,velocity,dpr=1,depth=0,stageId=0) {
  const width=Math.max(1,bounds.right-bounds.left),height=Math.max(1,bounds.bottom-bounds.top);
  const scale=Math.min(2,dpr,480/Math.max(width,height));
  const surface=(w,h)=>{
    const c=document.createElement('canvas');c.width=w;c.height=h;return c;
  };
  const source=surface(Math.ceil(width*scale),Math.ceil(height*scale));
  const ctx=source.getContext('2d',{willReadFrequently:true});
  ctx.setTransform(scale,0,0,scale,-bounds.left*scale,-bounds.top*scale);
  paint(ctx);
  const pixels=ctx.getImageData(0,0,source.width,source.height).data;
  let left=source.width,top=source.height,right=-1,bottom=-1,weight=0,mx=0,my=0;
  for(let y=0,i=3;y<source.height;y++){
    for(let x=0;x<source.width;x++,i+=4){
      const alpha=pixels[i];
      if(!alpha)continue;
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=y;
      weight+=alpha;mx+=(x+.5)*alpha;my+=(y+.5)*alpha;
    }
  }
  if(!weight)return null;
  const w=right-left+1,h=bottom-top+1;
  const front=surface(w,h),back=surface(w,h);
  front.getContext('2d').drawImage(source,left,top,w,h,0,0,w,h);
  const underside=back.getContext('2d');
  underside.drawImage(front,0,0);underside.globalCompositeOperation='source-atop';
  underside.fillStyle='rgba(89,52,42,.49)';underside.fillRect(0,0,w,h);
  let outline=null;
  if(depth>0){
    const cropped=new Uint8ClampedArray(w*h*4);
    for(let row=0;row<h;row++){
      const k=4*((top+row)*source.width+left);
      cropped.set(pixels.subarray(k,k+w*4),row*w*4);
    }
    outline=outlineFromAlpha(cropped,w,h);
  }
  mx/=weight;my/=weight;
  const x=(left-mx)/scale,y=(top-my)/scale;
  const phase=2*Math.PI*Math.random(),direction=Math.random()<.5?-1:1;
  return {front,back,depth,stageId,outline,x:bounds.left+mx/scale,y:bounds.top+my/scale,
    left:x,top:y,w:w/scale,h:h/scale,
    vx:Math.max(-500,Math.min(500,velocity.x)),vy:Math.max(-340,Math.min(550,velocity.y)),
    spin:Math.max(-4,Math.min(4,velocity.spin||0))+direction*(1.7+Math.random()*1.7),
    roll:direction*(4.2+Math.random()*4),phase,flutter:7+Math.random()*9,frequency:4+Math.random()*3,
    first:null};
}

export function fallingPose(chip,age) {
  // Linear drag damps the inherited velocity. Gravity continues to accelerate
  // the center of mass until it approaches its terminal fall speed.
  const drag=1.34,dragFraction=-Math.expm1(-drag*age),travel=dragFraction/drag;
  const wind=(1-Math.exp(-age*3))*(Math.sin(chip.phase+age*chip.frequency)-Math.sin(chip.phase));
  const x=chip.x+chip.vx*travel+chip.flutter*wind;
  const y=chip.y+chip.vy*travel+790*(age-travel);
  const angle=chip.spin*age+wind*.19,roll=chip.roll*age+wind*.24;
  const ca=Math.cos(angle),sa=Math.sin(angle),edge=Math.cos(roll),shear=Math.sin(roll)*.16;
  const thickness=(edge<0?-1:1)*Math.max(Math.abs(edge),chip.depth ? .001 : .055);
  const vy=(1-dragFraction)*chip.vy+790*dragFraction;
  return {x,y,vy,a:ca,b:sa,c:ca*shear-sa*thickness,d:sa*shear+ca*thickness,back:edge<0,
    shear,edge:thickness,side:Math.sin(roll)*(chip.depth||0)};
}

export function drawFallingChips(ctx,chips,now,viewHeight) {
  let count=0;
  for(const chip of chips){
    if(chip.first===null)chip.first=now;
    const p=fallingPose(chip,Math.max(0,(now-chip.first)/1000));
    const y0=p.y+p.b*chip.left+p.d*chip.top;
    const top=y0+Math.min(0,p.b*chip.w)+Math.min(0,p.d*chip.h)+Math.min(0,p.a*p.side);
    if(top>viewHeight+1&&p.vy>=0)continue;
    if(chip.outline && Math.abs(p.side)>.16){
      ctx.save();ctx.transform(p.a,p.b,-p.b,p.a,p.x,p.y);
      const walls=contourWalls(chip.outline,(u,v)=>{
        const x=chip.left+u*chip.w,y=chip.top+v*chip.h;
        return {x:x+p.shear*y,y:p.edge*y,dx:0,dy:p.side};
      });
      paintWalls(ctx,walls,chip.stageId,chip.depth);ctx.restore();
    }
    ctx.save();ctx.transform(p.a,p.b,p.c,p.d,p.x,p.y);
    ctx.drawImage(p.back?chip.back:chip.front,chip.left,chip.top,chip.w,chip.h);ctx.restore();
    chips[count++]=chip;
  }
  chips.length=count;
}
