import { drawActivityTool } from './activity-tool.js';
import { ACTIVITY_STAGES } from './activity-stages.js';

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
function drawLegacyPiece(ctx, piece, width, height) {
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

// A single atlas per material family keeps the same photograph on the skin,
// in the jaws and in the drawer. Old unnumbered sessions retain their artwork.
const materialPhotos=new Map();
export async function prepareActivityPieces(kind) {
  if(kind==='ear'||kind==='nail')materialPhotos.set(kind,await photo(kind,'materials'));
}
const nailCells={straight:0,spread:1,fluff:2,grime:3,crumb:3,hangnail:4,sheet:5};
function samplePiece(ctx,kind,index,level,mark,variant) {
  const cell=kind==='ear'?(level+index-1)%3+(mark.material==='wet'?3:0):nailCells[mark.shape];
  const image=materialPhotos.get(kind);
  if (!image||cell===undefined) return false;
  ctx.save();
  if(kind==='ear'&&variant){
    const chip=variant==='chip', edge=chip?.26:-.13;
    ctx.translate(-edge,0);
    const cut=new Path2D();
    for(let i=0;i<15;i++){
      const y=-.60+i*.085, x=.08-y*.09+(noise(13*index+i+3*level)-.5)*.12;
      if(i===0)cut.moveTo(x,y);else cut.lineTo(x,y);
    }
    cut.lineTo(chip?.6:-.6,.61);cut.lineTo(chip?.6:-.6,-.61);cut.closePath();
    ctx.clip(cut);
  }
  ctx.drawImage(image,(cell%3)*256,Math.floor(cell/3)*256,256,256,-.5,-.5,1,1);
  ctx.restore();return true;
}

// Start and end are physical contact points, so curls straighten smoothly
// under tension and no interpolated curve can drift past the closed jaws.
function shaft(ctx,x,y,ex,ey,shape,color,thickness,strain,rootBulb=false) {
  const dx=ex-x,dy=ey-y,length=Math.max(1,Math.hypot(dx,dy)),nx=-dy/length,ny=dx/length;
  const path=new Path2D();
  const ribbon=[];
  for(let k=0;k<=28;k++){
    const t=k/28;
    let bend=shape==='curly'?Math.sin(t*2.75*Math.PI)*Math.sin(t*Math.PI)*length*.23:
      shape==='bent'?(Math.sin(t*Math.PI)*.25-Math.sin(t*2*Math.PI)*.13)*length:
      Math.sin(t*Math.PI)*length*.047;
    bend*=1-.86*strain;
    const cx=x+dx*t+nx*bend,cy=y+dy*t+ny*bend;
    const r=thickness*.5*Math.pow(1-t,.56);
    ribbon.push({x:cx-nx*r,y:cy-ny*r});
    if(k===0)path.moveTo(cx+nx*r,cy+ny*r);else path.lineTo(cx+nx*r,cy+ny*r);
  }
  for(let k=ribbon.length-1;k>=0;k--)path.lineTo(ribbon[k].x,ribbon[k].y);
  path.closePath();
  ctx.save();ctx.translate(.68,.87);
  ctx.fillStyle='rgba(71,47,31,.41)';ctx.fill(path);ctx.restore();
  ctx.fillStyle=color;ctx.fill(path);
  if(rootBulb)ellipse(ctx,x,y,thickness*.72,thickness*.88,'#bb9a75',Math.atan2(dy,dx));
}
export function drawActivityPiece(ctx,piece,width,height) {
  const {kind,index=0,level,variant}=piece, mark=ACTIVITY_STAGES[kind]?.[level-1]?.targets[index];
  if(!mark||kind==='pimple')return drawLegacyPiece(ctx,piece,width,height);
  if(kind==='hair') {
    const thickness=Math.max(.85,Math.min(width*.28,height*mark.w/mark.h*.55));
    shaft(ctx,-width*.17,height*.43,width*.23,-height*.45,mark.shape,mark.color,thickness,0,true);
  } else {
    ctx.save();ctx.scale(width,height);
    const painted=samplePiece(ctx,kind,index,level,mark,variant);
    ctx.restore();
    if(!painted)drawLegacyPiece(ctx,piece,width,height);
  }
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

export async function createActivityArt(kind,canvas,stage) {
  if(kind==='pimple'&&stage) {
    const {createPimpleArt}=await import('./pimple-art.js');
    return createPimpleArt(canvas,stage);
  }
  const scene=stage?{focus:stage.focus,marks:stage.targets.map(m=>({...m,u:m.x,v:m.y}))}:anatomy[kind];
  if(!scene) throw new Error('対象のコンテンツが見つかりません');
  const [,background,pads]=await Promise.all([stage?prepareActivityPieces(kind):null,
    photo(kind,stage?.image.endsWith('/ear-canal.webp')?'canal':'base'),kind==='pimple'?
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
    // A tall phone must still show the whole rim and nail corners. When the
    // cover crop would hide a spot, give the working field a little more room.
    if(stage) {
      const margin=Math.min(46,Math.min(w,h)*.12);
      const spanX={ear:.60,nail:.62,hair:.43}[kind];
      const spanY={ear:.47,nail:.28,hair:.46}[kind];
      zoom=Math.min(zoom,(w-2*margin)/(background.width*spanX),
        (h-2*margin)/(background.height*spanY));
    }
    const imageW=zoom*background.width,imageH=zoom*background.height;
    left=(w-imageW)/2;
    top=imageH>=h?clamp(h*.52-imageH*scene.focus,h-imageH,0):(h-imageH)/2;
    sizing=clamp(Math.min(w,h)/380,.72,1.75);
    targets=scene.marks.map(m=>({
      x:(left+m.u*imageW)/width, y:(top+m.v*imageH)/height,
      dirX:m.dirX, dirY:m.dirY, hitRadius:clamp(30*sizing,26,38),
      contactRadius:clamp((kind==='hair'?3.3:kind==='ear'?Math.min(m.h*.40,7):kind==='nail'?
        Math.min(6,m.h*.6):7)*sizing,2.7,10)
    }));
  }
  function getGripPoint(i,progress=0,chipped=false) {
    resize();
    const root=targets[i],m=scene.marks[i];
    if(!root) return null;
    if(stage&&kind==='nail'&&m.shape==='spread'){
      const side=Math.sign(m.dirX)||1;
      return {x:root.x+(side*m.w*.46+progress*m.dirX*m.w*.35)*sizing/width,
        y:root.y+(2.2+progress*m.dirY*m.w*.40)*sizing/height};
    }
    const tip=kind==='hair'?m.h*(.72+.35*progress):kind==='nail'?
      (stage?(m.w*(m.shape==='spread'?.43:m.shape==='straight'?.34:.22)+progress*m.w*.51):5+10*progress):
      kind==='ear'?(stage?m.h*.25+6*progress:3+7*progress):0;
    const seamOffset=kind==='ear'&&chipped?-.13*m.w*sizing:0;
    return {x:root.x+(tip*sizing*root.dirX+seamOffset*Math.cos(m.angle||0))/width,
      y:root.y+(tip*sizing*root.dirY+seamOffset*Math.sin(m.angle||0))/height};
  }
  function pieceAt(i,x,y,w,h,rotation=0,variant) {
    ctx.save();ctx.translate(x,y);ctx.rotate(rotation);
    drawActivityPiece(ctx,{kind,index:i,level:stage?.id,variant},w,h);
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
    const t=targets[i],m=scene.marks[i],a=frame.active?.index===i?frame.active:null;
    const p=clamp(frame.progress?.[i]||0,0,1),u=sizing;
    const rx=t.x*width,ry=t.y*height, chipped=kind==='ear'&&!!frame.chipped?.[i];
    const pos=frame.tool && a ? frame.tool : a?{x:a.x*width,y:a.y*height}:null;
    if(a?.detached) {
      if(kind==='ear'&&a.variant==='chip') {
        const source=getGripPoint(i,0,true);
        earOnSkin(i,m,source.x*width,source.y*height,0,true);
      }
      if(kind==='hair'){
        const thickness=stage?m.w*.54*u:1.6*u;
        shaft(ctx,pos.x+3*u,pos.y+m.h*.9*u,pos.x,pos.y,m.shape||'straight',
          m.color||'#39291e',thickness,0,true);
      } else {
        const drop=kind==='nail'?m.w*.29:kind==='pimple'?2:0;
        const w=kind==='pimple'?10:m.w, h=kind==='pimple'?14:m.h;
        pieceAt(i,pos.x,pos.y+drop*u,w*u,h*u,kind==='nail'?Math.PI*.49:m.angle||0,a.variant);
      }
      return;
    }
    if(frame.collected?.[i]||(m.coveredBy!=null&&!frame.collected?.[m.coveredBy]))return;
    const grip=getGripPoint(i,p,chipped),gx=grip.x*width,gy=grip.y*height;
    const ex=pos?.x??gx,ey=pos?.y??gy,dx=ex-gx,dy=ey-gy;
    if(kind==='ear'){
      if(stage?.wax==='wet'&&(a||p)){
        const length=Math.hypot(ex-rx,ey-ry);
        if(length>3*u){
          ctx.save();ctx.translate(rx,ry);ctx.rotate(Math.atan2(ey-ry,ex-rx));
          const r=m.h*u;
          const shine=ctx.createLinearGradient(0,-r*.24,0,r*.24);
          shine.addColorStop(0,'rgba(125,64,19,.86)');shine.addColorStop(.36,'rgba(223,155,66,.80)');
          shine.addColorStop(.55,'rgba(248,192,105,.85)');shine.addColorStop(1,'rgba(127,67,20,.79)');
          ctx.beginPath();ctx.moveTo(0,-r*.27);ctx.bezierCurveTo(length*.38,-r*.06,length*.73,-r*.016,length,-r*.14);
          ctx.lineTo(length,r*.12);ctx.bezierCurveTo(length*.65,r*.024,length*.32,r*.12,0,r*.29);
          ctx.closePath();ctx.fillStyle=shine;ctx.fill();ctx.restore();
        }
      }
      earOnSkin(i,m,ex,ey,p,chipped);
    }else if(kind==='nail'){
      const visible=Math.max(3*u,Math.hypot(ex-rx,ey-ry));
      const angle=Math.atan2(ey-ry,ex-rx);
      const isWide=m.shape==='spread'||m.shape==='fluff'||m.shape==='sheet';
      const projected=Math.max(visible+2*u,m.w*u*(isWide?.69:.38));
      const thickness=(m.h||12)*u*(.95+.15*p);
      // The visible end tracks the exact jaw center. Its lower layers remain
      // underneath the free edge until the bundle has been pulled outward.
      ctx.save();ctx.translate(ex,ey);ctx.rotate(angle);
      ctx.translate(-projected*.43,0);
      drawActivityPiece(ctx,{kind,index:i,level:stage?.id},projected,thickness);
      if(m.shape==='straight') {
        // One loose textile filament extends beyond its matte bundle all the
        // way to the grippable end. Fine cutout wisps can be subpixel here.
        const tip=projected*.43;
        ctx.beginPath();ctx.moveTo(-projected*.3,-.15*u);
        ctx.bezierCurveTo(-projected*.05,.6*u,projected*.25,-1.4*u,tip,0);
        line(ctx,'rgba(62,45,32,.86)',.85*u);
      }
      ctx.restore();
    }else if(kind==='hair'){
      const strain=a?clamp(Math.hypot(dx,dy)/(24*u),0,1):0;
      const sx=clamp(dx*.025,-3*u,3*u),sy=clamp(dy*.025,-3*u,3*u);
      if(strain)skinShift(i,rx,ry,sx,sy,1+strain*.08,1+strain*.08);
      const bx=rx+sx,by=ry+sy;
      ellipse(ctx,bx,by,3.1*u,2.6*u,radial(ctx,bx,by,3.2*u,
        [[0,'rgba(82,46,32,.52)'],[.49,'rgba(134,84,60,.26)'],[1,'rgba(174,111,72,0)']]));
      shaft(ctx,bx,by,ex,ey,m.shape||'straight',m.color||'#39291e',(stage?m.w*.54:1.6)*u,strain);
    }else {
      const pressure=clamp(a?.grip||0,0,1),exposed=clamp(a?.exposed??p,0,1);
      if(pressure||p)skinShift(i,rx,ry,0,-2*u*pressure,1-.16*pressure,1+.10*pressure);
      pressBump(ctx,rx,ry,m.w*u,pressure,exposed);
      if(exposed>.055)pieceAt(i,ex,ey,(5+exposed*4)*u,(3+exposed*13)*u,-.13);
    }
  }
  function draw(frame={}) {
    resize();
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const photoW=background.width*zoom,photoH=background.height*zoom;
    // Fill only the photographic margins: reflect the outer, nontarget texture
    // if fitting the full touchable field leaves an extremely tall or wide bar.
    const startCol=Math.floor(-left/photoW),endCol=Math.ceil((width-left)/photoW);
    const startRow=Math.floor(-top/photoH),endRow=Math.ceil((height-top)/photoH);
    for(let row=startRow;row<endRow;row++){
      for(let col=startCol;col<endCol;col++){
        const flipX=Math.abs(col)%2,flipY=Math.abs(row)%2;
        ctx.save();ctx.translate(left+(col+flipX)*photoW,top+(row+flipY)*photoH);
        ctx.scale(flipX?-1:1,flipY?-1:1);
        ctx.drawImage(background,0,0,photoW,photoH);ctx.restore();
      }
    }
    for(let i=0;i<targets.length;i++)renderTarget(i,frame);
    const tool=frame.tool;
    if(!tool)return;
    if(kind==='pimple') {
      const x=tool.x,y=tool.y,angle=tool.angle??Math.PI/2,tilt=angle-halfPi;
      const axisX=Math.cos(tilt),axisY=Math.sin(tilt),gap=tool.gap;
      ctx.save();ctx.translate(x,y);ctx.rotate(tilt);
      fingertips.forEach((pad,i)=>{
        const ux=pad.side*axisX,uy=pad.side*axisY;
        const farX=ux<0?-x:width-x,farY=uy<0?-y:height-y;
        ctx.save();ctx.translate(pad.side*gap*.5,0);
        fingertip(ctx,pads[i],pad,farX*ux+farY*uy-gap*.5,sizing);ctx.restore();
      });
      ctx.restore();
    }else drawActivityTool(ctx,tool,kind);
  }
  resize();
  return {get targets(){resize();return targets;}, getGripPoint, draw};
}
