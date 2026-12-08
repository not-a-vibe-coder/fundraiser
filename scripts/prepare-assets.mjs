// Builds the clean flyer template and site logos from assets-src/template-original.png.
// Run: npm run assets
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const SRC = 'assets-src/template-original.png';
const OUT = 'public/assets';
mkdirSync(OUT, { recursive: true });

const { data, info } = await sharp(SRC).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height, C = 3;
const img = Float32Array.from(data);
const at = (x, y, c) => img[(y * W + x) * C + c];

// Region holding the sample position ("Chorister") and name ("Erondu Christianah").
const R = { x0: 350, x1: 674, y0: 1045, y1: 1140 };
const GRID_SHIFT = 79 * 4; // background grid repeats every 79px; borrow texture from 4 cells to the left

// 1) Smooth fill from the region's boundary (Laplace / harmonic inpaint).
for (let c = 0; c < C; c++) {
  for (let y = R.y0; y <= R.y1; y++) {
    const a = at(R.x0 - 1, y, c), b = at(R.x1 + 1, y, c);
    for (let x = R.x0; x <= R.x1; x++) {
      const t = (x - R.x0 + 1) / (R.x1 - R.x0 + 2);
      img[(y * W + x) * C + c] = a + (b - a) * t;
    }
  }
}
for (let it = 0; it < 4000; it++) {
  for (let y = R.y0; y <= R.y1; y++) for (let x = R.x0; x <= R.x1; x++) for (let c = 0; c < C; c++) {
    img[(y * W + x) * C + c] = (at(x - 1, y, c) + at(x + 1, y, c) + at(x, y - 1, c) + at(x, y + 1, c)) / 4;
  }
}

// 2) Re-add grid texture: high-pass detail from the same rows, one grid-multiple to the left.
const orig = data;
const o = (x, y, c) => orig[(y * W + x) * C + c];
const BR = 7;
for (let y = R.y0; y <= R.y1; y++) for (let x = R.x0; x <= R.x1; x++) {
  const sx = x - GRID_SHIFT;
  for (let c = 0; c < C; c++) {
    let s = 0, n = 0;
    for (let dy = -BR; dy <= BR; dy++) for (let dx = -BR; dx <= BR; dx++) { s += o(sx + dx, y + dy, c); n++; }
    const detail = o(sx, y, c) - s / n;
    // fade detail in from the edges so seams stay invisible
    const e = Math.min(x - R.x0, R.x1 - x, y - R.y0, R.y1 - y);
    const w = Math.min(1, e / 6);
    img[(y * W + x) * C + c] += detail * w;
  }
}

const clean = Buffer.from(Uint8ClampedArray.from(img));
const base = sharp(clean, { raw: { width: W, height: H, channels: C } });

await base.clone().png().toFile('assets-src/template-clean.png');
// HD base for exports (4:5, 2160x2700). Lanczos upscale + light sharpen.
// High-quality JPEG with full chroma keeps text edges crisp at a fraction of PNG's size (matters on mobile data).
await base.clone().resize(2160, 2700, { kernel: 'lanczos3' }).sharpen({ sigma: 0.8 })
  .jpeg({ quality: 90, chromaSubsampling: '4:4:4', mozjpeg: true }).toFile(`${OUT}/template-hd.jpg`);
// Lighter base for on-screen preview.
await base.clone().resize(1080, 1350, { kernel: 'lanczos3' }).jpeg({ quality: 82, mozjpeg: true }).toFile(`${OUT}/template-preview.jpg`);

// Site artwork cut from the flyer.
// Sized for 2x screens at their display size; JPEG is fine because they sit on the flyer's dark background (blended with lighten).
const crop = (left, top, width, height, outW) =>
  sharp(SRC).extract({ left, top, width, height }).resize(outW, null, { kernel: 'lanczos3' });
await crop(58, 50, 158, 56, 240).jpeg({ quality: 85, mozjpeg: true }).toFile(`${OUT}/logos.jpg`);           // shown at 40px tall
await crop(392, 98, 242, 142, 520).jpeg({ quality: 85, mozjpeg: true }).toFile(`${OUT}/voices-of-hope.jpg`); // shown up to 260px wide
await crop(58, 50, 54, 54, 64).png({ palette: true }).toFile(`${OUT}/favicon.png`);
console.log('assets written to', OUT);
