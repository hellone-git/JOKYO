import { CLOSED_SPACING, MAX_SPACING, drawTweezers } from './tweezers.js';

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const halfPi = Math.PI / 2;
const assets = new Map();

// u, v are landmarks on the uncropped photograph. The nail's free edge and
// the lower rim of the concha must stay registered through viewport changes.
const anatomy = {
  ear: { focus: .55, marks: [
    { u: .504, v: .562, w: 30, h: 17, angle: -.36, dirX: .78, dirY: -.63 },
    { u: .548, v: .548, w: 27, h: 16, angle: -.49, dirX: .67, dirY: -.74 },
    { u: .576, v: .531, w: 20, h: 12, angle: -.63, dirX: .68, dirY: -.73 }
  ] },
  nail: { focus: .60, marks: [
    { u: .616, v: .630, w: 22, h: 15, dirX: .25, dirY: .968 }
  ] },
  hair: { focus: .50, marks: [
    { u: .43, v: .53, w: 5, h: 32, dirX: .32, dirY: -.947 },
    { u: .64, v: .39, w: 4, h: 23, dirX: -.23, dirY: -.973 },
    { u: .56, v: .66, w: 5, h: 27, dirX: .48, dirY: -.877 }
  ] },
  pimple: { focus: .50, marks: [
    { u: .513, v: .516, w: 24, h: 21, dirX: .02, dirY: -.9998 }
  ] }
};

function photo(kind, suffix = 'base') {
  const url = './assets/' + kind + '-' + suffix + '.webp';
  if (!assets.has(url)) {
    const request = new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => { assets.delete(url); reject(new Error('画像を読み込めませんでした')); };
      image.src = url;
    });
    assets.set(url, request);
  }
  return assets.get(url);
}

function ellipse(ctx, x, y, rx, ry, color, angle = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(rx, .001), Math.max(ry, .001), angle, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}
function line(ctx, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.stroke();
}
function radial(ctx, x, y, r, stops) {
  const color = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [offset, value] of stops) color.addColorStop(offset, value);
  return color;
}
function noise(n) {
  const v = Math.sin(n * 73.378 + 31.796) * 9131.547;
  return v - Math.floor(v);
}

// Normalized specimen paint, shared by the play field and the drawer. No
// thumbnail bytes need to be embedded in a saved collection.
function flake(ctx, index, variant) {
  const seed = 19 * (index + 1);
  // Both chips are sampled from one intact lamina on opposite sides of the
  // same irregular seam, then recentered individually for the collection.
  if (variant) {
    const chip=variant==='chip';
    ctx.translate(chip?-.275:.13,0);
    const seam=[];
    for(let k=0;k<=13;k++) {
      const y=-.62+k*.095;
      seam.push([.069-.12*y+.074*(noise(seed+177+k)-.5),y]);
    }
    const part=new Path2D();
    part.moveTo(...seam[0]);
    for(const xy of seam.slice(1))part.lineTo(...xy);
    part.lineTo(chip?.65:-.65,.65);part.lineTo(chip?.65:-.65,-.65);part.closePath();
    ctx.clip(part);
  }
  const outline = new Path2D();
  const count = 34;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const r = .394 + .105 * noise(seed + i);
    const x = Math.cos(a) * r, y = Math.sin(a) * r + .12 * Math.sin(a * 2.2 + index);
    if (!i) outline.moveTo(x, y); else outline.lineTo(x, y);
  }
  outline.closePath();
  ctx.save();
  ctx.translate(.014, .055);
  ctx.fillStyle = '#987049'; ctx.fill(outline);
  ctx.restore();
  const amber = ctx.createLinearGradient(-.1, -.52, .16, .45);
  amber.addColorStop(0, '#efc487'); amber.addColorStop(.32, '#d6a155');
  amber.addColorStop(.57, '#b98139'); amber.addColorStop(.84, '#c78b39');
  amber.addColorStop(1, '#ebba72');
  ctx.fillStyle = amber; ctx.fill(outline);
  ctx.save(); ctx.clip(outline);
  for (let i = 0; i < 65; i++) {
    const x = noise(seed+3*i)-.5, y = noise(seed+3*i+1)-.55, k = noise(seed+3*i+2);
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x+.025+k*.16, y-.022-k*.09);
    ctx.lineTo(x+.018+k*.08, y+.012); ctx.closePath();
    ctx.fillStyle = i%3 ? 'rgba(255,222,158,.31)' : 'rgba(126,76,31,.28)';
    ctx.fill();
  }
  ctx.beginPath(); ctx.moveTo(-.5,.14); ctx.bezierCurveTo(-.24,.09,.11,-.11,.49,-.38);
  line(ctx,'rgba(254,224,170,.64)',.028);
  ctx.restore();
}

