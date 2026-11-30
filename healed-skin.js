// The newly exposed surface stays on the photograph while the crust moves.
// Its alpha follows the actual specimen, including the gaps between islands.
const clamp = value => Math.max(0, Math.min(1, value));

function randomAt(x, y, seed) {
  let value = Math.imul(x + seed, 374761393) + Math.imul(y + seed, 668265263);
  value = Math.imul(value ^ value >>> 13, 1274126177);
  return ((value ^ value >>> 16) >>> 0) / 4294967295;
}

function grain(x, y, scale, seed) {
  const u = x / scale, v = y / scale;
  const i = Math.floor(u), j = Math.floor(v);
  const a = u - i, b = v - j;
  const dx = a * a * (3 - 2 * a), dy = b * b * (3 - 2 * b);
  const top = randomAt(i, j, seed) * (1 - dx) + randomAt(i + 1, j, seed) * dx;
  const bottom = randomAt(i, j + 1, seed) * (1 - dx) + randomAt(i + 1, j + 1, seed) * dx;
  return top * (1 - dy) + bottom * dy;
}

function propagateDistances(d, width, height) {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (x) d[i] = Math.min(d[i], d[i-1] + 1);
      if (y) d[i] = Math.min(d[i], d[i-width] + 1);
      if (x && y) d[i] = Math.min(d[i], d[i-width-1] + Math.SQRT2);
      if (x + 1 < width && y) d[i] = Math.min(d[i], d[i-width+1] + Math.SQRT2);
    }
  }
  let deepest = 0;
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (x + 1 < width) d[i] = Math.min(d[i], d[i+1] + 1);
      if (y + 1 < height) d[i] = Math.min(d[i], d[i+width] + 1);
      if (x && y + 1 < height) d[i] = Math.min(d[i], d[i+width-1] + Math.SQRT2);
      if (x + 1 < width && y + 1 < height) d[i] = Math.min(d[i], d[i+width+1] + Math.SQRT2);
      deepest = Math.max(deepest, d[i]);
    }
  }
  return {d, deepest};
}

function interiorDistances(pixels, width, height) {
  const d = new Float32Array(width * height);
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    const i=y*width+x;
    const boundary=x===0 || y===0 || x===width-1 || y===height-1;
    d[i]=pixels[i*4+3]>46 ? (boundary ? 1 : 10000) : 0;
  }
  return propagateDistances(d,width,height);
}

// The narrow maroon deposits and diffuse red-brown skin stay in photo space.
// Padding lets them follow irregular and disconnected outlines at sprite edges.
function createSkinRim(pixels,width,height,inside,seed) {
  const unit=Math.max(2,Math.min(width,height)*.092);
  const pad=Math.ceil(unit*2.8)+2;
  const canvas=document.createElement('canvas');
  canvas.width=width+2*pad; canvas.height=height+2*pad;
  const w=canvas.width,h=canvas.height;
  const outside=new Float32Array(w*h).fill(10000);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++){
    if(pixels[(y*width+x)*4+3]>46)outside[(y+pad)*w+x+pad]=0;
  }
  propagateDistances(outside,w,h);
  const ctx=canvas.getContext('2d'),image=ctx.createImageData(w,h),rgba=image.data;
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const i=y*w+x,d=outside[i];
    if(d>=pad-1)continue;
    const inner=d===0?inside[(y-pad)*width+x-pad]:0;
    if(inner>unit*.46)continue;
    const u=x/unit,v=y/unit;
    const mottling=grain(u,v,2.5,seed), flecks=grain(u,v,.34,seed+7);
    // Uneven lengths of dark dried margin give way to a more diffuse blush.
    const reach=unit*(.65+1.10*mottling+.23*flecks);
    const blush=clamp(1-d/(1.35*reach))**2;
    const deposit=clamp(1-d/(reach*(.20+.40*flecks)))**1.5;
    const dark=deposit*(.26+.68*mottling)*(.63+.37*flecks);
    const alpha=(.43*blush+.70*dark)*clamp(1-inner/(unit*.46));
    const j=i*4;
    rgba[j]=152-98*dark; rgba[j+1]=72-38*dark; rgba[j+2]=69-32*dark;
    rgba[j+3]=255*alpha;
  }
  ctx.putImageData(image,0,0);
  return {canvas,padX:pad/width,padY:pad/height};
}

