import { legacyNailStage, nailDrawerBounds } from './activity-nail.js';
import { coatBands } from './ear-camera.js';
import { STAGES } from './stages.js';
import { detailedCrust, crustDepthPx, drawCrustStack, prepareCrustRelief } from './crust-relief.js';
import { drawActivityPiece, prepareActivityPieces } from './activity-art.js';
import { ACTIVITY_STAGES } from './activity-stages.js';

const stageById = new Map(STAGES.map(stage => [stage.id, stage]));
const zoomLevels = [0.5, 0.75, 1, 1.5, 2, 3, 4];
const textureCache = new Map();
// Physical display bounds in tray coordinates. The grab margin stays in screen
// pixels so slender fibres and individual hairs remain usable at every zoom.
const specimenSizes = new Map([
  ['ear', [36, 25]], ['nail', [36, 18]], ['hair', [9, 38]], ['pimple', [12, 17]]
]);
function specimenBounds(piece) {
  const standard = specimenSizes.get(piece.kind);
  if (!standard) return;
  const original = ACTIVITY_STAGES[piece.kind]?.[piece.level-1]?.targets[piece.index];
  if (piece.kind === 'nail' && piece.nailProfile)
    return nailDrawerBounds(original || legacyNailStage.targets[0],piece.nailProfile);
  if (!original || piece.kind === 'pimple') return standard;
  if (piece.kind==='ear' && !piece.canalSpecimen && original.legacyCoatBand!=null) {
    const [l,t,r,b]=coatBands[original.legacyCoatBand];
    return [(r-l)*380,(b-t)*570];
  }
  if (piece.kind === 'hair') {
    // Include the lateral excursion of a curl or bend when sizing the stamp.
    return [Math.max(7, original.w * (original.shape === 'curly' ? 3.1 : 2)), original.h];
  }
  return [original.w, original.h];
}
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const binIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.5h18M9 6V4h6v2m-9 1 1.1 13a1.6 1.6 0 0 0 1.6 1.5h6.6A1.6 1.6 0 0 0 17 20l1-13M10 10v7m4-7v7"/></svg>';
const shuffleIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h2c5 0 7 12 12 12h3m-3-3 3 3-3 3M3 18h2c2 0 3.4-1.6 5-4m3-5c1.5-2 2.7-3 4-3h3m-3-3 3 3-3 3"/></svg>';

function stageTexture(stage) {
  if (!textureCache.has(stage.id)) {
    const image = new Image();
    const ready = new Promise(resolve => {
      image.onload = () => resolve(image);
      image.onerror = () => {
        textureCache.delete(stage.id);
        resolve(null);
      };
    });
    textureCache.set(stage.id, ready);
    image.src = stage.sprite;
  }
  return textureCache.get(stage.id);
}

function geometry(piece, stage) {
  const triangles = piece.triangles || [];
  const path = new Path2D();
  let u0 = 1, v0 = 1, u1 = 0, v1 = 0;
  for (const t of triangles) {
    if (t.length !== 6) continue;
    path.moveTo(t[0], t[1]);
    path.lineTo(t[2], t[3]);
    path.lineTo(t[4], t[5]);
    path.closePath();
    for (let i = 0; i < 6; i += 2) {
      u0 = Math.min(u0, t[i]); v0 = Math.min(v0, t[i + 1]);
      u1 = Math.max(u1, t[i]); v1 = Math.max(v1, t[i + 1]);
    }
  }
  const w = stage.drawerWidth || 135;
  const h = w * (stage.box.h * stage.height) / (stage.box.w * stage.width);
  return {
    path, w, h, u0, v0, u1, v1, uc: (u0 + u1) * 0.5, vc: (v0 + v1) * 0.5,
    radius: Math.hypot((u1 - u0) * w, (v1 - v0) * h) * 0.5
  };
}

function grainPattern(ctx) {
  const tile = document.createElement('canvas');
  tile.width = 144; tile.height = 144;
  const pen = tile.getContext('2d');
  let state = 7351;
  const rand = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  for (let i = 0; i < 760; i++) {
    const x = rand() * 144, y = rand() * 144;
    pen.strokeStyle = rand() < 0.6 ? 'rgba(72,53,32,.092)' : 'rgba(255,252,238,.36)';
    pen.lineWidth = 0.4 + rand() * 0.55;
    pen.beginPath(); pen.moveTo(x,y); pen.lineTo(x + 0.2 + rand() * 2, y + rand() - 0.5); pen.stroke();
  }
  return ctx.createPattern(tile, 'repeat');
}