function lint(ctx, index) {
  for (let i = 0; i < 22; i++) {
    const seed = 91 * index + 4 * i;
    const y = (noise(seed)-.5)*.40, bend = (noise(seed+1)-.5)*.85;
    const start = -.45 + .25*noise(seed+2), end=.12+.38*noise(seed+3);
    ctx.beginPath(); ctx.moveTo(start, y+.12);
    ctx.bezierCurveTo(-.28,bend,-.06,-bend,.04,y-.09);
    ctx.quadraticCurveTo(.14,-.06-bend*.7,end, y+bend*.65);
    const shades=['#3d322c','#51433b','#74675a','#342e2a','#928275','#60564e'];
    line(ctx,shades[i%shades.length],i%4===0?.042:.018);
  }
}

function longHair(ctx) {
  const shaft=ctx.createLinearGradient(0,-.5,0,.5);
  shaft.addColorStop(0,'#30241e'); shaft.addColorStop(.69,'#3e2d24');
  shaft.addColorStop(.87,'#73573a'); shaft.addColorStop(1,'#ae9474');
  ctx.fillStyle=shaft;
  ctx.beginPath(); ctx.moveTo(.32,-.49);
  ctx.bezierCurveTo(.02,-.29,-.21,.11,-.24,.37);
  ctx.quadraticCurveTo(-.31,.45,-.22,.47);
  ctx.quadraticCurveTo(-.12,.45,-.14,.37);
  ctx.bezierCurveTo(-.10,.08,.11,-.29,.32,-.49); ctx.fill();
  ellipse(ctx,-.194,.422,.092,.055,'rgba(210,184,149,.86)',.10);
}

function core(ctx) {
  const grad=ctx.createLinearGradient(-.45,-.25,.34,.35);
  grad.addColorStop(0,'#fbf1d4'); grad.addColorStop(.28,'#ecdfb9');
  grad.addColorStop(.75,'#c8b58c'); grad.addColorStop(1,'#a68f68');
  ctx.beginPath(); ctx.moveTo(-.16,-.49);
  ctx.bezierCurveTo(.18,-.52,.46,-.23,.37,.02);
  ctx.bezierCurveTo(.24,.15,.14,.26,.15,.43);
  ctx.quadraticCurveTo(.04,.55,-.10,.40);
  ctx.bezierCurveTo(-.23,.29,-.18,.12,-.30,.03);
  ctx.bezierCurveTo(-.43,-.10,-.46,-.38,-.16,-.49);
  ctx.fillStyle=grad; ctx.fill();
  ctx.beginPath(); ctx.moveTo(-.24,-.28);ctx.quadraticCurveTo(-.16,-.43,.06,-.33);
  line(ctx,'rgba(255,250,234,.8)',.052);
}

const painters = { ear:flake, nail:lint, hair:longHair, pimple:core };
const stamps = new Map();
export function drawActivityPiece(ctx, piece, width, height) {
  const {kind,index=0,variant} = piece;
  if (!painters[kind]) return;
  const key=kind+'/'+index+'/'+(variant||'');
  if (!stamps.has(key)) {
    const tile=document.createElement('canvas');
    tile.width=tile.height=192;
    const pen=tile.getContext('2d');
    pen.translate(96,96);pen.scale(182,182);
    painters[kind](pen,index,variant);
    stamps.set(key,tile);
  }
  ctx.drawImage(stamps.get(key),-width/2,-height/2,width,height);
}

