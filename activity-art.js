import {createEarField,drawLargeEarPiece,prepareEarCoat,prepareEarPlug} from './ear-camera.js';
import {createPimpleArt,drawExtrudedCore} from './pimple-art.js';
import { createNailField, drawNailDrawerPiece, legacyNailStage } from './activity-nail.js';
import {createHairField, drawHairSpecimen, hairHitDistance, hairPhotoLayout, hairPoint, hairRootRatio} from './activity-hair.js';
import { waxPose, waxHitDistance, waxLift, drawWaxContact } from './activity-ear.js';
import { ACTIVITY_TOOL_APPEARANCE, drawActivityTool } from './activity-tool.js';
import { ACTIVITY_STAGES } from './activity-stages.js';

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const assets = new Map();

// u, v are landmarks on the uncropped photographs used for legacy sessions.
const anatomy = {
  ear: { focus: .55, marks: [
    { u: .504, v: .562, w: 30, h: 17, angle: -.36, dirX: .78, dirY: -.63 },
    { u: .548, v: .548, w: 27, h: 16, angle: -.49, dirX: .67, dirY: -.74 },
    { u: .576, v: .531, w: 20, h: 12, angle: -.63, dirX: .68, dirY: -.73 }
  ] },
  hair: { focus: .50, marks: [
    { u: .43, v: .53, material:'dark', w: 5, h: 32, dirX: .32, dirY: -.947 },
    { u: .64, v: .39, material:'dark', w: 4, h: 23, dirX: -.23, dirY: -.973 },
    { u: .56, v: .66, material:'coarse', w: 5, h: 27, dirX: .48, dirY: -.877 }
  ] },
  pimple: { focus: .50, marks: [
    { u: .513, v: .516, w: 24, h: 21, dirX: .02, dirY: -.9998 }
  ] }
};

function photo(kind, suffix = 'base') {
  return photoURL('./assets/' + kind + '-' + suffix + '.webp');
}

