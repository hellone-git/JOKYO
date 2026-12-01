import {CLOSED_SPACING, REST_SPACING, FINGER_OFFSET, TOOL_ANGLE, createToolGesture, jawGapForSpacing, gripForSpacing, drawTweezers} from './tweezers.js';

// All coordinates are CSS pixels in the play canvas. The contact geometry below
// is used by both input and drawing, even while a piece is under tension.
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const point=(x,y)=>({x,y});
const mid=(a,b)=>point((a.x+b.x)/2,(a.y+b.y)/2);

export const usesScabTweezers=kind=>kind==='ear'||kind==='nail';

export function fromTweezersPose(kind,pose,model) {
  const angle=pose.rotation+Math.PI/2, gap=jawGapForSpacing(pose.spacing);
  const nx=Math.cos(pose.rotation),ny=Math.sin(pose.rotation);
  const jawTips=[point(pose.x-nx*gap/2,pose.y-ny*gap/2),point(pose.x+nx*gap/2,pose.y+ny*gap/2)];
  return {...model,...pose,kind,angle,gap,span:pose.rawSpacing,center:mid(...pose.contacts),
    handles:pose.contacts,jawTips};
}

function restingTweezers(kind,width,height,target,leftHanded,scale) {
  const {x,y}=target, rotation=leftHanded?-TOOL_ANGLE:TOOL_ANGLE, sign=leftHanded?-1:1;
  // Invert the original screen-edge projection so the first jaws meet the
  // indicated specimen even on a short or narrow play field.
  const offset=Math.max(0,Math.min(FINGER_OFFSET*Math.SQRT1_2,2*(leftHanded?x:width-x)/3,2*(height-y)/3));
  const center=point(x+sign*offset,y+offset), margin=3;
  const roomX=Math.max(0,Math.min(center.x,width-center.x)-margin);
  const roomY=Math.max(0,Math.min(center.y,height-center.y)-margin);
  const half=Math.min(REST_SPACING/2,Math.hypot(roomX,roomY));
  const dx=Math.min(roomX,half,Math.max(half*Math.SQRT1_2,Math.sqrt(Math.max(0,half*half-roomY*roomY))));
  const dy=sign*Math.sqrt(Math.max(0,half*half-dx*dx));
  const handles=[point(center.x-dx,center.y+dy),point(center.x+dx,center.y-dy)];
  const spacing=Math.max(CLOSED_SPACING,2*half);
  return fromTweezersPose(kind,{x,y,rotation,reach:offset/Math.SQRT1_2,spacing,rawSpacing:2*half,
    grip:gripForSpacing(spacing),contacts:handles},{leftHanded,scale,width,height,restSpan:REST_SPACING,closeSpan:CLOSED_SPACING});
}

export function positionTool(kind, handles, model, previousAngle=model.angle) {
  if(usesScabTweezers(kind)){
    const pose=createToolGesture(model.leftHanded).pose(...handles,model);
    return fromTweezersPose(kind,pose,model);
  }
  const [a,b]=handles, center=mid(a,b);
  const vx=b.x-a.x, vy=b.y-a.y, span=Math.hypot(vx,vy);
  let angle=span>3 ? Math.atan2(vx,-vy) : previousAngle;
  if(Math.cos(angle-previousAngle)<0)angle+=Math.PI;
  const ax=Math.cos(angle), ay=Math.sin(angle), nx=-ay, ny=ax;
  const x=center.x-ax*model.reach, y=center.y-ay*model.reach;
  const opening=clamp((span-model.closeSpan)/(model.restSpan-model.closeSpan),0,1.5);
  const gap=opening*12*model.scale;
  const sign=(a.x-center.x)*nx+(a.y-center.y)*ny<0?-1:1;
  const jawTips=[point(x+sign*nx*gap/2,y+sign*ny*gap/2),point(x-sign*nx*gap/2,y-sign*ny*gap/2)];
  return {...model,kind,x,y,angle,gap,span,handles,jawTips,center};
}

export function positionPads(pads,model) {
  const [a,b]=pads, center=mid(a,b);
  const gap=Math.hypot(b.x-a.x,b.y-a.y);
  // Each digit faces horizontally inward, irrespective of the line connecting
  // its tip to the other digit. Their independent y positions can differ.
  return {...model,...center,angle:Math.PI/2,gap,span:gap,handles:pads,jawTips:pads,padTips:pads,center};
}

