// Distal free edge on the original 1024 × 1536 first-person right-foot photo.
// The nail plate is BELOW this curve; the tips emerge toward the top.
const rimStart=267/1024, step=16/1024;
const rimY=[481,469,459,452,447,443,440,437,435,433,432,431,
  432,432,434,435,438,441,445,449,456,462,471,483].map(y=>y/1536);
const rimEnd=rimStart+step*(rimY.length-1);
const cells={straight:0,spread:1,fluff:2,grime:3,crumb:3,hangnail:4,sheet:5};
// Six macro photographs share a 3 × 2 atlas. The y value registers a solid
// pixel near the right end of the specimen with the playable exposed lip.
const debrisPhotos={
  indigo:  {cell:0,anchorY:.547,aspect:3.7,length:1.0,tip:7.2},
  cotton:  {cell:1,anchorY:.496,aspect:1.95,length:.88,tip:7.5},
  keratin: {cell:2,anchorY:.410,aspect:1.86,length:.88,tip:7.1},
  sand:    {cell:3,anchorY:.496,aspect:1.68,length:.69,tip:6.5},
  earth:   {cell:4,anchorY:.496,aspect:1.80,length:.76,tip:6.8},
  wool:    {cell:5,anchorY:.574,aspect:1.52,length:.87,tip:7.8}
};
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export const nailRimX=fraction=>rimStart+fraction*(rimEnd-rimStart);
export function nailRimAt(x) {
  const u=clamp((x-rimStart)/step,0,rimY.length-1), i=Math.floor(u);
  return rimY[i]+(rimY[Math.min(i+1,rimY.length-1)]-rimY[i])*(u-i);
}
// The original one-piece collection remains independently resumable.
const legacyX=nailRimX(.70);
export const legacyNailStage={id:0,focus:.32,rimCoverage:0,targets:[{
  x:legacyX,y:nailRimAt(legacyX),w:22,h:9,shape:'straight',material:'straight',dirX:.25,dirY:-Math.sqrt(1-.25*.25)
}]};
function randomStream(seed) {
  return () => {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  };
}

function photoCell(ctx,atlas,cell,x,y,w,h,rotation=0) {
  ctx.save();ctx.translate(x,y);ctx.rotate(rotation);
  ctx.drawImage(atlas,(cell%3)*256,Math.floor(cell/3)*256,256,256,-w/2,-h/2,w,h);
  ctx.restore();
}

