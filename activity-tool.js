import {CLOSED_SPACING, REST_SPACING, FINGER_OFFSET, TOOL_ANGLE, createToolGesture, jawGapForSpacing, gripForSpacing, drawTweezers} from './tweezers.js';

// All coordinates are CSS pixels in the play canvas. The contact geometry below
// is used by both input and drawing, even while a piece is under tension.
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const point=(x,y)=>({x,y});
const mid=(a,b)=>point((a.x+b.x)/2,(a.y+b.y)/2);

export const usesScabTweezers=kind=>kind==='ear'||kind==='nail'||kind==='hair';

export function fromTweezersPose(kind,pose,model) {
  const angle=pose.rotation+Math.PI/2, gap=jawGapForSpacing(pose.spacing);
  const nx=Math.cos(pose.rotation),ny=Math.sin(pose.rotation);
  const jawTips=[point(pose.x-nx*gap/2,pose.y-ny*gap/2),point(pose.x+nx*gap/2,pose.y+ny*gap/2)];
  const center=mid(...pose.contacts);
  return {...model,...pose,kind,angle,gap,span:pose.rawSpacing,center,midX:center.x,midY:center.y,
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

// A specimen can pull back on the jaws while both fingers continue moving.
// Keep the serrated cross-section centered on the fingers as the steel pivots.
export function aimAtContact(tool,contact) {
  const dx=tool.center.x-contact.x,dy=tool.center.y-contact.y;
  const reach=Math.hypot(dx,dy);
  const rotation=reach>.000001?Math.atan2(-dx,dy):tool.rotation;
  return fromTweezersPose(tool.kind,{...tool,...contact,rotation,reach},tool);
}

export function positionTool(kind,handles,model) {
  const pose=createToolGesture(model.leftHanded).pose(...handles,model);
  return fromTweezersPose(kind,pose,model);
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
  return restingTweezers(kind,width,height,{x,y},leftHanded,scale);
}

export function shiftTool(tool,dx,dy) {
  const handles=tool.handles.map(p=>point(p.x+dx,p.y+dy));
  if(usesScabTweezers(tool.kind))return fromTweezersPose(tool.kind,
    {...tool,x:tool.x+dx,y:tool.y+dy,contacts:handles},tool);
  return positionPads(handles,tool);
}

// Before applying touch deltas, choose which rail/pad is nearest each finger.
// This also handles either touchdown order, right or left handed.
export function matchHandles(touches,handles) {
  const distance=(p,q)=>(p.x-q.x)**2+(p.y-q.y)**2;
  if(touches.length===1) return [distance(touches[0],handles[0])<=distance(touches[0],handles[1])?0:1];
  return distance(touches[0],handles[0])+distance(touches[1],handles[1])<=
    distance(touches[0],handles[1])+distance(touches[1],handles[0])?[0,1]:[1,0];
}

export function drawActivityTool(ctx,tool,kind=tool?.kind) {
  if(tool && usesScabTweezers(kind))drawTweezers(ctx,tool);
}
