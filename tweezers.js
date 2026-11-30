// Distances use CSS pixels so regripping never recalibrates the closed position.
// 79 CSS pixels is about two nominal CSS centimeters; hardware scale varies.
export const CLOSED_SPACING = 79;
export const REST_SPACING = 116;
export const FINGER_OFFSET = 81;
const CLOSED_TOLERANCE = 5;
const MIN_DIRECTION_SPACING = 11;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const tau = 2*Math.PI;
function softKnee(distance) {
  const d=Math.max(0,distance);
  return d-1.8*(1-Math.exp(-d/1.8));
}

export function gripForSpacing(spacing) {
  const wider=softKnee(spacing-CLOSED_SPACING-CLOSED_TOLERANCE);
  const tighter=softKnee(CLOSED_SPACING-CLOSED_TOLERANCE-spacing);
  return clamp(1 + .027*tighter - .020*wider, 0, 1.75);
}

function availableReach(midX,midY,nx,ny,bounds) {
  if(!bounds)return FINGER_OFFSET;
  // Shorten along the normal at the border. Clamping x/y independently would
  // rotate the tips away from the actual line joining the fingertips.
  let reach=FINGER_OFFSET;
  for(const [mid,normal,size] of [[midX,nx,bounds.width],[midY,ny,bounds.height]]){
    if(normal>1e-8)reach=Math.min(reach,(size-mid)/normal);
    if(normal< -1e-8)reach=Math.min(reach,-mid/normal);
  }
  return Math.max(0,reach);
}

export function createToolGesture() {
  let angle=0, orientation=1, hasDirection=false, nearCoincidence=false;
  function reset() { angle=0; orientation=1; hasDirection=false; nearCoincidence=false; }
  // Both contacts are supplied in the same pointer-ID order for the entire gesture.
  function pose(a,b,bounds) {
    const dx=b.x-a.x,dy=b.y-a.y,spacing=Math.hypot(dx,dy);
    if(spacing<MIN_DIRECTION_SPACING)nearCoincidence=true;
    else {
      if(!hasDirection){
        orientation=dx< -1e-8 || (Math.abs(dx)<=1e-8 && dy<0) ? -1:1;
        angle=Math.atan2(orientation*dy,orientation*dx);
      }else{
        // The axis has no distinguishable direction at coincidence. Choose the
        // branch nearest the previous attitude when the fingers separate again.
        if(nearCoincidence && orientation*(dx*Math.cos(angle)+dy*Math.sin(angle))<0)orientation*=-1;
        const raw=Math.atan2(orientation*dy,orientation*dx);
        angle+=raw-angle-tau*Math.round((raw-angle)/tau);
      }
      hasDirection=true; nearCoincidence=false;
    }
    const midX=(a.x+b.x)*.5,midY=(a.y+b.y)*.5;
    const nx=Math.sin(angle),ny=-Math.cos(angle);
    const reach=availableReach(midX,midY,nx,ny,bounds);
    return {x:midX+nx*reach,y:midY+ny*reach,midX,midY,spacing,rotation:angle,
            grip:gripForSpacing(spacing),contacts:orientation>0?[a,b]:[b,a]};
  }
  return {pose,reset};
}

export function toolPose(a,b,bounds) {
  return createToolGesture().pose(a,b,bounds);
}

function ghostFinger(ctx, x, y, side) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(side < 0 ? .88 : -.67);
  const fill = ctx.createLinearGradient(0, -15, 0, 99);
  fill.addColorStop(0, 'rgba(255,250,239,.57)');
  fill.addColorStop(.52, 'rgba(255,246,228,.34)');
  fill.addColorStop(1, 'rgba(255,246,228,0)');
  const contour = ctx.createLinearGradient(0, -15, 0, 98);
  contour.addColorStop(0, 'rgba(255,255,246,.94)');
  contour.addColorStop(1, 'rgba(255,255,246,0)');
  ctx.fillStyle = fill;
  ctx.strokeStyle = contour;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-17, 101);
  ctx.bezierCurveTo(-17, 63, -17, 27, -16, 6);
  ctx.bezierCurveTo(-16, -17, 4, -22, 14, -10);
  ctx.bezierCurveTo(18, -5, 17, 10, 17, 21);
  ctx.bezierCurveTo(15, 59, 16, 78, 22, 100);
  ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-9, 6); ctx.bezierCurveTo(-11,-11, 6,-17, 10,-6);
  ctx.quadraticCurveTo(13, 1, 10, 15);
  ctx.quadraticCurveTo(0, 21, -9, 15); ctx.closePath();
  ctx.stroke(); ctx.restore();
}

