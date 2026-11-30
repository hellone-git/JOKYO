import {FLAT_CAST_X,FLAT_CAST_Y,wallPaths,paintWalls} from './crust-volume.js';
import {captureFallingChip,drawFallingChips} from './falling-chips.js';
import {PeelSheet} from './physics.js';
import {prepareCrustRelief,crustDepthPx,drawCrustStack,drawHanging} from './crust-relief.js';
import {createHealedSkin, drawRevealedSkin} from './healed-skin.js';
import {CLOSED_SPACING, REST_SPACING, MAX_SPACING, TOOL_ANGLE, createClosureHaptics, createResistanceHaptics, createToolGesture, drawTweezers, gripForSpacing} from './tweezers.js';

const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
const mix = (a,b,t) => a+(b-a)*t;
const ease = t => { t=clamp(t,0,1); return t*t*(3-2*t); };
const imageCache = new Map();

function loadPhoto(url) {
  if(!imageCache.has(url)) {
    const promise=new Promise((resolve,reject)=>{
      const img=new Image();
      img.onload=()=>resolve(img);
      img.onerror=()=>reject(new Error('画像を読み込めませんでした'));
      img.src=url;
    });
    imageCache.set(url,promise);
    promise.catch(()=>imageCache.delete(url));
  }
  return imageCache.get(url);
}

function canvasOf(w,h) {
  const c=document.createElement('canvas');
  c.width=w; c.height=h;
  return c;
}

function sheetFor(sprite, stage, thicknessAt) {
  const w=28,h=Math.max(10,Math.min(30,Math.round(w*sprite.height/sprite.width)));
  const sample=canvasOf(w,h);
  const ctx=sample.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingQuality="high";
  ctx.drawImage(sprite,0,0,w,h);
  const rgba=ctx.getImageData(0,0,w,h).data;
  const mask=new Uint8Array(w*h);
  for(let i=0;i<mask.length;i++) mask[i]=rgba[i*4+3]>63?1:0;
  // Sampling the fibers around a photographic edge can leave single-cell islands.
  // Keep distinct real spots, discard sub-pixel debris disconnected from them.
  const seen=new Uint8Array(mask.length),parts=[];
  for(let index=0;index<mask.length;index++) {
    if(!mask[index]||seen[index])continue;
    seen[index]=1;
    const component=[index];
    for(let j=0;j<component.length;j++) {
      const i=component[j],x=i%w,y=Math.floor(i/w);
      const neighbors=[];
      if(x>0)neighbors.push(i-1);if(x<w-1)neighbors.push(i+1);
      if(y>0)neighbors.push(i-w);if(y<h-1)neighbors.push(i+w);
      for(const k of neighbors) if(mask[k]&&!seen[k]){seen[k]=1;component.push(k);}
    }
    parts.push(component);
  }
  const largest=Math.max(0,...parts.map(p=>p.length));
  for(const part of parts) if(part.length<largest && part.length<=Math.max(3,largest*.016))
    for(const index of part)mask[index]=0;
  return new PeelSheet({mask,width:w,height:h,thicknessAt,stiffness:stage.stiffness??1,toughness:stage.toughness??1,seed:stage.id});
}

function trianglePath(path,a,b,c) {
  path.moveTo(a.x,a.y);path.lineTo(b.x,b.y);path.lineTo(c.x,c.y);path.closePath();
}

async function textureTones(sprite,seed) {
  const relief=prepareCrustRelief(sprite,true,seed);
  const ready=layer=>typeof createImageBitmap==='function'?createImageBitmap(layer).catch(()=>layer):layer;
  const tint=(color,source=relief.top)=>{
    const layer=canvasOf(sprite.width,sprite.height);
    const ctx=layer.getContext('2d');
    ctx.drawImage(source,0,0);ctx.globalCompositeOperation='source-atop';
    ctx.fillStyle=color;ctx.fillRect(0,0,layer.width,layer.height);
    return ready(layer);
  };
  // Reuse the same photographic UVs on the lit top, shaded top, underside, and
  // the three strata. The mesh can flip and tear without generating new images.
  const tones=await Promise.all([sprite,tint('rgba(58,33,30,.10)'),ready(relief.raking),
    tint('rgba(52,27,30,.26)',relief.raking),tint('rgba(144,93,73,.56)',relief.raking),ready(relief.top),
    tint('rgba(225,172,135,.13)'),ready(relief.lower),ready(relief.middle),ready(relief.upper)]);
  tones.relief=relief;
  return tones;
}

// The physical grid samples alpha once per cell, while the photographic border
// has subcell fibers and notches. Extrapolate a boundary triangle's affine UVs
// only through its original outside edges; the source alpha defines the outline.
function materialPath(path,ps,outer) {
  trianglePath(path,...ps);
  if(!outer)return;
  for(let j=0;j<3;j++){
    if(!(outer&(1<<j)))continue;
    const a=ps[j],b=ps[(j+1)%3],c=ps[(j+2)%3];
    const dx=((a.x+b.x)*.5-c.x)*.84,dy=((a.y+b.y)*.5-c.y)*.84;
    const tx=(b.x-a.x)*.34,ty=(b.y-a.y)*.34;
    path.moveTo(b.x,b.y);path.lineTo(a.x,a.y);
    path.lineTo(a.x+dx-tx,a.y+dy-ty);path.lineTo(b.x+dx+tx,b.y+dy+ty);path.closePath();
  }
}

function texturedTriangle(ctx, image, nodes, projected, outer=0) {
  const [a,b,c]=nodes, [p,q,r]=projected;
  const u=(b.u-a.u)*image.width, v=(b.v-a.v)*image.height;
  const s=(c.u-a.u)*image.width, t=(c.v-a.v)*image.height;
  const den=u*t-s*v;
  if(Math.abs(den)<1e-9) return;
  const ax=((q.x-p.x)*t-(r.x-p.x)*v)/den, bx=((r.x-p.x)*u-(q.x-p.x)*s)/den;
  const ay=((q.y-p.y)*t-(r.y-p.y)*v)/den, by=((r.y-p.y)*u-(q.y-p.y)*s)/den;
  const x0=a.u*image.width, y0=a.v*image.height;
  const xp=p.x-ax*x0-bx*y0, yp=p.y-ay*x0-by*y0;
  const pad=outer?Math.ceil(Math.max(Math.abs(a.u-b.u),Math.abs(a.u-c.u))*image.width+Math.max(Math.abs(a.v-b.v),Math.abs(a.v-c.v))*image.height):5;
  const minX=Math.max(0,Math.floor(Math.min(a.u,b.u,c.u)*image.width)-pad);
  const minY=Math.max(0,Math.floor(Math.min(a.v,b.v,c.v)*image.height)-pad);
  const maxX=Math.min(image.width,Math.ceil(Math.max(a.u,b.u,c.u)*image.width)+pad);
  const maxY=Math.min(image.height,Math.ceil(Math.max(a.v,b.v,c.v)*image.height)+pad);
  if(maxX<=minX || maxY<=minY)return;
  ctx.save();
  const mx=(p.x+q.x+r.x)/3,my=(p.y+q.y+r.y)/3;
  const expanded=projected.map(z=>{
    const dx=z.x-mx,dy=z.y-my;
    const len=Math.max(.4,Math.hypot(dx,dy));
    return {x:z.x+.68*dx/len,y:z.y+.68*dy/len};
  });
  const path=new Path2D();materialPath(path,expanded,outer);ctx.clip(path);
  ctx.transform(ax,ay,bx,by,xp,yp);
  ctx.drawImage(image,minX,minY,maxX-minX,maxY-minY,minX,minY,maxX-minX,maxY-minY);
  ctx.restore();
}

