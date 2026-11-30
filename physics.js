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
const emptyMotion = () => ({fragments:[], advance:0, slip:0, stress:0});
const keyFor = (a,b) => a < b ? a+','+b : b+','+a;
const projectedY = node => node.y - node.z*HEIGHT_PROJECTION;
const cross = (x1,y1,x2,y2) => x1*y2-y1*x2;

export class PeelSheet {
  constructor({mask, width, height, stiffness=1, toughness=1, seed=1}) {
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
      this.nodes.push({id:index,u,v,x:u,y:v,z:0,attached:true,faces:[],links:[],mobile:false,
        ox:0,oy:0,oz:0,vx:0,vy:0,vz:0,screenVX:0,screenVY:0,previousX:u,previousY:v});
      lookup.set(k,index);
      return index;
    };
    const add=(i)=>{
      const id=this.triangles.length;
      const triangle={i,active:true,bond:.68+.6*noise(id,this.seed+11),edges:[],u:0,v:0};
      for(const n of i) {
        this.nodes[n].faces.push(id);
        triangle.u+=this.nodes[n].u/3; triangle.v+=this.nodes[n].v/3;
      }
      for(let k=0;k<3;k++){
        const a=i[k], b=i[(k+1)%3], edgeKey=keyFor(a,b);
        let e=sides.get(edgeKey);
        if(e===undefined){
          e=this.edges.length; sides.set(edgeKey,e);
          this.edges.push({a,b,f:id,g:-1,damage:0,broken:false,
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
    h.nodes=[...nodeSet]; h.edges=[...edgeSet]; h.attachedCount=bondCount;
    // A small island receives work through its own narrow peel front. Using
    // the entire stage area here made the smallest patches pop free on contact.
    h.frontWork=Math.min(faces.length*4, Math.sqrt(faces.length*this.total)*.87+3);
    if(bondCount>0) {h.inX=tx/bondCount-h.baseU; h.inY=ty/bondCount-h.baseV;}
  }

  grab(u,v) {
    if(!Number.isFinite(u) || !Number.isFinite(v) || this.done)return false;
    if(this.held)this.release();
    let face=-1, weights=null, nearest=Infinity;
    for(let f=0;f<this.triangles.length;f++){
      const t=this.triangles[f]; if(!t.active)continue;
      const [a,b,c]=t.i.map(i=>this.nodes[i]);
      const by=projectedY(b)-projectedY(a), cy=projectedY(c)-projectedY(a);
      const bx=b.x-a.x, cx=c.x-a.x, px=u-a.x, py=v-projectedY(a);
      const den=cross(bx,by,cx,cy);
      if(Math.abs(den)>1e-9){
        const wb=cross(px,py,cx,cy)/den, wc=cross(bx,by,px,py)/den, wa=1-wb-wc;
        if(wa>=-.0001 && wb>=-.0001 && wc>=-.0001) {
          face=f; weights=[wa,wb,wc]; nearest=0; break;
        }
      }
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
    if(face<0 || nearest>Math.min(.1,Math.max(.035,1.15/Math.min(this.width,this.height)))**2)return false;
    const t=this.triangles[face], h={face,weights,baseU:0,baseV:0,prevU:u,prevV:v,
      driftX:0,driftY:0,pullX:0,pullY:0,frontX:0,frontY:0,referenceX:0,referenceY:0,totalTravel:0,slip:0,inX:0,inY:0};
    t.i.forEach((n,k)=>{h.baseU+=this.nodes[n].u*weights[k];h.baseV+=this.nodes[n].v*weights[k];});
    this.held=h;
    const point=this.contact;
    h.firstU=point.u; h.firstV=point.v;
    this._refreshDomain(); this._updateMobile();
    return true;
  }

  _sortPeel(h, dx,dy) {
    const cell=1/Math.max(this.width,this.height);
    const t=this.triangles;
    const scored=h.faces.filter(f=>t[f].bond>0).map(f=>{
      const du=t[f].u-h.baseU, dv=t[f].v-h.baseV;
      const along=du*dx+dv*dy, across=du*dy-dv*dx;
      // A folded sheet advances toward the pull. A front can spread laterally,
      // but cannot jump through a slit or peel a remote edge on the same frame.
      const direct=Math.hypot(along*(along<0?1.38:1),across*.76);
      const detour=Math.max(0,h.dist[f]*cell*.70-Math.hypot(du,dv));
      const reach=direct+detour*.30+cell*.20*noise(f,this.seed+149);
      return {f,reach};
    });
    scored.sort((a,b)=>a.reach-b.reach);
    h.order=scored; h.orderAt=0; h.sortedX=dx; h.sortedY=dy;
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
      // The final strip stays anchored as the supporting area narrows. This
      // resistance follows persisted skin bonds and survives lifting/regripping.
      const finish=1-ease(h.attachedCount/(.24*h.faces.length));
      // Concentrating the whole sheet's load on the last triangle must still
      // require a perceptible pull, even when regripping directly on that bond.
      const lastAnchorWork=.045*h.frontWork/Math.max(1,h.attachedCount);
      const resistance=1+finish*(2.6+lastAnchorWork);
      const work=Math.min(face.bond,energy/resistance);
      face.bond-=work; energy-=work*resistance;
      if(face.bond<=1e-8){face.bond=0; freed++; h.attachedCount--; h.orderAt++;}
    }
    return freed;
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
      const contour=1+.11*Math.sin(5*Math.atan2(across,along)+this.seed);
      return Math.hypot(along,across)/contour;
    };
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
      e.damage+=travel*load*traction*(10+3*strain)/(e.strength*this.toughness);
      if(e.damage>=1){e.damage=1; e.broken=true; changed=true;}
    }
    return changed;
  }

  _collect(faces) {
    let u0=1,v0=1,u1=0,v1=0;
    // A chip changes solvers at detachment. Capture the deforming sheet before
    // its grip is released; this transient geometry is never the drawer UVs.
    const drape={projected:[],heights:[],velocities:[]};
    const triangles=faces.map(id=>{
      const t=this.triangles[id], projected=[], heights=[], velocities=[];
      for(const i of t.i){
        const n=this.nodes[i];
        projected.push(n.x,projectedY(n)); heights.push(n.z);
        velocities.push(n.screenVX,n.screenVY);
      }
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

  _deform(h,grip) {
    let zPull=clamp(Math.hypot(h.pullX,h.pullY)*.64,0,.24);
    const coupling=ease((grip-.64)/.34);
    zPull*=coupling;
    const px=h.firstU+h.driftX*coupling, py=h.firstV+h.driftY*coupling+HEIGHT_PROJECTION*zPull;
    const points=this.triangles[h.face].i;
    // The static solve follows the moving grip. Preserve the independent
    // displacement from the dynamic mass/spring layer as this guide changes.
    for(const i of h.nodes){
      const n=this.nodes[i];
      if(n.mobile){
        n.x-=n.ox; n.y-=n.oy; n.z-=n.oz;
        n.guideX=n.x; n.guideY=n.y; n.guideZ=n.z;
      }
    }
    // A dry chip transmits the grip over a patch, not through one infinitely
    // elastic triangle. Carry the freed sheet with the jaws while preserving
    // its transverse breadth. The connected distance to the remaining skin
    // determines a continuous hinge: points at the seam stay put and the
    // material farther from it follows the grip as a stiffer lamina.
    const pull=Math.hypot(h.pullX,h.pullY),ux=h.pullX/(pull||1),uy=h.pullY/(pull||1);
    const liftBlend=ease(pull/.36);
    for(const i of h.nodes){
      const n=this.nodes[i]; if(!n.mobile)continue;
      const du=n.u-h.baseU,dv=n.v-h.baseV,along=du*ux+dv*uy;
      const distanceGrip=Math.hypot(du,dv);
      const gripZone=1-ease(distanceGrip/.19);
      const span=Math.max(1.6,4.5-1.45*gripZone);
      const follow=ease(n.toSkin/span);
      const shortening=.20*along*liftBlend;
      const tx=n.u+follow*(px-h.baseU-shortening*ux);
      const ty=n.v+follow*(py-h.baseV-HEIGHT_PROJECTION*zPull-shortening*uy);
      const arch=zPull*follow*(.66+.34*gripZone)+.045*liftBlend*Math.sin(Math.PI*follow);
      n.x+=(tx-n.x)*.78; n.y+=(ty+HEIGHT_PROJECTION*arch-n.y)*.78;
      n.z+=(arch-n.z)*.75;
    }
    // Short position-based iterations solve intact, three-dimensional length
    // constraints, the compliant skin foundation, and the moving grip patch.
    for(let it=0;it<3;it++){
      for(const i of h.nodes){
        const n=this.nodes[i];
        if(n.attached){
          if(!points.includes(i)){n.x=n.u;n.y=n.v;n.z=0;}
          else {n.x+=(n.u-n.x)*.43;n.y+=(n.v-n.y)*.43;n.z*=.53;}
        } else if(n.z<0)n.z=0;
      }
      for(const id of h.edges){
        const e=this.edges[id]; if(e.broken)continue;
        const a=this.nodes[e.a],b=this.nodes[e.b];
        const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
        const len=Math.hypot(dx,dy,dz);
        if(len<1e-7)continue;
        const wa=a.attached?(points.includes(e.a)?.15:0):1;
        const wb=b.attached?(points.includes(e.b)?.15:0):1;
        if(!wa && !wb)continue;
        const corr=.69*(len-e.length)/(len*(wa+wb));
        a.x+=dx*corr*wa; a.y+=dy*corr*wa; a.z+=dz*corr*wa;
        b.x-=dx*corr*wb; b.y-=dy*corr*wb; b.z-=dz*corr*wb;
      }
      let sx=0,sy=0,sz=0;
      points.forEach((n,k)=>{const p=this.nodes[n],w=h.weights[k]; sx+=p.x*w;sy+=p.y*w;sz+=p.z*w;});
      points.forEach((i,k)=>{
        const n=this.nodes[i], factor=(.62+.34*h.weights[k])*coupling;
        n.x+=(px-sx)*factor; n.y+=(py-sy)*factor; n.z+=(zPull-sz)*factor;
      });
    }
    for(const i of h.nodes){
      const n=this.nodes[i]; if(!n.mobile)continue;
      // The free mass lags a moving support. Keeping part of the jump as
      // relative displacement avoids snapping the flap into its new shape.
      n.ox=clamp(n.ox-(n.x-n.guideX)*.44,-.7,.7);
      n.oy=clamp(n.oy-(n.y-n.guideY)*.44,-.7,.7);
      n.oz=Math.max(-n.z,clamp(n.oz-(n.z-n.guideZ)*.44,-.5,.5));
      n.x+=n.ox; n.y+=n.oy; n.z+=n.oz;
    }
    this._awake=this._mobile.length>0; this._quiet=0;
  }

  tick(dtSeconds=1/60) {
    if(!this._awake || !Number.isFinite(dtSeconds))return false;
    const elapsed=clamp(dtSeconds,0,.05);
    if(elapsed<=0)return true;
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
          dx+=m.ox-n.ox; dy+=m.oy-n.oy; dz+=m.oz-n.oz;links++;
        }
        const coupling=shear/(links||1),guideZ=n.z-n.oz;
        // Gravity projects down the screen and towards the body. A flap lying
        // on the skin experiences friction; suspended material has full weight.
        const airborne=clamp(Math.max(guideZ,n.z)*13,0,1);
        const mobility=this.held ? .40+.60*airborne : .06+.94*airborne;
        const gravityY=6.4*mobility;
        n.vx+=(coupling*dx-bend*n.ox-drag*n.vx)*dt;
        n.vy+=(coupling*dy-bend*n.oy-drag*n.vy+gravityY)*dt;
        n.vz+=(coupling*dz-bend*n.oz-drag*n.vz-2.5)*dt;
      }
      speed=0;
      for(const n of loose){
        const dx=n.vx*dt,dy=n.vy*dt,dz=Math.max(-n.z,n.vz*dt);
        n.ox+=dx;n.oy+=dy;n.oz+=dz;
        n.x+=dx;n.y+=dy;n.z+=dz;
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
    return this._awake;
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
    const pressure=ease((grip-1.10)/.55);
    out.stress=pressure; out.slip=h.slip;
    if(travel<.0006){
      if(transport && tipTravel>=.0006){
        h.prevU=u;h.prevV=v;h.driftX+=mx;h.driftY+=my;this._deform(h,grip);
      }
      return out;
    }
    // Sampling is in path-length increments so frame rate does not set the
    // peeling speed. Passing far beyond the stage has a bounded per-event cost.
    const parts=Math.min(24,Math.max(1,Math.ceil(travel/.035)));
    const step=travel/parts, dx=workX/travel,dy=workY/travel;
    // A single coarse pointer jump can place the tool well outside the sheet.
    // Move the tool there, but do not infer an entire sustained peel from it.
    const sampledStep=Math.min(travel,.55)/parts;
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
      const along=mx/parts, across=my/parts;
      h.driftX+=along*(1-h.slip*.8); h.driftY+=across*(1-h.slip*.8);
      h.pullX+=dx*step*(1-h.slip*.8); h.pullY+=dy*step*(1-h.slip*.8);
      const stretch=Math.hypot(h.pullX,h.pullY);
      // Slack consumes initial travel and small back-and-forth jitter does
      // little work. Sideways loading can fracture sheet bonds before peeling.
      const radial=stretch>.001?(h.pullX*dx+h.pullY*dy)/stretch:0;
      const traction=ease((stretch-.004)/.035)*clamp(.18+.82*radial,0,1);
      h.frontX+=dx*sampledStep*(1-h.slip*.8);
      h.frontY+=dy*sampledStep*(1-h.slip*.8);
      const energy=sampledStep*h.frontWork*stick*traction*(1-.57*load)/this.stiffness;
      const freed=this._peelBonds(h,energy,dx,dy,Math.hypot(h.frontX,h.frontY));
      out.advance+=freed/this.total;
      const old=h.faces;
      const cracked=this._tear(h,dx,dy,shear*stick,pressure*stick,step);
      if(freed || cracked){
        out.fragments.push(...this._separate(old,cracked));
        this._syncAnchors();
        if(!this.triangles[h.face].active){this.release();break;}
        if(cracked)this._refreshDomain();
      }
      this._deform(h,grip);
    }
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
        n.x=n.u;n.y=n.v;n.z=0;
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
  }

  serialize() {
    return {v:1,width:this.width,height:this.height,mask:Array.from(this.mask),
      stiffness:this.stiffness,toughness:this.toughness,seed:this.seed, heldWhenSaved:!!this.held,
      bonds:this.triangles.map(t=>t.active?t.bond:-1),
      seams:this.edges.flatMap((e,i)=>e.damage>0?[[i,e.damage]]:[]),
      motion:this._mobile.flatMap(n=>Math.max(Math.abs(n.ox),Math.abs(n.oy),Math.abs(n.oz),
        Math.abs(n.vx),Math.abs(n.vy),Math.abs(n.vz))>.0001?
        [[n.id,+n.ox.toFixed(6),+n.oy.toFixed(6),+n.oz.toFixed(6),
          +n.vx.toFixed(6),+n.vy.toFixed(6),+n.vz.toFixed(6)]]:[]),
      positions:this.nodes.flatMap((n,i)=>Math.abs(n.x-n.u)+Math.abs(n.y-n.v)+Math.abs(n.z)>.0001?
        [[i,+n.x.toFixed(6),+n.y.toFixed(6),+n.z.toFixed(6)]]:[])};
  }

  static restore(saved) {
    if(!saved || saved.v!==1)throw new Error('Unsupported saved sheet');
    const sheet=new PeelSheet(saved);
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
    sheet._syncAnchors();
    for(const [i,ox,oy,oz,vx,vy,vz] of saved.motion||[]){
      const n=sheet.nodes[i];
      if(n?.mobile && Number.isFinite(ox+oy+oz+vx+vy+vz))Object.assign(n,{ox,oy,oz,vx,vy,vz});
    }
    for(const n of sheet.nodes){n.previousX=n.x;n.previousY=projectedY(n);}
    if(saved.heldWhenSaved)sheet._settle();
    return sheet;
  }
}
