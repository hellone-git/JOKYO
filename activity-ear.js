// A single rigid pose drives the photographed wax, its shadow and hit testing.
// Contact coordinates are in canvas CSS pixels, with x/y at the current jaws.
export function waxPose(mark, scale, x, y, progress, held) {
  const angle=mark.angle-.24*progress;
  const width=mark.w*scale, height=mark.h*scale;
  const lip=width*.19;
  let cx=x-Math.cos(angle)*lip, cy=y-Math.sin(angle)*lip;
  if(held?.gripOffset) {
    const rotation=-.24*(progress-(held.base||0));
    const cos=Math.cos(rotation), sin=Math.sin(rotation);
    const {x:dx,y:dy}=held.gripOffset;
    cx-=dx*cos-dy*sin;
    cy-=dx*sin+dy*cos;
  }
  return {x:cx,y:cy,angle,width,height};
}

export function waxHitDistance(pose,tip,chipped,scale) {
  const cos=Math.cos(pose.angle),sin=Math.sin(pose.angle);
  const dx=tip.x-pose.x,dy=tip.y-pose.y;
  // The remainder's stamped alpha mask occupies the left 62% of the piece.
  // A superellipse includes irregular corners and adds a little air around
  // the silhouette, so both the face and its lifted lip are easy to grip.
  const x=dx*cos+dy*sin+(chipped?.09*pose.width:0);
  const y=dy*cos-dx*sin;
  const padding=Math.max(8,Math.min(15,10.5*scale))+(tip.hitPadding??0);
  const rx=(chipped?.31:.50)*pose.width+padding;
  const ry=pose.height*.50+padding;
  return Math.pow(Math.pow(Math.abs(x)/rx,3.5)+Math.pow(Math.abs(y)/ry,3.5),1/3.5);
}

// Pull distance is the player's work against the wall. The photographed piece
// moves only as its contact area lets go, not by that entire input distance.
// Each pair is [fraction of required travel, fraction of surface released].
const dryPeel = [[0,0],[.17,.022],[.32,.32],[.61,.63],[.73,.66],[1,1]];
const strongWetPeel = [[0,0],[.27,.016],[.38,.28],[.53,.31],[.65,.57],[.82,.61],[.94,.86],[1,1]];
const wetPeel = [[0,0],[.23,.018],[.39,.30],[.52,.33],[.67,.62],[.80,.65],[.92,.88],[1,1]];

function interpolateWaxCurve(curve, value, axis) {
  if(value<=0)return 0;
  if(value>=1)return 1;
  let i=1;
  while(value>curve[i][axis])i++;
  const a=curve[i-1],b=curve[i],other=1-axis;
  const local=(value-a[axis])/(b[axis]-a[axis]);
  return a[other]+local*(b[other]-a[other]);
}

export function waxPeelProgress(mark, base, outward, side, scale) {
  if(outward<=0)return base;
  const wet=mark.material==='wet',curve=wet?(mark.tenacious?strongWetPeel:wetPeel):dryPeel;
  const area=Math.sqrt((mark.w||32)*(mark.h||18));
  const required=(wet?80:60)*scale*Math.min(1.17,.90+area/210);
  const alignment=outward/Math.hypot(outward,side);
  // Inverting the same curve lets a half-peeled deposit resume at its
  // current contact area rather than repeating the first sticking point.
  const work=interpolateWaxCurve(curve,base,1)+outward*(.74+.26*alignment)/required;
  const progress=interpolateWaxCurve(curve,work,0);
  return progress===1 && (alignment<.62 || outward<2*scale) ? Math.max(base,.965) : progress;
}

export function waxLift(mark) {
  const width=mark.w||32;
  return mark.material==='wet' ? Math.min(14,6+width*.12) : Math.min(18,8+width*.15);
}

export function waxExcursion(mark, base, progress, dx, dy, scale) {
  const length=Math.hypot(dx,dy);
  if(!length)return {x:0,y:0};
  // A minute rock under the closed jaws shows the grip taking load. The rest
  // of the displacement is earned by the peeling edge, including sticky stalls.
  const rock=Math.min(length*.045,scale*.88);
  const travel=Math.min(length,rock+Math.max(0,progress-base)*waxLift(mark)*scale);
  return {x:dx*travel/length,y:dy*travel/length};
}

export function waxEdgePulse(wet, previous, next) {
  const releases=wet?[.075,.36,.70]:[.10,.72];
  return releases.some(at=>previous<at && next>=at);
}

export function drawWaxContact(ctx, mark, attached, lifted, progress, scale, chipped) {
  const wet=mark.material==='wet', remaining=1-progress;
  ctx.save();
  // The contact patch stays on the wall and recedes towards the last bonded
  // edge. It is a diffuse footprint underneath the wax, never a strand.
  const back=Math.min(attached.height*.30,8*scale)*progress;
  ctx.translate(attached.x-mark.dirX*back,attached.y-mark.dirY*back+.6*scale);
  ctx.rotate(attached.angle);
  ctx.scale(attached.width*(chipped?.36:.55)*(.40+.60*remaining),
    attached.height*(wet?.57:.49)*(.38+.62*remaining));
  const contact=ctx.createRadialGradient(0,0,0,0,0,1);
  const alpha=(wet?.68:.54)*Math.pow(remaining,.65);
  contact.addColorStop(0,'rgba(72,40,20,'+alpha+')');
  contact.addColorStop(.61,'rgba(93,49,18,'+alpha*.70+')');
  contact.addColorStop(.85,'rgba(103,57,27,'+alpha*.29+')');
  contact.addColorStop(1,'rgba(103,57,27,0)');
  ctx.fillStyle=contact;ctx.fillRect(-1,-1,2,2);ctx.restore();
  if(progress<=0)return;
  ctx.save();ctx.translate(lifted.x+scale*1.3*progress,lifted.y+scale*(.9+3.3*progress));
  ctx.rotate(lifted.angle);ctx.scale(lifted.width*(chipped?.40:.53),lifted.height*.51);
  const raised=ctx.createRadialGradient(0,0,0,0,0,1);
  raised.addColorStop(0,'rgba(65,37,21,'+(.40*progress)+')');
  raised.addColorStop(.6,'rgba(65,37,21,'+(.15*progress)+')');
  raised.addColorStop(1,'rgba(65,37,21,0)');
  ctx.fillStyle=raised;ctx.fillRect(-1,-1,2,2);ctx.restore();
}