function renderSeams(ctx,sheet,points,rect) {
  const size=clamp(rect.w*.004,.33,.94);
  ctx.save();ctx.lineCap='round';
  function stroke(a,b,d) {
    const tx=mix(a.x,b.x,Math.min(1,.27+d)),ty=mix(a.y,b.y,Math.min(1,.27+d));
    const path=new Path2D();path.moveTo(a.x,a.y);
    path.quadraticCurveTo(mix(a.x,tx,.42)+(b.y-a.y)*.062,mix(a.y,ty,.42)-(b.x-a.x)*.062,tx,ty);
    ctx.lineWidth=size*(.25+d);ctx.strokeStyle=`rgba(55,26,25,${.15+.73*d})`;ctx.stroke(path);
    if(d>.68) {
      ctx.save();ctx.translate(-size*.34,size*.38);ctx.lineWidth=size*.38;
      ctx.strokeStyle='rgba(231,182,152,.5)';ctx.stroke(path);ctx.restore();
    }
  }
  for(let id=0;id<sheet.edges.length;id++){
    const edge=sheet.edges[id];
    if(edge.damage<.12 || (edge.g<0&&!edge.broken))continue;
    let prevA,prevB;
    for(const face of [edge.f,edge.g]){
      const tri=sheet.triangles[face];
      if(!tri?.active)continue;
      const k=tri.edges.indexOf(id);
      const a=tri.i[k],b=tri.i[(k+1)%3];
      if((a===prevA&&b===prevB)||(a===prevB&&b===prevA))continue;
      stroke(points[a],points[b],edge.damage);
      if(!edge.broken)break;
      prevA=a;prevB=b;
    }
  }
  ctx.restore();
}

// Unit normals in the deformed material control the light independently of
// triangle ordering. A folded-over triangle exposes a separate underside.
function faceTone(ns,ps,aspect,normal,compression) {
  const [a,b,c]=ns,[p,q,r]=ps;
  const screen=(q.x-p.x)*(r.y-p.y)-(r.x-p.x)*(q.y-p.y);
  if(screen*normal<0)return 4;
  const ax=(b.x-a.x)*aspect,ay=b.y-a.y,az=b.z-a.z;
  const bx=(c.x-a.x)*aspect,by=c.y-a.y,bz=c.z-a.z;
  const nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;
  const light=(-.39*nx-.49*ny+.78*nz)*Math.sign(normal)/(Math.hypot(nx,ny,nz)||1);
  const shade=.78-light+compression*.16;
  if(shade<-.08)return 6;
  return shade>.53?3:shade>.28?2:shade>.10?1:5;
}

const reliefMeshes=new WeakMap();

// Rotate local relief with the bent sheet. In the resting flat configuration
// the baked normal map has its original projection. Bending produces parallax
// from the heights of the individual crust nodules at their original UVs.
function projectMaterial(sheet,material,points,rect,depth,pinch) {
  if(!material)return;
  let cached=reliefMeshes.get(sheet);
  if(!cached||cached.height.length!==sheet.nodes.length){
    cached={height:Float32Array.from(sheet.nodes,n=>material.thicknessAt(n.u,n.v)),
      normals:new Float32Array(3*sheet.nodes.length)};
    reliefMeshes.set(sheet,cached);
  }
  const {height,normals}=cached;
  normals.fill(0);
  const aspect=rect.w/rect.h,nodes=sheet.nodes;
  for(const t of sheet.triangles){
    if(!t.active)continue;
    const a=nodes[t.i[0]],b=nodes[t.i[1]],c=nodes[t.i[2]];
    const direction=Math.sign((b.u-a.u)*(c.v-a.v)-(c.u-a.u)*(b.v-a.v));
    const ax=(b.x-a.x)*aspect,ay=b.y-a.y,az=b.z-a.z;
    const bx=(c.x-a.x)*aspect,by=c.y-a.y,bz=c.z-a.z;
    const nx=(ay*bz-az*by)*direction,ny=(az*bx-ax*bz)*direction,nz=(ax*by-ay*bx)*direction;
    for(const id of t.i){const k=id*3;normals[k]+=nx;normals[k+1]+=ny;normals[k+2]+=nz;}
  }
  for(let i=0;i<points.length;i++){
    const p=points[i],k=3*i,len=Math.hypot(normals[k],normals[k+1],normals[k+2]);
    if(!len)continue;
    const nx=normals[k]/len,ny=normals[k+1]/len,nz=normals[k+2]/len;
    const pinWeight=pinch?ease(Math.hypot((nodes[i].x-pinch.u)*aspect,nodes[i].y-nodes[i].z*.42-pinch.v)/.10):1;
    const elevation=depth*height[i]*.23*pinWeight;
    p.x+=nx*elevation;p.y+=(ny-(nz-1)*.42)*elevation;
    // Width of the flank and direction of extrusion both follow the surface.
    const vx=FLAT_CAST_X*nz-nx,vy=FLAT_CAST_Y*nz-ny;
    const tilt=clamp(Math.hypot(nx,ny)*1.8+Math.abs(nodes[i].z)*2,0,1);
    const local=1+tilt*.28*(clamp(height[i],0,1.45)-1);
    const thickness=depth*local/Math.max(1,Math.hypot(vx,vy));
    p.castX=vx*thickness;p.castY=vy*thickness;
  }
}