export function drawSkinRim(ctx,rim,rect) {
  const dx=rim.padX*rect.w,dy=rim.padY*rect.h;
  ctx.save();
  ctx.globalCompositeOperation='multiply';
  ctx.drawImage(rim.canvas,rect.x-dx,rect.y-dy,rect.w+2*dx,rect.h+2*dy);
  ctx.restore();
}

function longAxisAngle(pixels, width, height) {
  let count = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (pixels[(y * width + x) * 4 + 3] < 128) continue;
    count++; sx += x; sy += y; xx += x*x; yy += y*y; xy += x*y;
  }
  if (!count) return 0;
  return Math.atan2(2 * (xy - sx*sy/count), (xx - sx*sx/count) - (yy - sy*sy/count)) / 2;
}

// A few broken reflections sit on a clear film. They stay fixed to the skin
// surface in its original photograph, independent of the lifted material.
function moistureGlints(distances, width, height, unit, seed) {
  const shine = new Float32Array(width * height);
  const attempts = Math.ceil(width * height / (790 * unit * unit));
  for (let k = 0; k < attempts; k++) {
    const cx = randomAt(k, 1, seed) * width, cy = randomAt(k, 2, seed) * height;
    const radius = (3 + 5.8 * randomAt(k, 3, seed)) * unit;
    if (distances[Math.floor(cy) * width + Math.floor(cx)] < radius * .74) continue;
    const tilt = -.45 + .75 * (randomAt(k, 5, seed)-.5);
    const cosine = Math.cos(tilt), sine = Math.sin(tilt);
    const stretch = .48 + .26 * randomAt(k, 4, seed);
    for (let y = Math.max(0, Math.floor(cy-radius)); y < Math.min(height, cy+radius); y++) {
      for (let x = Math.max(0, Math.floor(cx-radius)); x < Math.min(width, cx+radius); x++) {
        const dx = (x-cx)/radius, dy = (y-cy)/radius;
        const u = cosine*dx+sine*dy, v = (-sine*dx+cosine*dy)/stretch;
        if (u*u+v*v >= 1) continue;
        const lip = v+.32-.31*u*u+.16*u;
        // Thin, broken upper-left reflection and a wider, weaker warm lobe.
        const interruption = 1-.72*Math.exp(-((u-.13)**2)/.023);
        const line = Math.exp(-((u+.11)**2/.44+lip*lip/.072))*interruption;
        const bloom = Math.exp(-((u+.17)**2/.48+(v+.12)**2/.29));
        const bounce = Math.exp(-((u-.37)**2/.18+(v-.30)**2/.11));
        const i = y*width+x;
        shine[i] = Math.max(shine[i], .77*line+.17*bloom+.10*bounce);
      }
    }
  }
  return shine;
}

