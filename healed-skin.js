// The healed surface stays on the photo while the separately drawn crust moves.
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

function interiorDistances(pixels, width, height) {
  const d = new Float32Array(width * height);
  for (let i = 0; i < d.length; i++) d[i] = pixels[i * 4 + 3] > 46 ? 10000 : 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!x || !y || x === width - 1 || y === height - 1) d[i] = Math.min(d[i], 1);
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

function longAxisAngle(pixels, width, height) {
  let count = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (pixels[(y * width + x) * 4 + 3] < 128) continue;
    count++; sx += x; sy += y; xx += x*x; yy += y*y; xy += x*y;
  }
  if (!count) return 0;
  return Math.atan2(2 * (xy - sx*sy/count), (xx - sx*sx/count) - (yy - sy*sy/count)) / 2;
}

export function createHealedSkin(sprite, stageId) {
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
  const sizeUnit = Math.max(width, height) / 220;
  const edgeWidth = Math.max(1.6, Math.min(deepest * .83, sizeUnit * 24));
  const seed = (Number(stageId) || 1) * 17;

  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, p = i * 4, alpha = pixels[p+3] / 255;
    if (!alpha) continue;
    const edge = clamp(d[i] / edgeWidth);
    const core = edge * edge * (3 - 2 * edge);
    const u = (x * cosine + y * sine) / sizeUnit, v = (-x * sine + y * cosine) / sizeUnit;
    const broad = grain(u, v, 17, seed);
    const small = grain(u, v, 4.2, seed + 21);
    const fine = clamp((pixels[p] * .45 + pixels[p+1] * .36 + pixels[p+2] * .19) / 100);
    // Interrupt the fine reddish marks in both directions, keeping them under
    // the skin grain. A faint pale rim leads into a mottled, muted violet core.
    const bend = 2.3 * Math.sin(u * .041 + seed) + 5 * grain(u, v, 22, seed + 6);
    const spacing = 8.8;
    const phase = (v + bend) / spacing;
    const ridgeDistance = Math.abs(phase - Math.round(phase)) * spacing;
    const ridge = Math.exp(-ridgeDistance * ridgeDistance / .56) *
      clamp((grain(u * .72, v * 1.6, 10, seed + 8) - .28) * 2.2);
    const depth = clamp(core * (.22 + .68 * broad + .20 * small + .35 * ridge));
    pixels[p]   = 224 - 83 * depth + (fine - .42) * 9;
    pixels[p+1] = 145 - 80 * depth + (fine - .42) * 8;
    pixels[p+2] = 138 - 60 * depth + (fine - .42) * 9;
    pixels[p+3] = 255 * alpha * (.07 + .18 * core + .22 * depth + .17 * ridge * core + .09 * core * broad);
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