const boundContours=new WeakMap();
function bindContour(sheet,outline){
  let cached=boundContours.get(sheet);
  if(cached&&cached.count===sheet.nodes.length)return cached.faces;
  const triangles=sheet.triangles,nodes=sheet.nodes,first=triangles[0].i.map(i=>nodes[i]);
  const width=sheet.width||Math.round(1/(Math.max(...first.map(n=>n.u))-Math.min(...first.map(n=>n.u))));
  const height=sheet.height||Math.round(1/(Math.max(...first.map(n=>n.v))-Math.min(...first.map(n=>n.v))));
  const cells=new Map(),faces=triangles.map(()=>[]);
  const key=(x,y)=>y*width+x;
  for(let i=0;i<triangles.length;i++){
    const t=triangles[i],a=nodes[t.i[0]],b=nodes[t.i[1]],c=nodes[t.i[2]];
    const cell=key(Math.floor((a.u+b.u+c.u)*width/3),Math.floor((a.v+b.v+c.v)*height/3));
    if(!cells.has(cell))cells.set(cell,[]);
    cells.get(cell).push(i);
  }
  function weights(i,u,v){
    const t=triangles[i],a=nodes[t.i[0]],b=nodes[t.i[1]],c=nodes[t.i[2]];
    const bx=b.u-a.u,by=b.v-a.v,cx=c.u-a.u,cy=c.v-a.v,den=bx*cy-by*cx;
    const q=((u-a.u)*cy-(v-a.v)*cx)/den,r=(bx*(v-a.v)-by*(u-a.u))/den;
    return [1-q-r,q,r];
  }
  for(let k=0;k<outline.length;k+=4){
    const u=(outline[k]+outline[k+2])*.5,v=(outline[k+1]+outline[k+3])*.5;
    const x=Math.floor(u*width),y=Math.floor(v*height);let id=-1,best=sheet.partialGeometry?-.025:-.85;
    for(let row=Math.max(0,y-1);row<=Math.min(height-1,y+1);row++)for(let col=Math.max(0,x-1);col<=Math.min(width-1,x+1);col++){
      const candidates=cells.get(key(col,row));if(!candidates)continue;
      for(const i of candidates){
        const score=Math.min(...weights(i,u,v));if(score>best){best=score;id=i;}
      }
    }
    if(id>=0)faces[id].push(weights(id,outline[k],outline[k+1]),weights(id,outline[k+2],outline[k+3]));
  }
  boundContours.set(sheet,{count:nodes.length,faces});return faces;
}

function drawMeshWalls(ctx,sheet,material,points,dx,dy,depth){
  if(!material?.outline)return;
  const walls=wallPaths(),outline=bindContour(sheet,material.outline),nodes=sheet.nodes;
  for(let i=0;i<sheet.triangles.length;i++){
    const t=sheet.triangles[i];if(!t.active)continue;
    const sides=outline[i];
    const sample=weights=>{
      let x=0,y=0,fx=0,fy=0;
      for(let j=0;j<3;j++){
        const p=points[t.i[j]],a=weights[j];
        x+=a*p.x;y+=a*p.y;fx+=a*(p.castX??dx);fy+=a*(p.castY??dy);
      }
      return {x,y,dx:fx,dy:fy};
    };
    for(let j=0;j<sides.length;j+=2)walls.add(sample(sides[j]),sample(sides[j+1]));
    for(let j=0;j<3;j++){
      const e=sheet.edges[t.edges[j]];
      if(e.g<0?!sheet.partialGeometry:!e.broken&&sheet.triangles[e.f].active&&sheet.triangles[e.g].active)continue;
      const next=(j+1)%3,a=nodes[t.i[j]],b=nodes[t.i[next]],steps=4;
      for(let k=0;k<steps;k++){
        const f=(k+.5)/steps;
        if(material.opacityAt(mix(a.u,b.u,f),mix(a.v,b.v,f))<96)continue;
        const start=[0,0,0],end=[0,0,0];start[j]=1-k/steps;start[next]=k/steps;
        end[j]=1-(k+1)/steps;end[next]=(k+1)/steps;
        walls.add(sample(start),sample(end));
      }
    }
  }
  paintWalls(ctx,walls,sheet.seed,depth);
}

function renderSheet(ctx, sheet, tones, rect, pose) {
  if(!sheet || !tones || sheet.done)return;
  const nodes=sheet.nodes;if(!nodes.length)return;
  const depth=crustDepthPx(rect.w,sheet.seed);
  const {x,y,w,h}=rect,dx=depth*FLAT_CAST_X,dy=depth*FLAT_CAST_Y;
  const relief={top:tones[5],lower:tones[7],middle:tones[8],upper:tones[9]};
  const pinch=sheet.contact;
  const squeeze=pinch&&pose?clamp((pose.grip-1.1)/.55,0,1):0;
  const axisX=Math.cos(TOOL_ANGLE),axisY=Math.sin(TOOL_ANGLE);
  const radius=Math.max(6,w*.086);
  const points=nodes.map(n=>{
    const px=x+n.x*w,py=y+(n.y-n.z*.42)*h;
    if(!squeeze)return {x:px,y:py};
    const vx=(n.x-pinch.u)*w,vy=(n.y-n.z*.42-pinch.v)*h;
    const falloff=clamp(1-(vx*vx+vy*vy)/(radius*radius),0,1);
    const along=(vx*axisX+vy*axisY)*squeeze*falloff*.55;
    return {x:px-along*axisX,y:py-along*axisY,pressed:falloff>.01};
  });
  if(sheet.partialGeometry||nodes.some(n=>Math.abs(n.z)>.0005))
    projectMaterial(sheet,tones.relief,points,rect,depth,pinch);
  const fixed=new Path2D(), closeShadow=new Path2D(), raisedShadow=new Path2D(), moving=[];
  let active=0,still=0;
  for(const tri of sheet.triangles) {
    if(!tri.active)continue;
    active++;
    const ns=tri.i.map(i=>nodes[i]),ps=tri.i.map(i=>points[i]);
    const outer=sheet.partialGeometry?0:tri.edges.reduce((bits,id,j)=>sheet.edges[id].g<0?bits|(1<<j):bits,0);
    if(ns.every((n,i)=>!ps[i].pressed&&Math.abs(n.x-n.u)+Math.abs(n.y-n.v)+Math.abs(n.z)<.0005)) {
      materialPath(fixed,ps,outer);still++;continue;
    }
    const [a,b,c]=ns,lift=(a.z+b.z+c.z)/3;
    const normal=(b.u-a.u)*(c.v-a.v)-(c.u-a.u)*(b.v-a.v);
    const tone=faceTone(ns,ps,w/h,normal,ps.some(pt=>pt.pressed)?squeeze:0);
    const face={ns,ps,lift,tone,outer};moving.push(face);
    if(lift>.003&&!sheet.airborne){
      const shadow=ps.map((pt,i)=>({x:pt.x+dx+ns[i].z*w*.22,y:pt.y+dy+ns[i].z*h*.59}));
      trianglePath(lift>.045?raisedShadow:closeShadow,...shadow);
    }
  }
  if(!active)return;
  if(still===sheet.triangles.length && !sheet.partialGeometry) {
    drawCrustStack(ctx,tones[0],relief,rect,depth);
    renderSeams(ctx,sheet,points,rect);return;
  }

  ctx.save();ctx.fillStyle='rgba(64,32,32,.19)';
  ctx.shadowColor='rgba(61,35,32,.29)';ctx.shadowBlur=clamp(w*.030,1.1,11);
  ctx.fill(raisedShadow);ctx.shadowBlur=clamp(w*.011,.7,4);ctx.fill(closeShadow);ctx.restore();
  drawMeshWalls(ctx,sheet,tones.relief,points,dx,dy,depth);
  if(still){ctx.save();ctx.clip(fixed);ctx.drawImage(tones[5],x,y,w,h);ctx.restore();}

  // The elevated material can cast a shadow across still-bonded material too.
  if(still&&moving.length&&!sheet.airborne){
    ctx.save();ctx.clip(fixed);ctx.fillStyle='rgba(64,32,32,.16)';
    ctx.shadowColor='rgba(61,35,32,.23)';ctx.shadowBlur=clamp(w*.020,1,7);
    ctx.fill(raisedShadow);ctx.fill(closeShadow);ctx.restore();
  }
  moving.sort((a,b)=>a.lift-b.lift);
  for(const face of moving)texturedTriangle(ctx,tones[face.tone],face.ns,face.ps,face.outer);
  renderSeams(ctx,sheet,points,rect);
}

