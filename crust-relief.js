import {crustDepthPx,FLAT_CAST_X,FLAT_CAST_Y,outlineFromAlpha,contourWalls,paintWalls,prepareWallPigment} from './crust-volume.js';
export {crustDepthPx} from './crust-volume.js';

// Surface granulation and springiness stay independent of the rendered wall.
const stageGrain=[1,.98,.85,1.09,.89,1.18,1.05,.83,.91,.77];
function surface(w,h) {
  const c=document.createElement('canvas');c.width=w;c.height=h;return c;
}

const limit=(n,a,b)=>Math.max(a,Math.min(b,n));
const smooth=n=>{n=limit(n,0,1);return n*n*(3-2*n);};

const detailedTextures=new WeakMap();

// Two smooth, stage-specific coordinate warps add scallops and narrow inlets.
// Sampling all four channels in premultiplied alpha keeps the outlined texture,
// physical mask, skin margin and collected fragments registered in the same UVs.
export function detailedCrust(source,seed){
  const cached=detailedTextures.get(source);
  if(cached && cached.seed===seed)return cached.canvas;
  const w=source.width,h=source.height,short=Math.min(w,h);
  const canvas=surface(w,h),ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(source,0,0);
  const original=ctx.getImageData(0,0,w,h).data,output=ctx.createImageData(w,h);
  const waves=(length,phase)=>Float32Array.from({length},(_,i)=>{
    const t=i/short;
    return short*(.062*Math.sin(14*t+phase)+.030*Math.sin(33*t-phase)
                +.013*Math.sin(69*t+.4*phase));
  });
  const phase=seed*1.761,dx=waves(h,phase),dy=waves(w,phase+2.36);
  const taper=n=>Float32Array.from({length:n},(_,i)=>Math.sin(Math.PI*i/Math.max(1,n-1)));
  const tx=taper(w),ty=taper(h),out=output.data;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=limit(x+dx[y]*tx[x],0,w-1),a=Math.floor(u),b=Math.min(w-1,a+1),fx=u-a;
    const v=limit(y+ty[y]*(dy[a]+fx*(dy[b]-dy[a])),0,h-1);
    const c=Math.floor(v),d=Math.min(h-1,c+1),fy=v-c;
    const tl=4*(c*w+a),tr=4*(c*w+b),bl=4*(d*w+a),br=4*(d*w+b);
    const p=(y*w+x)*4;
    const s=original[tl+3]*(1-fx)*(1-fy),t=original[tr+3]*fx*(1-fy);
    const m=original[bl+3]*(1-fx)*fy,n=original[br+3]*fx*fy,alpha=s+t+m+n;
    if(alpha<.5)continue;
    out[p+3]=alpha;
    for(let k=0;k<3;k++)out[p+k]=(original[tl+k]*s+original[tr+k]*t+original[bl+k]*m+original[br+k]*n)/alpha;
  }
  ctx.putImageData(output,0,0);
  detailedTextures.set(source,{seed,canvas});
  return canvas;
}