function pressBump(ctx,x,y,size,pressure,exposed) {
  ctx.save();ctx.translate(x,y);
  ctx.scale(1-pressure*.15,1+pressure*.13);
  const r=size*(.60+.04*pressure);
  ellipse(ctx,0,0,2.5*r,2.5*r,radial(ctx,0,0,2.5*r,[
    [0,'rgba(194,110,89,.37)'],[.46,'rgba(189,106,92,.19)'],[1,'rgba(181,102,89,0)']]));
  ellipse(ctx,.10*r,.16*r,r,r,radial(ctx,.1*r,.16*r,r,[
    [0,'rgba(139,84,57,.50)'],[.65,'rgba(162,99,72,.34)'],[1,'rgba(155,98,69,0)']]));
  ellipse(ctx,-.12*r,-.14*r,1.1*r,1.1*r,radial(ctx,-.12*r,-.14*r,1.1*r,[
    [0,'rgba(255,237,215,.86)'],[.33,'rgba(247,217,191,.72)'],[.6,'rgba(231,172,145,.34)'],[1,'rgba(229,164,142,0)']]));
  const tip=size*(.15+.08*exposed);
  ellipse(ctx,-tip*.2,-tip*.35,tip*1.2,tip,radial(ctx,-.4*tip,-tip*.55,tip*1.5,[
    [0,'#f7ebd8'],[.47,'#eddbc5'],[1,'rgba(228,190,158,.5)']]));
  ctx.restore();
}

// Each cutout includes the digit from the knuckle to the tip. Its opaque
// leading pixel is the contact point; the entire photograph scales uniformly.
const fingertips = [
  {side:-1, tipX:2142/2172, tipY:359/724, width:650},
  {side:1, tipX:29/2048, tipY:371.5/768, width:970}
];

function fingertip(ctx, image, pad, reach, sizing) {
  const length = pad.side < 0 ? pad.tipX : 1-pad.tipX;
  const w = Math.max(pad.width*sizing, (reach+2)/length);
  const h = w*image.naturalHeight/image.naturalWidth;
  ctx.drawImage(image,-pad.tipX*w,-pad.tipY*h,w,h);
}

function skinPatch(background, mark) {
  const r=96, tile=document.createElement('canvas');
  tile.width=tile.height=2*r;
  const pen=tile.getContext('2d');
  pen.drawImage(background,mark.u*background.width-r,mark.v*background.height-r,2*r,2*r,0,0,2*r,2*r);
  pen.globalCompositeOperation='destination-in';
  pen.fillStyle=radial(pen,r,r,r,[[0,'#000'],[.37,'#000'],[1,'rgba(0,0,0,0)']]);
  pen.fillRect(0,0,2*r,2*r);
  return tile;
}