// Reconstruct only the separated material, using the final projected position
// of every vertex and the same edge damage, photographic UVs and sidewalls.
function tornMesh(sheet,fragment,drape) {
  if(!drape?.projected || drape.projected.length!==fragment.triangles.length)return null;
  const nodes=[],triangles=[],edges=[],byVertex=new Map(),byEdge=new Map();
  const uvKey=(u,v)=>Math.round(u*sheet.width)+(sheet.width+1)*Math.round(v*sheet.height);
  const oldEdges=new Map();
  const keyFor=(a,b)=>a<b?a+','+b:b+','+a;
  for(const e of sheet.edges)if(e.damage>0){
    const a=sheet.nodes[e.a],b=sheet.nodes[e.b];
    oldEdges.set(keyFor(uvKey(a.u,a.v),uvKey(b.u,b.v)),e);
  }
  for(let f=0;f<fragment.triangles.length;f++) {
    const uv=fragment.triangles[f],xy=drape.projected[f],z=drape.heights[f],v=drape.velocities?.[f];
    const ids=[];
    for(let k=0;k<3;k++){
      const j=2*k,u=uv[j],t=uv[j+1],key=uvKey(u,t);
      // Two lips of a tear may share the same texture UV and have distinct poses.
      const vertex=drape.vertexIds?.[f]?.[k]??key;
      let id=byVertex.get(vertex);
      if(id===undefined){
        id=nodes.length;byVertex.set(vertex,id);
        nodes.push({u,v:t,key,startX:xy[j],startY:xy[j+1],startZ:z[k],
          vx:v?.[j]||0,vy:v?.[j+1]||0,x:xy[j],y:xy[j+1]+.42*z[k],z:z[k]});
      }
      ids.push(id);
    }
    const sides=[];
    for(let k=0;k<3;k++){
      const a=ids[k],b=ids[(k+1)%3],key=keyFor(a,b);
      let id=byEdge.get(key);
      if(id===undefined){
        const old=oldEdges.get(keyFor(nodes[a].key,nodes[b].key));
        id=edges.length;byEdge.set(key,id);
        edges.push({a,b,f,g:-1,damage:old?.damage||0,broken:!!old?.broken});
      }else edges[id].g=f;
      sides.push(id);
    }
    triangles.push({i:ids,edges:sides,active:true});
  }
  const mesh={nodes,triangles,edges,partialGeometry:true,seed:sheet.seed,done:false,contact:null};
  return {mesh,byVertex,uvKey};
}

export function captureDrape(sheet, fragment, drape, grip, rect, releasePull=null) {
  const geometry=tornMesh(sheet,fragment,drape);
  if(!geometry)return null;
  const {mesh,byVertex,uvKey}=geometry,{nodes}=mesh;
  const gripNodes=sheet.triangles[grip.face].i.map(id=>{
    const n=sheet.nodes[id];return nodes[byVertex.get(drape.vertexIds?id:uvKey(n.u,n.v))];
  });
  if(gripNodes.some(n=>!n))return null;
  const mean=key=>gripNodes.reduce((sum,n,i)=>sum+n[key]*grip.weights[i],0);
  const origin={x:mean('startX'),y:mean('startY'),vx:mean('vx'),vy:mean('vy')};
  const anchor={u:grip.baseU,v:grip.baseV};
  let dot=0,cross=0,torque=0,radiusSquared=0,armX=0,armY=0;
  for(const n of nodes){
    const ox=(n.u-anchor.u)*rect.w,oy=(n.v-anchor.v)*rect.h;
    const px=(n.startX-origin.x)*rect.w,py=(n.startY-origin.y)*rect.h;
    armX+=px;armY+=py;
    dot+=ox*px+oy*py;cross+=ox*py-oy*px;
    torque+=px*(n.vy-origin.vy)*rect.h-py*(n.vx-origin.vx)*rect.w;
    radiusSquared+=px*px+py*py;
  }
  const radius=nodes.reduce((m,n)=>Math.max(m,Math.hypot((n.startX-origin.x)*rect.w,
    (n.startY-origin.y)*rect.h)),0);
  // As the last bond gives, the free mass turns briefly opposite the pull.
  // A pull through the middle supplies little torque.
  let recoil=0;
  if(releasePull&&!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches){
    const lever=Math.max(Math.hypot(armX,armY),radius*nodes.length*.12);
    const length=Math.hypot(releasePull.x,releasePull.y);
    if(lever*length>0)recoil=Math.min(.115,6/Math.max(1,radius))*(armY*releasePull.x-armX*releasePull.y)/(lever*length);
  }
  function sample(rect,pose,progress,age,mapFree) {
    const blend=ease(progress/.92),t=clamp(age/.22,0,1);
    const turn=recoil*Math.sin(t*2*Math.PI)*(1-t)**2;
    const cos=Math.cos(turn),sin=Math.sin(turn),xy=-sin*rect.h/rect.w,yx=sin*rect.w/rect.h;
    // The velocity relative to the jaw survives release and dissipates.
    // Translation of the jaw itself is supplied live by the pointer.
    const carry=age*Math.exp(-age*10)*(1-blend);
    for(const n of nodes) {
      const free=mapFree(n.u,n.v);
      const sx=n.startX-origin.x,sy=n.startY-origin.y;
      const x=mix(sx,free.x/rect.w,blend)+clamp((n.vx-origin.vx)*carry,-.09,.09);
      const y=mix(sy,free.y/rect.h,blend)+clamp((n.vy-origin.vy)*carry,-.09,.09);
      n.x=anchor.u+x*cos+y*xy;n.z=mix(n.startZ,free.z,blend);
      n.y=anchor.v+x*yx+y*cos+.42*n.z;
    }
    // Keep the exact barycentric point held between the jaws even while the
    // rest of its triangle changes shape during the release into free swing.
    mesh.contact={u:mean('x'),v:mean('y')-.42*mean('z')};
    return {mesh,rect:{x:pose.x-mesh.contact.u*rect.w,y:pose.y-mesh.contact.v*rect.h,w:rect.w,h:rect.h},
      pose:{...pose,grip:mix(pose.grip||1,1,blend)}};
  }
  return {
    startAngle:Math.atan2(cross,dot),startVelocity:clamp(torque/(radiusSquared||1),-4,4),radius,sample,
    draw(ctx,tones,rect,pose,progress,age,mapFree,airborne=false) {
      const shape=sample(rect,pose,progress,age,mapFree);
      shape.mesh.airborne=airborne;
      renderSheet(ctx,shape.mesh,tones,shape.rect,shape.pose);
    }
  };
}