// Heights are fractions of the local crust thickness, measured in material UVs.
// The same field supplies micro-surface normals and the depths of the cut walls.
function heightField(rgba,w,h,seed) {
  const len=w*h,field=new Float32Array(len),distance=new Float32Array(len);
  const short=Math.min(w,h),edgeSpan=Math.max(2.5,short*.043);
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
    if(rgba[4*i+3]<36)continue;
    distance[i]=Math.min(edgeSpan,1+Math.min(x,y,w-1-x,h-1-y),
      x?distance[i-1]+1:1,y?distance[i-w]+1:1,x&&y?distance[i-w-1]+1.414:1);
  }
  for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--){
    const i=y*w+x;
    distance[i]=Math.min(distance[i],x+1<w?distance[i+1]+1:1,y+1<h?distance[i+w]+1:1,
      x+1<w&&y+1<h?distance[i+w+1]+1.414:1);
  }
  let state=(seed+1)*116437;
  const lattice=new Float32Array(64*64);
  for(let k=0;k<lattice.length;k++){
    state=(Math.imul(1664525,state)+1013904223)>>>0;lattice[k]=state/4294967296;
  }
  const noise=(x,y)=>{
    const j=Math.floor(x),k=Math.floor(y),u=smooth(x-j),v=smooth(y-k);
    const ix=j&63,nx=(j+1)&63,iy=(k&63)*64,ny=((k+1)&63)*64;
    const a=lattice[iy+ix],b=lattice[ny+ix];
    return (a+(lattice[iy+nx]-a)*u)*(1-v)+(b+(lattice[ny+nx]-b)*u)*v;
  };
  const frequ=[9,7,13,9,8,5.8,7,14,11,10][(seed-1)%10]||9;
  const span=Math.max(w,h)/frequ,granule=Math.max(1.5,short*.008);
  const angle=seed*1.83,cs=Math.cos(angle),sn=Math.sin(angle);
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
    if(!rgba[4*i+3])continue;
    const X=(cs*x+sn*y)/span,Y=(cs*y-sn*x)/span;
    const bx=X+.64*noise(X*.8+8,Y*.7),by=Y+.59*noise(X*.81,Y*.9+17);
    const large=noise(bx*.58,by*.81+13),plate=noise(bx*1.52+27,by*1.12);
    const mid=noise(bx*3.7+14,by*2.9+9);
    // Coherent dry scales with shallow, broken valleys between neighboring lobes.
    // Domain distortion and photographed grain break up repeated cell outlines.
    const valley=smooth(1-Math.abs(plate-.5)/.143)*(.22+.78*smooth((large-.14)/.64));
    const grain=noise(x/granule+14,y/granule);
    const r=rgba[4*i],g=rgba[4*i+1];
    const grainHeight=.075*grain+.095*limit((r*.43+g*.57-15)/70,0,1);
    const fissure=smooth(1-Math.abs(mid-.54)/.095)*smooth((large-.31)/.35);
    const ridge=smooth((plate-.47)/.27)*smooth((mid-.40)/.36);
    const interior=.40+.75*large+.27*plate+.215*mid-.40*valley+grainHeight-.17*fissure+.12*ridge;
    const edge=smooth(distance[i]/edgeSpan);
    field[i]=interior*(.20+.80*edge)+.065*mid;
  }
  return field;
}

