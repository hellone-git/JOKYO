// CSS centimeters are nominal and vary physically across devices. Ordinary
// grips close at a fixed finger spacing; only an over-wide start has an offset.
export const CLOSED_SPACING = 117;
export const REST_SPACING = 154;
export const MAX_SPACING = 189;
export const FINGER_OFFSET = 156;
export const TOOL_ANGLE = -Math.PI / 4;
const diagonalOffset = FINGER_OFFSET * Math.SQRT1_2;
const CLOSED_TOLERANCE = 5;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function softKnee(distance) {
  const d=Math.max(0,distance);
  return d-1.8*(1-Math.exp(-d/1.8));
}

const maxOpening=softKnee(MAX_SPACING-CLOSED_SPACING-CLOSED_TOLERANCE);
function openingFraction(spacing) {
  return clamp(softKnee(spacing-CLOSED_SPACING-CLOSED_TOLERANCE)/maxOpening,0,1);
}

export function jawGapForSpacing(spacing) {
  return 37*openingFraction(spacing);
}

export function gripForSpacing(spacing) {
  const tighter=softKnee(CLOSED_SPACING-CLOSED_TOLERANCE-spacing);
  const contact=(1-openingFraction(spacing))**1.5;
  return clamp(contact+.027*tighter,0,1.75);
}

const vibrateDevice = ms => {
  const device = globalThis.navigator;
  return typeof device?.vibrate === 'function' && device.vibrate(ms);
};
// A new Vibration API request replaces the motor's current pattern. Keep the
// closure click from interrupting sustained resistance on the same motor.
const activeResistance = new WeakMap();
function pulse(vibrate, duration) {
  try { return vibrate(duration) !== false; } catch { return false; }
}

export function createClosureHaptics(vibrate = vibrateDevice) {
  const lower = CLOSED_SPACING - CLOSED_TOLERANCE;
  const upper = CLOSED_SPACING + CLOSED_TOLERANCE;
  let latched = false, firstSample = true;
  function reset() {
    latched = false;
    firstSample = true;
  }
  function sample(spacing) {
    if (!Number.isFinite(spacing)) return;
    if (spacing >= upper + 8) latched = false;
    if (!latched && spacing <= upper) {
      latched = true;
      // Initially overcompressed fingers have already passed closure. Latch
      // them silently so opening back into the target band never gives a cue.
      if ((!firstSample || spacing >= lower) && !activeResistance.has(vibrate)) {
        pulse(vibrate, 12);
      }
    }
    firstSample = false;
  }
  return {sample, reset};
}

export function createResistanceHaptics(vibrate = vibrateDevice, timers = globalThis) {
  let current = null;
  function reset() {
    const run = current;
    if (!run) return;
    current = null;
    if (run.timer !== null) timers.clearTimeout(run.timer);
    if (activeResistance.get(vibrate) === run) {
      activeResistance.delete(vibrate);
      pulse(vibrate, 0);
    }
  }
  function sample(resisting) {
    if (!resisting) { reset(); return; }
    if (current) return;
    const run = {timer:null};
    current = run;
    if (!pulse(vibrate, 1000)) return;
    activeResistance.set(vibrate, run);
    // Renew before the segment expires, even if neither finger moves.
    function renew() {
      run.timer = null;
      if (activeResistance.get(vibrate) !== run) return;
      if (pulse(vibrate, 1000)) run.timer = timers.setTimeout(renew, 800);
    }
    run.timer = timers.setTimeout(renew, 800);
  }
  function finishPeel() {
    reset();
    // A short quiet interval separates the release tap from a running motor.
    pulse(vibrate, [0, 22, 24]);
  }
  return {sample, reset, finishPeel};
}

