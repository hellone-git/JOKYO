// Gameplay and the portrait cards sample the same annotated points on each face.
// The lesion atlas contains lit, displaced patches of the original photographed skin.
const tileSize = 96;
const sourceSide = 48;
const clamp = (n,min,max) => Math.max(min,Math.min(max,n));

function loadPhoto(path) {
  return new Promise((resolve,reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('白ニキビの写真を読み込めませんでした。'));
    image.src = path;
  });
}

function fade(ctx,x,y,radius,stops) {
  const color = ctx.createRadialGradient(x,y,0,x,y,radius);
  for (const [where,rgba] of stops) color.addColorStop(where,rgba);
  return color;
}

function facePatch(photo,mark) {
  const canvas = document.createElement('canvas');
  const side = canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(photo,mark.x*photo.naturalWidth-side/2,mark.y*photo.naturalHeight-side/2,
    side,side,0,0,side,side);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = fade(ctx,side/2,side/2,side/2,[[0,'#000'],[.53,'#000'],[1,'transparent']]);
  ctx.fillRect(0,0,side,side);
  return canvas;
}

// The opaque leading pixel of each photograph is its actual contact point.
// The cutouts have different aspect ratios and a little transparent padding.
const digits = [
  {x:2142/2172,y:359/724,side:-1,width:500},
  {x:29/2048,y:371.5/768,side:1,width:675}
];

function drawPads(ctx,photos,pads,angle,scale,width,height) {
  const ux = Math.cos(angle), uy = Math.sin(angle);
  photos.forEach((image,i) => {
    const p = pads[i], digit = digits[i];
    const dx = ux*digit.side, dy = uy*digit.side;
    const xEdge = dx < 0 ? 0 : width;
    const yEdge = dy < 0 ? 0 : height;
    const reach = Math.min(Math.abs(dx) > .001 ? (xEdge-p.x)/dx : Infinity,
      Math.abs(dy) > .001 ? (yEdge-p.y)/dy : Infinity);
    const length = Math.max(digit.width*scale,(reach+10)/(i ? 1-digit.x : digit.x));
    const thickness = length * image.naturalHeight/image.naturalWidth;
    ctx.save();
    ctx.translate(p.x,p.y); ctx.rotate(angle);
    ctx.shadowColor = 'rgba(67,39,32,.23)';
    ctx.shadowBlur = 3*scale; ctx.shadowOffsetX = .6*scale; ctx.shadowOffsetY = 2.5*scale;
    ctx.drawImage(image,-digit.x*length,-digit.y*thickness,length,thickness);
    ctx.restore();
  });
}

function drawCore(ctx,x,y,w,h,angle,seed) {
  ctx.save();
  ctx.translate(x,y); ctx.rotate(angle);
  ctx.scale(w,h);
  const ivory = ctx.createLinearGradient(-.38,-.36,.38,.45);
  ivory.addColorStop(0,'#fdf2d9'); ivory.addColorStop(.32,'#e7d8af');
  ivory.addColorStop(.72,'#c6b48c'); ivory.addColorStop(1,'#8b775d');
  ctx.beginPath();
  ctx.moveTo(-.13,-.49);
  ctx.bezierCurveTo(.19,-.52,.44,-.39,.37,-.19);
  ctx.bezierCurveTo(.32,-.02,.12,.21,.13,.40);
  ctx.bezierCurveTo(.11,.54,-.09,.49,-.10,.38);
  ctx.bezierCurveTo(-.14,.17,-.23,.09,-.32,-.02);
  ctx.bezierCurveTo(-.45,-.19,-.43,-.43,-.13,-.49);
  ctx.fillStyle = ivory; ctx.fill();
  ctx.clip();
  for (let i=0;i<10;i++) {
    const a = (Math.sin(seed*13+i*37.4)+1)*.5;
    const b = (Math.sin(seed*29-i*49.7)+1)*.5;
    ctx.fillStyle = i%2 ? 'rgba(255,251,226,.36)' : 'rgba(124,99,58,.19)';
    ctx.beginPath(); ctx.ellipse(a*.75-.38,b*.68-.4,.035,.024,a,0,Math.PI*2); ctx.fill();
  }
  ctx.restore();
}