const materialCache=new Map();
let playMaterial=null;
export function prepareCrustRelief(bitmap, forPlay=false, seed=1) {
  let layers=materialCache.get(bitmap);
  if(!layers || layers.seed!==seed){
    const w=bitmap.width,h=bitmap.height,top=surface(w,h),ctx=top.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0,w,h);
    const source=ctx.getImageData(0,0,w,h),rgba=source.data;
    const field=heightField(rgba,w,h,seed);
    prepareWallPigment(seed,rgba,w,h,field);
    const depth=w*.031*(stageGrain[seed-1]||1);
    const data=Array.from({length:4},()=>ctx.createImageData(w,h));
    const [bottom,core,lip,raking]=data.map(i=>i.data);
    const radius=Math.max(1,Math.round(Math.min(w,h)*.0055));
    const horizon=Math.max(2,Math.round(Math.min(w,h)*.024));
    const at=(x,y)=>field[limit(y,0,h-1)*w+limit(x,0,w-1)];
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
      const k=i*4,a=rgba[k+3];if(!a)continue;
      const r=rgba[k],g=rgba[k+1],b=rgba[k+2],height=field[i];
      const sx=(at(x+radius,y)-at(x-radius,y))*depth/(2*radius);
      const sy=(at(x,y+radius)-at(x,y-radius))*depth/(2*radius);
      const inv=1/Math.sqrt(1+sx*sx+sy*sy);
      const light=(.52*sx+.56*sy+.66)*inv;
      const side=(-.58*sx+.43*sy+.52)*inv;
      // Occlusion from nearby high grains catches both cavities in the crust
      // and the occasional raised lip. Ceiling fill keeps the lowest clots readable.
      const upstream=Math.max(at(x-horizon,y-horizon),at(x-horizon*2,y-horizon));
      const cavity=limit((upstream-height-.055)*1.8,0,.68);
      const warm=limit((light-.70)*1.9,0,.50);
      const deviation=(light-.66)*64-cavity*21+(height-.72)*11;
      const grazing=(side-.52)*54-cavity*18+(height-.72)*8-5;
      rgba[k]=r*1.035+deviation*1.08+warm*10+3;
      rgba[k+1]=g*1.04+deviation*.83+warm*8+2;
      rgba[k+2]=b*1.02+deviation*.64+warm*6+1;
      raking[k]=r*.99+grazing*1.05+3;raking[k+1]=g*.98+grazing*.78+2;
      raking[k+2]=b*.99+grazing*.66+2;raking[k+3]=a;
      // Three depth slices share the original UV and partly disappear toward
      // feathered thin edges. A cut through a high ridge exposes all strata.
      bottom[k+3]=a*(.58+.42*smooth((height-.25)/.60));core[k+3]=a*(.78+.22*smooth((height-.16)/.46));
      lip[k+3]=a*smooth((height-.075)/.18);
      const grain=(r-g)*.14+(height-.76)*16;
      bottom[k]=19+r*.34+grain;bottom[k+1]=11+g*.29+grain*.38;bottom[k+2]=13+b*.28+grain*.4;
      core[k]=33+r*.45+grain;core[k+1]=15+g*.43+grain*.56;core[k+2]=17+b*.37+grain*.45;
      lip[k]=44+r*.54+grain;lip[k+1]=25+g*.49+grain*.59;lip[k+2]=22+b*.44+grain*.51;
    }
    ctx.putImageData(source,0,0);
    const baked=data.map(buffer=>{const c=surface(w,h);c.getContext('2d').putImageData(buffer,0,0);return c;});
    const thicknessAt=(u,v)=>{
      const x=limit(u,0,1)*(w-1),y=limit(v,0,1)*(h-1),ix=Math.floor(x),iy=Math.floor(y),tx=x-ix,ty=y-iy;
      return (at(ix,iy)*(1-tx)+at(ix+1,iy)*tx)*(1-ty)+(at(ix,iy+1)*(1-tx)+at(ix+1,iy+1)*tx)*ty;
    };
    const opacityAt=(u,v)=>rgba[4*(limit(Math.round(v*(h-1)),0,h-1)*w+limit(Math.round(u*(w-1)),0,w-1))+3];
    layers={seed,top,opacityAt,outline:outlineFromAlpha(rgba,w,h),lower:baked[0],middle:baked[1],upper:baked[2],raking:baked[3],thicknessAt};
    materialCache.set(bitmap,layers);
    if(materialCache.size>3)materialCache.delete(materialCache.keys().next().value);
  }
  if(forPlay)playMaterial={bitmap,layers};
  return layers;
}

const crustStamps=new WeakMap();
// Adjacent depth slices join the granular lower stratum to the upper lip. Bake
// the volume in source coordinates once, so the tray and a bonded stage have
// a continuous silhouette at every zoom, even for a very narrow flake.
export function drawCrustStack(ctx,bitmap,relief,rect,depth){
  const {x,y,w,h}=rect,top=relief?.top||bitmap;
  if(!(depth>0&&w>0&&h>0)){ctx.drawImage(top,x,y,w,h);return;}
  const sourceX=depth*FLAT_CAST_X*top.width/w,sourceY=depth*FLAT_CAST_Y*top.height/h;
  let stamp=crustStamps.get(top);
  if(!stamp||Math.abs(stamp.dx-sourceX)>.125||Math.abs(stamp.dy-sourceY)>.125){
    const tile=surface(top.width+Math.ceil(sourceX)+1,top.height+Math.ceil(sourceY)+1),pen=tile.getContext('2d');
    const steps=Math.max(2,Math.ceil(Math.hypot(sourceX,sourceY)/1.35));
    for(let i=steps;i>0;i--){
      const f=i/steps,image=f>.65?relief.lower:f>.29?relief.middle:relief.upper;
      pen.drawImage(image,sourceX*f,sourceY*f);
    }
    pen.drawImage(top,0,0);stamp={tile,dx:sourceX,dy:sourceY};crustStamps.set(top,stamp);
  }
  ctx.drawImage(stamp.tile,x,y,stamp.tile.width*w/top.width,stamp.tile.height*h/top.height);
}