export function createSkinSurfaces(sprite, stageId, photo, box) {
  const size = Math.min(1, 384 / Math.max(sprite.width, sprite.height));
  const width = Math.max(1, Math.round(sprite.width * size));
  const height = Math.max(1, Math.round(sprite.height * size));
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  ctx.drawImage(sprite, 0, 0, width, height);
  const image = ctx.getImageData(0, 0, width, height), pixels = image.data;
  const {d, deepest} = interiorDistances(pixels, width, height);
  const angle = longAxisAngle(pixels, width, height) + .09;
  const cosine = Math.cos(angle), sine = Math.sin(angle);
  const unit = Math.max(width, height) / 220;
  const edgeWidth = Math.max(1.35, Math.min(deepest*.46, unit*11));
  const seed = (Number(stageId) || 1) * 17;
  const rim = createSkinRim(pixels,width,height,d,seed);
  const glints = moistureGlints(d, width, height, unit, seed+142);
  let skin = null;
  if (photo && box) {
    ctx.drawImage(photo, box.x*photo.width, box.y*photo.height,
      box.w*photo.width, box.h*photo.height, 0, 0, width, height);
    skin = ctx.getImageData(0, 0, width, height).data;
  }

  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y*width+x, p = i*4, alpha = pixels[p+3]/255;
    if (!alpha) continue;
    const u = (x*cosine+y*sine)/unit, v = (-x*sine+y*cosine)/unit;
    const broad = grain(u, v, 21, seed);
    const edge = clamp(d[i]/(edgeWidth*(.83+.38*broad)));
    const core = edge*edge*(3-2*edge);
    const warp = 6*grain(u, v, 15, seed+5);
    const tissue = grain(u+warp, v, 5.6, seed+13);
    const fine = grain(u, v, 2.1, seed+23);
    const relief = grain(.62*u+warp, 1.55*v+warp, 6.1, seed+47);
    const slope = relief-grain(.62*u+warp-.8, 1.55*v+warp-.9, 6.1, seed+47);
    const wet = clamp((grain(u, v, 13, seed+37)-.28)*2.1);
    const raw = clamp((.61*broad+.29*tissue+.10*wet-.26)*2.25);
    const fold = Math.exp(-((relief-.48)**2)/.005);
    const gloss = core*(.23+.77*wet)*fold*clamp(.09+3*slope);
    const film = Math.exp(-((broad-.56)**2)/.011)*wet*tissue;
    const sparkle = clamp(glints[i]+gloss*.90+core*film*.23);
    // Reflected light is pale and confined to damp ridges; the underlying
    // red varies with the source photo and becomes gentler at the rim.
    const hollow = core*clamp((.47-.43*broad-.57*relief)/.25);
    const shade = (broad-.5)*31+(tissue-.5)*21+(fine-.5)*7;
    const red = 139 + (skin ? skin[p] : 206)*.31 - 7*core - 39*hollow + shade;
    const green = 64 + (skin ? skin[p+1] : 151)*.25 - core*(19+35*raw) - 18*hollow + shade*.77;
    const blue = 67 + (skin ? skin[p+2] : 127)*.25 - core*(18+20*raw) - 13*hollow + shade*.69;
    pixels[p]   = red + (255-red)*sparkle;
    pixels[p+1] = green + (237-green)*sparkle;
    pixels[p+2] = blue + (224-blue)*sparkle;
    pixels[p+3] = 255*alpha*(.18 + core*(.49+.25*raw+.05*wet) + .04*sparkle + .04*hollow);
  }
  ctx.putImageData(image, 0, 0);
  return {exposed:canvas,rim};
}

const revealed = new WeakMap();

export function drawRevealedSkin(ctx, surface, sheet, rect) {
  if (!surface) return;
  let mask = revealed.get(sheet);
  if (!mask) {
    mask = { seen:new Uint8Array(sheet.triangles.length), path:new Path2D(), count:0 };
    revealed.set(sheet, mask);
  }
  // Skin bonds only go from attached to released within one sheet instance.
  // Reset and restore create new instances, so old revealed regions never leak.
  for (let i = 0; i < sheet.triangles.length; i++) {
    const face = sheet.triangles[i];
    if (mask.seen[i] || (face.active && face.bond > 0)) continue;
    const [a,b,c] = face.i.map(n => sheet.nodes[n]);
    mask.path.moveTo(a.u,a.v); mask.path.lineTo(b.u,b.v); mask.path.lineTo(c.u,c.v);
    mask.path.closePath();
    mask.seen[i]=1; mask.count++;
  }
  if (!mask.count) return;
  ctx.save();
  ctx.translate(rect.x, rect.y); ctx.scale(rect.w, rect.h);
  ctx.clip(mask.path);
  ctx.drawImage(surface,0,0,1,1);
  ctx.restore();
}