export function getIdleTool(kind,width,height,target,leftHanded=false) {
  const scale=clamp(Math.min(width,height)/380,.72,1.32);
  const x=target?.x ?? width*.49, y=target?.y ?? height*.48;
  if(kind==='pimple') {
    const half=27*scale;
    return positionPads([point(x-half,y),point(x+half,y)],{kind,scale,angle:Math.PI/2});
  }
  if(usesScabTweezers(kind))return restingTweezers(kind,width,height,{x,y},leftHanded,scale);
  const restSpan=63*scale, closeSpan=restSpan*.56;
  const reach=Math.min(91*scale, Math.min(width,height)*.32);
  const preferred=leftHanded?Math.PI*.77:Math.PI*.23;
  // Pick the nearest comfortable orientation with room behind both handles.
  const candidates=[preferred, Math.PI-preferred, -preferred, preferred-Math.PI];
  let angle=preferred, best=Infinity;
  for(const candidate of candidates) {
    const ex=x+Math.cos(candidate)*(reach+38*scale), ey=y+Math.sin(candidate)*(reach+38*scale);
    const margin=restSpan/2+6*scale;
    const cut=Math.max(0,margin-ex,ex-width+margin)+Math.max(0,margin-ey,ey-height+margin);
    if(cut<best){best=cut;angle=candidate;}
  }
  const ax=Math.cos(angle), ay=Math.sin(angle);
  const mx=x+reach*ax,my=y+reach*ay;
  const handles=[point(mx-ay*restSpan/2,my+ax*restSpan/2),point(mx+ay*restSpan/2,my-ax*restSpan/2)];
  return positionTool(kind,handles,{scale,reach,restSpan,closeSpan,angle});
}

export function shiftTool(tool,dx,dy) {
  const handles=tool.handles.map(p=>point(p.x+dx,p.y+dy));
  if(usesScabTweezers(tool.kind))return fromTweezersPose(tool.kind,
    {...tool,x:tool.x+dx,y:tool.y+dy,contacts:handles},tool);
  return tool.kind==='pimple' ? positionPads(handles,tool) : positionTool(tool.kind,handles,tool);
}

// Before applying touch deltas, choose which rail/pad is nearest each finger.
// This also handles either touchdown order, right or left handed.
export function matchHandles(touches,handles) {
  const distance=(p,q)=>(p.x-q.x)**2+(p.y-q.y)**2;
  if(touches.length===1) return [distance(touches[0],handles[0])<=distance(touches[0],handles[1])?0:1];
  return distance(touches[0],handles[0])+distance(touches[1],handles[1])<=
    distance(touches[0],handles[1])+distance(touches[1],handles[0])?[0,1]:[1,0];
}

function metalBand(ctx,path,start,end,width,color,shadow=false) {
  const shade=ctx.createLinearGradient(start.x,start.y,end.x,end.y);
  for (const [n,t] of color) shade.addColorStop(n,t);
  ctx.strokeStyle=shade;ctx.lineWidth=width;ctx.lineJoin='round';ctx.lineCap='round';
  if(shadow){ctx.shadowColor='rgba(38,29,22,.31)';ctx.shadowBlur=2;ctx.shadowOffsetY=2;}
  ctx.stroke(path);
  if(shadow){ctx.shadowColor='transparent';ctx.shadowOffsetY=0;ctx.shadowBlur=0;}
}