const hangingArt=new WeakMap();
const bounded=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const wrapped=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));

function croppedPiece(sprite,fragment,displayWidth,anchor) {
  const triangles=fragment.triangles||[];
  const sw=sprite.width,sh=sprite.height,path=new Path2D();
  const material=playMaterial?.bitmap===sprite?playMaterial.layers:prepareCrustRelief(sprite,true,fragment.stageId||1);
  let u0=1,v0=1,u1=0,v1=0,area=0,cx=0,cy=0,weightedGauge=0;
  for(const t of triangles) {
    const a=typeof t[0]==='number'?t:t.flat();
    if(a.length!==6)continue;
    path.moveTo(a[0]*sw,a[1]*sh);path.lineTo(a[2]*sw,a[3]*sh);
    path.lineTo(a[4]*sw,a[5]*sh);path.closePath();
    const weight=Math.abs((a[2]-a[0])*(a[5]-a[1])-(a[4]-a[0])*(a[3]-a[1]));
    const u=(a[0]+a[2]+a[4])/3,v=(a[1]+a[3]+a[5])/3;
    cx+=weight*u;cy+=weight*v;area+=weight;
    weightedGauge+=weight*material.thicknessAt(u,v);
    u0=Math.min(u0,a[0],a[2],a[4]);u1=Math.max(u1,a[0],a[2],a[4]);
    v0=Math.min(v0,a[1],a[3],a[5]);v1=Math.max(v1,a[1],a[3],a[5]);
  }
  if(!area)return null;
  const depth=crustDepthPx(displayWidth,fragment.stageId)*sw/Math.max(1,displayWidth);
  const pad=Math.ceil(sw*.031*(stageGrain[fragment.stageId-1]||1)*2.2+2);
  const x=Math.floor(u0*sw)-pad,y=Math.floor(v0*sh)-pad;
  const w=Math.ceil(u1*sw)-x+pad,h=Math.ceil(v1*sh)-y+pad;
  // A stiff plate still swings freely on the jaw, but bends much less under its
  // own weight. Sample the actual torn area and the material at the pivot.
  const gauge=(weightedGauge/area*.65+material.thicknessAt(anchor.u,anchor.v)*.35)
    *(stageGrain[fragment.stageId-1]||1);
  const flex=1/(1+3*gauge**3);
  const crop=layer=>{
    const out=surface(w,h),ctx=out.getContext('2d');
    ctx.translate(-x,-y);ctx.clip(path);ctx.drawImage(layer,0,0);
    return out;
  };
  const relief={top:crop(material.top),lower:crop(material.lower),
    middle:crop(material.middle),upper:crop(material.upper)};
  const back=surface(w,h),ctx=back.getContext('2d');
  ctx.drawImage(relief.top,0,0);ctx.globalCompositeOperation='source-atop';
  ctx.fillStyle='rgba(173,111,91,.65)';ctx.fillRect(0,0,w,h);
  const pixels=relief.top.getContext('2d').getImageData(0,0,w,h).data;
  const outline=outlineFromAlpha(pixels,w,h);
  const shadow=surface(w,h),sc=shadow.getContext('2d');
  // One soft contact-independent shadow mask per hanging fragment. Baking this
  // once avoids reevaluating blur for each bent portion on every motion frame.
  sc.shadowColor='rgba(54,31,30,.85)';sc.shadowBlur=Math.max(2,depth*1.3);
  sc.shadowOffsetX=w*2;sc.drawImage(relief.lower,-w*2,0);
  return {u:x/sw,v:y/sh,w:w/sw,h:h/sh,cx:cx/area,cy:cy/area,flex,
    front:relief.top,back,outline,gauge:.70+.30*bounded(weightedGauge/area,0,1.45),shadow};
}