// The same fixed-size tile moves out from under the nail. In local coordinates,
// the root is at (0,0), positive y points out, and the tip ends at tipY.
function specimen(atlas,newAtlas,m,level,index,spreadLeft,spreadRight,s,debris,needMask=true) {
  const rand=randomStream(level*683+index*431+742);
  const coarse=m.shape==='grime'||m.shape==='crumb';
  const photo=debrisPhotos[debris];
  const depth=(m.w+.45*m.h+7)*(photo?.length??1)*s;
  const tipY=(photo?.tip??(m.shape==='straight'?5.3:5.6+rand()*1.5))*s;
  const photoWidth=photo?(depth+tipY)/photo.aspect:0;
  const half=photo?photoWidth*.62+2*s:.52*m.h*s+3*s;
  const left=Math.max(spreadLeft,half),right=Math.max(spreadRight,half);
  const density=2;
  const tile=document.createElement('canvas');
  tile.width=Math.ceil((left+right+12*s)*density);
  tile.height=Math.ceil((depth+tipY+5*s)*density);
  const ctx=tile.getContext('2d',{willReadFrequently:true});
  const ox=left+6*s, oy=depth+2*s;
  ctx.scale(density,density);ctx.translate(ox,oy);
  const order=level/10, width=(left+right);
  if (spreadLeft+spreadRight>8*s) {
    // Many little interlocked clumps form a low ridge. Each initial bit
    // belongs to just one removable plug: its patch clears with the plug.
    const count=Math.ceil(width/(4*s));
    const colors=['#69594e','#776c61','#867a6e','#4f4943','#91877b','#625d55'];
    const top=[], front=[], phase=rand()*Math.PI;
    for(let j=0;j<=count;j++) {
      const x=-spreadLeft+(spreadLeft+spreadRight)*j/count;
      const wave=Math.sin(phase+6.8*j/count);
      const tip=(1+order*order*1.6+rand()*(.7+2*order)+3.5*order*wave)*s;
      front.push([x,tip]);
      const edge=Math.abs(j/count-.5)*2;
      top.push([x*(.87+rand()*.12),-depth*((.55+rand()*.37)*(1-edge*.60))]);
    }
    ctx.beginPath();ctx.moveTo(...front[0]);
    for(const xy of front.slice(1))ctx.lineTo(...xy);
    const far=top[top.length-1], near=top[0];
    ctx.bezierCurveTo(spreadRight+2*s,-depth*.14,spreadRight*.78,-depth*.29,...far);
    for(const xy of top.reverse())ctx.lineTo(...xy);
    ctx.bezierCurveTo(near[0]-2*s,-depth*.31,-spreadLeft+3*s,-depth*.18,...front[0]);
    ctx.closePath();
    ctx.save();ctx.clip();
    ctx.fillStyle='#706258';ctx.fillRect(-left,-depth,left+right,depth+tipY);
    for(let j=0;j<count*2;j++) {
      const x=-spreadLeft+rand()*(spreadLeft+spreadRight);
      photoCell(ctx,atlas,rand()<.65?3:1,x,-depth*.24,depth*(.70+rand()*.6),15*s+depth*.45,rand()*2);
    }
    // Dust specks and stray cotton filaments break up the photographic edges.
    for(let j=0;j<count*16;j++) {
      const x=-spreadLeft+rand()*(spreadLeft+spreadRight), y=(-depth+rand()*(depth+tipY));
      ctx.fillStyle=colors[j%colors.length];
      ctx.fillRect(x,y,(.35+rand()*1.35)*s,(.4+rand())*s);
    }
    ctx.restore();
    for(let j=0;j<count;j++) {
      const x=front[j][0],y=Math.max(.6*s,front[j][1]);
      // Wispy photographed fringes prevent broad deposits from acquiring
      // the straight silhouette of a trimmed strip.
      photoCell(ctx,atlas,rand()<.55?0:2,x,y-1.8*s,(2+rand()*7)*s,(2+rand()*4)*s,rand()*2);
      ctx.strokeStyle=colors[j%colors.length];ctx.lineWidth=(.38+rand()*.45)*s;
      ctx.beginPath();ctx.moveTo(x-2*s,y-3*s);
      ctx.quadraticCurveTo(x+2*s,y-.5*s,x+(rand()-.5)*5*s,y+rand()*1.9*s);ctx.stroke();
    }
    // Loose, curved filaments along each flank become visible as the compacted
    // wad clears the nail. Their roots and tips travel with that same wad.
    for(const side of [-1,1]) {
      const outer=side<0?spreadLeft:spreadRight;
      for(let j=0;j<6;j++) {
        const y=-depth*(.12+rand()*.49), x=side*outer*(.77+rand()*.12);
        ctx.beginPath();ctx.moveTo(x-side*2*s,y+6*s);
        ctx.bezierCurveTo(x+side*(5+rand()*5)*s,y+5*s,x+side*(2+rand()*6)*s,y-4*s,x+side*(rand()*6)*s,y-7*s);
        ctx.lineWidth=(.35+rand()*.57)*s;ctx.strokeStyle=colors[j];ctx.stroke();
      }
    }
  }
  if(photo){
    // Annular cotton, angular grains and folded skin keep their own silhouette
    // as their hidden portion slides out; the photographed face is the hit mask.
    const length=depth+tipY;
    photoCell(ctx,newAtlas,photo.cell,(photo.anchorY-.5)*photoWidth,tipY-.55*s-(238/256-.5)*length,
      length,photoWidth,Math.PI/2);
  }else{
    const bodyW=Math.max(4*s,m.h*s), bodyLength=depth+tipY*.63;
    photoCell(ctx,atlas,cells[m.shape],0,(tipY-depth)*.5,
      bodyLength,bodyW,Math.PI/2+(rand()-.5)*.08);
    // A visible material-specific lip gives even a single protruding fibre a
    // real pixel to grip. It is part of the tile, so it moves with the body.
    const pale=m.shape==='sheet'||m.shape==='hangnail';
    const strands=coarse?4:m.shape==='straight'?2:6;
    for(let j=0;j<strands;j++) {
      const x=j===0?0:(rand()-.5)*Math.min(14*s,bodyW*.65);
      const end=j===0?tipY:tipY*(.35+rand()*.55);
      ctx.beginPath();ctx.moveTo(x+(rand()-.5)*bodyW*.55,-depth*.65);
      ctx.bezierCurveTo(x-2.3*s,-depth*.30,x+1.7*s,end-3*s,x,end);
      ctx.strokeStyle=pale?(j%2?'#d7b798':'#97765c'):coarse?'#685548':
        (j%3===0?'#403932':j%3===1?'#716458':'#998d80');
      ctx.lineWidth=(pale?1.55:coarse?1.45:j===0?1.35:.70)*s;
      ctx.lineCap='round';ctx.stroke();
    }
  }
  return {tile,ox,oy,density,depth,tipY,
    mask:needMask ? ctx.getImageData(0,0,tile.width,tile.height).data : null};
}