export function drawActivityTool(ctx,tool,kind=tool?.kind) {
  if(!tool||kind==='pimple') return;
  if(usesScabTweezers(kind)){drawTweezers(ctx,tool);return;}
  const {angle,scale:s,reach,handles,jawTips}=tool;
  const ax=Math.cos(angle),ay=Math.sin(angle),nx=-ay,ny=ax;
  const tail=point(tool.center.x+ax*reach*.56,tool.center.y+ay*reach*.56);

  ctx.save();
  for(let i=0;i<2;i++){
    const sign=i===0?1:-1,h=handles[i],j=jawTips[i];
    const jawEnd=point(j.x+ax*reach*.25,j.y+ay*reach*.25);
    const bend=point(h.x+ax*reach*.31,h.y+ay*reach*.31);
    const rail=new Path2D();
    rail.moveTo(jawEnd.x,jawEnd.y);
    rail.quadraticCurveTo(h.x-ax*18*s,h.y-ay*18*s,h.x,h.y);
    const joint=point(tail.x+nx*sign*2*s,tail.y+ny*sign*2*s);
    rail.quadraticCurveTo(bend.x,bend.y,joint.x,joint.y);
    rail.lineTo(tail.x+ax*13*s,tail.y+ay*13*s);
    const width=9.4*s;
    const outside=point(h.x+nx*sign*width/2,h.y+ny*sign*width/2);
    const inside=point(h.x-nx*sign*width/2,h.y-ny*sign*width/2);
    metalBand(ctx,rail,outside,inside,width+1.1*s,[[0,'#55595a'],[1,'#535557']],true);
    const light=(nx*-.54+ny*-.84)*sign>0;
    const face=light?[[0,'#bfc5c6'],[.21,'#898f91'],[.39,'#f2f3eb'],[.59,'#aeb3b3'],[.82,'#7b8385'],[1,'#d1d4cf']]
      :[[0,'#7d8487'],[.24,'#b1b7b8'],[.39,'#dee1db'],[.65,'#858d8f'],[.83,'#62696b'],[1,'#aeb3b2']];
    metalBand(ctx,rail,jawEnd,tail,width,face);
    // Narrow brushed edges follow the rail as it bends; one picks up the
    // window light while the lower edge reflects the darker skin below it.
    ctx.save();ctx.translate(nx*sign*width*.28,ny*sign*width*.28);
    metalBand(ctx,rail,jawEnd,tail,1.25*s,[[0,'#8e9391'],[.32,'#f7f7ef'],[.63,'#afb4b1'],[1,'#e5e5df']]);
    ctx.translate(-nx*sign*width*.56,-ny*sign*width*.56);
    metalBand(ctx,rail,jawEnd,tail,.92*s,[[0,'#74797b'],[.46,'#52585b'],[.76,'#919596'],[1,'#686e70']]);
    ctx.restore();
    const jaw=new Path2D();
    const bevel=4.1*s;
    // A plucker has flat, skin-parallel contact faces, visibly distinct from
    // the fine, tapering surgical tweezers used for flakes and fibers.
    const tx=1,ty=0;
    jaw.moveTo(j.x-tx*bevel,j.y-ty*bevel);
    jaw.lineTo(j.x+tx*bevel,j.y+ty*bevel);
    jaw.lineTo(jawEnd.x+nx*width*.48,jawEnd.y+ny*width*.48);
    jaw.lineTo(jawEnd.x-nx*width*.48,jawEnd.y-ny*width*.48);
    jaw.closePath();
    const polish=ctx.createLinearGradient(j.x,j.y,jawEnd.x,jawEnd.y);
    polish.addColorStop(0,'#505858');polish.addColorStop(.12,'#e4e7e3');
    polish.addColorStop(.52,'#a2abaa');polish.addColorStop(1,'#d7dbd6');
    ctx.fillStyle=polish;ctx.fill(jaw);
    ctx.strokeStyle='#686d69';ctx.lineWidth=.7*s;ctx.stroke(jaw);
    ctx.beginPath();ctx.moveTo(j.x-bevel,j.y);ctx.lineTo(j.x+bevel,j.y);
    ctx.strokeStyle='#eff0e9';ctx.lineWidth=1.3*s;ctx.stroke();
    // Fine grip ridges mark precisely the two patches the fingers manipulate.
    for(let k=-4;k<=4;k++){
      const px=h.x+ax*k*2.45*s,py=h.y+ay*k*2.45*s;
      ctx.beginPath();ctx.moveTo(px-nx*width*.39,py-ny*width*.39);
      ctx.lineTo(px+nx*width*.39,py+ny*width*.39);
      ctx.strokeStyle=k%2?'rgba(77,82,80,.53)':'rgba(248,249,241,.70)';
      ctx.lineWidth=.9*s;ctx.stroke();
    }
  }
  ctx.restore();
}