export async function createPimpleArt(canvas,stage) {
  const [face,atlas,thumb,indexPhoto] = await Promise.all([
    loadPhoto(stage.image),loadPhoto('./assets/face-lesions.webp'),
    loadPhoto('./assets/pimple-thumb.webp'),loadPhoto('./assets/pimple-index.webp')
  ]);
  const ctx = canvas.getContext('2d');
  const sw = face.naturalWidth, sh = face.naturalHeight;
  const patches = stage.targets.map(target => facePatch(face,target));
  let w=0,h=0,dpr=0,focus=null,camera,overview,targets=[],overviewTargets=[];
  const landmarks = (view) => stage.targets.map(mark => ({
    x:(view.x+mark.x*sw*view.scale)/w, y:(view.y+mark.y*sh*view.scale)/h,
    dirX:0,dirY:-1,
    hitRadius:clamp(mark.w*.82*view.scale,15,30),
    contactRadius:mark.w*.62*view.scale
  }));
  function layout(force=false) {
    const width = Math.max(1,canvas.clientWidth), height = Math.max(1,canvas.clientHeight);
    const ratio = clamp(window.devicePixelRatio||1,1,2);
    if (!force && w===width && h===height && dpr===ratio) return;
    w=width; h=height;
    if (dpr!==ratio || canvas.width!==Math.round(w*ratio) || canvas.height!==Math.round(h*ratio)) {
      dpr=ratio; canvas.width=Math.round(w*dpr); canvas.height=Math.round(h*dpr);
    }
    // Narrow phones can crop a little shoulder and background, but never a cheek.
    const fit = Math.min(Math.max(w/sw,h/sh), w/(sw*.87), h/(sh*.89));
    overview = {scale:fit,x:(w-sw*fit)/2,y:(h-sh*fit)/2};
    overviewTargets=landmarks(overview);
    camera=overview;
    if (focus!==null) {
      const point=stage.targets[focus];
      // Relative magnification keeps a similar part of the selected cheek in view
      // on a phone and in the desktop portrait column.
      const scale=Math.max(w/sw,h/sh,Math.min(w,h)/204);
      const cx=point.x*sw*scale,cy=point.y*sh*scale;
      camera={scale,x:clamp(w*.5-cx,w-sw*scale,0),y:clamp(h*.48-cy,h-sh*scale,0)};
    }
    targets=focus===null?overviewTargets:landmarks(camera);
  }
  function setFocus(value) {
    const next=Number.isInteger(value) && stage.targets[value] ? value : null;
    if (focus!==next) {focus=next; layout(true);}
  }
  function drawBump(i,x,y,scale,press,angle) {
    ctx.save(); ctx.translate(x,y);
    if (press>0) {
      ctx.rotate(angle); ctx.scale(1-.15*press,1+.08*press);ctx.rotate(-angle);
      const side=patches[i].width*scale;
      ctx.drawImage(patches[i],-side/2,-side/2,side,side);
    }
    const side=sourceSide*scale;
    ctx.drawImage(atlas,i*tileSize,(stage.id-1)*tileSize,tileSize,tileSize,-side/2,-side/2,side,side);
    ctx.restore();
  }
  function drawPore(x,y,scale) {
    // Leave the same underlying skin with a shallow, emptied pore.
    ctx.save();ctx.translate(x,y);ctx.scale(1,.78);
    const size=2.0*scale;
    ctx.fillStyle=fade(ctx,0,0,size,[[0,'rgba(103,67,49,.44)'],[.45,'rgba(133,81,66,.18)'],[1,'rgba(133,81,66,0)']]);
    ctx.fillRect(-size,-size,size*2,size*2);ctx.restore();
  }
  function draw(frame={}) {
    if ('focusIndex' in frame) setFocus(frame.focusIndex);
    layout();
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.fillStyle='#585350';ctx.fillRect(0,0,w,h);
    ctx.drawImage(face,camera.x,camera.y,sw*camera.scale,sh*camera.scale);
    const tool=frame.tool, pads=tool?.padTips;
    const angle=Number.isFinite(tool?.angle) ? tool.angle-Math.PI/2 : 0;
    const active=frame.active, id=focus;
    const s=camera.scale;
    let exposed=0, coreX,coreY,coreWidth,coreHeight,coreAngle;
    for(let i=0;i<targets.length;i++) {
      const point=targets[i], x=point.x*w,y=point.y*h;
      if (x < -30*s || x > w+30*s || y < -30*s || y > h+30*s) continue;
      const a=active?.index===i ? active : null;
      const detached=!!a?.detached;
      if (frame.collected?.[i] || detached) drawPore(x,y,s);
      else drawBump(i,x,y,s,id===i ? clamp(a?.grip||0,0,1) : 0,angle);
      if (i!==id || (frame.collected?.[i] && !detached)) continue;
      exposed=detached?1:clamp(a?.exposed ?? (frame.progress?.[i]||0)/.64,0,1);
      if (!exposed) continue;
      const span=Math.min(w,h)/380;
      const drift=clamp(span,.7,1.4);
      const tipX=tool?.x ?? x, tipY=tool?.y ?? y;
      const lift=clamp((frame.progress?.[i]||0)-.64,0,.36)/.36;
      coreWidth=(4+exposed*7)*drift; coreHeight=(4+exposed*15)*drift;
      coreAngle=angle-.19;
      coreX=detached?tipX:x+(tipX-x)*lift;
      coreY=detached?tipY-2*drift:y+(tipY-y)*lift-(1-lift)*coreHeight*.34;
    }
    if (id===null) return;
    if (pads?.length===2) drawPads(ctx,[thumb,indexPhoto],pads,angle,clamp(Math.min(w,h)/420,.65,1.32),w,h);
    if (exposed>.01) drawCore(ctx,coreX,coreY,coreWidth,coreHeight,coreAngle,id+stage.id);
  }
  layout();
  return {
    get targets(){layout();return targets;},
    get overviewTargets(){layout();return overviewTargets;},
    getGripPoint(i){layout();return targets[i] || null;},
    setFocus,draw
  };
}