export function nailDrawerBounds(mark,profile) {
  const photo=debrisPhotos[profile.debris],depth=(mark.w+.45*mark.h+7)*(photo?.length??1);
  const half=photo?(depth+photo.tip)/photo.aspect*.62+2:Math.max(3,mark.h*.52+3);
  const l=Math.max(profile.left,half),r=Math.max(profile.right,half);
  return [l+r+12+Math.abs(mark.dirX)*(depth+8), depth*Math.abs(mark.dirY)+(l+r)*Math.abs(profile.slope)+14];
}
const drawerTiles=new Map();
export function drawNailDrawerPiece(ctx,piece,mark,atlas,newAtlas,w,h) {
  const profile=piece.nailProfile;
  const n=piece.level || 0;
  const key=[n,piece.index,profile.left,profile.right,profile.debris||'original'].join('/');
  if(!drawerTiles.has(key)) {
    if(drawerTiles.size>=64)drawerTiles.delete(drawerTiles.keys().next().value);
    drawerTiles.set(key,specimen(atlas,newAtlas,mark,n,piece.index,profile.left,profile.right,1,profile.debris,false));
  }
  const data=drawerTiles.get(key),slope=profile.slope||0;
  const u0=-data.ox,v0=-data.oy,du=data.tile.width/data.density,dv=data.tile.height/data.density;
  const centerX=u0+du/2+mark.dirX*(v0+dv/2);
  // Older drawer pieces were extracted downward from the previous photograph.
  const dirY=profile.dirY??Math.abs(mark.dirY);
  const centerY=slope*(u0+du/2)+dirY*(v0+dv/2);
  const [boxW,boxH]=nailDrawerBounds(mark,profile);
  ctx.save();ctx.scale(w/boxW,h/boxH);ctx.translate(-centerX,-centerY);
  ctx.transform(1,slope,mark.dirX,dirY,0,0);
  ctx.drawImage(data.tile,u0,v0,du,dv);ctx.restore();
}