function steelArm(ctx, s, x, y, gap, flex) {
  const outer = Math.abs(x) + 4;
  const inner = Math.max(2.2, Math.abs(x) - 4);
  const mid = Math.max(1.5, y);
  const shoulder = Math.max(8, outer * .6 + flex);
  const tip = gap * .5;
  const p = new Path2D();
  p.moveTo(s*tip, 0);
  p.bezierCurveTo(s*(tip+.8),10, s*shoulder,mid*.38, s*outer,mid*.74);
  p.bezierCurveTo(s*(outer+1.2),mid*.92,s*(outer-.2),mid*1.04,s*(outer-.65),mid+6);
  p.bezierCurveTo(s*(outer*.90),Math.max(137,mid+20),s*6,171,s*3,179);
  p.quadraticCurveTo(0,185,0,177);
  p.bezierCurveTo(s*4,163,s*(inner-.2),Math.max(135,mid+14),s*inner,mid+4);
  p.bezierCurveTo(s*(inner+3),mid*.75,s*Math.max(tip+1.5,shoulder-5),mid*.43,s*(tip+.3),12);
  p.quadraticCurveTo(s*(tip-.3),3,s*tip,0);
  p.closePath();
  const steel=ctx.createLinearGradient(s*-4,0,s*(outer+2),4);
  for(const [t,c] of [[0,'#515b5d'],[.17,'#c6cecc'],[.31,'#fbfcf4'],[.48,'#bbc3c2'],[.68,'#707b7f'],[.86,'#c5cbc7'],[1,'#626e70']]) steel.addColorStop(t,c);
  ctx.fillStyle=steel;ctx.strokeStyle='#636c6c';ctx.lineWidth=.7;
  ctx.fill(p);ctx.stroke(p);
  ctx.save();ctx.clip(p);ctx.lineWidth=.8;
  for(let i=0;i<9;i++) {
    const level=mid-8+i*2.35;
    ctx.strokeStyle='rgba(61,73,75,.55)';
    ctx.beginPath();ctx.moveTo(s*(inner-4),level);ctx.lineTo(s*(outer+1),level+1);ctx.stroke();
    ctx.strokeStyle='rgba(244,246,235,.8)';
    ctx.beginPath();ctx.moveTo(s*(inner-4),level+1);ctx.lineTo(s*(outer+1),level+2);ctx.stroke();
  }
  ctx.restore();
}

export function drawTweezers(ctx, pose) {
  if(!pose || !Number.isFinite(pose.x) || !Number.isFinite(pose.y)) return;
  const {x,y,spacing=CLOSED_SPACING,rotation=0,ghost=false,alpha=1}=pose;
  const grip=gripForSpacing(spacing);
  const gap=clamp(softKnee(spacing-CLOSED_SPACING-CLOSED_TOLERANCE)*.48,0,37);
  const flex=Math.max(0,grip-1)*21;
  const c=Math.cos(rotation), sn=Math.sin(rotation);
  let contacts=[{x:-spacing/2,y:FINGER_OFFSET},{x:spacing/2,y:FINGER_OFFSET}];
  if(pose.contacts) {
    contacts=pose.contacts.map(p=>{
      const dx=p.x-x,dy=p.y-y;
      return {x:c*dx+sn*dy,y:-sn*dx+c*dy};
    });
    contacts.sort((a,b)=>a.x-b.x);
  }
  ctx.save();
  ctx.globalAlpha*=alpha;
  ctx.translate(x,y);ctx.rotate(rotation);
  for(let n=0;n<2;n++) {
    const s=n===0?-1:1;
    steelArm(ctx,s,contacts[n].x,contacts[n].y,gap,flex);
  }
  ctx.fillStyle='#a4aeaa';
  ctx.beginPath();ctx.moveTo(-4,174);ctx.quadraticCurveTo(0,179,4,174);
  ctx.quadraticCurveTo(1,186,-1,182);ctx.closePath();ctx.fill();
  if(ghost) for(let n=0;n<2;n++) ghostFinger(ctx,contacts[n].x,contacts[n].y,n===0?-1:1);
  ctx.restore();
}
