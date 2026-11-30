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
    this.nodes=[]; this.triangles=[]; this.edges=[];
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
    return local.length>1?local:null;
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
      n.mobile=!n.attached && !pins.includes(i) && n.faces.some(f=>this.triangles[f].active);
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

  grab(u,v,tolerance=Math.min(.1,Math.max(.035,1.15/Math.min(this.width,this.height)))) {
    if(!Number.isFinite(u) || !Number.isFinite(v) || this.done)return false;
    if(this.held)this.release();
    let face=-1, weights=null, nearest=Infinity, top=-Infinity;
    for(let f=0;f<this.triangles.length;f++){
      const t=this.triangles[f]; if(!t.active)continue;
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
    return clamp(resistance,.061*h.frontWork,.092*h.frontWork);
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
      if(candidate.reach>reach)break;
      const face=this.triangles[candidate.f];
      if(face.bond<=0){h.orderAt++;continue;}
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
      if(!lead || lead.reach>reach)return released;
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

  _tear(h,dx,dy,shear,pressure,travel) {
    const load=Math.max(shear*1.3,pressure*1.65);
    if(load<=.055 || travel<=0)return false;
    const cell=1/Math.min(this.width,this.height);
    const radius=Math.max(2.6*cell,.115);
    // Pressure concentrates on the small grip patch; off-axis shear concentrates
    // on the tensile side of the moving contact front.
    const cx=h.baseU+(shear>pressure?dx*radius*.53:0);
    const cy=h.baseV+(shear>pressure?dy*radius*.53:0);
    const distance=t=>{
      const u=t.u-cx,v=t.v-cy;
      const along=(u*dx+v*dy)/(radius*(1+.20*shear));
      const across=(u*dy-v*dx)/(radius*.78);
      const contour=(1+.11*Math.sin(5*Math.atan2(across,along)+this.seed))*(this.gauges ? .90+.19*t.hardness : 1);
      return Math.hypot(along,across)/contour;
    };
    const crackTips=[];
    const stroke=this._fractureStep=(this._fractureStep||0)+1;
    let changed=false;
    for(const id of h.edges){
      const e=this.edges[id];
      if(e.g<0 || e.broken || !this.triangles[e.f].active || !this.triangles[e.g].active)continue;
      const f=this.triangles[e.f],g=this.triangles[e.g];
      if(Math.abs(f.u-cx)>radius*1.8 || Math.abs(f.v-cy)>radius*1.8) continue;
      const df=distance(f), dg=distance(g);
      // A force difference across a material bond supplies its fracture work.
      // The gripped patch moves nearly together; bonds across its perimeter
      // experience much greater differential displacement than interior ones.
      const insideF=df<=1,insideG=dg<=1;
      const traction=insideF===insideG ? 0 : 1;
      if(!traction)continue;
      const n=this.nodes[e.a],m=this.nodes[e.b];
      const actual=Math.hypot(n.x-m.x,n.y-m.y,n.z-m.z);
      const strain=clamp(actual/e.length-1,0,.65);
      e.stressedAt=stroke;
      e.damage+=travel*load*traction*(10+3*strain)/(e.strength*this.toughness);
      if(e.damage>=1){e.damage=1; e.broken=true;changed=true;if(this.gauges)crackTips.push(e);}
    }
    // A just-opened crack releases a little stored strain into its loaded
    // neighbors. Bound this to a single edge ring per pull sample.
    for(const tip of crackTips){
      for(const node of [this.nodes[tip.a],this.nodes[tip.b]])for(const id of node.links){
        const next=this.edges[id];
        if(next.broken || next.stressedAt!==stroke || next.damage<.74)continue;
        next.stressedAt=0;
        next.damage=Math.min(1,next.damage+.105*tip.materialStiffness/next.strength);
        if(next.damage===1)next.broken=true;
      }
    }
    return changed;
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

  _separate(oldFaces,topologyChanged) {
    const groups=[];
    if(topologyChanged){
      const seen=new Set();
      for(const f of oldFaces){
        if(seen.has(f) || !this.triangles[f].active)continue;
        const group=this._component(f);
        for(const n of group)seen.add(n);
        groups.push(group);
      }
    } else groups.push(oldFaces);
    const fragments=[];
    for(const group of groups){
      if(group.every(f=>this.triangles[f].bond===0))fragments.push(this._collect(group));
    }
    return fragments;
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

  _openFlap(h,ux,uy,radius){
    // Open a trailing slit while retaining a leading ligament. The gripped
    // tongue can then fold over itself instead of pulling the whole skin bed.
    const patch=[h.face],inside=new Set(patch);
    for(let j=0;j<patch.length;j++)for(const id of this.triangles[patch[j]].edges){
      const e=this.edges[id],f=e.f===patch[j]?e.g:e.f;
      if(f<0||e.broken||inside.has(f)||!this.triangles[f].active)continue;
      const t=this.triangles[f],u=t.u-h.baseU,v=t.v-h.baseV;
      const along=u*ux+v*uy,across=u*uy-v*ux;
      if(Math.hypot(along*.90,across*1.24)>radius*(.94+.12*noise(f,this.seed+807)))continue;
      inside.add(f);patch.push(f);
    }
    const boundary=[];let forward=-Infinity;
    for(const f of patch)for(const id of this.triangles[f].edges){
      const e=this.edges[id],next=e.f===f?e.g:e.f;
      if(next<0||e.broken||inside.has(next)||!this.triangles[next].active)continue;
      const a=this.nodes[e.a],b=this.nodes[e.b];
      const reach=((a.u+b.u)*.5-h.baseU)*ux+((a.v+b.v)*.5-h.baseV)*uy;
      forward=Math.max(forward,reach);boundary.push({e,reach});
    }
    let changed=false;
    for(const {e,reach} of boundary)if(reach<forward-radius*.20){
      e.damage=1;e.broken=true;changed=true;
    }
    return changed;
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
    for(const f of faces)if(f!==last)this.triangles[f].bond=0;
    const freed=faces.length-(last>=0?1:0);
    h.attachedCount-=freed;
    return freed;
  }

  _followGrip(h,u,v,grip,step){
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
      if(distance>reach)overload=true;
      else yielding.push(f);
    }
    const hardness=this.triangles[h.face].hardness??.5;
    if(overload&&!h.reliefMade&&grip>=.86&&travel>.030+.026*hardness){
      h.reliefMade=true;
      if(this._openFlap(h,px,py,Math.max(2.20*cell,.145+.035*hardness))){
        for(const i of h.nodes){
          const n=this.nodes[i];n.x=n.beforeX;n.y=n.beforeY;n.z=n.beforeZ;
        }
        this._splitFans(h.nodes);this._refreshDomain();this._syncAnchors();
        h.reliefChanged=true;
        return this._followGrip(h,u,v,grip,step);
      }
    }
    h.overloadWork=Math.max(0,(h.overloadWork||0)+(overload?step:-step*1.6));
    const gauge=this.triangles[h.face].hardness??.5;
    const minimumPull=.14+.065*gauge;
    const failedGrip=grip<.86&&(overload||yielding.length>0);
    // A single deflected skin anchor is reversible. Only sustained traction
    // outside the reachable front is enough to fracture a held material patch.
    const fracture=overload&&travel>minimumPull&&h.overloadWork>.063+.05*gauge;
    if(!failedGrip&&!fracture)return this._yieldSkin(h,yielding);

    let freed=0;
    if(grip>=.94){
      // Pulling farther would have to move still-anchored *remote* skin.
      // Local tensile fracture lets the raised patch leave with the jaws.
      const hardness=this.triangles[h.face].hardness??.5;
      const looseArea=(h.faces.length-h.attachedCount)/(2*this.width*this.height);
      const radius=Math.max(1.9*cell,Math.min(.42,.105+Math.sqrt(looseArea/Math.PI)*.68+travel*.26))*(.91+.23*hardness);
      const patch=[h.face],inside=new Set(patch);
      for(let at=0;at<patch.length;at++)for(const id of this.triangles[patch[at]].edges){
        const e=this.edges[id],next=e.f===patch[at]?e.g:e.f;
        if(next<0||e.broken||inside.has(next))continue;
        const t=this.triangles[next];if(!t.active)continue;
        const du=t.u-h.baseU,dv=t.v-h.baseV,a=du*px+dv*py,c=du*py-dv*px;
        const fringe=.88+.24*noise(next,this.seed+977);
        if(Math.hypot(a*.88,c*1.12)>radius*fringe*(t.bond>0?.79:1.28))continue;
        inside.add(next);patch.push(next);
      }
      const last=this._lastSupport(patch,h.attachedCount);
      if(last===h.face)return this._yieldSkin(h,yielding);
      if(last>=0){
        // A material crack can separate the gripped flap from the last
        // anchored face. Keep only the still-connected side of that crack.
        const allowed=new Set(patch);allowed.delete(last);
        inside.clear();inside.add(h.face);patch.length=1;
        for(let at=0;at<patch.length;at++)for(const id of this.triangles[patch[at]].edges){
          const e=this.edges[id],next=e.f===patch[at]?e.g:e.f;
          if(!e.broken && allowed.has(next) && !inside.has(next)){inside.add(next);patch.push(next);}
        }
      }
      for(const f of patch){
        const t=this.triangles[f];if(t.bond>0){t.bond=0;freed++;}
        for(const id of t.edges){
          const e=this.edges[id],other=e.f===f?e.g:e.f;
          if(other>=0&&!inside.has(other)){e.broken=true;e.damage=1;}
        }
      }
      h.torn=this._collect(patch);
    }else h.lost=true;
    for(const i of h.nodes){
      const n=this.nodes[i];n.x=n.beforeX;n.y=n.beforeY;n.z=n.beforeZ;
    }
    return freed;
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
    if(grip<.58){out.slip=1; this.release(); return out;}
    const mx=u-h.prevU,my=v-h.prevV;
    // Rotating the stainless tool can sweep the tip around a stationary
    // two-finger midpoint. Update the grip pose for that sweep but reserve
    // irreversible fracture/peeling work for translation of the fingers.
    const workX=transport?.du??mx,workY=transport?.dv??my;
    if(!Number.isFinite(workX+workY))return out;
    const travel=Math.hypot(workX,workY),tipTravel=Math.hypot(mx,my);
    // An instantaneous jump exceeding the sheet's available span loses the
    // grip instead of peeling a distant patch or leaving the tool stuck.
    if(tipTravel>Math.max(.9,14/Math.max(this.width,this.height))){
      out.slip=1;this.release();return out;
    }
    const pressure=ease((grip-1.10)/.55);
    out.stress=pressure; out.slip=h.slip;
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
      const load=Math.max(shear,pressure);
      out.stress=Math.max(out.stress,load);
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
      const energy=sampledStep*h.frontWork*stick*traction*(1-.57*load)/this.stiffness;
      const front=Math.hypot(h.frontX,h.frontY);
      const resistance=this._resistFront(h,dx,dy,front,sampledStep,traction*stick,energy,transport);
      if(resistance.held)continue;
      let freed=resistance.freed+this._peelBonds(h,energy*resistance.left,dx,dy,front);
      const goalU=fromU+mx*(k+1)/parts,goalV=fromV+my*(k+1)/parts;
      h.driftX+=(goalU-h.goalU)*(1-h.slip*.8);h.driftY+=(goalV-h.goalV)*(1-h.slip*.8);
      h.goalU=goalU;h.goalV=goalV;
      const old=h.faces;
      const cracked=this._tear(h,dx,dy,shear*stick,pressure*stick,step*resistance.left);
      if(cracked){this._splitFans(h.nodes);this._refreshDomain();}
      if(freed||cracked)this._syncAnchors();
      this._deform(h,grip);
      freed+=this._followGrip(h,goalU,goalV,grip,sampledStep);
      out.advance+=freed/this.total;
      if(h.torn)out.fragments.push(h.torn);
      if(freed||cracked||h.torn||h.reliefChanged){
        out.fragments.push(...this._separate(old,cracked||!!h.torn||!!h.reliefChanged));
        h.reliefChanged=false;
        if(h.torn)this._splitFans(h.nodes);
        this._syncAnchors();
        if(!this.triangles[h.face].active){
          // The free chip follows the remaining part of this pointer sample
          // without doing any more peel work after the material separates.
          if(k+1<parts){
            const ids=this.triangles[h.face].i;
            const held=out.fragments.find(f=>f.drape.vertexIds.some(c=>c.every((id,j)=>id===ids[j])));
            if(held)for(const tri of held.drape.projected)for(let j=0;j<6;j+=2){tri[j]+=u-goalU;tri[j+1]+=v-goalV;}
          }
          this.release();break;
        }
      }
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
    return {v:1,width:this.width,height:this.height,mask:Array.from(this.mask),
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
    sheet.remaining=0;
    saved.bonds.forEach((b,i)=>{
      const t=sheet.triangles[i]; t.active=b>=0;t.bond=b>=0?b:0;if(t.active)sheet.remaining++;
    });
    for(const [i,damage] of saved.seams){
      const e=sheet.edges[i]; if(!e)continue;
      e.damage=damage;e.broken=damage>=1;
    }
    for(const [i,x,y,z] of saved.positions){
      const n=sheet.nodes[i]; if(n&&Number.isFinite(x+y+z)){n.x=x;n.y=y;n.z=z;}
    }
    if(!saved.forks){
      for(const n of sheet.nodes.slice(sheet.gridNodes)){
        const root=sheet.nodes[n.root];n.x=root.x;n.y=root.y;n.z=root.z;
      }
      sheet._splitFans(sheet.nodes);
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