// A single kinematic pivot at the original gripped UV. Gravity rotates the
// center of mass below it. Gripping nearer the middle also lets the unsupported
// upper half drape toward the camera and show its underside.
export function drawHanging(ctx,sprite,rect,hanging,pose,now=performance.now(),tones=null) {
  if(!sprite||!pose||!hanging?.fragment||!hanging.anchor)return false;
  let art=hangingArt.get(hanging.fragment);
  if(!art) {
    art=croppedPiece(sprite,hanging.fragment,rect.w,hanging.anchor);
    if(!art)return false;
    hangingArt.set(hanging.fragment,art);
  }
  const anchor=hanging.anchor;
  const w=art.w*rect.w,h=art.h*rect.h, span=Math.max(w,h);
  const face={x:(art.u-anchor.u)*rect.w,y:(art.v-anchor.v)*rect.h,w,h};
  const cx=(art.cx-anchor.u)*rect.w,cy=(art.cy-anchor.v)*rect.h;
  const lever=Math.hypot(cx,cy);
  // With an almost perfectly balanced grip, use the object's long axis as a
  // quiet rest direction. Do not allow tiny centroid differences to flip it.
  const target=lever>span*.045?Math.atan2(cx,cy):0.12;
  let state=hanging.swing;
  if(!state) {
    const reduce=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
    state=hanging.swing={angle:reduce?target:(hanging.startAngle||0),velocity:reduce?0:(hanging.startVelocity||0),first:now,time:now,
      x:pose.x,y:pose.y,vx:0,reduce};
  }
  const dt=bounded((now-state.time)/1000,0,.045);
  if(dt>.0001) {
    const vx=bounded((pose.x-state.x)/dt,-1200,1200),reach=Math.max(29,lever);
    const accel=bounded((state.vx-vx)/reach*.17,-2.3,2.3);
    if(state.reduce){state.angle=target;state.velocity=0;}
    else {
      state.velocity+=accel+(wrapped(target-state.angle)*56-state.velocity*9.4)*dt;
      state.velocity=bounded(state.velocity,-8,8);state.angle=wrapped(state.angle+state.velocity*dt);
    }
    state.vx=vx;state.x=pose.x;state.y=pose.y;state.time=now;
  }
  const age=Math.max(0,(now-state.first)/1000);
  const fall=state.reduce?1:1-Math.exp(-age*4.8);
  const central=bounded(1-lever/(Math.max(1,span)*.35),0,1);
  const bending=fall*art.flex;
  const backScale=1-bending*(.19+central*1.10);
  const frontScale=1-bending*(.10+central*.11);
  const extent=span*2.5+30, sideSag=bending*central*.55;
  const bridge=hanging.transfer&&tones?hanging.transfer:null;
  const progress=bounded(age/(state.reduce?.20:.54),0,1);
  function drawBridge() {
    const c=Math.cos(target),s=Math.sin(target),ct=Math.cos(state.angle-target),st=Math.sin(state.angle-target);
    const mapFree=(u,v)=>{
      const dx=(u-anchor.u)*rect.w,dy=(v-anchor.v)*rect.h;
      const localX=c*dx-s*dy,localY=s*dx+c*dy;
      const projection=localY<0?backScale:frontScale;
      const y=projection*localY+sideSag*Math.abs(localX);
      return {x:ct*localX-st*y,y:st*localX+ct*y,z:.085+Math.min(.13,Math.abs(localY)/rect.h*.21)};
    };
    bridge.draw(ctx,tones,rect,pose,progress,age,mapFree,!!hanging.airborne);
  }
  // For the first half second, warp the actual sagged mesh into its single-pin
  // shape. The precomputed front/underside artwork takes over once aligned.
  if(bridge&&progress<.92){drawBridge();return true;}
  function half(upper,shadow,pen=ctx) {
    const proj=upper?backScale:frontScale;
    if(Math.abs(proj)<.014)return;
    const bitmap=shadow?art.shadow:proj<0?art.back:art.front;
    // Both free shoulders droop around the one supported point. Splitting the
    // plane on either side keeps that point exactly on the jaws through motion.
    for(const side of sideSag>.018?[-1,1]:[0]){
      pen.save();pen.transform(1,side*sideSag,0,proj,0,0);
      const left=side>0?-.18:-extent,right=side<0?.18:extent;
      pen.beginPath();pen.rect(left,upper?-extent:-.18,right-left,extent+.36);pen.clip();
      pen.rotate(target);pen.drawImage(bitmap,face.x,face.y,face.w,face.h);pen.restore();
    }
  }
  ctx.save();
  const offset=bounded(4+span*.046,5,18);
  if(!hanging.airborne){
    ctx.translate(pose.x+offset*.68,pose.y+offset);ctx.rotate(state.angle-target);
    ctx.globalAlpha*=.22;half(false,true);half(true,true);
  }
  ctx.restore();
  ctx.save();ctx.translate(pose.x,pose.y);ctx.rotate(state.angle-target);
  const depth=crustDepthPx(rect.w,hanging.fragment.stageId)*art.gauge;
  const ca=Math.cos(target),sa=Math.sin(target);
  // Pivot translation and pendulum rotation are canvas transforms. Only a
  // change to the fold or the zoom needs new local wall paths.
  const density=bounded(Math.hypot(ctx.getTransform().a,ctx.getTransform().b)||1,.6,2);
  const wallKey=[rect.w,rect.h,Math.round(density*20),Math.round(backScale*span*3),
    Math.round(frontScale*span*3),Math.round(sideSag*span*3)].join('/');
  if(art.wallKey!==wallKey){
    art.wallKey=wallKey;art.stamp=null;art.reused=0;
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    art.wall=contourWalls(art.outline,(u,v)=>{
      const x=face.x+u*face.w,y=face.y+v*face.h;
      const lx=ca*x-sa*y,ly=sa*x+ca*y,projection=ly<0?backScale:frontScale;
      const normalY=Math.sqrt(Math.max(0,1-projection*projection));
      const dx=FLAT_CAST_X*projection-Math.sign(lx)*sideSag*.38,dy=FLAT_CAST_Y*projection+normalY;
      const factor=depth/Math.max(1,Math.hypot(dx,dy)),py=ly*projection+sideSag*Math.abs(lx);
      const fx=dx*factor,fy=dy*factor;
      left=Math.min(left,lx,lx+fx);top=Math.min(top,py,py+fy);
      right=Math.max(right,lx,lx+fx);bottom=Math.max(bottom,py,py+fy);
      return {x:lx,y:py,dx:fx,dy:fy};
    });
    const pad=Math.max(3,Math.ceil(span/110));
    art.bounds={x:Math.floor(left-pad),y:Math.floor(top-pad),
      w:Math.ceil(right-left+2*pad+1),h:Math.ceil(bottom-top+2*pad+1)};
  }else art.reused++;
  function solid(pen){
    paintWalls(pen,art.wall,hanging.fragment.stageId,depth);
    half(false,false,pen);half(true,false,pen);
  }
  // Rasterize only an already-reused fold. A pendulum can then swing the
  // finished textured volume with one draw. Zooming or further bending drops
  // the stamp, and at most one bounded raster is kept per live chip.
  const box=art.bounds;
  if(art.reused>=2&&!art.stamp&&Number.isFinite(box.w+box.h)&&box.w>0&&box.h>0){
    const scale=Math.min(density,1152/Math.max(box.w,box.h));
    const tile=surface(Math.ceil(box.w*scale),Math.ceil(box.h*scale)),pen=tile.getContext('2d');
    pen.setTransform(scale,0,0,scale,-box.x*scale,-box.y*scale);solid(pen);
    art.stamp={tile,scale};
  }
  if(art.stamp){const {tile,scale}=art.stamp;ctx.drawImage(tile,box.x,box.y,tile.width/scale,tile.height/scale);}
  else solid(ctx);
  ctx.restore();
  if(bridge&&progress<1){
    const t=(progress-.92)/.08;
    ctx.save();ctx.globalAlpha*=1-t*t*(3-2*t);drawBridge();ctx.restore();return true;
  }else if(hanging.transfer)hanging.transfer=null;
  return !state.reduce&&(age<1.25||Math.abs(state.velocity)>.018||Math.abs(wrapped(target-state.angle))>.008);
}