export function createNailField(canvas,stage,background,atlas,newAtlas,drawTool) {
  const ctx=canvas.getContext('2d');
  let width=0,height=0,dpr=0,scale=1,imageW=1,imageH=1,left=0,top=0,targets=[],pieces=[];
  let plate;
  const order=stage.targets.map((m,i)=>({m,i})).filter(({m})=>m.coveredBy==null).sort((a,b)=>a.m.x-b.m.x);
  function resize() {
    const w=Math.max(1,canvas.clientWidth), h=Math.max(1,canvas.clientHeight);
    const ratio=clamp(window.devicePixelRatio||1,1,2);
    if(w===width&&h===height&&ratio===dpr)return;
    width=w;height=h;dpr=ratio;
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    // Fill the field while keeping the full width of the big nail in view, even
    // on very tall phones. Landscape is a closer crop around the same free edge.
    const zoom=Math.min(Math.max(w/background.width,h/background.height),w/(background.width*.64));
    imageW=background.width*zoom;imageH=background.height*zoom;
    left=(w-imageW)/2;top=imageH>=h?clamp(h*.48-imageH*stage.focus,h-imageH,0):(h-imageH)/2;
    scale=clamp(Math.min(w,h)/380,.72,1.65);
    pieces=stage.targets.map((m,i)=>{
      const rank=order.findIndex(item=>item.i===i);
      const a=rank<=0?rimStart:(order[rank-1].m.x+m.x)/2;
      const b=rank<0||rank===order.length-1?rimEnd:(m.x+order[rank+1].m.x)/2;
      // Loose threads, flakes and grains retain their own outlines. Only
      // compressed wads carry rim dust until the densely packed final stage.
      const packed=!m.debris || stage.id===10 || (stage.id>=7 && (m.debris==='wool'||m.debris==='earth'));
      const coverage=rank<0||!packed?0:stage.rimCoverage;
      const extend=coverage===1?1.2*scale:0;
      const sx=Math.max(0,(m.x-a)*imageW*coverage+extend);
      const ex=Math.max(0,(b-m.x)*imageW*coverage+extend);
      const spec=specimen(atlas,newAtlas,m,stage.id,i,sx,ex,scale,m.debris);
      const slope=(nailRimAt(m.x+.005)-nailRimAt(m.x-.005))/.010*imageH/imageW;
      const determinant=m.dirY-slope*m.dirX;
      return {...spec,m,slope,determinant,profile:{left:sx/scale,right:ex/scale,slope,dirY:m.dirY,...(m.debris?{debris:m.debris}:{})},
        rootX:left+m.x*imageW,rootY:top+nailRimAt(m.x)*imageH,
        // Moving a tile by this distance leaves its very back clear of the rim.
        travel:spec.depth+5*scale};
    });
    targets=pieces.map(p=>({x:p.rootX/w,y:p.rootY/h,dirX:p.m.dirX,dirY:p.m.dirY,contactRadius:5.5*scale}));
    plate=makePlate();
  }
  const rimScreenY=x=>top+nailRimAt((x-left)/imageW)*imageH;
  function makePlate() {
    // Subsurface detail loses sharpness in the keratin. Sample only the
    // distal patch at a lower resolution; the surface photo stays sharp.
    const sampling=.68/scale, inset=.012;
    const x=left+(rimStart-inset)*imageW, right=left+(rimEnd+inset)*imageW;
    const y=top+Math.min(...rimY)*imageH-2*scale, bottom=top+Math.max(...rimY)*imageH+70*scale;
    const buffer=document.createElement('canvas'), mask=document.createElement('canvas');
    mask.width=buffer.width=Math.ceil((right-x)*sampling);
    mask.height=buffer.height=Math.ceil((bottom-y)*sampling);
    const surface=mask.getContext('2d'), opacity=surface.createImageData(mask.width,mask.height);
    for(let col=0;col<mask.width;col++) {
      const px=x+(col+.5)/sampling, rim=rimScreenY(px);
      const sourceX=(px-left)/imageW;
      // At the lateral folds the surrounding skin obscures the nail.
      const side=clamp(Math.min(sourceX-rimStart,rimEnd-sourceX)/.016,0,1);
      for(let row=0;row<mask.height;row++) {
        const depth=(y+(row+.5)/sampling-rim)/scale;
        if(depth<0||depth>68)continue;
        // The free edge transmits more of the compacted dust. The pink bed
        // and the thickness of the nail progressively obscure deeper fibres.
        const transmission=.43*Math.exp(-depth/28)*clamp((68-depth)/14,0,1)*side;
        opacity.data[4*(row*mask.width+col)+3]=Math.round(255*transmission);
      }
    }
    surface.putImageData(opacity,0,0);
    return {buffer,ctx:buffer.getContext('2d'),mask,sampling,x,y};
  }
  function origin(p,progress) {
    return {x:p.rootX+p.m.dirX*p.travel*progress,y:p.rootY+p.m.dirY*p.travel*progress};
  }
  function getGripPoint(i,progress=0) {
    resize();const p=pieces[i],o=origin(p,progress);
    return {x:(o.x+p.m.dirX*(p.tipY-.55*scale))/width,y:(o.y+p.m.dirY*(p.tipY-.55*scale))/height};
  }
  function localPixel(p,dx,dy) {
    const u=(p.m.dirY*dx-p.m.dirX*dy)/p.determinant, v=(dy-p.slope*dx)/p.determinant;
    const x=Math.floor((u+p.ox)*p.density), y=Math.floor((v+p.oy)*p.density);
    return x<0||y<0||x>=p.tile.width||y>=p.tile.height?0:p.mask[4*(y*p.tile.width+x)+3];
  }
  function hitDistance(i,tool,progress=0) {
    resize();const p=pieces[i],o=origin(p,progress),padding=tool.hitPadding??0,tol=targets[i].contactRadius+padding;
    if(tool.y>rimScreenY(tool.x)+.5*scale+padding)return Infinity;
    // Only protruding fibres can meet the jaws, even when the buried part is
    // visible through the nail. Probe the actual material alpha at its rim.
    let d=Infinity;
    const sample=Math.min(.9,scale),steps=Math.ceil(tol/sample);
    for(let j=-steps;j<=steps;j++)for(let k=-steps;k<=steps;k++) {
      const dx=j*sample,dy=k*sample,sq=dx*dx+dy*dy;
      if(sq>=d||sq>tol*tol)continue;
      const x=tool.x+dx,y=tool.y+dy;
      if(y>rimScreenY(x)||localPixel(p,x-o.x,y-o.y)<52)continue;
      d=sq;
    }
    if(!Number.isFinite(d))return Infinity;
    const tip=getGripPoint(i,progress);
    return .90*Math.sqrt(d)/tol+.09*Math.min(1,Math.hypot(tool.x-tip.x*width,tool.y-tip.y*height)/(3*tol));
  }
  function drawBackground() {
    // On exceptionally tall screens, fill the top with fabric and the bottom
    // with skin from the same photograph. Do not duplicate the toe itself.
    const sw=background.width,sh=background.height;
    if(top>0) {
      ctx.drawImage(background,0,0,sw,1,left,0,imageW,top+1);
      ctx.drawImage(background,0,sh-1,sw,1,left,top+imageH-1,imageW,height-top-imageH+1);
    }
    ctx.drawImage(background,left,top,imageW,imageH);
  }
  function clipAtRim(skinSide) {
    ctx.beginPath();ctx.moveTo(0,rimScreenY(0));
    rimY.forEach((y,i)=>ctx.lineTo(left+(rimStart+i*step)*imageW,top+y*imageH));
    const end=skinSide?0:height;
    ctx.lineTo(width,rimScreenY(width));ctx.lineTo(width,end);ctx.lineTo(0,end);ctx.closePath();ctx.clip();
  }
  function paintTile(p,o,destination) {
    destination.save();
    destination.transform(1,p.slope,p.m.dirX,p.m.dirY,o.x,o.y);
    destination.drawImage(p.tile,-p.ox,-p.oy,p.tile.width/p.density,p.tile.height/p.density);
    destination.restore();
  }
  function draw(frame={}) {
    resize();ctx.setTransform(dpr,0,0,dpr,0,0);drawBackground();
    const attached=[];
    let lifted=null;
    for(const [i,p] of pieces.entries()) {
      const active=frame.active?.index===i?frame.active:null;
      if(frame.collected?.[i]&&!active?.detached)continue;
      if(p.m.coveredBy!=null&&!frame.collected?.[p.m.coveredBy])continue;
      const o=origin(p,frame.progress?.[i]||0);
      if(active&&frame.tool&&Number.isFinite(active.startX)&&Number.isFinite(active.base)) {
        // Preserve the point of contact when the jaws close off-center on a wide plug.
        const atGrip=origin(p,active.base);
        o.x=atGrip.x+frame.tool.x-active.startX*width;
        o.y=atGrip.y+frame.tool.y-active.startY*height;
      }
      if(active)lifted={p,o,detached:active.detached};
      else attached.push({p,o});
    }
    if(lifted&&!lifted.detached)attached.push(lifted);
    if(attached.length) {
      const {buffer,ctx:under,mask,sampling,x,y}=plate;
      under.setTransform(1,0,0,1,0,0);under.clearRect(0,0,buffer.width,buffer.height);
      under.setTransform(sampling,0,0,sampling,-x*sampling,-y*sampling);
      for(const {p,o} of attached)paintTile(p,o,under);
      under.setTransform(1,0,0,1,0,0);under.globalCompositeOperation='destination-in';
      under.drawImage(mask,0,0);under.globalCompositeOperation='source-over';
      ctx.save();clipAtRim(false);
      ctx.globalCompositeOperation='multiply';
      ctx.drawImage(buffer,x,y,buffer.width/sampling,buffer.height/sampling);
      ctx.restore();
      ctx.save();clipAtRim(true);
      for(const {p,o} of attached)paintTile(p,o,ctx);
      ctx.restore();
    }
    if(lifted?.detached)paintTile(lifted.p,lifted.o,ctx);
    if(frame.tool)drawTool(ctx,frame.tool,'nail');
  }
  resize();
  return {get targets(){resize();return targets;},getGripPoint,hitDistance,
    specimenProfile(i){resize();return {...pieces[i].profile};},
    pullDistance(i){resize();return pieces[i].travel;},draw};
}