export function mountPlay(canvas,{stage,saved,onChange,onComplete,demo=false,onDemoEnd,onError,zoomInput}) {
  const ctx=canvas.getContext('2d',{alpha:false});
  const points=new Map(), gesture=createToolGesture(), closureHaptics=createClosureHaptics();
  const resistanceHaptics=createResistanceHaptics();
  let viewW=1,viewH=1,dpr=1,alive=true,frame=0,sheet=null,base=null,sprite=null,tones=null;
  let healedSkin=null, hanging=null, motionPendingSave=false;
  const falling=[];
  let camera=1,pose=null,holding=false,caught=false,slipGate=false;
  let pair=null;
  let mouse=false,mouseSpacing=CLOSED_SPACING,completeCalled=Boolean(saved?.done),loadError=false,initialTime=0,demoStarted=false;
  let lastRender=0,demoDone=false,lastCommit=0,pendingTouch=false;
  let panX=0,panY=0,viewLeft=0,viewTop=0;
  const previousTouchAction=canvas.style.touchAction;
  canvas.style.touchAction='none';

  function initialRect() {
    // Keep a little of the real photograph outside both axes even in the
    // establishing view, so a first one-finger swipe can move it immediately.
    const factor=1.16*Math.max(viewW/stage.width,viewH/stage.height);
    const w=stage.width*factor,h=stage.height*factor;
    const {box}=stage;
    // On a narrow display the selected body region must stay within the initial crop.
    const crop=(view,photo,origin,length)=>{
      const margin=Math.min(16,view*.04);
      const lo=Math.max(view-photo,margin-origin*photo);
      const hi=Math.min(0,view-margin-(origin+length)*photo);
      return lo<=hi ? clamp((view-photo)/2,lo,hi) : clamp(view/2-(origin+length/2)*photo,view-photo,0);
    };
    const x=crop(viewW,w,box.x,box.w),y=crop(viewH,h,box.y,box.h);
    return {x,y,w,h};
  }
  function cameraRect(scale,dx,dy){
    const r=initialRect(),w=r.w*scale,h=r.h*scale;
    return {x:clamp(r.x+dx,viewW-w,0),y:clamp(r.y+dy,viewH-h,0),w,h};
  }
  function photoRect(){return cameraRect(camera,panX,panY);}
  function placeCamera(scale,x,y){
    const r=initialRect(),bounded=cameraRect(scale,x-r.x,y-r.y);
    return {x:bounded.x-r.x,y:bounded.y-r.y};
  }
  function panBy(dx,dy){
    if(!dx&&!dy)return;
    const current=photoRect(),next=placeCamera(camera,current.x+dx,current.y+dy);
    panX=next.x;panY=next.y;
    frameSoon();
  }
  function patchRect(){
    const r=photoRect(),b=stage.box;
    return {x:r.x+b.x*r.w,y:r.y+b.y*r.h,w:r.w*b.w,h:r.h*b.h};
  }
  function project(u,v){
    const r=patchRect();return {x:r.x+u*r.w,y:r.y+v*r.h};
  }
  function world(p){
    const r=patchRect();return {u:(p.x-r.x)/r.w,v:(p.y-r.y)/r.h};
  }
  function frameSoon(){
    if(alive&&!frame&&!document.hidden)frame=requestAnimationFrame(paintFrame);
  }
  function resting(){
    const c=project(.5,.5);
    return {x:clamp(c.x+39,18,Math.max(18,viewW-90)),
            y:clamp(c.y+47,38,Math.max(38,viewH-175)),spacing:REST_SPACING,
            rotation:TOOL_ANGLE,displayScale:.62,atRest:true};
  }
  function visibleTool() {
    const contact=caught&&sheet?.contact;
    return contact?{...pose,...project(contact.u,contact.v)}:pose;
  }
  function checkCameraGrip(rawUV) {
    if(!rawUV)return;
    // A hard anchor deliberately trails the fingers. Compare with the raw target
    // to detect camera clamping without spending fictitious peel work.
    const point=project(rawUV.u,rawUV.v);
    if(Math.hypot(point.x-pose.x,point.y-pose.y)>.75){
      release(!demo,false);
      slipGate=true;
    }
  }
  function parkTool(){
    if(!pose || pose.atRest)return;
    // Only the two jaws open. The world, the tip, and the shaft orientation
    // remain where the user left them. A second touch can pick it up again.
    pose={x:pose.x,y:pose.y,rotation:TOOL_ANGLE,reach:pose.reach,
          spacing:REST_SPACING,grip:gripForSpacing(REST_SPACING)};
  }
  function resize() {
    const b=canvas.getBoundingClientRect();
    if(!b.width||!b.height)return;
    const pixelRatio=Math.min(2,window.devicePixelRatio||1);
    const left=b.left||0,top=b.top||0;
    if(Math.abs(b.width-viewW)<.2&&Math.abs(b.height-viewH)<.2&&dpr===pixelRatio&&left===viewLeft&&top===viewTop)return;
    const first=viewW===1 && viewH===1,active=!!pair||mouse;
    const previous=photoRect(),rawUV=holding?world(pose):null;
    const oldW=viewW,oldH=viewH;
    const from=active&&pose?{x:pose.x,y:pose.y}:{x:oldW/2,y:oldH/2};
    const shiftX=viewLeft-left,shiftY=viewTop-top;
    viewLeft=left;viewTop=top;viewW=b.width;viewH=b.height;dpr=pixelRatio;
    canvas.width=Math.round(viewW*dpr);canvas.height=Math.round(viewH*dpr);
    if(first){pose=resting();frameSoon();return;}
    // Browser chrome can resize the field during a drag. Keep the existing
    // captured IDs and mesh grip. Changing the coordinate system does no work.
    for(const point of points.values()){point.x+=shiftX;point.y+=shiftY;}
    if(pair){
      pose=gesture.pose(points.get(pair[0]),points.get(pair[1]),{width:viewW,height:viewH});
      pose.x=clamp(pose.x,0,viewW);pose.y=clamp(pose.y,0,viewH);
    }else if(pose){
      pose.x=clamp(mouse?pose.x+shiftX:pose.x*viewW/oldW,0,viewW);
      pose.y=clamp(mouse?pose.y+shiftY:pose.y*viewH/oldH,0,viewH);
    }
    const to=active&&pose?pose:{x:viewW/2,y:viewH/2},r=initialRect();
    const next=placeCamera(camera,to.x-(from.x-previous.x)/previous.w*r.w*camera,
                                  to.y-(from.y-previous.y)/previous.h*r.h*camera);
    panX=next.x;panY=next.y;
    checkCameraGrip(rawUV);frameSoon();
  }
  function manualZoom(){
    const percent=zoomInput.valueAsNumber;
    if(!Number.isFinite(percent))return;
    const nextScale=clamp(percent/100,1,5);
    if(nextScale===camera)return;
    const old=photoRect(),ratio=nextScale/camera,rawUV=holding?world(pose):null;
    // A live grip stays on its photographed UV; an ordinary zoom uses the viewport center.
    const cx=holding&&pose?pose.x:viewW/2,cy=holding&&pose?pose.y:viewH/2;
    const next=placeCamera(nextScale,cx-(cx-old.x)*ratio,cy-(cy-old.y)*ratio);
    camera=nextScale;panX=next.x;panY=next.y;
    checkCameraGrip(rawUV);
    frameSoon();
  }
  function drawerFragment(f) {
    return {stageId:stage.id,bounds:f.bounds,uvArea:f.uvArea,
      triangles:f.triangles.map(t=>typeof t[0]==='number'?t:t.flat())};
  }
  function graspAngle(face,r) {
    const [a,b,c]=sheet.triangles[face].i.map(i=>sheet.nodes[i]);
    // Recover the local material orientation from both edges of the gripped
    // triangle before its constraints are removed. The hanging chip then
    // starts in the attitude in which it left the skin.
    let dot=0,cross=0;
    for(const n of [b,c]){
      const ox=(n.u-a.u)*r.w,oy=(n.v-a.v)*r.h;
      const nx=(n.x-a.x)*r.w,ny=(n.y-a.y-.42*(n.z-a.z))*r.h;
      dot+=ox*nx+oy*ny;cross+=ox*ny-oy*nx;
    }
    return Math.atan2(cross,dot);
  }
  function graspInFragment(fragment, grasp) {
    const face=grasp.face;
    const p=sheet.triangles[face].i.map(i=>sheet.nodes[i]);
    // Material UVs identify the triangle even when the gripped point lies on
    // a shared edge, or the deformed footprint overlaps a neighboring chip.
    return fragment.triangles.some(t=>t.every(([u,v],i)=>u===p[i].u && v===p[i].v));
  }
  function addFall(bounds,paint,velocity,depth){
    if(document.hidden)return;
    try{
      const chip=captureFallingChip(bounds,paint,velocity,dpr,depth,stage.id);
      if(chip)falling.push(chip);
    }catch(error){
      // Collection still commits if the browser cannot allocate a texture.
      console.warn('JOKYO: falling fragment texture unavailable',error);
    }
  }
  function dropTorn(fragment,drape,rect,pose,pinch){
    const mesh=tornMesh(sheet,fragment,drape)?.mesh;
    if(!mesh?.nodes.length)return;
    mesh.airborne=true;mesh.contact=pinch;
    const pad=Math.max(6,crustDepthPx(rect.w,mesh.seed)*2.5);
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity,vx=0,vy=0;
    for(const n of mesh.nodes){
      const x=rect.x+n.startX*rect.w,y=rect.y+n.startY*rect.h;
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      vx+=n.vx*rect.w;vy+=n.vy*rect.h;
    }
    addFall({left:left-pad,top:top-pad,right:right+pad,bottom:bottom+pad},
      c=>renderSheet(c,mesh,tones,rect,pose),{x:vx/mesh.nodes.length,y:vy/mesh.nodes.length},crustDepthPx(rect.w,mesh.seed));
  }
  function dropHeld(){
    const held=hanging,shown=held.shown,rect=patchRect(),now=performance.now();
    const b=held.fragment.bounds;
    const dt=(now-shown.now)/1000;
    const moved=pose.x!==shown.pose.x||pose.y!==shown.pose.y;
    const vx=moved&&dt>.001?(pose.x-shown.pose.x)/dt:shown.vx;
    const vy=moved&&dt>.001?(pose.y-shown.pose.y)/dt:shown.vy;
    const span=Math.hypot((b.u1-b.u0)*rect.w,(b.v1-b.v0)*rect.h);
    const depth=crustDepthPx(rect.w,stage.id);
    const radius=Math.max(span*1.8,held.transfer?.radius||0)+depth+16;
    const bounds={left:pose.x-radius,top:pose.y-radius,right:pose.x+radius,bottom:pose.y+radius};
    addFall(bounds,c=>drawHanging(c,sprite,rect,{...held,airborne:true},pose,now,tones),
      {x:vx,y:vy,spin:held.swing?.velocity},depth);
  }
  function commit(fragments=[]) {
    if(!sheet||demo)return;
    // The last skin bond and the grip are independent. Save both atomically
    // before showing controls that can leave or reset this run.
    const snapshot={...sheet.serialize(),done:sheet.done};
    if(hanging)snapshot.pendingChip={fragment:hanging.fragment,anchor:hanging.anchor};
    const justCompleted=sheet.done&&!completeCalled;
    if(justCompleted)completeCalled=true;
    lastCommit=performance.now();
    onChange?.(snapshot,fragments);
    if(justCompleted&&alive)onComplete?.();
  }
  function release(save,animate=true) {
    const had=holding, freed=hanging?.fragment;
    if(caught)pose=visibleTool();
    caught=false;
    resistanceHaptics.reset();
    if(had&&sheet)sheet.release();
    if(hanging&&animate)dropHeld();
    hanging=null;
    holding=false;slipGate=false;
    if(save && (had||freed||motionPendingSave)){commit(freed?[freed]:[]);motionPendingSave=false;}
    frameSoon();
  }
  function take(p) {
    if(!sheet||sheet.done||slipGate)return false;
    const uv=world(p),r=patchRect();
    if(p.grip<.80) return false;
    // A subpixel allowance keeps the visible antialiased rim pickable without
    // claiming a distant piece of material or changing where the jaw is drawn.
    holding=sheet.grab(uv.u,uv.v,.35/Math.max(r.w,r.h));
    return holding;
  }
  function act(p,liveTouch=false,feelRelease=liveTouch) {
    const previous=pose;
    pose=p;
    if(hanging) {
      if(p.grip<.58)release(!demo);
      frameSoon();return;
    }
    if(!sheet||sheet.done){frameSoon();return;}
    if(slipGate && p.grip<.55)slipGate=false;
    if(!holding) {
      take(p);frameSoon();return;
    }
    const r=patchRect(),target=world(p);
    const dx=p.x-previous.x,dy=p.y-previous.y;
    const grasp=sheet.held,pinch=sheet.contact;
    const startAngle=grasp?graspAngle(grasp.face,r):0;
    const result=sheet.move(target.u,target.v,p.grip,{du:dx/r.w,dv:dy/r.h,width:r.w,height:r.h});
    // Keep the raw target for the next event. The physical contact supplies a
    // temporary drawing position only while a hard bond actively resists it.
    caught=!!sheet.held&&result.resistance>0;
    const finalDetach=!demo&&!completeCalled&&sheet.done&&result.fragments.length>0;
    if(finalDetach&&feelRelease&&!document.hidden)resistanceHaptics.finishPeel();
    else if(liveTouch)resistanceHaptics.sample(caught);
    const released=[];
    for(const f of result.fragments){
      const fragment=drawerFragment(f);
      if(grasp&&!hanging&&graspInFragment(f,grasp)){
        const transfer=captureDrape(sheet,fragment,f.drape,grasp,r,finalDetach?{x:dx,y:dy}:null);
        hanging={fragment,anchor:{u:grasp.baseU,v:grasp.baseV},transfer,
          shown:{rect:r,pose,now:performance.now(),vx:0,vy:0},
          startAngle:transfer?.startAngle??startAngle,startVelocity:transfer?.startVelocity||0};
      }else{
        released.push(fragment);
        dropTorn(fragment,f.drape,r,p,pinch);
      }
    }
    if(!sheet.held||sheet.done){
      holding=false;caught=false;resistanceHaptics.reset();
      // An already-open pair can close again on its very next input sample.
      slipGate=p.grip>=.58;
    }
    if(!demo && (result.fragments?.length||!holding||((dx||dy)&&performance.now()-lastCommit>=100)))commit(released);
    frameSoon();
  }
  function loc(e){
    const rect=canvas.getBoundingClientRect();
    return {x:e.clientX-rect.left,y:e.clientY-rect.top,pointerType:e.pointerType};
  }
  function touchPose(live=true,feelRelease=live){
    if(!pair)return;
    const a=points.get(pair[0]),b=points.get(pair[1]);
    const next=gesture.pose(a,b,{width:viewW,height:viewH});
    const touch=a.pointerType==='touch'&&b.pointerType==='touch';
    if(live&&touch)closureHaptics.sample(next.spacing);
    act(next,live&&touch,feelRelease&&touch);
  }
  function mousePose(p){return {...p,rotation:TOOL_ANGLE,
                                  spacing:mouseSpacing,grip:gripForSpacing(mouseSpacing)};}
  function pointerDown(e){
    if(loadError){load();return;}
    if(demo){if(initialTime && performance.now()-initialTime>450)finishDemo();return;}
    if(!sheet)return;
    const p=loc(e);
    if(e.pointerType==='mouse'){
      if(e.button!==0||points.size)return;
      mouse=true;act(mousePose(p));
    }else{
      if(mouse||points.has(e.pointerId))return;
      points.set(e.pointerId,p);
      if(points.size===2){
        pair=Array.from(points.keys());gesture.reset();
        closureHaptics.reset();resistanceHaptics.reset();
        touchPose();
      }
    }
    try{canvas.setPointerCapture(e.pointerId);}catch{}
    e.preventDefault();
  }
  function pointerMove(e){
    if(demo)return;
    const p=loc(e);
    if(e.pointerType==='mouse'){if(mouse)act(mousePose(p));return;}
    const previous=points.get(e.pointerId);
    if(!previous)return;
    points.set(e.pointerId,p);
    if(pair?.includes(e.pointerId)){pendingTouch=true;frameSoon();}
    else if(points.size===1)panBy(p.x-previous.x,p.y-previous.y);
  }
  function pointerEnd(e){
    if(demo)return;
    const normal=e.type==='pointerup';
    if(e.pointerType==='mouse'){
      if(!mouse)return;
      if(normal&&Number.isFinite(e.clientX)&&Number.isFinite(e.clientY)){
        const p=loc(e);
        if(pose&&(p.x!==pose.x||p.y!==pose.y))act(mousePose(p));
      }
      mouse=false;release(true,normal);parkTool();frameSoon();return;
    }
    const previous=points.get(e.pointerId);
    if(!previous)return;
    const wasActive=pair?.includes(e.pointerId);
    // up can carry the final coalesced position; cancel/lostcapture often
    // report (0,0). Ignore their coordinates to avoid a synthetic jump.
    if(normal&&Number.isFinite(e.clientX)&&Number.isFinite(e.clientY)){
      const p=loc(e);
      if(wasActive&&(p.x!==previous.x||p.y!==previous.y)){points.set(e.pointerId,p);pendingTouch=true;}
      else if(points.size===1)panBy(p.x-previous.x,p.y-previous.y);
    }
    if(wasActive){
      if(pendingTouch){pendingTouch=false;touchPose(false,normal);}
      pair=null;release(true,normal);parkTool();gesture.reset();
    }
    points.delete(e.pointerId);
    // An already-down third finger never substitutes itself into a live grip.
    // The last remaining finger can pan immediately from its current position.
    frameSoon();
  }
  function wheel(e) {
    if(demo||!sheet||points.size||e.ctrlKey)return;
    e.preventDefault();
    const amount=clamp(e.deltaY*(e.deltaMode===1?.9:e.deltaMode===2?5:.055),-10,10);
    mouseSpacing=clamp(mouseSpacing+amount,CLOSED_SPACING-38,MAX_SPACING);
    const p=mousePose(loc(e));
    if(mouse)act(p);else{pose=p;frameSoon();}
  }
  function resetInput(){
    if(pendingTouch&&pair){pendingTouch=false;touchPose(false);}
    points.clear();pair=null;gesture.reset();mouse=false;release(true,false);parkTool();pendingTouch=false;
  }
  function finishDemo() {
    if(demoDone || !alive)return;
    demoDone=true;onDemoEnd?.();
  }
  function demoTick(now){
    if(!initialTime)initialTime=now;
    const t=(now-initialTime)/1000;
    if(t>=5.3){finishDemo();return;}
    const center=project(.49,.5),r=patchRect();
    const restingTip={x:center.x+Math.min(42,viewW*.11),y:center.y+34};
    const approach=ease((t-.9)/1.15),pull=ease((t-2.75)/1.45);
    const open=mix(REST_SPACING,MAX_SPACING,ease((t-.50)/.65));
    const spacing=mix(open,CLOSED_SPACING,ease((t-1.75)/.70));
    const p={
      x:mix(restingTip.x,center.x,approach)+pull*Math.min(91,r.w*.51),
      y:mix(restingTip.y,center.y,approach)-pull*Math.min(66,r.h*.36),
      spacing,rotation:TOOL_ANGLE,grip:gripForSpacing(spacing),ghost:t>.63&&t<4.8,
      displayScale:mix(.62,1,ease((t-.50)/.65)),atRest:t<.50
    };
    if(t>=2.45 && t<4.35){demoStarted=true;act(p);}
    else {if(demoStarted && (holding||hanging))release(false);pose=p;}
    if(t>=4.8)pose={...p,spacing:REST_SPACING,ghost:false};
  }
  function paintFrame(now){
    frame=0;
    if(!alive||document.hidden||!viewW)return;
    if(pendingTouch){pendingTouch=false;touchPose();}
    const elapsed=lastRender ? clamp((now-lastRender)/1000,0,1/24) : 1/60;
    lastRender=now;
    if(demo&&sheet&&!demoDone)demoTick(now);
    if(!alive)return;
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.fillStyle='#eae5da';ctx.fillRect(0,0,viewW,viewH);
    if(base&&sprite&&sheet){
      if(sheet.tick(elapsed)){
        motionPendingSave=!demo&&!hanging&&!sheet.done;frameSoon();
      }else if(motionPendingSave){
        motionPendingSave=false;
        if(!hanging&&!sheet.done)commit();
      }
      const r=photoRect();ctx.drawImage(base,r.x,r.y,r.w,r.h);
      const patch=patchRect();
      drawRevealedSkin(ctx,healedSkin,sheet,patch);
      const tool=visibleTool();
      renderSheet(ctx,sheet,tones,patch,tool);
      if(falling.length){
        drawFallingChips(ctx,falling,now,viewH);
        if(falling.length)frameSoon();
      }
      if(hanging&&pose){
        const prev=hanging.shown,dt=(now-prev.now)/1000;
        const vx=dt>.001?(pose.x-prev.pose.x)/dt:0,vy=dt>.001?(pose.y-prev.pose.y)/dt:0;
        hanging.shown={rect:patch,pose:{...pose},now,vx,vy};
        if(drawHanging(ctx,sprite,patch,hanging,pose,now,tones))frameSoon();
      }
      drawTweezers(ctx,tool||resting());
    }else if(loadError){
      ctx.fillStyle='#633944';ctx.textAlign='center';ctx.font='15px sans-serif';
      ctx.fillText('画像を読み込めませんでした',viewW/2,viewH/2-12);
      ctx.fillText('タップして再読み込み',viewW/2,viewH/2+18);
    }
    if(demo&&sheet&&!demoDone)frameSoon();
  }
  function visibility(){
    if(document.hidden){resetInput();falling.length=0;if(frame)cancelAnimationFrame(frame);frame=0;}
    else frameSoon();
  }
  function load(){
    loadError=false;
    Promise.all([loadPhoto(stage.base),loadPhoto(stage.sprite)]).then(async([b,s])=>{
      const prepared=await textureTones(s,stage.id);
      if(!alive){for(const t of prepared.slice(1))t.close?.();return;}
      base=b;sprite=s;tones=prepared;
      healedSkin=createHealedSkin(s,stage.id,b,stage.box);
      if(saved&&!demo)sheet=PeelSheet.restore(saved,prepared.relief.thicknessAt);
      else sheet=sheetFor(sprite,stage,prepared.relief.thicknessAt);
      if(!demo&&saved?.pendingChip?.fragment){
        // A process exit ends the grip. The normal host already reconciles
        // this state in storage; standalone mounts can also recover atomically.
        commit([saved.pendingChip.fragment]);
      }else if(sheet.done&&!completeCalled){
        commit();
      }
      frameSoon();
    }).catch(error=>{
      if(!alive)return;
      loadError=true;onError?.(error);
      frameSoon();
    });
  }
  const listeners=[
    [canvas,'pointerdown',pointerDown],[canvas,'pointermove',pointerMove],
    [canvas,'pointerup',pointerEnd],[canvas,'pointercancel',pointerEnd],
    [canvas,'lostpointercapture',pointerEnd],[canvas,'wheel',wheel,{passive:false}],
    [window,'resize',resize],[window,'blur',resetInput],[window,'pagehide',resetInput],
    [document,'visibilitychange',visibility]
  ];
  if(zoomInput)listeners.push([zoomInput,'input',manualZoom]);
  for(const [target,type,handler,options] of listeners)target.addEventListener(type,handler,options);
  const ro=typeof ResizeObserver==='function'?new ResizeObserver(resize):null;
  ro?.observe(canvas);resize();load();
  return ()=>{
    if(!alive)return;
    resistanceHaptics.reset();
    if(holding||hanging||motionPendingSave)release(true,false);
    falling.length=0;
    alive=false;points.clear();ro?.disconnect();cancelAnimationFrame(frame);
    if(tones)for(const tone of tones.slice(1))tone.close?.();
    canvas.style.touchAction=previousTouchAction;
    for(const [target,type,handler,options] of listeners)target.removeEventListener(type,handler,options);
  };
}