export function createToolGesture() {
  let openingOffset=null;
  function reset() { openingOffset=null; }
  function pose(a,b,bounds) {
    const rawSpacing=Math.hypot(b.x-a.x,b.y-a.y);
    // Calibrate only when the initial finger spacing is wider than the spring.
    if(openingOffset===null)openingOffset=Math.max(0,rawSpacing-MAX_SPACING);
    const spacing=clamp(rawSpacing-openingOffset,0,MAX_SPACING);
    const midX=(a.x+b.x)*.5,midY=(a.y+b.y)*.5;
    const x=bounds?clamp(midX,0,bounds.width):midX;
    const y=bounds?clamp(midY,0,bounds.height):midY;
    // Shorten equally on both axes near the left or top border, preserving 45°.
    const offset=bounds?Math.min(diagonalOffset,x,y):diagonalOffset;
    return {x:x-offset,y:y-offset,midX,midY,spacing,rawSpacing,reach:offset/Math.SQRT1_2,
            rotation:TOOL_ANGLE,grip:gripForSpacing(spacing),contacts:[a,b]};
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

// The arms and the U spring are a continuous bent strip. Each cross-section
// has two broad faces, two narrow faces, and four ground bevels. All coordinates
// below are in CSS pixels (including height above the skin).
const cachedTool = new WeakMap();
const viewX = .47, viewY = -.69;
const lerp = (a,b,t) => a+(b-a)*t;
const smooth = t => {t=clamp(t,0,1);return t*t*(3-2*t);};
function bezier(a,b,c,d,t) {
  const u=1-t;
  return u*u*u*a+3*u*u*t*b+3*u*t*t*c+t*t*t*d;
}
function rgb(lum,warm=0) {
  const ch=v=>Math.round(clamp(v,0,255));
  return `rgb(${ch(lum+warm*1.18)},${ch(lum+warm*.18)},${ch(lum-warm*.87)})`;
}
function normal(a,b,c) {
  const x=b.X-a.X,y=b.Y-a.Y,z=b.Z-a.Z;
  const dx=c.X-a.X,dy=c.Y-a.Y,dz=c.Z-a.Z;
  const nx=y*dz-z*dy,ny=z*dx-x*dz,nz=x*dy-y*dx;
  const len=Math.hypot(nx,ny,nz)||1;
  return {x:nx/len,y:ny/len,z:nz/len};
}
function metalLight(n,material) {
  const viewLength=Math.hypot(viewX,viewY,1);
  const vx=-viewX/viewLength,vy=-viewY/viewLength,vz=1/viewLength;
  const incidence=n.x*vx+n.y*vy+n.z*vz;
  const rx=2*incidence*n.x-vx,ry=2*incidence*n.y-vy,rz=2*incidence*n.z-vz;
  const sky=smooth((rz+.64)/1.38), az=rx*.79-ry*.61;
  // Reflections of the cool window, its dark frame and the warmer surface
  // under the tool give stainless steel its distinct moving bands.
  const windowBand=Math.exp(-((az+.36)**2)/.055);
  const windowEdge=Math.exp(-((az-.47)**2)/.023);
  const darkFrame=Math.exp(-((az+.04)**2)/.018);
  const broad=material===2||material===6;
  let value=103+sky*84+26*az+43*windowBand+36*windowEdge-20*darkFrame;
  if(material===6)value-=26;
  if(material===4)value+=30;
  if(!broad&&material!==0)value+=15+12*Math.pow(1-Math.max(0,incidence),3);
  return {value,warm:lerp(13.4,-6.4,sky),incidence};
}

function shoulderRadius(spacing,resting) {
  if(resting)return 21;
  // The pads span several centimetres on the glass. Only the change in pad
  // spacing opens the sprung steel; a closed instrument retains its narrow body.
  const change=spacing-CLOSED_SPACING;
  return Math.max(5,19.8 + change*(change>0?.21:.115));
}

function solidGeometry(spacing,reach,rotation,resting) {
  const c=Math.cos(rotation),s=Math.sin(rotation);
  const qx=c*viewX+s*viewY,qy=-s*viewX+c*viewY;
  const grip=gripForSpacing(spacing);
  const half=shoulderRadius(spacing,resting);
  const gap=jawGapForSpacing(spacing)*(resting?.17:1);
  const flex=resting?0:Math.max(0,grip-1)*26.2;
  const heelRadius=resting?half*.67:clamp(14.2+(spacing-CLOSED_SPACING)*.022,11.7,17);
  // Moving the contact band toward the jaws does not shorten the actual steel.
  // Only a grip at the edge of the screen compresses the front projection.
  const tailLength=(resting?301:295)-FINGER_OFFSET;
  const height=resting?33.4:28.3;
  const gauge=1.63;
  const stations=[];
  const front=(side,t)=>{
    const root=gap*.5+.17;
    return {x:side*bezier(root,root+(half-root)*.28+flex,half+flex*.44,half,t),
      y:bezier(0,reach*.28,reach*.68,reach,t), f:t, a:t*reach,
      height:height*(.018+.982*(1-Math.pow(1-t,1.65))),
      rise:.22+(reach*.075+5.8)*t,
      gauge:gauge*(.11+.89*smooth(t*2.4)),roll:side*(-.13+.20*t-.14*grip/1.75)};
  };
  const back=(side,t)=>({
    x:side*bezier(half,Math.max(heelRadius+.7,half-flex*.17),lerp(half,heelRadius,.55),heelRadius,t),
    y:reach+tailLength*t,f:1+t,a:reach+tailLength*t,
    height:height*(1-.12*smooth(t)),rise:reach*.075+6.02+7*smooth(t),
    gauge,roll:side*(-.02+.15*Math.sin(Math.PI*t))*(1-t)
  });
  const left=[],right=[];
  for(const [side,arm] of [[-1,left],[1,right]]){
    for(let n=0;n<=12;n++)arm.push(front(side,n/12));
    for(let n=1;n<=9;n++)arm.push(back(side,n/9));
  }
  stations.push(...left);
  const end=left[left.length-1],centerY=reach+tailLength;
  for(let j=1;j<14;j++){
    const a=Math.PI*(1-j/14);
    stations.push({...end,x:heelRadius*Math.cos(a),y:centerY+heelRadius*Math.sin(a),
      f:2.1,a:Infinity,roll:0});
  }
  stations.push(...right.reverse());
  // Construct 3D sections about the prescribed on-screen central curve.
  // Inverting the camera shear at the center keeps both grip faces on the fingers.
  for(let i=0;i<stations.length;i++){
    const p=stations[i],prev=stations[Math.max(0,i-1)],next=stations[Math.min(stations.length-1,i+1)];
    let tx=next.x-prev.x-qx*(next.rise-prev.rise);
    let ty=next.y-prev.y-qy*(next.rise-prev.rise);
    const tl=Math.hypot(tx,ty)||1;tx/=tl;ty/=tl;
    const nx=-ty,ny=tx,g=p.gauge,h=p.height*.5;
    const across=Math.min(g*.47,.86),vertical=Math.min(h*.36,1.45);
    const cr=Math.cos(p.roll),sr=Math.sin(p.roll);
    const cx=p.x-qx*p.rise,cy=p.y-qy*p.rise;
    const section=[[-g+across,-h],[g-across,-h],[g,-h+vertical],[g,h-vertical],
      [g-across,h],[-g+across,h],[-g,h-vertical],[-g,-h+vertical]];
    p.ring=section.map(([l,v])=>{
      const n=l*cr+v*sr,z=p.rise-l*sr+v*cr;
      const lx=cx+nx*n,ly=cy+ny*n,X=c*lx-s*ly,Y=s*lx+c*ly;
      return {X,Y,Z:z,x:X+viewX*z,y:Y+viewY*z};
    });
  }
  return {stations,reach,height};
}

function polygon(ctx,pts,bleed=0) {
  let mx=0,my=0;
  if(bleed){for(const p of pts){mx+=p.x;my+=p.y;}mx/=pts.length;my/=pts.length;}
  ctx.beginPath();
  for(let i=0;i<pts.length;i++){
    const p=pts[i],dx=p.x-mx,dy=p.y-my,d=bleed/(Math.hypot(dx,dy)||1);
    const x=p.x+dx*d,y=p.y+dy*d;
    if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
  }
  ctx.closePath();ctx.fill();
}
function pointBetween(a,b,t){return {x:lerp(a.x,b.x,t),y:lerp(a.y,b.y,t)};}

function renderMetal(ctx,geo) {
  const {stations,reach}=geo;
  const faces=[],shadowBands=[new Path2D(),new Path2D(),new Path2D()];
  for(let i=0;i<stations.length-1;i++){
    const p=stations[i],q=stations[i+1];
    // Project the actual upper/lower section along the light onto the ground.
    // A broad, softly feathered shadow develops only where the material rises.
    const cast=k=>({x:k.X+k.Z*.39,y:k.Y+k.Z*.53});
    const castA=p.ring.map(cast),castB=q.ring.map(cast);
    const gx=(castB[0].x-castA[0].x),gy=(castB[0].y-castA[0].y);
    const extremes=verts=>{
      let least=Infinity,most=-Infinity,low,high;
      for(const v of verts){const key=-gy*v.x+gx*v.y;if(key<least){least=key;low=v;}if(key>most){most=key;high=v;}}
      return [low,high];
    };
    const [pa,pb]=extremes(castA),[qa,qb]=extremes(castB);
    const sh=shadowBands[p.rise<6?0:p.rise<16?1:2];
    sh.moveTo(pa.x,pa.y);sh.lineTo(qa.x,qa.y);sh.lineTo(qb.x,qb.y);sh.lineTo(pb.x,pb.y);sh.closePath();
    for(let j=0;j<8;j++){
      const a=p.ring[j],b=p.ring[(j+1)%8],d=q.ring[j],e=q.ring[(j+1)%8];
      const light=metalLight(normal(a,b,d),j);
      if(light.incidence<.008)continue;
      const dep=k=>-viewX*k.X-viewY*k.Y+k.Z;
      faces.push({pts:[a,d,e,b],light,j,p,q,depth:(dep(a)+dep(b)+dep(d)+dep(e))*.25});
    }
  }
  ctx.save();ctx.lineJoin='round';
  for(let i=0;i<3;i++){
    ctx.fillStyle=['rgba(62,43,34,.16)','rgba(66,45,35,.09)','rgba(72,49,38,.06)'][i];
    ctx.shadowColor=['rgba(49,36,27,.35)','rgba(55,37,30,.44)','rgba(56,39,32,.54)'][i];
    ctx.shadowBlur=[1.7,4.8,8.3][i];ctx.fill(shadowBands[i]);
  }
  ctx.restore();
  faces.sort((a,b)=>a.depth-b.depth);
  // Fill the connected solid once under the shaded faces, so the painted skin
  // cannot leak between adjacent antialiased sections at shallow angles.
  const body=new Path2D();
  for(const face of faces){
    const [a,b,c,d]=face.pts;body.moveTo(a.x,a.y);body.lineTo(b.x,b.y);
    body.lineTo(c.x,c.y);body.lineTo(d.x,d.y);body.closePath();
  }
  ctx.fillStyle='#797973';ctx.fill(body);
  for(const {pts,light,j,p,q} of faces){
    const [a,d,e,b]=pts;
    const isBroad=j===2||j===6;
    if(isBroad){
      // Metal lamination and the window grazing the top crease. The main
      // brushed face is darker in the throat of the U than on the outer arm.
      const bottom=j===2?pointBetween(a,d,.5):pointBetween(b,e,.5);
      const top=j===2?pointBetween(b,e,.5):pointBetween(a,d,.5);
      const tx=d.x+e.x-a.x-b.x,ty=d.y+e.y-a.y-b.y,length=Math.hypot(tx,ty)||1;
      const nx=-ty/length,ny=tx/length;
      const breadth=(top.x-bottom.x)*nx+(top.y-bottom.y)*ny;
      const band=ctx.createLinearGradient(bottom.x,bottom.y,bottom.x+nx*breadth+.0001,bottom.y+ny*breadth);
      band.addColorStop(0,rgb(light.value-17,light.warm+3));
      band.addColorStop(.18,rgb(light.value-8,light.warm+3));
      band.addColorStop(.67,rgb(light.value+8,light.warm));
      band.addColorStop(1,rgb(light.value+29,light.warm-3));ctx.fillStyle=band;
    } else ctx.fillStyle=rgb(light.value,light.warm);
    if(isBroad){
      const length=Math.hypot(d.x-a.x,d.y-a.y)||1;
      const dx=(d.x-a.x)*.46/length,dy=(d.y-a.y)*.46/length;
      polygon(ctx,[{x:a.x-dx,y:a.y-dy},{x:d.x+dx,y:d.y+dy},
        {x:e.x+dx,y:e.y+dy},{x:b.x-dx,y:b.y-dy}],.10);
    }else polygon(ctx,pts,.19);
    if(!isBroad)continue;
    // Small longitudinal brushing follows the bend, including its return end.
    ctx.lineWidth=.43;ctx.strokeStyle='rgba(251,249,235,.12)';
    for(const along of [.18,.37,.68,.86]){
      const u=pointBetween(a,b,along),v=pointBetween(d,e,along+.004);
      ctx.beginPath();ctx.moveTo(u.x,u.y);ctx.lineTo(v.x,v.y);ctx.stroke();
    }
    if(j!==2||!Number.isFinite(p.a+q.a)||Math.abs(q.a-p.a)<.001)continue;
    // Recessed transverse grooves, cut into the broad metal and stopping at
    // both bevels. Their two small facets catch different amounts of light.
    for(let k=-6;k<=6;k++){
      const pos=reach+k*3.16,frac=(pos-p.a)/(q.a-p.a);
      if(frac<0||frac>=1)continue;
      const f2=f=>clamp(f,0,1);
      const qu=(f,v)=>pointBetween(pointBetween(a,d,f2(f)),pointBetween(b,e,f2(f)),v);
      const w=1/Math.abs(q.a-p.a);
      ctx.fillStyle='rgba(44,39,35,.64)';
      polygon(ctx,[qu(frac-.55*w,.075),qu(frac+.45*w,.075),qu(frac+.45*w,.94),qu(frac-.55*w,.94)]);
      ctx.fillStyle='rgba(253,244,219,.72)';
      polygon(ctx,[qu(frac+.45*w,.085),qu(frac+.95*w,.085),qu(frac+.95*w,.93),qu(frac+.45*w,.93)]);
    }
  }
  // Finely ground blunt ends remain distinct even when the two jaw faces meet.
  for(const station of [stations[0],stations[stations.length-1]]){
    ctx.fillStyle='#a4a9a5';polygon(ctx,station.ring);
  }
}

function renderToolStamp(target,spacing,reach,angle,rest,scale,density) {
  const geometry=solidGeometry(spacing,reach,angle,rest);
  let minX=0,minY=0,maxX=0,maxY=0;
  for(const p of geometry.stations)for(const v of p.ring){
    for(const [x,y] of [[v.x,v.y],[v.X+v.Z*.39,v.Y+v.Z*.53]]){
      minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
    }
  }
  const pad=11,unit=density*scale,x=Math.floor((minX-pad)*unit),y=Math.floor((minY-pad)*unit);
  const px=Math.ceil((maxX+pad)*unit)-x,py=Math.ceil((maxY+pad)*unit)-y;
  if(!target.surface)target.surface=document.createElement('canvas');
  const tile=target.surface;
  if(tile.width<px||tile.width>px+128)tile.width=Math.ceil(px/32)*32;
  if(tile.height<py||tile.height>py+128)tile.height=Math.ceil(py/32)*32;
  const pen=tile.getContext('2d');
  pen.setTransform(1,0,0,1,0,0);pen.clearRect(0,0,tile.width,tile.height);
  pen.setTransform(unit,0,0,unit,-x,-y);
  renderMetal(pen,geometry);
  target.x=x/density;target.y=y/density;target.px=px;target.py=py;
}

export function drawTweezers(ctx,pose) {
  if(!pose||!Number.isFinite(pose.x+pose.y))return;
  const rest=!!pose.atRest;
  const spacing=clamp(pose.spacing??CLOSED_SPACING,0,MAX_SPACING);
  const angle=TOOL_ANGLE,reach=clamp(pose.reach??FINGER_OFFSET,0,FINGER_OFFSET);
  const scale=clamp(pose.displayScale??1,.15,2.5);
  const density=clamp(Math.hypot(ctx.getTransform().a,ctx.getTransform().b)||1,1,1.75);
  let stamp=cachedTool.get(ctx);
  if(!stamp){stamp={};cachedTool.set(ctx,stamp);}
  const key=[Math.round(spacing*9),Math.round(reach*9),rest?1:0,scale,density].join('/');
  if(stamp.key!==key){
    stamp.bitmap?.close?.();stamp.bitmap=null;stamp.repeats=0;
    renderToolStamp(stamp,spacing,reach,angle,rest,scale,density);stamp.key=key;
  }else if(++stamp.repeats===4 && typeof createImageBitmap==='function'){
    createImageBitmap(stamp.surface,0,0,stamp.px,stamp.py).then(bitmap=>{
      if(stamp.key===key)stamp.bitmap=bitmap;else bitmap.close?.();
    }).catch(()=>{});
  }
  ctx.save();ctx.globalAlpha*=pose.alpha??1;
  ctx.drawImage(stamp.bitmap||stamp.surface,0,0,stamp.px,stamp.py,pose.x+stamp.x,pose.y+stamp.y,stamp.px/density,stamp.py/density);
  if(pose.ghost){
    const c=Math.cos(angle),s=Math.sin(angle);
    ctx.translate(pose.x,pose.y);ctx.rotate(angle);ctx.scale(scale,scale);
    const pts=pose.contacts?pose.contacts.map(v=>{
      const dx=(v.x-pose.x)/scale,dy=(v.y-pose.y)/scale;return {x:c*dx+s*dy,y:-s*dx+c*dy};
    }).sort((a,b)=>a.x-b.x):[{x:-spacing/2,y:reach},{x:spacing/2,y:reach}];
    const metal=shoulderRadius(spacing,rest);
    for(let i=0;i<2;i++){
      const side=i?1:-1, actual=pts[i], inclination=i?.67:.88;
      // The visible fingertip sits beside the steel while the wider pad covers
      // its real contact coordinate on the fixed diagonal.
      const fingerX=side*Math.min(Math.abs(actual.x),metal+9);
      const along=Math.min(64,Math.abs(actual.x-fingerX)/Math.sin(inclination));
      const fingerY=actual.y-along*Math.cos(inclination);
      ghostFinger(ctx,fingerX,fingerY,side);
    }
  }
  ctx.restore();
}
