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
  const padding=Math.max(8,Math.min(15,10.5*scale));
  const rx=(chipped?.31:.50)*pose.width+padding;
  const ry=pose.height*.50+padding;
  return Math.pow(Math.pow(Math.abs(x)/rx,3.5)+Math.pow(Math.abs(y)/ry,3.5),1/3.5);
}
