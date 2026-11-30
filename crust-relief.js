// A thin, granular dried layer. Surface coordinates always refer to the original
// photograph so a fragment keeps the same highlights and texture at every zoom.
export function crustDepthPx(span, seed=1) {
  const thickness=[1,.98,.85,1.09,.89,1.18,1.05,.83,.91,.77][(Math.max(1,seed)-1)%10];
  return Math.max(1.18,Math.min(12,span*.033*(thickness||1)+.18));
}

function surface(w,h) {
  const c=document.createElement('canvas');c.width=w;c.height=h;return c;
}

let playMaterial=null;
export function prepareCrustRelief(bitmap, forPlay=false) {
  const w=bitmap.width,h=bitmap.height;
  const top=surface(w,h),lower=surface(w,h),middle=surface(w,h),upper=surface(w,h);
  const ctx=top.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(bitmap,0,0,w,h);
  const source=ctx.getImageData(0,0,w,h),rgba=source.data;
  const lc=lower.getContext('2d'),mc=middle.getContext('2d'),uc=upper.getContext('2d');
  const bottom=lc.createImageData(w,h),core=mc.createImageData(w,h),lip=uc.createImageData(w,h);
  const distance=new Float32Array(w*h);
  const radius=Math.max(2.1,Math.min(w,h)*.036);
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++) {
    if(rgba[i*4+3]<48)continue;
    // Distance to the transparent perimeter, including the sides of a tight crop.
    distance[i]=Math.min(radius,1+Math.min(x,y,w-1-x,h-1-y),
      x?distance[i-1]+1:1,y?distance[i-w]+1:1,
      x&&y?distance[i-w-1]+1.414:1);
  }
  for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--){
    const i=y*w+x;
    distance[i]=Math.min(distance[i],x+1<w?distance[i+1]+1:1,
      y+1<h?distance[i+w]+1:1,x+1<w&&y+1<h?distance[i+w+1]+1.414:1);
  }
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
    const k=i*4,a=rgba[k+3];if(!a)continue;
    const r=rgba[k],g=rgba[k+1],b=rgba[k+2];
    const n=(x*73856093 ^ y*19349663)>>>0;
    const fleck=((n^(n>>>12))&255)/255-.5;
    const right=x+1<w?distance[i+1]:0,left=x?distance[i-1]:0;
    const down=y+1<h?distance[i+w]:0,up=y?distance[i-w]:0;
    const slope=(right-left)*.31+(down-up)*.54;
    const bevel=slope*(.48+.52*(1-distance[i]/radius));
    const glint=Math.max(0,bevel);
    const delta=bevel*(9+2.6*fleck);
    rgba[k]=r+delta+glint*2.8;rgba[k+1]=g+delta*.72;rgba[k+2]=b+delta*.60;
    for(const data of [bottom.data,core.data,lip.data])data[k+3]=a;
    // Each stratum preserves variation in the photographed material. Darker
    // granular layers lie beneath a slightly warmer, dry fractured lip.
    const grain=fleck*7.5;
    bottom.data[k]=24+r*.33+grain;bottom.data[k+1]=11+g*.22+grain*.43;bottom.data[k+2]=14+b*.23+grain*.5;
    core.data[k]=53+r*.39+grain;core.data[k+1]=24+g*.30+grain*.58;core.data[k+2]=24+b*.27+grain*.48;
    lip.data[k]=73+r*.45+grain;lip.data[k+1]=39+g*.37+grain*.64;lip.data[k+2]=34+b*.30+grain*.54;
  }
  ctx.putImageData(source,0,0);lc.putImageData(bottom,0,0);mc.putImageData(core,0,0);uc.putImageData(lip,0,0);
  const layers={top,lower,middle,upper};
  if(forPlay)playMaterial={bitmap,layers};
  return layers;
}

// Depth is in the same units as the destination rectangle. The upper surface
// stays fixed under the jaws; only the flank extends toward the lower right.
export function drawCrustStack(ctx, bitmap, relief, rect, depth) {
  const {x,y,w,h}=rect;
  if(!(depth>0)){ctx.drawImage(relief?.top||bitmap,x,y,w,h);return;}
  const dx=depth*.32,dy=depth;
  ctx.save();
  ctx.shadowColor='rgba(46,20,21,.38)';
  ctx.shadowBlur=Math.max(.6,depth*.52);
  ctx.shadowOffsetX=dx*.38;ctx.shadowOffsetY=dy*.30;
  ctx.drawImage(relief.lower,x+dx,y+dy,w,h);ctx.restore();
  ctx.drawImage(relief.middle,x+dx*.64,y+dy*.64,w,h);
  ctx.drawImage(relief.upper,x+dx*.29,y+dy*.29,w,h);
  ctx.drawImage(relief.top||bitmap,x,y,w,h);
}

const hangingArt=new WeakMap();
const bounded=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const wrapped=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));