export async function createActivityArt(kind,canvas) {
  const scene=anatomy[kind];
  if(!scene) throw new Error('対象のコンテンツが見つかりません');
  const [background,pads]=await Promise.all([photo(kind),kind==='pimple'?
    Promise.all([photo('pimple','thumb'),photo('pimple','index')]):null]);
  const ctx=canvas.getContext('2d');
  const patches=(kind==='pimple'||kind==='hair')?scene.marks.map(m=>skinPatch(background,m)):[];
  let width=1,height=1,ratio=1,zoom=1,sizing=1,left=0,top=0,targets=[];

  function resize() {
    const w=Math.max(1,canvas.clientWidth), h=Math.max(1,canvas.clientHeight);
    const dpr=Math.min(Math.max(1,window.devicePixelRatio||1),2);
    if(targets.length&&w===width&&h===height&&ratio===dpr)return;
    width=w;height=h;ratio=dpr;
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    zoom=Math.max(w/background.width,h/background.height);
    const imageW=zoom*background.width,imageH=zoom*background.height;
    left=(w-imageW)/2;top=clamp(h*.52-imageH*scene.focus,h-imageH,0);
    sizing=clamp(Math.min(w,h)/380,.72,1.75);
    targets=scene.marks.map(m=>({
      x:(left+m.u*imageW)/width, y:(top+m.v*imageH)/height,
      dirX:m.dirX, dirY:m.dirY, hitRadius:clamp(30*sizing,26,38)
    }));
  }
  function getGripPoint(i,progress=0,chipped=false) {
    resize();
    const root=targets[i],m=scene.marks[i];
    if(!root) return null;
    const tip=kind==='hair'?m.h*(.62+.45*progress):kind==='nail'?5+10*progress:kind==='ear'?3+7*progress:0;
    const seamOffset=kind==='ear'&&chipped?-.13*m.w*sizing:0;
    return {x:root.x+(tip*sizing*root.dirX+seamOffset*Math.cos(m.angle||0))/width,
      y:root.y+(tip*sizing*root.dirY+seamOffset*Math.sin(m.angle||0))/height};
  }
  function pieceAt(i,x,y,w,h,rotation=0,variant) {
    ctx.save();ctx.translate(x,y);ctx.rotate(rotation);
    drawActivityPiece(ctx,{kind,index:i,variant},w,h);
    ctx.restore();
  }
  function skinShift(i,x,y,dx,dy,sx,sy) {
    const patch=patches[i],side=patch.width*zoom;
    ctx.save();ctx.translate(x+dx,y+dy);ctx.scale(sx,sy);
    ctx.drawImage(patch,-side/2,-side/2,side,side);ctx.restore();
  }
  function earOnSkin(i,m,x,y,p,chipped) {
    const u=sizing, lift=p*7*u, turn=m.angle-.43*p;
    const edge=m.w*u*.19;
    const cx=x-Math.cos(turn)*edge, cy=y-Math.sin(turn)*edge;
    ctx.save();ctx.translate(cx,cy+.9+lift*.54);ctx.rotate(m.angle);
    ctx.scale(m.w*u*(chipped?.43:.60),m.h*u*.54);
    ellipse(ctx,0,0,1,1,radial(ctx,0,0,1,[[0,'rgba(72,39,18,.57)'],[.65,'rgba(80,43,16,.22)'],[1,'rgba(89,54,31,0)']]));
    ctx.restore();
    pieceAt(i,cx,cy,m.w*u,m.h*u*(1-.20*p),turn,chipped?'remainder':undefined);
  }
  function renderTarget(i,frame) {
    const t=targets[i], m=scene.marks[i], a=frame.active?.index===i?frame.active:null;
    const p=clamp(frame.progress?.[i]||0,0,1), u=sizing;
    const rx=t.x*width, ry=t.y*height;
    const chipped=kind==='ear'&&!!frame.chipped?.[i];
    if (a?.detached) {
      if(kind==='ear'&&a.variant==='chip') {
        const onSkin=getGripPoint(i,0,true);
        earOnSkin(i,m,onSkin.x*width,onSkin.y*height,0,true);
      }
      const itemSize={ear:[m.w,m.h],nail:[33,18],hair:[9,37],pimple:[10,14]}[kind];
      const itemX=a.x*width,itemY=a.y*height;
      const droop=kind==='nail'?9:kind==='hair'?13:2;
      pieceAt(i,itemX,itemY+droop*u,itemSize[0]*u,itemSize[1]*u,kind==='nail'?.82:0,a.variant);
      return {x:itemX,y:itemY};
    }
    if (frame.collected?.[i]) return;
    const resting=getGripPoint(i,p,chipped);
    const gx=resting.x*width,gy=resting.y*height;
    // An attached piece resists the pull. The instrument jaws and the moving
    // end both consume the same physical contact point returned below.
    const resistance = kind==='hair' ? .81 : kind==='nail' ? .68 : .53;
    const dx=a?clamp((a.x*width-gx)*resistance,-32*u,32*u):0;
    const dy=a?clamp((a.y*height-gy)*resistance,-32*u,32*u):0;
    if(kind==='ear') {
      const lift=p*7*u;
      const x=gx+dx,y=gy+dy-lift*.3;
      earOnSkin(i,m,x,y,p,chipped);
      return {x,y};
    } else if(kind==='nail') {
      const ex=gx+dx,ey=Math.max(ry+u,gy+dy);
      // Back fibers disappear behind the opaque edge of the photographed nail.
      ctx.save();ctx.translate(rx,ry);ctx.rotate(-.077);
      ctx.beginPath();ctx.rect(-width,-.3*u,width*2,height);ctx.clip();
      const length=Math.max(4*u,Math.hypot(ex-rx,ey-ry));
      const angle=Math.atan2(ey-ry,ex-rx);
      ctx.rotate(angle+.077);
      ctx.translate(length*.5,0);
      drawActivityPiece(ctx,{kind,index:i},length+5*u,(13+7*p)*u);
      ctx.restore();
      return {x:ex,y:ey};
    } else if(kind==='hair') {
      const ex=gx+dx,ey=gy+dy;
      const strain=a?Math.min(1,Math.hypot(dx,dy)/(14*u)+p*.3):0;
      if(strain) skinShift(i,rx,ry,dx*.08,dy*.08,1+strain*.10,1+strain*.10);
      const bx=rx+dx*.06,by=ry+dy*.06;
      ellipse(ctx,bx,by,3.3*u,2.8*u,radial(ctx,bx,by,3.4*u,[[0,'rgba(84,48,31,.48)'],[.5,'rgba(138,86,59,.26)'],[1,'rgba(174,111,72,0)']]));
      const length=Math.max(1,Math.hypot(ex-bx,ey-by));
      const nx=-(ey-by)/length,ny=(ex-bx)/length;
      const mx=(bx+ex)*.5+nx*(2.7-2*strain)*u,my=(by+ey)*.5+ny*(2.7-2*strain)*u;
      ctx.beginPath();ctx.moveTo(bx+2*u,by+u);ctx.quadraticCurveTo(mx+2*u,my+3*u,ex+2*u,ey+2*u);
      line(ctx,'rgba(80,51,38,.17)',1.35*u);
      const half=.90*u;
      ctx.fillStyle='#39291e';ctx.beginPath();ctx.moveTo(bx-nx*half,by-ny*half);
      ctx.quadraticCurveTo(mx-nx*half*.48,my-ny*half*.48,ex,ey);
      ctx.quadraticCurveTo(mx+nx*half*.53,my+ny*half*.53,bx+nx*half,by+ny*half);
      ctx.closePath();ctx.fill();
      return {x:ex,y:ey};
    } else {
      const pressure=clamp(a?.grip||0,0,1),exposed=clamp(a?.exposed??p,0,1);
      if(pressure||p)skinShift(i,rx,ry,0,-2*u*pressure,1-.16*pressure,1+.10*pressure);
      pressBump(ctx,rx,ry,m.w*u,pressure,exposed);
      if(exposed>.055) {
        const hx=rx+dx,hy=ry-(3+exposed*5)*u+dy;
        pieceAt(i,hx,hy,(5+exposed*4)*u,(3+exposed*13)*u,-.13);
        return {x:hx,y:hy};
      }
      return {x:rx,y:ry};
    }
  }
  function draw(frame={}) {
    resize();
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.drawImage(background,left,top,background.width*zoom,background.height*zoom);
    let heldContact=null;
    for(let i=0;i<targets.length;i++) {
      const tip=renderTarget(i,frame);
      if(i===frame.active?.index)heldContact=tip;
    }
    let tool=frame.tool;
    const next=targets.findIndex((t,i)=>!frame.collected?.[i]);
    if(!tool&&next<0)return;
    const atRest=!tool;
    if(!tool) {
      const p=getGripPoint(next,frame.progress?.[next],frame.chipped?.[next]);
      const sign=frame.leftHanded?-1:1;
      tool={x:p.x+sign*(kind==='pimple'?0:24*sizing/width),y:p.y+(kind==='pimple'?0:14*sizing/height),
        angle:kind==='pimple'?halfPi:sign===1?.64:Math.PI-.64,gap:kind==='pimple'?65:18};
    }
    const x=heldContact?.x??tool.x*width,y=heldContact?.y??tool.y*height,angle=Number.isFinite(tool.angle)?tool.angle:Math.PI/4;
    if(kind==='pimple') {
      const gap=atRest?42*sizing:clamp(6*sizing+(tool.gap||0)*1.25,6*sizing,65*sizing);
      const tilt=angle-halfPi, axisX=Math.cos(tilt), axisY=Math.sin(tilt);
      ctx.save();ctx.translate(x,y);ctx.rotate(tilt);
      fingertips.forEach((pad,i)=>{
        const ux=pad.side*axisX,uy=pad.side*axisY;
        const farX=ux<0?-x:width-x, farY=uy<0?-y:height-y;
        const reach=farX*ux+farY*uy-gap*.5;
        ctx.save();ctx.translate(pad.side*gap*.5,0);
        fingertip(ctx,pads[i],pad,reach,sizing);ctx.restore();
      });
      ctx.restore();
    } else {
      const bite=kind==='hair'? .45 : kind==='ear'? 2.1 : 1.25;
      const gap=heldContact?bite:tool.gap||0;
      const spacing=CLOSED_SPACING+clamp(gap/32,0,1)*(MAX_SPACING-CLOSED_SPACING);
      drawTweezers(ctx,{x,y,spacing,reach:137,atRest:false,displayScale:clamp(sizing*.95,.62,1.4),
        rotation:Math.round((angle-halfPi)*100)/100});
    }
  }
  resize();
  return {get targets(){resize();return targets;}, getGripPoint, draw};
}