function photoURL(url) {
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
export async function prepareActivityPieces(kind,collection) {
  if(kind==='ear'){
    await Promise.all(['dry','wet'].map(type=>prepareEarPlug(type,t=>photo('ear','plug-'+t))));
    const oldTypes=new Set((collection||[]).filter(p=>p.kind==='ear'&&!p.canalSpecimen)
      .map(p=>ACTIVITY_STAGES.ear[p.level-1]?.targets[p.index]).filter(m=>m?.legacyCoatBand!=null).map(m=>m.material));
    await Promise.all([...oldTypes].map(type=>prepareEarCoat(type,t=>photo('ear','coat-'+t))));
  }
  if(kind==='nail'){
    const [atlas,debris]=await Promise.all([photo(kind,'materials'),photo(kind,'debris')]);
    materialPhotos.set(kind,atlas);materialPhotos.set('nail-debris',debris);
  }else if(kind==='ear'||kind==='hair')materialPhotos.set(kind,await photo(kind,'materials'));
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

export function drawActivityPiece(ctx,piece,width,height) {
  const {kind,index=0,level,variant}=piece;
  const mark=ACTIVITY_STAGES[kind]?.[level-1]?.targets[index] ?? (kind==='hair' && !level ? anatomy.hair.marks[index] : null);
  if(kind==='nail'&&piece.nailProfile&&materialPhotos.has('nail')) {
    return drawNailDrawerPiece(ctx,piece,mark || legacyNailStage.targets[0],materialPhotos.get('nail'),materialPhotos.get('nail-debris'),width,height);
  }
  if(kind==='ear'&&mark?.legacyCoatBand!=null&&(mark.plug||!piece.canalSpecimen))
    return drawLargeEarPiece(ctx,mark,width,height,variant,!piece.canalSpecimen);
  if(!mark||kind==='pimple')return drawLegacyPiece(ctx,piece,width,height);
  if(kind==='hair') {
    const atlas=materialPhotos.get('hair');
    if(atlas)drawHairSpecimen(ctx,atlas,mark,index,width,height);
    else drawLegacyPiece(ctx,piece,width,height);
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
  const hand=kind!=='pimple' && ACTIVITY_TOOL_APPEARANCE==='right-hand'
    ? await Promise.all([photo('pimple','thumb'),photo('pimple','index')]) : null;
  const handImages=hand?{thumb:hand[0],index:hand[1]}:null;
  const paintTool=(ctx,tool,toolKind=kind)=>drawActivityTool(ctx,tool,toolKind,handImages);
  if(kind==='ear') {
    // Existing unnumbered saves have exactly three flake indices.
    const entryWall=[[.32,.65],[.28,.52],[.43,.70]];
    const original=stage || {kind,targets:anatomy.ear.marks.map((m,i)=>({...m,
      x:entryWall[i][0],y:entryWall[i][1],plane:'entry',depth:.52,material:'dry'}))};
    const [outer,entry,canal]=await Promise.all([photo('ear','outer'),photo('ear','entry'),
      photo('ear','canal'),prepareActivityPieces('ear')]);
    return createEarField(canvas,original,{outer,entry,canal},drawActivityPiece,paintTool);
  }
  if(kind==='nail') {
    const [background,atlas,debris]=await Promise.all([photo('nail'),photo('nail','materials'),photo('nail','debris')]);
    return createNailField(canvas,stage || legacyNailStage,background,atlas,debris,paintTool);
  }
  if(kind==='pimple'&&stage) {
    return createPimpleArt(canvas,stage);
  }
  const scene=stage?{focus:stage.focus,marks:stage.targets.map(m=>({...m,u:m.x,v:m.y}))}:anatomy[kind];
  if(!scene) throw new Error('対象のコンテンツが見つかりません');
  const [,background,pads]=await Promise.all([(stage||kind==='hair')?prepareActivityPieces(kind):null,
    stage ? photoURL(stage.image) : photo(kind),kind==='pimple'?
    Promise.all([photo('pimple','thumb'),photo('pimple','index')]):null]);
  const ctx=canvas.getContext('2d');
  const hair=kind==='hair' ? createHairField(background,materialPhotos.get('hair'),scene.marks) : null;
  // The portrait is drawn exactly once in wide or short viewports. A small
  // color sample fills the surrounding margins without duplicating anatomy.
  const hairBackdrop=hair && stage?.hairFrame ? document.createElement('canvas') : null;
  if(hairBackdrop) {
    hairBackdrop.width=8;hairBackdrop.height=10;
    hairBackdrop.getContext('2d').drawImage(background,0,0,8,10);
  }
  const patches=kind==='pimple'?scene.marks.map(m=>skinPatch(background,m)):[];
  let width=1,height=1,ratio=1,zoom=1,sizing=1,left=0,top=0,targets=[];

  function resize() {
    const w=Math.max(1,canvas.clientWidth), h=Math.max(1,canvas.clientHeight);
    const dpr=Math.min(Math.max(1,window.devicePixelRatio||1),2);
    if(targets.length&&w===width&&h===height&&ratio===dpr)return;
    width=w;height=h;ratio=dpr;
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    if(hairBackdrop) {
      ({zoom,left,top}=hairPhotoLayout(background,w,h,stage.hairFrame));
    } else {
      zoom=Math.max(w/background.width,h/background.height);
      // A tall phone must still show the whole rim and nail corners. When the
      // cover crop would hide a spot, give the working field a little more room.
      if(stage) {
        const margin=Math.min(46,Math.min(w,h)*.12);
        const spanX={ear:.60,hair:.43}[kind];
        const spanY={ear:.47,hair:.46}[kind];
        zoom=Math.min(zoom,(w-2*margin)/(background.width*spanX),
          (h-2*margin)/(background.height*spanY));
      }
      const imageW=zoom*background.width,imageH=zoom*background.height;
      left=(w-imageW)/2;
      top=imageH>=h?clamp(h*.52-imageH*scene.focus,h-imageH,0):(h-imageH)/2;
    }
    const imageW=zoom*background.width,imageH=zoom*background.height;
    sizing=clamp(Math.min(w,h)/380,.72,1.75);
    targets=scene.marks.map(m=>({
      x:(left+m.u*imageW)/width, y:(top+m.v*imageH)/height,
      dirX:m.dirX, dirY:m.dirY, rootLength:hair?m.h*sizing*hairRootRatio:0, hitRadius:clamp(30*sizing,26,38),
      contactRadius:clamp((kind==='hair'?3.3:kind==='ear'?Math.min(m.h*.40,7):7)*sizing,2.7,10)
    }));
  }
  function getGripPoint(i,progress=0,chipped=false) {
    resize();
    const root=targets[i],m=scene.marks[i];
    if(!root) return null;
    if(hair){
      const point=hairPoint(m,i,{x:root.x*width,y:root.y*height},sizing,.73);
      return {x:point.x/width,y:point.y/height};
    }
    const tip=kind==='ear'?((stage?m.h*.25:3)+waxLift(m)*progress):0;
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
  function earOnSkin(i,m,x,y,p,chipped,held) {
    const pose=waxPose(m,sizing,x,y,p,held);
    const rest=getGripPoint(i,0,chipped);
    const attached=waxPose(m,sizing,rest.x*width,rest.y*height,0);
    drawWaxContact(ctx,m,attached,pose,p,sizing,chipped);
    pieceAt(i,pose.x,pose.y,pose.width,pose.height,pose.angle,chipped?'remainder':undefined);
  }
  function hitDistance(i,tip,p=0,chipped=false) {
    if(hair){
      resize();const root=targets[i];
      return root ? hairHitDistance(scene.marks[i],i,{x:root.x*width,y:root.y*height},sizing,tip) : Infinity;
    }
    if(kind!=='ear')return null;
    const grip=getGripPoint(i,p,chipped);
    if(!grip)return Infinity;
    const pose=waxPose(scene.marks[i],sizing,grip.x*width,grip.y*height,p);
    return waxHitDistance(pose,tip,chipped,sizing);
  }
  function renderTarget(i,frame) {
    const t=targets[i],m=scene.marks[i],a=frame.active?.index===i?frame.active:null;
    const p=clamp(frame.progress?.[i]||0,0,1),u=sizing;
    const rx=t.x*width,ry=t.y*height, chipped=kind==='ear'&&!!frame.chipped?.[i];
    const pos=frame.tool && a ? frame.tool : a?{x:a.x*width,y:a.y*height}:null;
    if(kind==='pimple') {
      if(frame.collected?.[i]||a?.detached||(frame.core?.index===i && frame.core.fraction===1)) {
        const r=2.4*u;
        ellipse(ctx,rx,ry,r,r*.8,radial(ctx,rx,ry,r,[[0,'rgba(108,70,50,.40)'],[1,'rgba(108,70,50,0)']]));
        return;
      }
      const pressure=clamp(a?.grip||0,0,1),exposed=clamp(frame.core?.index===i?frame.core.fraction:a?.exposed??p,0,1);
      if(pressure)skinShift(i,rx,ry,0,-2*u*pressure,1-.16*pressure,1+.10*pressure);
      pressBump(ctx,rx,ry,m.w*u,pressure,exposed);
      return;
    }
    if(a?.detached) {
      if(kind==='ear'&&a.variant==='chip') {
        const source=getGripPoint(i,0,true);
        earOnSkin(i,m,source.x*width,source.y*height,0,true);
      }
      if(kind==='ear') {
        // Separation only removes the contact shadow. The specimen retains
        // its size and the place on its surface that was caught by the jaws.
        const pose=waxPose(m,u,pos.x,pos.y,1,a);
        if(a.variant==='chip') {
          // The brittle chip can be caught from either side of a flake.
          // Keep its newly separated texture directly between the tips.
          pieceAt(i,pos.x,pos.y,pose.width,pose.height,pose.angle,'chip');
        }else pieceAt(i,pose.x,pose.y,pose.width,pose.height,pose.angle,a.variant);
        return;
      }
      pieceAt(i,pos.x,pos.y,m.w*u,m.h*u,m.angle||0,a.variant);
      return;
    }
    if(frame.collected?.[i]||(m.coveredBy!=null&&!frame.collected?.[m.coveredBy]))return;
    const grip=getGripPoint(i,p,chipped),gx=grip.x*width,gy=grip.y*height;
    const ex=pos?.x??gx,ey=pos?.y??gy,dx=ex-gx,dy=ey-gy;
    if(kind==='ear'){
      earOnSkin(i,m,ex,ey,p,chipped,a);
    }
  }
  function drawLegacyCore(frame) {
    const i=0,a=frame.active?.index===i?frame.active:null;
    if(frame.collected?.[i]||a?.detached)return;
    const exposed=clamp(frame.core?.index===i?frame.core.fraction:a?.exposed??frame.progress?.[i]??0,0,1);
    const pore=targets[i];
    drawExtrudedCore(ctx,pore.x*width,pore.y*height,exposed,sizing,i,false,frame.core?.opacity);
  }
  function draw(frame={}) {
    resize();
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const photoW=background.width*zoom,photoH=background.height*zoom;
    if(hairBackdrop) {
      if(photoW<width-.01 || photoH<height-.01) {
        ctx.drawImage(hairBackdrop,0,0,width,height);
        ctx.fillStyle='rgba(31,27,25,.68)';ctx.fillRect(0,0,width,height);
      }
      ctx.drawImage(background,left,top,photoW,photoH);
    } else {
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
    }
    if(hair){
      const view={width,height,zoom};
      const root=i=>({x:targets[i].x*width,y:targets[i].y*height});
      const active=frame.active?.index;
      for(const released of frame.hairPops?.keys() || []) {
        if(released!==active)hair.skin(ctx,released,root(released),sizing,view,frame);
      }
      if(targets[active])hair.skin(ctx,active,root(active),sizing,view,frame);
      for(let i=0;i<targets.length;i++)hair.strand(ctx,i,root(i),sizing,view,frame);
    }else for(let i=0;i<targets.length;i++)renderTarget(i,frame);
    const tool=frame.tool;
    if(kind==='pimple') {
      if(tool?.padTips)fingertips.forEach((pad,i)=>{
        const p=tool.padTips[i];
        ctx.save();ctx.translate(p.x,p.y);
        fingertip(ctx,pads[i],pad,width,sizing);
        ctx.restore();
      });
      drawLegacyCore(frame);
    }else if(tool)paintTool(ctx,tool,kind);
  }
  resize();
  return {get targets(){resize();return targets;}, getGripPoint, hitDistance, draw};
}