function croppedPiece(sprite,fragment,displayWidth) {
  const triangles=fragment.triangles||[];
  const sw=sprite.width,sh=sprite.height,path=new Path2D();
  let u0=1,v0=1,u1=0,v1=0,area=0,cx=0,cy=0;
  for(const t of triangles) {
    const a=typeof t[0]==='number'?t:t.flat();
    if(a.length!==6)continue;
    path.moveTo(a[0]*sw,a[1]*sh);path.lineTo(a[2]*sw,a[3]*sh);
    path.lineTo(a[4]*sw,a[5]*sh);path.closePath();
    const weight=Math.abs((a[2]-a[0])*(a[5]-a[1])-(a[4]-a[0])*(a[3]-a[1]));
    cx+=weight*(a[0]+a[2]+a[4])/3;cy+=weight*(a[1]+a[3]+a[5])/3;area+=weight;
    u0=Math.min(u0,a[0],a[2],a[4]);u1=Math.max(u1,a[0],a[2],a[4]);
    v0=Math.min(v0,a[1],a[3],a[5]);v1=Math.max(v1,a[1],a[3],a[5]);
  }
  if(!area)return null;
  const depth=crustDepthPx(displayWidth,fragment.stageId)*sw/Math.max(1,displayWidth);
  const pad=Math.ceil(depth*2.2+2);
  const x=Math.floor(u0*sw)-pad,y=Math.floor(v0*sh)-pad;
  const w=Math.ceil(u1*sw)-x+pad,h=Math.ceil(v1*sh)-y+pad;
  const material=playMaterial?.bitmap===sprite?playMaterial.layers:prepareCrustRelief(sprite,true);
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
  const stacked=top=>{
    const c=surface(w,h),p=c.getContext('2d');
    p.drawImage(relief.lower,depth*.32,depth);p.drawImage(relief.middle,depth*.21,depth*.65);
    p.drawImage(relief.upper,depth*.095,depth*.29);p.drawImage(top,0,0);return c;
  };
  const shadow=surface(w,h),sc=shadow.getContext('2d');
  // One soft contact-independent shadow mask per hanging fragment. Baking this
  // once avoids reevaluating blur for each bent portion on every motion frame.
  sc.shadowColor='rgba(54,31,30,.85)';sc.shadowBlur=Math.max(2,depth*1.3);
  sc.shadowOffsetX=w*2;sc.drawImage(relief.lower,-w*2,0);
  return {u:x/sw,v:y/sh,w:w/sw,h:h/sh,cx:cx/area,cy:cy/area,
    front:stacked(relief.top),back:stacked(back),shadow};
}

// A single kinematic pivot at the original gripped UV. Gravity rotates the
// center of mass below it. Gripping nearer the middle also lets the unsupported
// upper half drape toward the camera and show its underside.
export function drawHanging(ctx,sprite,rect,hanging,pose,now=performance.now(),tones=null) {
  if(!sprite||!pose||!hanging?.fragment||!hanging.anchor)return false;
  let art=hangingArt.get(hanging.fragment);
  if(!art) {
    art=croppedPiece(sprite,hanging.fragment,rect.w);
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
  const backScale=1-fall*(.19+central*1.30);
  const frontScale=1-fall*(.10+central*.11);
  const extent=span*2.5+30, sideSag=fall*central*.67;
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
    bridge.draw(ctx,tones,rect,pose,progress,age,mapFree);
  }
  // For the first half second, warp the actual sagged mesh into its single-pin
  // shape. The precomputed front/underside artwork takes over once aligned.
  if(bridge&&progress<.92){drawBridge();return true;}
  function half(upper,shadow) {
    const proj=upper?backScale:frontScale;
    if(Math.abs(proj)<.014)return;
    const bitmap=shadow?art.shadow:proj<0?art.back:art.front;
    // Both free shoulders droop around the one supported point. Splitting the
    // plane on either side keeps that point exactly on the jaws through motion.
    for(const side of sideSag>.018?[-1,1]:[0]){
      ctx.save();ctx.transform(1,side*sideSag,0,proj,0,0);
      const left=side>0?-.18:-extent,right=side<0?.18:extent;
      ctx.beginPath();ctx.rect(left,upper?-extent:-.18,right-left,extent+.36);ctx.clip();
      ctx.rotate(target);ctx.drawImage(bitmap,face.x,face.y,face.w,face.h);ctx.restore();
    }
  }
  ctx.save();
  const offset=bounded(4+span*.046,5,18);
  ctx.translate(pose.x+offset*.68,pose.y+offset);ctx.rotate(state.angle-target);
  ctx.globalAlpha*=.22;
  half(false,true);half(true,true);ctx.restore();
  ctx.save();ctx.translate(pose.x,pose.y);ctx.rotate(state.angle-target);
  half(false,false);half(true,false);ctx.restore();
  if(bridge&&progress<1){
    const t=(progress-.92)/.08;
    ctx.save();ctx.globalAlpha*=1-t*t*(3-2*t);drawBridge();ctx.restore();return true;
  }else if(hanging.transfer)hanging.transfer=null;
  return !state.reduce&&(age<1.25||Math.abs(state.velocity)>.018||Math.abs(wrapped(target-state.angle))>.008);
}
