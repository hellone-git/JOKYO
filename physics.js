/*
 * A triangulated sheet with breakable skin bonds and separate, breakable
 * connections between neighboring material elements. Coordinates are in the
 * original stage sprite's UV space, including when a detached chip is saved.
 */
export const HEIGHT_PROJECTION = 0.42;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const ease = t => { t = clamp(t, 0, 1); return t*t*(3-2*t); };
const noise = (index, seed) => {
  let hash = Math.imul((index+1)^seed, 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  return ((hash ^ (hash >>> 16)) >>> 0)/4294967295;
};
const emptyMotion = () => ({fragments:[], advance:0, slip:0, stress:0, resistance:0});
const keyFor = (a,b) => a < b ? a+','+b : b+','+a;
const projectedY = node => node.y - node.z*HEIGHT_PROJECTION;
const savedCoordinate = value => Number(value.toFixed(6)) || 0;
const cross = (x1,y1,x2,y2) => x1*y2-y1*x2;

const cellNeighbors=[[1,0],[-1,0],[0,1],[0,-1]];

// Count the separate arms of the silhouette leaving a small neighborhood.
// A parallel strand only counts if it connects to the center inside the box.
function armJunction(mask,width,height,cx,cy,r){
  const size=2*r+1,center=r*size+r,seen=new Uint8Array(size*size);
  const cells=[center];seen[center]=1;
  for(let i=0;i<cells.length;i++){
    const x=cells[i]%size,y=Math.floor(cells[i]/size);
    for(const [dx,dy] of cellNeighbors){
      const nx=x+dx,ny=y+dy,px=cx+nx-r,py=cy+ny-r;
      if(nx<0||ny<0||nx>=size||ny>=size||px<0||py<0||px>=width||py>=height)continue;
      const id=ny*size+nx;
      if(!seen[id] && mask[py*width+px]){seen[id]=1;cells.push(id);}
    }
  }
  const rim=[];
  for(let i=0;i<size-1;i++)rim.push(i);
  for(let i=0;i<size-1;i++)rim.push(i*size+size-1);
  for(let i=0;i<size-1;i++)rim.push(size*size-1-i);
  for(let i=size-1;i>0;i--)rim.push(i*size);
  const gap=rim.findIndex(id=>!seen[id]);if(gap<0)return false;
  const arms=[];let x=0,y=0,count=0;
  for(let i=1;i<=rim.length;i++){
    const id=rim[(gap+i)%rim.length];
    if(seen[id]){x+=id%size-r;y+=Math.floor(id/size)-r;count++;}
    else if(count){arms.push([x,y]);x=y=count=0;}
  }
  if(arms.length!==2)return arms.length>=3;
  const [a,b]=arms;
  return a[0]*b[0]+a[1]*b[1]>.55*Math.hypot(...a)*Math.hypot(...b);
}

function faceNormal(nodes,face){
  const [a,b,c]=face.i.map(id=>nodes[id]);
  const x=b.x-a.x,y=b.y-a.y,z=b.z-a.z,u=c.x-a.x,v=c.y-a.y,w=c.z-a.z;
  return [y*w-z*v,z*u-x*w,x*v-y*u];
}

export class PeelSheet {
  constructor({mask, width, height, stiffness=1, toughness=1, seed=1, thicknessAt, gauges, forks}) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width<1 || height<1 ||
        !mask || mask.length!==width*height) throw new Error('Invalid stage material mask');
    this.width=width;
    this.height=height;
    this.stiffness=clamp(+stiffness || 1, .45, 2.5);
    this.toughness=clamp(+toughness || 1, .45, 2.5);
    this.seed=seed|0;
    const byteMask=mask.some(a=>a>1);
    this.mask=Uint8Array.from(mask, value=>value>(byteMask?64:.25)?1:0);
    this.junctions=new Map();
    this.nodes=[]; this.triangles=[]; this.edges=[];
    this.fractured=false;
    this.starters=[];
    this.held=null; this._mobile=[]; this._awake=false; this._quiet=0;
    this._buildMesh();
    this._material(thicknessAt,gauges);
    this.gridNodes=this.nodes.length;
    if(Array.isArray(forks)){
      for(const [root,faces] of forks)this._fork(this.nodes[root],faces);
      this._relink();
    }else this._splitFans(this.nodes);
    if(!this.sides)this._linkTriangleSides();
    this.total=this.triangles.length;
    this.remaining=this.total;
    this._syncAnchors();
  }

  _buildMesh() {
    const lookup=new Map(), sides=new Map();
    const vertex=(a,b)=>{
      const k=b*(this.width+1)+a;
      if(lookup.has(k)) return lookup.get(k);
      const index=this.nodes.length;
      const u=a/this.width, v=b/this.height;
      this.nodes.push({id:index,root:index,u,v,x:u,y:v,z:0,attached:true,faces:[],links:[],mobile:false,bendRatio:1,flexibility:1,
        ox:0,oy:0,oz:0,vx:0,vy:0,vz:0,screenVX:0,screenVY:0,previousX:u,previousY:v});
      lookup.set(k,index);
      return index;
    };
    const add=(i)=>{
      const id=this.triangles.length;
      const triangle={i,active:true,adhesion:1,bond:.68+.6*noise(id,this.seed+11),edges:[],u:0,v:0};
      for(const n of i) {
        this.nodes[n].faces.push(id);
        triangle.u+=this.nodes[n].u/3; triangle.v+=this.nodes[n].v/3;
      }
      for(let k=0;k<3;k++){
        const a=i[k], b=i[(k+1)%3], edgeKey=keyFor(a,b);
        let e=sides.get(edgeKey);
        if(e===undefined){
          e=this.edges.length; sides.set(edgeKey,e);
          this.edges.push({a,b,rootA:a,rootB:b,f:id,g:-1,damage:0,broken:false,materialStiffness:1,
            length:Math.hypot(this.nodes[a].u-this.nodes[b].u,this.nodes[a].v-this.nodes[b].v),
            strength:.7+.58*noise(e,this.seed+67)});
          this.nodes[a].links.push(e); this.nodes[b].links.push(e);
        } else this.edges[e].g=id;
        triangle.edges.push(e);
      }
      this.triangles.push(triangle);
    };
    for(let y=0;y<this.height;y++)for(let x=0;x<this.width;x++){
      if(!this.mask[y*this.width+x]) continue;
      const a=vertex(x,y), b=vertex(x+1,y), c=vertex(x+1,y+1), d=vertex(x,y+1);
      if((x+y)%2===0){ add([a,b,c]); add([a,c,d]); }
      else{ add([a,b,d]); add([b,c,d]); }
    }
  }

  _fork(original,faces){
    const id=this.nodes.length;
    const clone={...original,id,faces:[...faces],links:[]};
    for(const f of faces){
      const ids=this.triangles[f].i,corner=ids.indexOf(original.id);
      if(corner<0)throw new Error('Invalid saved tear topology');
      ids[corner]=id;
    }
    original.faces=original.faces.filter(f=>!faces.includes(f));
    this.nodes.push(clone);
  }

  _relink(){
    for(const n of this.nodes)n.links=[];
    for(let i=0;i<this.edges.length;i++){
      const e=this.edges[i],tri=this.triangles[e.f].active||e.g<0?this.triangles[e.f]:this.triangles[e.g];
      e.a=tri.i.find(id=>this.nodes[id].root===e.rootA);e.b=tri.i.find(id=>this.nodes[id].root===e.rootB);
      this.nodes[e.a].links.push(i);this.nodes[e.b].links.push(i);
    }
    this._linkTriangleSides();
  }

  _linkTriangleSides(){
    const pairs=new Map();
    this.sides=[];
    for(const n of this.nodes)n.sides=[];
    for(const face of this.triangles){
      if(!face.active)continue;
      for(let j=0;j<3;j++){
        const a=this.nodes[face.i[j]],b=this.nodes[face.i[(j+1)%3]],key=keyFor(a.id,b.id);
        const shared=pairs.get(key);
        if(shared){shared.other=face;continue;}
        // A torn seam disconnects neighboring faces. Each face still has its
        // own load-bearing lip with the original UV length. Forked corners
        // have different IDs, so opposite lips become independent spans.
        const seam=this.edges[face.edges[j]],length=seam.length,ratio=1/seam.materialStiffness;
        const side={a,b,face,other:face,limit2:(length*(1+.064*ratio))**2,
          recoveryLimit:length*(1+.059*ratio),warning2:(length*(1.003+.064*ratio))**2};
        pairs.set(key,side);this.sides.push(side);a.sides.push(side);b.sides.push(side);
      }
    }
  }

  _splitFans(candidates){
    // A grid corner alone transmits no load. Likewise the two lips of a
    // completed crack have separate positions even though their UVs coincide.
    const originalLength=this.nodes.length,count=candidates.length;
    for(let at=0;at<count;at++){
      const n=typeof candidates[at]==='number'?this.nodes[candidates[at]]:candidates[at];
      const unseen=new Set(n.faces.filter(f=>this.triangles[f].active));
      let first=true;
      while(unseen.size){
        const face=unseen.values().next().value,fan=[face];unseen.delete(face);
        for(let j=0;j<fan.length;j++)for(const id of this.triangles[fan[j]].edges){
          const e=this.edges[id],other=e.f===fan[j]?e.g:e.f;
          if(!e.broken&&unseen.delete(other))fan.push(other);
        }
        if(!first)this._fork(n,fan);
        first=false;
      }
    }
    if(this.nodes.length!==originalLength)this._relink();
  }

  _material(thicknessAt,gauges) {
    // Material UVs and face IDs never change when the sheet bends or is torn.
    // Four interior samples avoid mistaking a sharp silhouette for a uniformly
    // thin cell. Persist a compact, stage-local thickness for every face.
    const fromSave=gauges?.length===this.triangles.length;
    if(!fromSave && typeof thicknessAt!=='function')return;
    this.gauges=new Uint8Array(this.triangles.length);
    for(let id=0;id<this.triangles.length;id++){
      const t=this.triangles[id];
      let gauge;
      if(fromSave)gauge=gauges[id];
      else {
        let sum=thicknessAt(t.u,t.v);
        for(const i of t.i){
          const n=this.nodes[i];sum+=thicknessAt(.58*n.u+.42*t.u,.58*n.v+.42*t.v);
        }
        gauge=Math.round(sum*32);
      }
      this.gauges[id]=clamp(Number.isFinite(gauge)?gauge:106,0,255);
      const hard=ease((this.gauges[id]/128-.30)/.97);
      t.hardness=hard;t.adhesion=.84+.33*hard;
      t.bond=.90+.20*noise(id,this.seed+11);
    }
    for(const n of this.nodes){
      const hard=n.faces.reduce((sum,i)=>sum+this.triangles[i].hardness,0)/n.faces.length;
      n.bendRatio=.72+.66*hard;
      n.flexibility=1/(.82+.45*hard);
    }
    for(let i=0;i<this.edges.length;i++){
      const e=this.edges[i],a=this.triangles[e.f],b=e.g>=0?this.triangles[e.g]:a;
      const hard=(a.hardness+b.hardness)*.5;
      e.materialStiffness=.82+.42*hard;
      // A thin transition between adjacent plates is an easier fracture path.
      e.strength=(.90+.24*noise(i,this.seed+67))*(.84+.35*hard-.12*Math.abs(a.hardness-b.hardness));
    }
    this._bindPlates();
  }

  _bindPlates() {
    // Only neighboring thick areas form small coherent scales. They share
    // peel load until the substrate yields; valleys keep their own adhesion.
    const ts=this.triangles;
    const ranked=Array.from(ts.keys()).sort((a,b)=>ts[b].hardness-ts[a].hardness);
    for(const first of ranked){
      if(ts[first].plate || ts[first].hardness<.52)continue;
      const plate=[first];ts[first].plate=plate;
      const capacity=ts[first].hardness>.77?4:3;
      for(let at=0;at<plate.length && plate.length<capacity;at++){
        for(const id of ts[plate[at]].edges){
          const edge=this.edges[id],f=edge.f===plate[at]?edge.g:edge.f;
          if(f<0 || ts[f].plate || ts[f].hardness<.49 || ts[first].hardness-ts[f].hardness>.22)continue;
          plate.push(f);ts[f].plate=plate;
          if(plate.length===capacity)break;
        }
      }
    }
  }

  _loadedPlate(first,h,reach) {
    const face=this.triangles[first],plate=face.plate;
    if(!plate || plate.length<2 || h.attachedCount<=Math.max(4,.045*h.faces.length))return null;
    const local=[first];
    for(let at=0;at<local.length;at++)for(const id of this.triangles[local[at]].edges){
      const edge=this.edges[id],f=edge.f===local[at]?edge.g:edge.f;
      if(f<0 || edge.broken || local.includes(f))continue;
      const t=this.triangles[f];
      if(t.plate===plate && t.active && t.bond>0 && h.peelReach[f]<=reach+.64/Math.max(this.width,this.height))local.push(f);
    }
    return local.length>1 && local.length<h.attachedCount?local:null;
  }

  get done() { return !this.remaining; }
  get contact() {
    if(!this.held) return null;
    const {face,weights}=this.held;
    const indices=this.triangles[face].i;
    let u=0,v=0;
    indices.forEach((i,k)=>{
      const node=this.nodes[i];
      u+=node.x*weights[k]; v+=projectedY(node)*weights[k];
    });
    return {u,v};
  }
  _syncAnchors() {
    this._swipeEdges=null;
    for(const n of this.nodes){
      n.attached=n.faces.some(i=>this.triangles[i].active && this.triangles[i].bond>0);
    }
    this._updateMobile();
  }

  _updateMobile() {
    const pins=this.held?this.triangles[this.held.face].i:[];
    this._mobile=[];
    const frontier=[];
    for(let i=0;i<this.nodes.length;i++){
      const n=this.nodes[i];
      n.toSkin=n.attached?0:Infinity;
      if(n.attached)frontier.push(n);
      n.mobile=!n.attached && !n.starterFold && !pins.includes(i) && n.faces.some(f=>this.triangles[f].active);
      if(n.mobile)this._mobile.push(n);
      else {
        // Retain the visible position in the quasi-static geometry. Neither
        // fixed skin bonds nor the three grip vertices are displaced by gravity.
        n.ox=n.oy=n.oz=n.vx=n.vy=n.vz=0;
      }
    }
    if(this._mobile.length){
      for(let at=0;at<frontier.length;at++){
        const n=frontier[at];
        for(const id of n.links){
          const e=this.edges[id];
          if(e.broken || (!this.triangles[e.f].active && (e.g<0 || !this.triangles[e.g].active)))continue;
          const m=this.nodes[e.a===n.id?e.b:e.a];
          if(m.toSkin===Infinity){m.toSkin=n.toSkin+1;frontier.push(m);}
        }
      }
    }
    this._awake=this._mobile.length>0; this._quiet=0;
  }

  _component(start, distances=false) {
    const dist=new Int32Array(this.triangles.length); dist.fill(-1);
    const faces=[start]; dist[start]=0;
    for(let k=0;k<faces.length;k++){
      const f=faces[k];
      for(const id of this.triangles[f].edges){
        const edge=this.edges[id], near=edge.f===f?edge.g:edge.f;
        if(near<0 || edge.broken || dist[near]!==-1 || !this.triangles[near].active)continue;
        dist[near]=dist[f]+1; faces.push(near);
      }
    }
    return distances ? {faces,dist} : faces;
  }

  _refreshDomain() {
    const h=this.held;
    const {faces,dist}=this._component(h.face,true);
    h.faces=faces; h.dist=dist; h.order=[]; h.orderAt=0; h.sortedX=NaN;
    const edgeSet=new Set(), nodeSet=new Set();
    let tx=0,ty=0,bondCount=0;
    for(const f of faces){
      const t=this.triangles[f];
      if(t.bond>0){tx+=t.u; ty+=t.v; bondCount++;}
      for(const i of t.i)nodeSet.add(i);
      for(const e of t.edges)edgeSet.add(e);
    }
    h.nodes=[...nodeSet]; h.edges=[...edgeSet]; h.attachedCount=bondCount;h.returnOrder=null;
    // A small island receives work through its own narrow peel front. Using
    // the entire stage area here made the smallest patches pop free on contact.
    h.frontWork=Math.min(faces.length*4, Math.sqrt(faces.length*this.total)*.87+3);
    if(bondCount>0) {h.inX=tx/bondCount-h.baseU; h.inY=ty/bondCount-h.baseV;}
  }

  // Find the actual lip under a fingertip in display pixels, including the
  // outside edge of a remaining fragment after a tear.
  edgeAt(u,v,w,h,radius=14){
    let best=null,nearest=radius;
    for(let face=0;face<this.triangles.length;face++){
      const t=this.triangles[face];if(!t.active)continue;
      for(let j=0;j<3;j++){
        const e=this.edges[t.edges[j]],other=e.f===face?e.g:e.f;
        if(other>=0 && !e.broken && this.triangles[other].active)continue;
        const [a,b,c]=[0,1,2].map(k=>this.nodes[t.i[(j+k)%3]]);
        const dx=(b.x-a.x)*w,dy=(projectedY(b)-projectedY(a))*h,len=Math.hypot(dx,dy);
        if(len<.01)continue;
        const px=(u-a.x)*w,py=(v-projectedY(a))*h,f=clamp((px*dx+py*dy)/(len*len),0,1);
        const d=Math.hypot(px-f*dx,py-f*dy);if(d>=nearest)continue;
        // A curling lip can flip its visible winding. The next stroke still
        // runs from the surrounding skin towards the original material.
        const ux=(b.u-a.u)*w,uy=(b.v-a.v)*h,side=Math.hypot(ux,uy);
        const sign=Math.sign(ux*(c.v-a.v)*h-uy*(c.u-a.u)*w)||1;
        nearest=d;best={face,u:a.x+f*dx/w,v:projectedY(a)+f*dy/h,nx:-sign*uy/side,ny:sign*ux/side};
      }
    }
    for(const lift of this.starters){
      const o=lift.origin;
      if(!o || lift.count>=lift.needed || !this.triangles[lift.face].active)continue;
      const d=Math.hypot((u-o.u)*w,(v-o.v)*h);
      if(d<Math.min(radius,12) && d<=nearest+6)return o;
    }
    if(best){
      // Average the inward direction over adjacent cells. A diagonal photo
      // outline otherwise alternates between horizontal and vertical grid edges.
      const local=[best.face],seen=new Set(local);
      let sx=0,sy=0;
      for(let k=0;k<local.length && k<16;k++){
        const t=this.triangles[local[k]];
        sx+=(t.u-this.triangles[best.face].u)*w;sy+=(t.v-this.triangles[best.face].v)*h;
        for(const id of t.edges){
          const e=this.edges[id],next=e.f===local[k]?e.g:e.f;
          if(next>=0&&!e.broken&&!seen.has(next)&&this.triangles[next].active){seen.add(next);local.push(next);}
        }
      }
      const len=Math.hypot(sx,sy);
      if(len && sx*best.nx+sy*best.ny>0){
        sx=sx/len+best.nx;sy=sy/len+best.ny;
        const norm=Math.hypot(sx,sy);best.nx=sx/norm;best.ny=sy/norm;
      }
    }
    return best;
  }

  // Test the travel between input samples, even when both samples are on skin.
  // A fold exposes both its moving lip and the line still bonded to the skin.
  edgeCrossing(from,to,w,h){
    const dx=(to.u-from.u)*w,dy=(to.v-from.v)*h;
    if(!dx&&!dy)return null;
    if(!this._swipeEdges){
      this._swipeEdges=[];
      for(let face=0;face<this.triangles.length;face++){
        const t=this.triangles[face];if(!t.active)continue;
        for(let j=0;j<3;j++){
          const e=this.edges[t.edges[j]],other=this.triangles[e.f===face?e.g:e.f];
          if(!other?.active || e.broken || (t.bond>0 && other.bond<=0))
            this._swipeEdges.push({face,j});
        }
      }
    }
    let hit=null,first=Infinity;
    for(const {face,j} of this._swipeEdges){
      const ids=this.triangles[face].i,a=this.nodes[ids[j]],b=this.nodes[ids[(j+1)%3]];
      const sx=(b.x-a.x)*w,sy=(projectedY(b)-projectedY(a))*h;
      const det=cross(dx,dy,sx,sy);
      if(Math.abs(det)<1e-8)continue;
      const x=(a.x-from.u)*w,y=(projectedY(a)-from.v)*h;
      const time=cross(x,y,sx,sy)/det,along=cross(x,y,dx,dy)/det;
      if(time< -1e-8 || time>1+1e-8 || time>=first || along< -1e-8 || along>1+1e-8)continue;
      // Mesh triangles are wound clockwise in screen coordinates. Use their
      // material normal so a turned-over lip still responds to inward strokes.
      const ux=(b.u-a.u)*w,uy=(b.v-a.v)*h,len=Math.hypot(ux,uy);
      const nx=-uy/len,ny=ux/len;
      if(dx*nx+dy*ny<=0)continue;
      first=time;
      hit={face,u:from.u+time*dx/w,v:from.v+time*dy/h,nx,ny};
    }
    return hit;
  }

  liftEdge(edge,w,h){
    if(!edge || this.held || !this.triangles[edge.face]?.active)return null;
    const domain=this._component(edge.face,true);
    const t=this.triangles[edge.face];
    let lift=this.starters.find(l=>domain.dist[l.face]>=0 && domain.dist[l.face]<=12 &&
      Math.hypot((t.u-this.triangles[l.face].u)*w,(t.v-this.triangles[l.face].v)*h)<=20) ||
      this.starters.find(l=>domain.dist[l.face]>=0 && l.count>=l.needed &&
        (l.faces.includes(edge.face)||t.edges.some(id=>{
          const e=this.edges[id];return l.faces.includes(e.f===edge.face?e.g:e.f);
        })));
    if(!lift){
      lift={face:edge.face,origin:{...edge},count:0,needed:clamp(Math.round(2.45+2*(this.stiffness-.85)+(t.hardness??.5)),2,4),faces:[]};
      this.starters.push(lift);
    }
    const continuing=lift.count>=lift.needed;
    if(!continuing)lift.count++;
    const {faces}=this._component(lift.face,true);
    const bonded=faces.filter(id=>this.triangles[id].bond>0);
    // A continuing nail stroke exposes the last attachment; the next lifts it.
    const swipeLimit=bonded.length>1?bonded.length-1:bonded.length;
    const batch=continuing ? Math.min(swipeLimit,Math.ceil(faces.length*.12)) :
      Math.min(Math.max(0,bonded.length-1),Math.max(1,Math.min(18,Math.ceil(faces.length*.018))));
    for(const id of bonded.slice(0,batch)){this.triangles[id].bond=0;lift.faces.push(id);}
    if(continuing && batch===bonded.length){
      const fragment=this._collect(faces);
      this.starters=this.starters.filter(l=>this.triangles[l.face].active);
      this._syncAnchors();
      return {...lift,fragment};
    }
    lift.faces=lift.faces.filter(f=>domain.dist[f]>=0);
    // The curled lip holds its rest shape between nail strokes. Transfer
    // those vertices back to the gravity solver as soon as this island is held.
    lift.prepared=true;
    const vertices=new Set(lift.faces.flatMap(f=>this.triangles[f].i));
    for(const id of vertices)this.nodes[id].starterFold=false;
    this._syncAnchors();
    const root=this.triangles[lift.face],short=Math.min(w,h);
    const progress=continuing?lift.faces.length/faces.length:0;
    const depth=clamp(short*.13,5,15)+short*.16*progress;
    const cell=Math.min(w/this.width,h/this.height);
    const angle=2.18*lift.count/lift.needed;
    const radius=Math.max(10,short*.19)+Math.hypot(w,h)*progress;
    for(const id of vertices){
      const n=this.nodes[id];if(n.attached)continue;
      const weight=clamp(1-Math.hypot((n.u-root.u)*w,(n.v-root.v)*h)/radius,0,1);
      const arm=Math.min(depth,n.toSkin*cell)*weight;
      const inward=arm*(1-Math.cos(angle)),rise=arm*Math.sin(angle);
      n.z=rise/h;n.x=n.u+lift.origin.nx*inward/w;n.y=n.v+lift.origin.ny*inward/h;
      n.ox=n.oy=n.oz=n.vx=n.vy=n.vz=0;
    }
    for(const id of vertices)this.nodes[id].starterFold=true;
    this._updateMobile();
    return lift;
  }

  grabFlap(u,v,tolerance){
    const ready=new Set(),early=new Set();
    for(const lift of this.starters){
      const set=lift.count>=lift.needed?ready:early;
      for(const f of [lift.face,...lift.faces])set.add(f);
    }
    // Previously peeled material, including old saves, can be picked up again.
    if(!this.grab(u,v,tolerance,(t,f)=>ready.has(f)||(t.bond<=0&&!early.has(f))))return false;
    for(const id of this.held.nodes)this.nodes[id].starterFold=false;
    for(const lift of this.starters)if(this.held.dist[lift.face]>=0)lift.prepared=false;
    this._updateMobile();
    return true;
  }

  grab(u,v,tolerance=Math.min(.1,Math.max(.035,1.15/Math.min(this.width,this.height))),eligible=null) {
    if(!Number.isFinite(u) || !Number.isFinite(v) || this.done)return false;
    if(this.held)this.release();
    let face=-1, weights=null, nearest=Infinity, top=-Infinity;
    for(let f=0;f<this.triangles.length;f++){
      const t=this.triangles[f]; if(!t.active || (eligible&&!eligible(t,f)))continue;
      const [a,b,c]=t.i.map(i=>this.nodes[i]);
      const by=projectedY(b)-projectedY(a), cy=projectedY(c)-projectedY(a);
      const bx=b.x-a.x, cx=c.x-a.x, px=u-a.x, py=v-projectedY(a);
      const den=cross(bx,by,cx,cy);
      if(Math.abs(den)>1e-9){
        const wb=cross(px,py,cx,cy)/den, wc=cross(bx,by,px,py)/den, wa=1-wb-wc;
        if(wa>=-.0001 && wb>=-.0001 && wc>=-.0001) {
          const height=wa*a.z+wb*b.z+wc*c.z;
          if(height>top){face=f;weights=[wa,wb,wc];top=height;nearest=0;}
          continue;
        }
      }
      if(nearest===0)continue;
      // An edge tolerance also keeps thin and isolated triangle chips pickable.
      for(let j=0;j<3;j++){
        const p=this.nodes[t.i[j]], q=this.nodes[t.i[(j+1)%3]];
        const dx=q.x-p.x, dy=projectedY(q)-projectedY(p);
        const tEdge=clamp(((u-p.x)*dx+(v-projectedY(p))*dy)/(dx*dx+dy*dy||1),0,1);
        const d=(p.x+tEdge*dx-u)**2+(projectedY(p)+tEdge*dy-v)**2;
        if(d<nearest){
          nearest=d; face=f; weights=[0,0,0]; weights[j]=1-tEdge; weights[(j+1)%3]=tEdge;
        }
      }
    }
    if(face<0||nearest>Math.max(0,tolerance)**2)return false;
    const t=this.triangles[face], h={face,weights,baseU:0,baseV:0,prevU:u,prevV:v,goalU:u,goalV:v,
      driftX:0,driftY:0,pullX:0,pullY:0,frontX:0,frontY:0,referenceX:0,referenceY:0,totalTravel:0,slip:0,inX:0,inY:0};
    t.i.forEach((n,k)=>{h.baseU+=this.nodes[n].u*weights[k];h.baseV+=this.nodes[n].v*weights[k];});
    this.held=h;this._skinGoals=null;
    const picked=this.contact;
    h.offsetU=picked.u-u;h.offsetV=picked.v-v;
    h.startZ=t.i.reduce((sum,i,k)=>sum+this.nodes[i].z*weights[k],0);
    this._refreshDomain(); this._updateMobile();
    // Regripping a folded sheet starts in its visible pose, including the
    // residual displacement from gravity, rather than its flat texture UVs.
    for(const i of h.nodes){
      const n=this.nodes[i];n.grabX=n.x;n.grabY=n.y;n.grabZ=n.z;
    }
    return true;
  }

  _sortPeel(h, dx,dy) {
    const cell=1/Math.max(this.width,this.height);
    const t=this.triangles;
    if(this.gauges && !h.peelReach)h.peelReach=new Float32Array(t.length);
    const scored=h.faces.filter(f=>t[f].bond>0).map(f=>{
      const du=t[f].u-h.baseU, dv=t[f].v-h.baseV;
      const along=du*dx+dv*dy, across=du*dy-dv*dx;
      // A folded sheet advances toward the pull. A front can spread laterally,
      // but cannot jump through a slit or peel a remote edge on the same frame.
      const direct=Math.hypot(along*(along<0?1.38:1),across*.76);
      const detour=Math.max(0,h.dist[f]*cell*.70-Math.hypot(du,dv));
      const reach=direct+detour*.30+cell*.20*noise(f,this.seed+149);
      if(h.peelReach)h.peelReach[f]=reach;
      return {f,reach};
    });
    scored.sort((a,b)=>a.reach-b.reach);
    h.order=scored; h.orderAt=0; h.sortedX=dx; h.sortedY=dy;
  }

  _anchorResistance(h) {
    // After most of the sheet is free, a narrow last strip carries its load.
    const finish=1-ease(h.attachedCount/(.24*h.faces.length));
    const lastAnchorWork=.045*h.frontWork/Math.max(1,h.attachedCount);
    const resistance=1+finish*(2.6+lastAnchorWork);
    if(h.attachedCount!==1)return resistance;
    // A final tether takes a deliberate, finite amount of pull work. A tiny
    // remnant has a much narrower force-transmitting front than a whole flap.
    return 1.2*clamp(resistance,.061*h.frontWork,.092*h.frontWork);
  }

  _tautSupport(h,face,dx,dy) {
    if(h.loadedSupport!==face || h.attachedCount!==1)return false;
    const threshold=.5/Math.max(this.width,this.height);
    return this.triangles[face].i.some(i=>{
      const n=this.nodes[i];
      return (n.x-n.u)*dx+(projectedY(n)-n.v)*dy>threshold;
    });
  }

  _peelBonds(h,energy,dx,dy,stretch) {
    if(energy<=0)return 0;
    if(!Number.isFinite(h.sortedX) || h.sortedX*dx+h.sortedY*dy<.98)this._sortPeel(h,dx,dy);
    // For a fold-back peel, movement of the lifted tip is roughly twice the
    // distance traveled by the attachment front. Unspent work is not banked.
    const gripFootprint=Math.min(.05,.68/Math.min(this.width,this.height));
    const reach=gripFootprint+stretch*.53;
    let freed=0;
    while(energy>1e-8 && h.orderAt<h.order.length){
      const candidate=h.order[h.orderAt];
      const face=this.triangles[candidate.f];
      if(face.bond<=0){h.orderAt++;continue;}
      // A lifted, continuous sheet can transmit work back to its last loaded
      // tether even when the jaws are far away across the folded material.
      if(candidate.reach>reach && !this._tautSupport(h,candidate.f,dx,dy))break;
      const resistance=this._anchorResistance(h);
      const plate=face.plate?this._loadedPlate(candidate.f,h,reach):null;
      if(plate){
        // Accumulate work as residual bond strength on the actual faces. No
        // hidden grip-local reservoir can be reset or duplicated by regripping.
        let cost=0;
        for(const id of plate){const t=this.triangles[id];cost+=t.bond*t.adhesion;}
        cost*=resistance;
        const fraction=Math.min(1,energy/cost);
        for(const id of plate)this.triangles[id].bond*=1-fraction;
        energy=Math.max(0,energy-cost);
        if(fraction===1){freed+=plate.length;h.attachedCount-=plate.length;h.orderAt++;}
      }else{
        const effort=resistance*face.adhesion;
        const work=Math.min(face.bond,energy/effort);
        face.bond-=work;energy-=work*effort;
        if(face.bond<=1e-8){face.bond=0;freed++;h.attachedCount--;h.orderAt++;}
      }
    }
    return freed;
  }

  // Static adhesion on an actual hard tooth at the peel front. The free jaw
  // target is in UV; screen scale bounds its visible breakaway distance. A
  // scripted kinematic move without a screen drag still imposes its given pose.
  _resistFront(h,dx,dy,stretch,step,traction,energy,transport) {
    const released={held:false,freed:0,left:1};
    if(!this.gauges || !(transport?.width>0 && transport.height>0))return released;
    let tooth=h.stuck;
    if(tooth && (tooth.dx*dx+tooth.dy*dy<.25 || h.slip>.22 || traction<.06)){
      // Backing off unloads static friction; only the work already paid into
      // the skin bond persists. Reversing a few times cannot ratchet the jaw.
      h.stuck=null;h.rearm=h.totalTravel+.085;
      return released;
    }
    if(!tooth){
      if(traction<.18 || h.slip>.12 || h.totalTravel<(h.rearm??.012))return released;
      if(!Number.isFinite(h.sortedX) || h.sortedX*dx+h.sortedY*dy<.98)this._sortPeel(h,dx,dy);
      while(h.orderAt<h.order.length && this.triangles[h.order[h.orderAt].f].bond<=0)h.orderAt++;
      const lead=h.order[h.orderAt];
      const reach=Math.min(.05,.68/Math.min(this.width,this.height))+stretch*.53;
      if(!lead || (lead.reach>reach && !this._tautSupport(h,lead.f,dx,dy)))return released;
      const face=this.triangles[lead.f];
      if(face.hardness<.74 || face.bond<.24)return released;
      const faces=this._loadedPlate(lead.f,h,reach)??[lead.f];
      const strength=faces.reduce((sum,id)=>sum+this.triangles[id].bond*this.triangles[id].adhesion,0)/faces.length;
      // Thickness, the surviving bond and supporting plate determine how much
      // relative input travel the tooth can resist. The upper screen limit also
      // keeps a close-up from magnifying a short catch into a long lock.
      const uvBudget=(.016+.027*face.hardness)*Math.min(1.2,strength)*this.stiffness;
      tooth={faces,dx,dy,left:1,uvBudget,cost:strength*faces.length*this._anchorResistance(h),signal:.45+.55*face.hardness};
      h.stuck=tooth;
    }
    const screenStep=step*Math.hypot(dx*transport.width,dy*transport.height);
    const spent=Math.max(step/tooth.uvBudget,screenStep/8);
    const before=tooth.left, used=Math.min(1,before/spent);
    // The tooth cannot consume more adhesion energy than this translation
    // delivered, even if a very large zoom exhausts its static travel first.
    const fraction=Math.min(1,spent/before,energy*used/tooth.cost);
    tooth.cost*=1-fraction;
    tooth.left=Math.max(0,before-spent);
    for(const id of tooth.faces)this.triangles[id].bond*=1-fraction;
    if(tooth.left>1e-8)return {held:true,freed:0,left:0};
    h.stuck=null;h.rearm=h.totalTravel+.085;
    let freed=0;
    if(tooth.cost<1e-8){
      for(const id of tooth.faces)this.triangles[id].bond=0;
      freed=tooth.faces.length;h.attachedCount-=freed;
    }
    return {held:false,freed,left:1-used};
  }

  _overloaded(h,dx,dy,grip,step) {
    // Handle speed changes and pointer sampling in units of traveled material.
    // A smooth arc changes the following direction with it. Intact flat
    // material takes a sustained reversal; a loaded junction can yield sooner.
    if(this.fractured || h.faces.length<8)return false;
    const oldX=h.headingX??dx,oldY=h.headingY??dy;
    const follow=1-Math.exp(-step/.055);
    const x=oldX+(dx-oldX)*follow,y=oldY+(dy-oldY)*follow;
    h.headingX=x;h.headingY=y;
    if(grip<.995 || !h.attachedCount){h.crossLoad=null;h.weakX=h.weakY=0;return false;}
    const reversal=oldX*dx+oldY*dy<-.72 && Math.hypot(oldX,oldY)>.70;
    if(h.weakFace===undefined){
      h.weakFace=this._weakSection(h);
    }
    if(h.weakFace>=0 && h.attachedCount>1 && h.attachedCount<h.faces.length){
      const face=this.triangles[h.weakFace];
      const loaded=face.bond<=0 && face.i.some(id=>{
        const n=this.nodes[id];return Math.hypot(n.x-n.u,n.y-n.v,n.z)>.015;
      });
      if(loaded){
        if(h.weakSample!==h.sample){h.weakSample=h.sample;h.weakStep=0;}
        const work=Math.min(step,.045-h.weakStep);
        h.weakStep+=work;
        // Back-and-forth jitter unloads the section instead of ratcheting a tear.
        h.weakX=(h.weakX??0)+dx*work;h.weakY=(h.weakY??0)+dy*work;
        if(Math.hypot(h.weakX,h.weakY)>.13+.035*this.toughness){
          h.tearAt=h.weakFace;return true;
        }
      }
    }
    let load=h.crossLoad;
    if(load && load.x*dx+load.y*dy<.55){h.crossLoad=null;load=null;}
    if(!load && reversal && h.totalTravel-step>.105 &&
        h.attachedCount<h.faces.length){
      load=h.crossLoad={x:dx,y:dy,work:0};
    }
    if(!load)return false;
    if(load.sample!==h.sample){load.sample=h.sample;load.spent=0;}
    // One coarse input event is not evidence of sustained transverse load,
    // regardless of the number of solver substeps used to draw that event.
    const work=Math.min(step*(load.x*dx+load.y*dy),.06-load.spent);
    load.spent+=work;load.work+=work;
    // A previously flat flap may have acquired a crease during this back-pull.
    if(!load.checkedFold && load.work>.105 && h.weakFace<0){
      load.checkedFold=true;
      h.weakFace=this._weakSection(h);
    }
    return load.work>.225+.040*this.toughness+.015*(this.triangles[h.face].hardness??.5);
  }

  _weakSection(h){
    // Search outward from this grip, along its connected material only.
    let best=-1,bestRadius=Infinity;
    for(const f of h.faces){
      if(h.dist[f]>Math.max(this.width,this.height))break;
      const t=this.triangles[f],x=Math.floor(t.u*this.width),y=Math.floor(t.v*this.height);
      const key=y*this.width+x;
      if(!this.junctions.has(key)){
        this.junctions.set(key,[2,3,4,5,6].find(r=>armJunction(this.mask,this.width,this.height,x,y,r))??Infinity);
      }
      const radius=this.junctions.get(key);
      if(radius<bestRadius){best=f;bestRadius=radius;}
      if(t.bond>0 || !t.i.some(i=>this.nodes[i].z>.012))continue;
      const a=faceNormal(this.nodes,t);
      for(const id of t.edges){
        const e=this.edges[id],other=this.triangles[e.f===f?e.g:e.f];
        if(!other?.active || e.broken)continue;
        const b=faceNormal(this.nodes,other),length=Math.hypot(...a)*Math.hypot(...b);
        if(length>1e-12 && a[0]*b[0]+a[1]*b[1]+a[2]*b[2]<-.55*length)return f;
      }
    }
    return best;
  }

  _continuousSeam(edges) {
    if(!edges.length)return false;
    const neighbors=new Map();
    for(const edge of edges){
      for(const [a,b] of [[edge.rootA,edge.rootB],[edge.rootB,edge.rootA]]){
        if(!neighbors.has(a))neighbors.set(a,[]);
        neighbors.get(a).push(b);
      }
    }
    const tips=[];
    for(const [n,links] of neighbors){
      if(links.length===1)tips.push(n);
      else if(links.length!==2)return false;
    }
    if(tips.length!==2)return false;
    let at=tips[0],previous=-1,count=0;
    while(at!==undefined){
      const next=neighbors.get(at).find(n=>n!==previous);
      previous=at;at=next;count++;
    }
    return count===neighbors.size;
  }

  _fracture(h,target) {
    // Grow two connected domains from the jaws and a real surviving skin
    // support. Geodesic distances preserve both sides of concave silhouettes.
    // Their boundary must be a single open line; holes or forked lines cannot
    // silently turn into extra flakes.
    const supported=h.faces.filter(f=>this.triangles[f].bond>0&&f!==h.face);
    supported.sort((a,b)=>h.dist[b]-h.dist[a]);
    const minimum=Math.max(2,Math.ceil(h.faces.length*(target===undefined ? .12 : .035)));
    for(const index of [0,Math.floor(supported.length*.22),Math.floor(supported.length*.45)]){
      const anchor=supported[index];if(anchor===undefined)break;
      const other=this._component(anchor,true).dist;
      const offsets=target===undefined?[.22,.42,0,-.15].map(b=>b*h.dist[anchor]):
        [0,-2,2,-4,4].map(d=>other[target]-h.dist[target]+d);
      for(const offset of offsets){
        const held=h.faces.filter(f=>h.dist[f]+offset<other[f]);
        if(held.length<minimum||h.faces.length-held.length<minimum)continue;
        const inside=new Set(held);
        if(!inside.has(h.face)||inside.has(anchor))continue;
        const seam=h.edges.map(id=>this.edges[id]).filter(e=>e.g>=0&&!e.broken&&
          this.triangles[e.f].active&&this.triangles[e.g].active&&inside.has(e.f)!==inside.has(e.g));
        if(target!==undefined){
          const t=this.triangles[target];
          if(!seam.some(e=>[e.f,e.g].some(id=>{
            const p=this.triangles[id];return Math.hypot((p.u-t.u)*this.width,(p.v-t.v)*this.height)<=1.6;
          })))continue;
        }
        if(!this._continuousSeam(seam))continue;
        for(const e of seam){e.broken=true;e.damage=1;}
        this.fractured=true;
        return this._collect(held);
      }
    }
    return null;
  }

  _collect(faces) {
    let u0=1,v0=1,u1=0,v1=0;
    // A chip changes solvers at detachment. Capture the deforming sheet before
    // its grip is released; this transient geometry is never the drawer UVs.
    const drape={projected:[],heights:[],velocities:[],vertexIds:[]};
    const triangles=faces.map(id=>{
      const t=this.triangles[id], projected=[], heights=[], velocities=[];
      for(const i of t.i){
        const n=this.nodes[i];
        projected.push(n.x,projectedY(n)); heights.push(n.z);
        velocities.push(n.screenVX,n.screenVY);
      }
      drape.vertexIds.push([...t.i]);
      drape.projected.push(projected); drape.heights.push(heights); drape.velocities.push(velocities);
      t.active=false; t.bond=0;
      return t.i.map(i=>{
        const {u,v}=this.nodes[i];
        u0=Math.min(u0,u); v0=Math.min(v0,v); u1=Math.max(u1,u); v1=Math.max(v1,v);
        return [u,v];
      });
    });
    this.remaining-=faces.length;
    return {triangles,drape,bounds:{u0,v0,u1,v1},uvArea:faces.length/(2*this.width*this.height)};
  }

  // Each side of an active triangle bounds the new vertex position to a sphere
  // about its neighbor. Intersecting a proposed step with all of those spheres
  // keeps the entire visible 3D triangle valid, even on a coarse input event.
  _stepVertex(n,dx,dy,dz){
    if(dx*dx+dy*dy+dz*dz<1e-16)return;
    // A taut fiber can still rotate about its support. Project onto the
    // sphere before limiting the full step, retaining that tangential motion.
    for(const side of n.sides){
      if(!side.face.active&&!side.other.active)continue;
      const m=side.a===n?side.b:side.a;
      const x=n.x-m.x,y=n.y-m.y,z=n.z-m.z;
      const px=x+dx,py=y+dy,pz=z+dz,l2=px*px+py*py+pz*pz;
      const radius2=Math.max(side.limit2,x*x+y*y+z*z);
      if(l2>radius2){
        const scale=Math.sqrt(radius2/l2);dx=px*scale-x;dy=py*scale-y;dz=pz*scale-z;
      }
    }
    const step2=dx*dx+dy*dy+dz*dz;
    if(step2<1e-16)return;
    let part=1;
    for(const side of n.sides){
      if(!side.face.active&&!side.other.active)continue;
      const m=side.a===n?side.b:side.a;
      const x=n.x-m.x,y=n.y-m.y,z=n.z-m.z,dd=x*x+y*y+z*z;
      // Old saves may already exceed the new bound. Always permit movement
      // back toward valid geometry and never add to a legacy over-extension.
      const room=Math.max(0,side.limit2-dd),dot=x*dx+y*dy+z*dz;
      if(part*(2*dot+part*step2)>room){
        const disc=Math.sqrt(dot*dot+step2*room);
        part=Math.min(part,dot>0?room/(disc+dot):(-dot+disc)/step2);
      }
    }
    n.x+=dx*part;n.y+=dy*part;n.z+=dz*part;
  }

  _deform(h,grip) {
    const pull=Math.hypot(h.pullX,h.pullY), coupling=ease((grip-.64)/.34);
    const ux=h.pullX/(pull||1),uy=h.pullY/(pull||1);
    const lift=Math.min(.25,pull*.65)*coupling,fold=ease(pull/.32);
    const cell=1/Math.max(this.width,this.height),jaw=this.triangles[h.face].i;
    for(const id of h.nodes){
      const n=this.nodes[id];
      if(n.attached)continue;
      const du=n.u-h.baseU,dv=n.v-h.baseV;
      const near=1-ease(Math.hypot(du,dv)/.22),flex=n.flexibility||1;
      const carry=jaw.includes(id)?1:ease(n.toSkin/Math.max(1.7,(4.5-1.5*near)/flex));
      // A bent dry flap shortens in projection. It can rise, rotate and sag
      // without scaling its original material triangle.
      const shorten=.27*fold*(du*ux+dv*uy)*(1-near);
      const z=lift*carry*(.68+.32*near)+.034*fold*Math.sin(Math.PI*carry);
      n.targetX=n.grabX+carry*(h.driftX*coupling-shorten*ux);
      n.targetY=n.grabY+carry*(h.driftY*coupling-shorten*uy)+HEIGHT_PROJECTION*z;
      n.targetZ=n.grabZ+z;
    }
    // Alternating the sweep moves neighboring material together. The final
    // update of every vertex, including the three at the jaws, obeys exactly
    // the same length bound. Only a real peel can make additional reach.
    for(let pass=0;pass<4;pass++){
      for(let k=0;k<h.nodes.length;k++){
        const i=h.nodes[pass%2?k:h.nodes.length-1-k],n=this.nodes[i];
        if(n.attached)continue;
        let rx=0,ry=0,rz=0,links=0;
        for(const ei of n.links){
          const e=this.edges[ei];
          if(e.broken||(!this.triangles[e.f].active&&(e.g<0||!this.triangles[e.g].active)))continue;
          const m=this.nodes[e.a===i?e.b:e.a],x=m.x-n.x,y=m.y-n.y,z=m.z-n.z;
          const len=Math.sqrt(x*x+y*y+z*z);
          if(len<1e-9)continue;
          const restore=(len-e.length)/len;
          rx+=restore*x;ry+=restore*y;rz+=restore*z;links++;
        }
        const pullWeight=jaw.includes(i)?.67:.24;
        let dx=(n.targetX-n.x)*pullWeight,dy=(n.targetY-n.y)*pullWeight,dz=(n.targetZ-n.z)*pullWeight;
        const length=Math.sqrt(dx*dx+dy*dy+dz*dz);
        const maxStep=cell*.42;
        if(length>maxStep){dx*=maxStep/length;dy*=maxStep/length;dz*=maxStep/length;}
        const relax=.82*ease(pull/.040)/(links||1);
        dx+=rx*relax;dy+=ry*relax;dz=Math.max(-n.z,dz+rz*relax);
        this._stepVertex(n,dx,dy,dz);
      }
    }
    this._awake=this._mobile.length>0; this._quiet=0;
  }

  _lastSupport(faces,attachedCount) {
    if(!attachedCount || faces.length<attachedCount)return -1;
    let count=0,last=-1,strongest=0;
    for(const f of faces){
      const t=this.triangles[f];
      if(t.bond<=0)continue;
      count++;
      const resistance=t.bond*t.adhesion;
      if(resistance>strongest){strongest=resistance;last=f;}
    }
    return count===attachedCount?last:-1;
  }

  _yieldSkin(h,faces) {
    // A geometrically overloaded patch can peel up to its final support.
    // That last skin bond fails through the persisted work in _peelBonds.
    const last=this._lastSupport(faces,h.attachedCount);
    h.loadedSupport=last;
    for(const f of faces)if(f!==last)this.triangles[f].bond=0;
    const freed=faces.length-(last>=0?1:0);
    h.attachedCount-=freed;
    return freed;
  }

  _followGrip(h,u,v,grip,yieldBonds=true){
    const jaw=this.triangles[h.face].i;
    let x=0,y=0,z=0;
    for(let k=0;k<3;k++){
      const n=this.nodes[jaw[k]],weight=h.weights[k];
      x+=n.x*weight;y+=projectedY(n)*weight;z+=n.z*weight;
    }
    const dx=u+h.offsetU-x,dy=v+h.offsetV-y;
    const lift=Math.min(.20,Math.hypot(h.pullX,h.pullY)*.51)*ease((grip-.62)/.36);
    const dz=Math.max(h.startZ+lift-z,-Math.min(...jaw.map(i=>this.nodes[i].z)));
    if(Math.abs(dx)+Math.abs(dy)+Math.abs(dz)<1e-8)return 0;
    const length=Math.hypot(dx,dy),ux=dx/(length||1),uy=dy/(length||1);
    // Determine the least displacement each neighbor must share. The three
    // grip vertices take the entire step. A side with slack transmits none of
    // it; a taut side carries only the amount its length limit requires.
    const my=dy+HEIGHT_PROJECTION*dz,m2=dx*dx+my*my+dz*dz;
    for(const i of h.nodes){
      const n=this.nodes[i];n.follow=0;
      n.beforeX=n.x;n.beforeY=n.y;n.beforeZ=n.z;
      n.returnX=n.attached?n.u:n.x;n.returnY=n.attached?n.v:n.y;n.returnZ=n.attached?0:n.z;
    }
    const queue=jaw.map(i=>this.nodes[i]);for(const n of queue)n.follow=1;
    for(let at=0;at<queue.length;at++){
      const n=queue[at];
      for(const side of n.sides){
        if(!side.face.active&&!side.other.active)continue;
        const m=side.a===n?side.b:side.a,diff=n.follow-m.follow;
        if(!(diff>1e-8))continue;
        const x=n.x-m.x,y=n.y-m.y,z=n.z-m.z,dot=x*dx+y*my+z*dz;
        const room=Math.max(0,side.limit2-(x*x+y*y+z*z));
        if(diff*(2*dot+diff*m2)<=room)continue;
        const disc=Math.sqrt(dot*dot+m2*room);
        const slack=dot>0?room/(disc+dot):(-dot+disc)/m2;
        const required=n.follow-slack;
        if(required-m.follow>1e-8){m.follow=required;queue.push(m);}
      }
    }
    for(const i of h.nodes){
      const n=this.nodes[i],f=n.follow;
      n.x+=f*dx;n.y+=f*my;n.z=Math.max(0,n.z+f*dz);
    }
    if(!h.returnOrder||h.returnDX*ux+h.returnDY*uy<.89){
      h.returnOrder=[...h.nodes].sort((a,b)=>(this.nodes[b].u-this.nodes[a].u)*ux+(this.nodes[b].v-this.nodes[a].v)*uy);
      h.returnDX=ux;h.returnDY=uy;
    }
    // Restore the rest of the sheet, leading side first. The original skin
    // position is attainable for remote vertices. Near the load path, intact
    // edge lengths determine how much of the flap must go with the jaws.
    for(let pass=0;pass<3;pass++){
      for(const i of h.returnOrder){
        if(i===jaw[0]||i===jaw[1]||i===jaw[2])continue;
        const n=this.nodes[i];
        this._stepVertex(n,n.returnX-n.x,n.returnY-n.y,n.returnZ-n.z);
      }
    }
    if(!yieldBonds)return 0;
    const cell=1/Math.max(this.width,this.height),travel=Math.hypot(h.frontX,h.frontY);
    const px=h.frontX/(travel||1),py=h.frontY/(travel||1);
    const inward=h.inX*px+h.inY*py>.23;
    const reach=cell*1.9+travel*.58;
    const yielding=[];
    let overload=false;
    for(const f of h.faces){
      const t=this.triangles[f];
      if(t.bond<=0)continue;
      // The substrate permits a small elastic deflection before the local
      // adhesion yields. Thick plates tolerate more load than thin flakes.
      const gap=cell*(.48+.24*(t.hardness??.5))*Math.sqrt(t.adhesion);
      if(!t.i.some(i=>{
        const n=this.nodes[i],x=n.x-n.u,y=n.y-n.v;
        return x*x+y*y+n.z*n.z>gap*gap;
      }))continue;
      const du=t.u-h.baseU,dv=t.v-h.baseV,along=du*px+dv*py,across=du*py-dv*px;
      // A fold rolled inward from an edge distributes force along its hinge.
      // A central pull is loaded only around the contact and existing front.
      const distance=inward?Math.abs(along):Math.hypot(along,across);
      if(distance>reach){
        overload=true;
        // An uncut sheet transmits tension towards its trailing rim. Once
        // this distant skin bond actually exceeds its elastic range it peels
        // with the continuous flap instead of sliding over the photograph.
        const limit=cell*(1.48+.38*(t.hardness??.5));
        if(t.i.some(i=>{
          const n=this.nodes[i];
          return (n.x-n.u)**2+(n.y-n.v)**2+n.z*n.z>limit*limit;
        }))yielding.push(f);
      }else yielding.push(f);
    }
    if(grip<.86&&(overload||yielding.length>0)){
      h.lost=true;
      for(const i of h.nodes){
        const n=this.nodes[i];n.x=n.beforeX;n.y=n.beforeY;n.z=n.beforeZ;
      }
      return 0;
    }
    return this._yieldSkin(h,yielding);
  }

  _overstretched(){
    return this.sides.some(side=>{
      if(!side.face.active&&!side.other.active)return false;
      const {a,b}=side;
      return (a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2>side.warning2;
    });
  }

  _recoverStrain(dt){
    // Older saves may contain severely stretched faces. Keep the saved image
    // on load and relax only violated links at a bounded visible speed.
    for(const n of this.nodes){n.rx=n.x;n.ry=n.y;n.rz=n.z;}
    for(let pass=0;pass<7;pass++){
      for(let i=0;i<this.sides.length;i++){
        const side=this.sides[pass%2?i:this.sides.length-1-i];
        if(!side.face.active&&!side.other.active)continue;
        const {a,b}=side,wa=a.attached?0:1,wb=b.attached?0:1;
        if(!(wa+wb))continue;
        const dx=b.rx-a.rx,dy=b.ry-a.ry,dz=b.rz-a.rz;
        const len2=dx*dx+dy*dy+dz*dz,limit=side.recoveryLimit;
        if(len2<=limit*limit)continue;
        const corr=(1-limit/Math.sqrt(len2))/(wa+wb);
        a.rx+=dx*corr*wa;a.ry+=dy*corr*wa;a.rz+=dz*corr*wa;
        b.rx-=dx*corr*wb;b.ry-=dy*corr*wb;b.rz-=dz*corr*wb;
      }
    }
    let largest=0;
    for(const n of this.nodes)largest=Math.max(largest,Math.hypot(n.rx-n.x,n.ry-n.y,n.rz-n.z));
    const part=Math.min(1,dt*1.15/(largest||1));
    for(const n of this.nodes){
      const dx=(n.rx-n.x)*part,dy=(n.ry-n.y)*part,dz=(n.rz-n.z)*part;
      n.x+=dx;n.y+=dy;n.z+=dz;
      if(this.held&&n.grabX!==undefined){n.grabX+=dx;n.grabY+=dy;n.grabZ+=dz;}
    }
    this._repairing=this._overstretched();
  }

  _prepareSkinReturn(){
    const displaced=this.nodes.some(n=>n.attached&&Math.abs(n.x-n.u)+Math.abs(n.y-n.v)+Math.abs(n.z)>.00005);
    if(!displaced){this._skinGoals=null;return;}
    // Keep the loose flap as close as possible to its release pose while
    // restoring each bonded vertex to the unmoved underlying skin.
    const goals=this.nodes.map(n=>n.attached?{x:n.u,y:n.v,z:0}:{x:n.x,y:n.y,z:n.z});
    for(let pass=0;pass<8;pass++)for(const side of this.sides){
      if(!side.face.active&&!side.other.active)continue;
      const a=goals[side.a.id],b=goals[side.b.id],wa=+!side.a.attached,wb=+!side.b.attached;
      if(!(wa+wb))continue;
      const x=b.x-a.x,y=b.y-a.y,z=b.z-a.z,d=x*x+y*y+z*z;
      if(d<=side.limit2)continue;
      const correct=(1-Math.sqrt(side.limit2/d))/(wa+wb);
      a.x+=x*correct*wa;a.y+=y*correct*wa;a.z+=z*correct*wa;
      b.x-=x*correct*wb;b.y-=y*correct*wb;b.z-=z*correct*wb;
    }
    // Find a common feasible blend if a long folded chain needs more slack.
    // Both endpoints of the subsequent visible interpolation respect strain.
    let blend=1;
    for(const side of this.sides){
      if(!side.face.active&&!side.other.active)continue;
      const a=side.a,b=side.b,ga=goals[a.id],gb=goals[b.id];
      const u=b.u-a.u,v=b.v-a.v,x=gb.x-ga.x-u,y=gb.y-ga.y-v,z=gb.z-ga.z;
      const dot=u*x+v*y,step=x*x+y*y+z*z,room=side.limit2-u*u-v*v;
      if(blend*(2*dot+blend*step)>room&&step>1e-14){
        const disc=Math.sqrt(dot*dot+Math.max(0,room)*step);
        blend=Math.min(blend,dot>0?room/(disc+dot):(-dot+disc)/step);
      }
    }
    for(const n of this.nodes){
      const p=goals[n.id];p.x=n.u+(p.x-n.u)*blend;p.y=n.v+(p.y-n.v)*blend;p.z*=blend;
    }
    this._skinGoals=goals;
  }

  _relaxSkin(dt){
    const fraction=-Math.expm1(-dt*12);
    let error=0;
    for(const n of this.nodes){
      const target=this._skinGoals[n.id];
      n.x+=(target.x-n.x)*fraction;n.y+=(target.y-n.y)*fraction;n.z+=(target.z-n.z)*fraction;
      if(n.attached)error=Math.max(error,Math.abs(n.x-n.u),Math.abs(n.y-n.v),Math.abs(n.z));
    }
    if(error<.000015){
      for(const n of this.nodes)if(n.attached){n.x=n.u;n.y=n.v;n.z=0;}
      this._skinGoals=null;
    }
  }

  tick(dtSeconds=1/60) {
    if((!this._awake&&!this._repairing&&!this._skinGoals)||!Number.isFinite(dtSeconds))return false;
    const elapsed=clamp(dtSeconds,0,.05);
    if(elapsed<=0)return true;
    if(this._repairing)this._recoverStrain(elapsed);
    if(this._skinGoals)this._relaxSkin(elapsed);
    const steps=Math.ceil(elapsed*120),dt=elapsed/steps;
    // Elastic bending resists deflection away from the grip-supported shape.
    // Intact neighbors couple the deflections, transmitting load to the
    // anchored part of the sheet. Cracked or removed material supplies no link.
    const bend=48*this.stiffness, shear=225*this.toughness, drag=10+Math.sqrt(bend)*.5;
    const loose=this._mobile;
    let speed=0;
    for(let sub=0;sub<steps;sub++){
      for(const n of loose){
        let dx=0,dy=0,dz=0,links=0;
        for(const ei of n.links){
          const e=this.edges[ei];
          if(e.broken || (!this.triangles[e.f].active && (e.g<0 || !this.triangles[e.g].active)))continue;
          const m=this.nodes[e.a]===n?this.nodes[e.b]:this.nodes[e.a];
          dx+=(m.ox-n.ox)*e.materialStiffness; dy+=(m.oy-n.oy)*e.materialStiffness; dz+=(m.oz-n.oz)*e.materialStiffness;links++;
        }
        const coupling=shear/(links||1),guideZ=n.z-n.oz,localBend=bend*n.bendRatio;
        // Gravity projects down the screen and towards the body. A flap lying
        // on the skin experiences friction; suspended material has full weight.
        const airborne=clamp(Math.max(guideZ,n.z)*13,0,1);
        const mobility=this.held ? .40+.60*airborne : .06+.94*airborne;
        const gravityY=6.4*mobility;
        n.vx+=(coupling*dx-localBend*n.ox-drag*n.vx)*dt;
        n.vy+=(coupling*dy-localBend*n.oy-drag*n.vy+gravityY)*dt;
        n.vz+=(coupling*dz-localBend*n.oz-drag*n.vz-2.5)*dt;
      }
      speed=0;
      for(const n of loose){
        const dx=n.vx*dt,dy=n.vy*dt,dz=Math.max(-n.z,n.vz*dt);
        const x=n.x,y=n.y,z=n.z;
        this._stepVertex(n,dx,dy,dz);
        n.ox+=n.x-x;n.oy+=n.y-y;n.oz+=n.z-z;
        n.vx=(n.x-x)/dt;n.vy=(n.y-y)/dt;n.vz=(n.z-z)/dt;
        if(n.z<=1e-9 && n.vz<0)n.vz=0;
        speed=Math.max(speed,Math.abs(n.vx),Math.abs(n.vy),Math.abs(n.vz));
      }
    }
    for(const n of this.nodes){
      n.screenVX=clamp((n.x-n.previousX)/elapsed,-5,5);
      n.screenVY=clamp((projectedY(n)-n.previousY)/elapsed,-5,5);
      n.previousX=n.x;n.previousY=projectedY(n);
    }
    this._quiet=speed<.003?this._quiet+elapsed:0;
    if(this._quiet>.14){
      this._awake=false;
      for(const n of loose)n.vx=n.vy=n.vz=n.screenVX=n.screenVY=0;
    }
    return !!(this._awake||this._repairing||this._skinGoals);
  }

  move(u,v,grip=1,transport) {
    const out=emptyMotion(), h=this.held;
    if(!h || !Number.isFinite(u) || !Number.isFinite(v) || !Number.isFinite(grip))return out;
    grip=Math.min(1,grip);
    if(grip<.58){out.slip=1; this.release(); return out;}
    const mx=u-h.prevU,my=v-h.prevV;
    // Rotating the stainless tool can sweep the tip around a stationary
    // two-finger midpoint. Update the grip pose for that sweep but reserve
    // irreversible fracture/peeling work for translation of the fingers.
    const workX=transport?.du??mx,workY=transport?.dv??my;
    if(!Number.isFinite(workX+workY))return out;
    const travel=Math.hypot(workX,workY),tipTravel=Math.hypot(mx,my);
    // A captured pair may cross a small specimen in one display frame.
    // Its tracked contact remains valid; sampled work below is still bounded.
    if(!transport?.directPinch && tipTravel>Math.max(.9,14/Math.max(this.width,this.height))){
      out.slip=1;this.release();return out;
    }
    out.slip=h.slip;
    if(travel<(transport?.width>0&&transport.height>0?1e-8:.0006)){
      if(transport && tipTravel>=.0006){
        out.slip=1;this.release();
      }
      out.resistance=this.held?.stuck?.signal??0;
      return out;
    }
    // Sampling is in path-length increments so frame rate does not set the
    // peeling speed. Passing far beyond the stage has a bounded per-event cost.
    const parts=Math.min(24,Math.max(1,Math.ceil(travel/.035)));
    const step=travel/parts, dx=workX/travel,dy=workY/travel;
    // A single coarse pointer jump can place the tool well outside the sheet.
    // Move the tool there, but do not infer an entire sustained peel from it.
    const sampledStep=Math.min(travel,.55)/parts;
    h.sample=(h.sample??0)+1;
    const fromU=h.prevU,fromV=h.prevV;
    h.prevU=u; h.prevV=v;
    const weak=1-ease((grip-.65)/.33);
    const interiorToCenter=Math.hypot(h.inX,h.inY);
    const rimShear=interiorToCenter>.27 ? Math.max(0,.47-(h.inX*dx+h.inY*dy)/interiorToCenter)/1.3:0;
    for(let k=0;k<parts && this.held;k++){
      h.totalTravel+=step;
      if(!h.referenceX && !h.referenceY && h.totalTravel>.025){h.referenceX=dx;h.referenceY=dy;}
      const referenceDot=h.referenceX*dx+h.referenceY*dy;
      const changedDir=(h.referenceX||h.referenceY) ? ease((.64-referenceDot)/.76) : 0;
      const shear=clamp(Math.max(rimShear,changedDir),0,1);
      out.stress=Math.max(out.stress,shear);
      h.slip=clamp(h.slip+step*(weak*6.7-(1-weak)*2.5),0,1);
      out.slip=h.slip;
      if(h.slip>=1){this.release();break;}
      const stick=(1-weak)**2;
      h.pullX+=dx*step*(1-h.slip*.8); h.pullY+=dy*step*(1-h.slip*.8);
      const stretch=Math.hypot(h.pullX,h.pullY);
      // Slack consumes initial travel and small back-and-forth jitter does
      // little work. Sideways loading can fracture sheet bonds before peeling.
      const radial=stretch>.001?(h.pullX*dx+h.pullY*dy)/stretch:0;
      const traction=ease((stretch-.004)/.035)*clamp(.18+.82*radial,0,1);
      h.frontX+=dx*sampledStep*(1-h.slip*.8);
      h.frontY+=dy*sampledStep*(1-h.slip*.8);
      const energy=sampledStep*h.frontWork*stick*traction*(1-.57*shear)/this.stiffness;
      const front=Math.hypot(h.frontX,h.frontY);
      const resistance=this._resistFront(h,dx,dy,front,sampledStep,traction*stick,energy,transport);
      const goalU=fromU+mx*(k+1)/parts,goalV=fromV+my*(k+1)/parts;
      if(resistance.held){
        // A firm skin bond arrests the peel front. The lifted flap still
        // bends with the fingertips without spending that bond's work twice.
        if(transport?.directPinch)this._followGrip(h,goalU,goalV,grip,false);
        continue;
      }
      let freed=resistance.freed+this._peelBonds(h,energy*resistance.left,dx,dy,front);
      h.driftX+=(goalU-h.goalU)*(1-h.slip*.8);h.driftY+=(goalV-h.goalV)*(1-h.slip*.8);
      h.goalU=goalU;h.goalV=goalV;
      const overloaded=this._overloaded(h,dx,dy,grip,sampledStep*resistance.left);
      if(freed)this._syncAnchors();
      this._deform(h,grip);
      freed+=this._followGrip(h,goalU,goalV,grip);
      out.advance+=freed/this.total;
      let fragment;
      if(!h.attachedCount)fragment=this._collect(h.faces);
      else if(overloaded){
        fragment=this._fracture(h,h.tearAt);
        h.tearAt=undefined;h.weakX=h.weakY=0;
        // An intricate perforated region may have no safe cut at this load.
        // Require a fresh severe turn before trying a different fracture.
        h.crossLoad=null;
      }
      if(fragment){
        // Complete the raw stroke after this substep without charging the
        // detached material any more work. Its jaw pose stays continuous.
        if(k+1<parts)for(const tri of fragment.drape.projected)
          for(let j=0;j<6;j+=2){tri[j]+=u-goalU;tri[j+1]+=v-goalV;}
        out.fragments.push(fragment);
        this._splitFans(h.nodes);this._syncAnchors();this.release();break;
      }
      if(freed)this._syncAnchors();
      if(h.lost){out.slip=1;this.release();break;}
    }
    out.resistance=this.held?.stuck?.signal??0;
    return out;
  }

  release() {
    if(!this.held)return;
    this.held=null;
    this._settle();
  }

  _settle() {
    for(const n of this.nodes){
      if(n.attached){
        // Residual substrate compliance relaxes after release without
        // snapping anchored vertices across their already constrained edges.
        continue;
      }else if(n.faces.some(f=>this.triangles[f].active)){
        // Release the grip constraint without teleporting the loose mass.
        // Its new guide relaxes towards skin while current position is retained.
        const gx=n.x-n.ox,gy=n.y-n.oy,gz=n.z-n.oz;
        n.ox=n.x-(n.u+(gx-n.u)*.46);
        n.oy=n.y-(n.v+(gy-n.v)*.46);
        n.oz=n.z-gz*.36;
      }
    }
    this._updateMobile();
    this._prepareSkinReturn();
  }

  serialize() {
    return {v:1,starters:this.starters.map(l=>({...l,faces:[...l.faces]})),fractured:this.fractured,width:this.width,height:this.height,mask:Array.from(this.mask),
      ...(this.gauges?{gauges:Array.from(this.gauges)}:{}),
      ...(this.nodes.length>this.gridNodes?{forks:this.nodes.slice(this.gridNodes).map(n=>[n.root,[...n.faces]])}:{}),
      stiffness:this.stiffness,toughness:this.toughness,seed:this.seed, heldWhenSaved:!!this.held,
      bonds:this.triangles.map(t=>t.active?t.bond:-1),
      seams:this.edges.flatMap((e,i)=>e.damage>0?[[i,e.damage]]:[]),
      motion:this._mobile.flatMap(n=>Math.max(Math.abs(n.ox),Math.abs(n.oy),Math.abs(n.oz),
        Math.abs(n.vx),Math.abs(n.vy),Math.abs(n.vz))>.0001?
        [[n.id,savedCoordinate(n.ox),savedCoordinate(n.oy),savedCoordinate(n.oz),
          savedCoordinate(n.vx),savedCoordinate(n.vy),savedCoordinate(n.vz)]]:[]),
      positions:this.nodes.flatMap((n,i)=>Math.abs(n.x-n.u)+Math.abs(n.y-n.v)+Math.abs(n.z)>.0001?
        [[i,savedCoordinate(n.x),savedCoordinate(n.y),savedCoordinate(n.z)]]:[])};
  }

  static restore(saved,thicknessAt) {
    if(!saved || saved.v!==1)throw new Error('Unsupported saved sheet');
    const sheet=new PeelSheet({...saved,thicknessAt});
    if(saved.bonds.length!==sheet.triangles.length)throw new Error('Corrupt stage geometry');
    sheet.starters=(saved.starters||[]).map(l=>({...l,faces:[...l.faces]}));
    sheet.remaining=0;
    saved.bonds.forEach((b,i)=>{
      const t=sheet.triangles[i]; t.active=b>=0;t.bond=b>=0?b:0;if(t.active)sheet.remaining++;
    });
    for(const [i,damage] of saved.seams){
      const e=sheet.edges[i]; if(!e)continue;
      e.damage=damage;e.broken=damage>=1;
    }
    // Older runs may already contain collected chips or open slits. Preserve
    // their geometry and do not cut them again. A new run always starts intact.
    sheet.fractured=saved.fractured??sheet.edges.some(e=>e.broken ||
      (e.g>=0 && sheet.triangles[e.f].active!==sheet.triangles[e.g].active));
    for(const [i,x,y,z] of saved.positions){
      const n=sheet.nodes[i]; if(n&&Number.isFinite(x+y+z)){n.x=x;n.y=y;n.z=z;}
    }
    if(!saved.forks){
      for(const n of sheet.nodes.slice(sheet.gridNodes)){
        const root=sheet.nodes[n.root];n.x=root.x;n.y=root.y;n.z=root.z;
      }
      sheet._splitFans(sheet.nodes);
    }
    for(const lift of sheet.starters)if(lift.prepared){
      for(const f of lift.faces)for(const id of sheet.triangles[f].i)sheet.nodes[id].starterFold=true;
    }
    sheet._syncAnchors();
    for(const [i,ox,oy,oz,vx,vy,vz] of saved.motion||[]){
      const n=sheet.nodes[i];
      if(n?.mobile && Number.isFinite(ox+oy+oz+vx+vy+vz))Object.assign(n,{ox,oy,oz,vx,vy,vz});
    }
    for(const n of sheet.nodes){n.previousX=n.x;n.previousY=projectedY(n);}
    if(saved.heldWhenSaved)sheet._settle();else sheet._prepareSkinReturn();
    sheet._repairing=sheet._overstretched();
    return sheet;
  }
}