export function mountDrawer(container, { pieces = [], leftHanded=false, onUpdate, onBack }) {
  const root = document.createElement('section');
  root.className = leftHanded?'jk-drawer left-handed':'jk-drawer';
  root.setAttribute('aria-label', '引き出し');
  root.innerHTML = `
    <header class="jk-d-head"><button class="jk-d-back" type="button" aria-label="戻る"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 4-8 8 8 8"/></svg></button><h1>引き出し</h1><span class="jk-d-count" aria-live="polite"></span></header>
    <div class="jk-d-tools"><div class="jk-d-zoom"><button data-do="minus" type="button" aria-label="縮小">−</button><output class="jk-d-scale">1×</output><button data-do="plus" type="button" aria-label="拡大">＋</button></div><button data-do="shuffle" type="button">${shuffleIcon}ごちゃまぜ</button></div>
    <div class="jk-d-frame"><div class="jk-d-tray"><canvas tabindex="0" aria-label="引き出しの中。一本指で移動、破片に指を置き、二本目の指を寄せてつまんで移動"></canvas><div class="jk-d-bin" aria-hidden="true">${binIcon}<span>ゴミ箱</span></div></div></div>
    <footer class="jk-d-footer"><button data-do="clear" type="button">${binIcon}全てゴミ箱に捨てる</button></footer>
    <dialog class="jk-d-dialog" aria-label="全てゴミ箱に捨てますか？"><h2>全てゴミ箱に捨てますか？</h2><p>画面の外にある破片も含め、<br>引き出しが空になります。</p><div><button type="button" data-do="cancel" autofocus>キャンセル</button><button type="button" data-do="confirm">捨てる</button></div></dialog>`;
  container.replaceChildren(root);
  const $ = selector => root.querySelector(selector);
  const canvas = $('canvas'), ctx = canvas.getContext('2d');
  const bin = $('.jk-d-bin'), dialog = $('.jk-d-dialog');
  const abort = new AbortController();
  const listen = (node, type, fn, options = {}) => node.addEventListener(type, fn, { ...options, signal: abort.signal });
  const shapeById = new Map(), images = new Map(), chipCache = new Map();
  const pointers = new Map();
  const pattern = grainPattern(ctx);
  let cachedSourcePixels = 0;
  let collection = pieces.map(p => ({ ...p })), layers = [];
  let width = 1, height = 1, dpi = 1, zoom = 1, panX = 0, panY = 0;
  let maxZ = 0, raf = 0, disposed = false, grab = null, pose = null, lastSingle = null;
  let layoutReady = false, overBin = false, seeking = true, pairDirty = false, lastTime = 0;
  let limits = { left: 0, right: 1, top: 0, bottom: 1 };
  const touchPointers = window.matchMedia?.('(any-pointer: coarse)');

  function send(options) {
    onUpdate(collection.map(piece => ({ ...piece })), options);
  }
  function structureChanged() {
    layers = [...collection].sort((a, b) => a.z - b.z);
    maxZ = layers.length ? layers[layers.length - 1].z : 0;
    let left = 0, top = 0, right = width, bottom = height;
    for (const piece of collection) {
      const r = shapeById.get(piece.id)?.radius || 16;
      left = Math.min(left, piece.x - r - 38);
      top = Math.min(top, piece.y - r - 38);
      right = Math.max(right, piece.x + r + 38);
      bottom = Math.max(bottom, piece.y + r + 112);
    }
    limits = { left, right, top, bottom };
    $('.jk-d-count').textContent = collection.length + '片';
    $('[data-do=shuffle]').disabled = !collection.length;
    $('[data-do=clear]').disabled = !collection.length;
    clampCamera();
  }
  function clampCamera() {
    const vw = width / zoom, vh = height / zoom;
    // Keep space beside a stored piece for the second fingertip.
    const padding = touchPointers?.matches ? 32 / zoom : 0;
    const left = limits.left - (leftHanded ? padding : 0);
    const right = limits.right + (leftHanded ? 0 : padding), bottom = limits.bottom + padding;
    const xSpace = Math.max(0, vw - (right - left)) * .5;
    const ySpace = Math.max(0, vh - (bottom - limits.top)) * .5;
    panX = clamp(panX, left - xSpace, Math.max(left - xSpace, right - vw + xSpace));
    panY = clamp(panY, limits.top - ySpace, Math.max(limits.top - ySpace, bottom - vh + ySpace));
  }
  function defer() { if (!disposed && !raf) raf = requestAnimationFrame(paint); }
  function refreshSize() {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    width = rect.width; height = rect.height; dpi = Math.min(2.5, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpi); canvas.height = Math.round(height * dpi);
    if (!layoutReady) {
      layoutReady = true;
      const cols = Math.max(2, Math.floor(width / 132)), cell = width / cols;
      const occupied = new Set(), cellNumber = (x, y) => Math.floor((y - 17) / 112) * cols + Math.floor(x / cell);
      for (const p of collection) {
        if (Number.isFinite(p.x) && Number.isFinite(p.y)) occupied.add(cellNumber(p.x, p.y));
        if (Number.isFinite(p.z)) maxZ = Math.max(maxZ, p.z);
      }
      let dirty = false, slot = 0;
      for (const p of collection) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
          while (occupied.has(slot)) slot++;
          p.x = ((slot % cols) + .5) * cell;
          p.y = 73 + Math.floor(slot / cols) * 112;
          occupied.add(slot++); dirty = true;
        }
        if (!Number.isFinite(p.z)) { p.z = ++maxZ; dirty = true; }
        if (!Number.isFinite(p.rotation)) { p.rotation = 0; dirty = true; }
      }
      structureChanged();
      if (dirty) send();
    } else structureChanged();
    defer();
  }
  // Clip the original alpha-bearing sprite once per visible piece. Cutting in
  // normalized UV space retains the collected outline, gaps and relative size.
  function forgetChip(id) {
    const chip = chipCache.get(id);
    if (chip) {
      cachedSourcePixels -= chip.bitmap.width * chip.bitmap.height;
      chipCache.delete(id);
    }
  }
  function chipBitmap(p, g, sprite) {
    const size = Math.max(1, sprite.width);
    // Sample for the current screen density. Zooming in refreshes a small preview.
    const sx = Math.min(size, Math.ceil(g.w * zoom * dpi * 1.25));
    const cached = chipCache.get(p.id);
    if (cached && cached.sampleWidth >= sx) {
      chipCache.delete(p.id);
      chipCache.set(p.id, cached);
      return cached;
    }
    if (cached) forgetChip(p.id);
    const sy = sx * sprite.height / size;
    const left = Math.floor(g.u0 * sx), top = Math.floor(g.v0 * sy);
    const cropLayer = layer => {
      const tile = document.createElement('canvas');
      tile.width = Math.max(1, Math.ceil(g.u1 * sx) - left);
      tile.height = Math.max(1, Math.ceil(g.v1 * sy) - top);
      const pen = tile.getContext('2d');
      pen.setTransform(sx, 0, 0, sy, -left, -top);
      pen.clip(g.path); pen.drawImage(layer, 0, 0, 1, 1);
      return tile;
    };
    // Crop the stage's original relief, keeping the same individual scales and
    // thickness at the same UV even after this piece tears or gets enlarged.
    const material = prepareCrustRelief(sprite, false, Number(p.stageId));
    const relief = {top:cropLayer(material.top), lower:cropLayer(material.lower),
      middle:cropLayer(material.middle), upper:cropLayer(material.upper)};
    const bitmap = relief.top;
    const w = bitmap.width / sx * g.w;
    const h = bitmap.height / sy * g.h;
    const processed = {
      bitmap, sampleWidth:sx, relief,
      bounds:{x:(left / sx - g.uc) * g.w, y:(top / sy - g.vc) * g.h, w, h},
      depth:crustDepthPx(g.w, Number(p.stageId))
    };
    // Only rendered previews are evicted. The entire collection remains available.
    // Each source pixel also has a handful of cached lighting samples. Bound
    // preview memory in pixels so many intact high-resolution items fit on iOS.
    const pixels = bitmap.width * bitmap.height;
    while (chipCache.size && (chipCache.size >= 96 || cachedSourcePixels + pixels > 1_250_000)) {
      forgetChip(chipCache.keys().next().value);
    }
    cachedSourcePixels += pixels;
    chipCache.set(p.id, processed);
    return processed;
  }
  function drawPiece(p) {
    const g = shapeById.get(p.id);
    if (!g) return;
    const x = (p.x - panX) * zoom, y = (p.y - panY) * zoom, r = g.radius * zoom + 12;
    if (x + r < 0 || x - r > width || y + r < 0 || y - r > height) return;
    ctx.save(); ctx.translate(x, y); ctx.rotate(p.rotation); ctx.scale(zoom,zoom);
    if (g.specimen) {
      drawActivityPiece(ctx, p, g.w, g.h);
      ctx.restore();
      return;
    }
    const source = images.get(Number(p.stageId));
    const sprite = source && p.detailed ? detailedCrust(source,Number(p.stageId)) : source;
    if (sprite) {
      const chip = chipBitmap(p,g,sprite);
      drawCrustStack(ctx, chip.bitmap, chip.relief, chip.bounds, chip.depth);
    } else {
      ctx.scale(g.w,g.h); ctx.translate(-g.uc,-g.vc);
      ctx.fillStyle = '#714331'; ctx.fill(g.path);
    }
    ctx.restore();
  }
  function edgeTravel(now) {
    if (!grab || !pose || overBin) return;
    const dt = Math.min(0.035, Math.max(0, (now - lastTime) / 1000));
    const edge = Math.min(36, width / 7, height / 7);
    const speed = (v, max) => v < edge ? -clamp((edge - v) / edge,0,1) : v > max - edge ? clamp((v - (max-edge)) / edge,0,1) : 0;
    const dx=speed(pose.x,width),dy=speed(pose.y,height);
    if (dx || dy) {
      panX += dx * 140 * dt / zoom; panY += dy * 140 * dt / zoom;
      moveGrab(); defer();
    }
  }
  function paint(now) {
    raf = 0;
    if (pairDirty) { pairDirty = false; twoFingerPose(); }
    edgeTravel(now); lastTime = now;
    ctx.setTransform(dpi,0,0,dpi,0,0); ctx.clearRect(0,0,width,height);
    if (pattern) {
      ctx.save();
      const ox = (-panX * zoom) % 144, oy = (-panY * zoom) % 144;
      ctx.translate(ox,oy); ctx.fillStyle = pattern; ctx.fillRect(-ox,-oy,width,height); ctx.restore();
    }
    for (const p of layers) if (p !== grab?.piece) drawPiece(p);
    if (grab) drawPiece(grab.piece);
  }
  function local(e) {
    const b = canvas.getBoundingClientRect();
    return {x:e.clientX - b.left, y:e.clientY - b.top};
  }
  function world(point) { return { x: panX + point.x / zoom, y: panY + point.y / zoom }; }
  function hit(point) {
    const w = world(point);
    let near = null, nearest = Infinity;
    for (let i = layers.length - 1; i >= 0; i--) {
      const p = layers[i], g = shapeById.get(p.id);
      if (!g) continue;
      const dx = w.x - p.x, dy = w.y - p.y, d = Math.hypot(dx,dy);
      if (d > g.radius + 13/zoom) continue;
      const cos = Math.cos(p.rotation), sin = Math.sin(p.rotation);
      const localX = dx * cos + dy * sin, localY = dy * cos - dx * sin;
      if (g.specimen) {
        const gap = Math.hypot(Math.max(0, Math.abs(localX) - g.w / 2),
                               Math.max(0, Math.abs(localY) - g.h / 2));
        if (gap === 0) return p;
        if (gap * zoom <= 13 && gap < nearest) { near = p; nearest = gap; }
        continue;
      }
      const u = localX / g.w + g.uc;
      const v = localY / g.h + g.vc;
      ctx.save(); ctx.setTransform(1,0,0,1,0,0);
      const inside = ctx.isPointInPath(g.path,u,v); ctx.restore();
      if (inside) return p;
      if (g.radius * zoom <= 17 && d * zoom <= Math.max(11, g.radius * zoom) && d < nearest) {
        near = p; nearest = d;
      }
    }
    return near;
  }
  function grabAt(point) {
    const p = hit(point);
    if (!p) return false;
    const w = world(point);
    grab = {
      piece: p, dx:p.x - w.x, dy:p.y - w.y, fingerAngle:point.fingerAngle??0,
      x:p.x, y:p.y, z:p.z, rotation:p.rotation
    };
    p.z = maxZ + 1;
    return true;
  }
  function hoverBin(point) {
    const b = bin.getBoundingClientRect(), c = canvas.getBoundingClientRect();
    return point.x >= b.left-c.left && point.x <= b.right-c.left && point.y >= b.top-c.top && point.y <= b.bottom-c.top;
  }
  function moveGrab() {
    if (!grab || !pose) return;
    const w = world(pose);
    // Rotate the piece around the first fingertip.
    const turn = (pose.fingerAngle??0) - grab.fingerAngle;
    const cos = Math.cos(turn), sin = Math.sin(turn);
    grab.piece.x = w.x + grab.dx * cos - grab.dy * sin;
    grab.piece.y = w.y + grab.dx * sin + grab.dy * cos;
    grab.piece.rotation = grab.rotation + turn;
    overBin = hoverBin(pose); bin.classList.toggle('is-hover', overBin);
  }
  function place(deliberate) {
    if (grab) {
      const { piece, x, y, z, rotation } = grab;
      if (!deliberate) {
        Object.assign(piece, {x,y,z,rotation});
      } else if (overBin) {
        collection = collection.filter(p => p.id !== piece.id);
        shapeById.delete(piece.id); forgetChip(piece.id);
      }
      grab = null;
      structureChanged();
      if (deliberate) send();
    }
    overBin = false; bin.classList.remove('is-hover');
  }
  function pairPose() {
    const [a,b] = pointers.values();
    const span=Math.hypot(b.x-a.x,b.y-a.y);
    const p={x:a.x,y:a.y,span};
    // Choose the nearest angle of the finger line as it crosses ±π or the fingers cross.
    const angle=Math.atan2(b.y-a.y,b.x-a.x), previous=pose?.fingerAngle??angle;
    p.fingerAngle=span<11?previous:angle+Math.PI*Math.round((previous-angle)/Math.PI);
    return p;
  }
  function startPair() {
    seeking = true;
    lastSingle = null;
    twoFingerPose();
  }
  function twoFingerPose(canPickUp = true) {
    pose = pairPose();
    const span=pose.span;
    if (grab && span>85) { moveGrab(); place(true); seeking = false; }
    if (canPickUp && !grab && span<=65 && seeking) grabAt(pose);
    if (span>85) seeking = true;
    moveGrab();
  }
  function down(e) {
    if (dialog.open || pointers.size >= 2 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault(); canvas.focus({preventScroll:true});
    const pos = local(e);
    pointers.set(e.pointerId, pos);
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    if (e.pointerType === 'mouse') {
      const mousePose=pos;
      if (grabAt(mousePose)) {
        pose = mousePose; moveGrab();
      }
      lastSingle = pos;
    } else if (pointers.size === 2) {
      startPair();
    } else lastSingle = pos;
    defer();
  }
  function move(e) {
    if (!pointers.has(e.pointerId)) return;
    const pos = local(e); pointers.set(e.pointerId, pos);
    if (e.pointerType === 'mouse' && grab) {
      pose=pos; moveGrab();
    } else if (pointers.size === 2) pairDirty = true;
    else if (lastSingle) {
      panX -= (pos.x - lastSingle.x) / zoom; panY -= (pos.y-lastSingle.y)/zoom;
      clampCamera(); lastSingle = pos;
    }
    defer();
  }
  function up(e, deliberate) {
    if (!pointers.has(e.pointerId)) return;
    if (pointers.size === 2) {
      if (deliberate) {
        // Apply the last physical sample, including the final two-finger frame
        // that may still be waiting for requestAnimationFrame when a finger lifts.
        pointers.set(e.pointerId, local(e));
        twoFingerPose(false);
      } else if (pairDirty) {
        pose = pairPose();
      }
    } else if (e.pointerType === 'mouse' && grab && deliberate) {
      move(e);
    }
    pairDirty = false;
    place(deliberate);
    pointers.delete(e.pointerId);
    lastSingle = pointers.size === 1 ? pointers.values().next().value : null;
    seeking = true;
    defer();
  }
  function cancelGesture() {
    if (pairDirty && pointers.size === 2) pose = pairPose();
    place(false);
    pointers.clear();
    pairDirty = false;
    lastSingle = null;
    seeking = true;
    defer();
  }
  function setZoom(step) {
    if (pointers.size) return;
    const idx = clamp(zoomLevels.indexOf(zoom)+step,0,zoomLevels.length-1), next = zoomLevels[idx];
    panX += (width/zoom - width/next)*.5; panY += (height/zoom - height/next)*.5;
    zoom = next; clampCamera();
    $('.jk-d-scale').textContent = zoom+'×';
    $('[data-do=minus]').disabled = idx === 0;
    $('[data-do=plus]').disabled = idx === zoomLevels.length-1;
    defer();
  }
  function shuffle() {
    if (!collection.length) return;
    cancelGesture();
    const ranks = [...collection];
    for (let i = ranks.length-1; i>0; i--) {
      const j = Math.floor(Math.random()*(i+1));
      [ranks[i],ranks[j]] = [ranks[j],ranks[i]];
    }
    const cols = Math.max(1,Math.floor(width / 185));
    let cx=0,cy=0;
    ranks.forEach((p,i) => {
      if (i % 4 === 0) {
        const group = Math.floor(i/4), lane = group % cols;
        cx = (lane + .35 + Math.random()*.3)*width/cols;
        cy = (Math.floor(group/cols) + .55 + Math.random()*.45)*172;
      }
      p.x = cx + (Math.random()-.5)*80;
      p.y = cy + (Math.random()-.5)*69;
      p.rotation = (Math.random()*2-1)*Math.PI;
      p.z = i;
    });
    zoom = 1; panX=0; panY=0;
    setZoom(0); structureChanged(); send(); defer();
    $('.jk-d-frame').animate?.([{transform:'translateX(0)'},{transform:'translateX(-3px) rotate(-.35deg)'},{transform:'translateX(3px) rotate(.25deg)'},{transform:'translateX(0)'}], {duration:230});
  }
  function clearAll() {
    cancelGesture(); collection = []; shapeById.clear(); chipCache.clear(); cachedSourcePixels = 0;
    panX = 0; panY = 0; structureChanged(); send({ clearAll: true }); dialog.close(); defer();
  }
  function load() {
    const needed = new Set();
    const materials = new Set();
    for (const p of collection) {
      const size = specimenBounds(p);
      if (size) {
        const [w, h] = size;
        shapeById.set(p.id, {specimen:true, w, h, radius:Math.hypot(w, h) / 2});
        materials.add(p.kind);
        continue;
      }
      const stage = stageById.get(Number(p.stageId));
      if (stage) { shapeById.set(p.id, geometry(p,stage)); needed.add(stage); }
    }
    for (const stage of needed) {
      stageTexture(stage).then(img => { if (!disposed && img) { images.set(stage.id,img); defer(); } });
    }
    for (const kind of materials) {
      // A restored collection can open before its corresponding stage has run.
      // The synchronous material drawing also works while its texture loads.
      prepareActivityPieces(kind,collection).then(defer).catch(() => {});
    }
  }
  listen(canvas, 'pointerdown', down);
  listen(canvas, 'pointermove', move);
  listen(canvas, 'pointerup', e => up(e,true));
  listen(canvas, 'pointercancel', e => up(e,false));
  listen(canvas, 'lostpointercapture', e => up(e,false));
  listen(window, 'blur', cancelGesture);
  listen(canvas, 'keydown', e => {
    const step = (e.shiftKey ? 120 : 35)/zoom;
    const delta = { ArrowLeft:[-step,0], ArrowRight:[step,0], ArrowUp:[0,-step], ArrowDown:[0,step] }[e.key];
    if (!delta) return;
    e.preventDefault(); panX+=delta[0]; panY+=delta[1]; clampCamera(); defer();
  });
  listen(canvas, 'wheel', e => {
    if (pointers.size) return;
    e.preventDefault();
    panX += e.deltaX/zoom; panY += e.deltaY/zoom; clampCamera(); defer();
  }, {passive:false});
  listen($('.jk-d-back'), 'click', onBack);
  listen($('[data-do=minus]'), 'click', () => setZoom(-1));
  listen($('[data-do=plus]'), 'click', () => setZoom(1));
  listen($('[data-do=shuffle]'),'click',shuffle);
  listen($('[data-do=clear]'),'click',() => { cancelGesture(); dialog.showModal(); });
  listen($('[data-do=confirm]'),'click',clearAll);
  listen($('[data-do=cancel]'),'click',() => dialog.close());
  load();
  const observer = new ResizeObserver(refreshSize); observer.observe(canvas); refreshSize();
  return () => {
    disposed = true; abort.abort(); observer.disconnect(); cancelAnimationFrame(raf);
    if (dialog.open) dialog.close();
    pointers.clear();
  };
}
