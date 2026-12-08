import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import '@fontsource/sacramento/400.css';
import './style.css';

import {
  SLOT,
  TEMPLATE_H,
  TEMPLATE_W,
  clampPhoto,
  drawPhotoInRect,
  ensureFonts,
  renderFlyer,
  type FlyerData,
  type PhotoState,
} from './flyer';
import { MAX_ZOOM, MIN_ZOOM, attachPanZoom } from './gestures';
import { FORMAT_INFO, downloadBlob, exportCanvas, slugify, type Format } from './export';

const PREVIEW_SRC = './assets/template-preview.jpg';
const HD_SRC = './assets/template-hd.jpg';
const MAX_PHOTO_DIM = 2600; // keeps memory sane on phones; still far above the HD slot size
const POSITIONS = ['Chorister', 'Usher', 'Choir Director', 'Music Director', 'Pianist', 'Instrumentalist', 'Soloist', 'Coordinator'];
const SHARE_TEXT =
  "I'm supporting the Voices of Hope Weekly Choir Fundraiser: A City Reached For Christ. My target is ₦75,000 for Mega City Evangelism. Give via UBA 2094769654 (NAAS Imo Zone).";
const STORE_KEY = 'voh-flyer-details';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- state ----------
const data: FlyerData = { name: '', position: '', photo: null };
let format: Format = 'png';
let exportWidth = 2160;

// ---------- image loading ----------
const imageCache = new Map<string, Promise<HTMLImageElement>>();
function loadOnce(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load the flyer design. Please check your connection and try again.'));
    img.src = src;
  });
}
/** Loads an image with a few retries; failures are not cached, so the next call tries again. */
function loadImage(src: string): Promise<HTMLImageElement> {
  let p = imageCache.get(src);
  if (!p) {
    p = (async () => {
      let lastErr: unknown;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          return await loadOnce(attempt ? `${src}?retry=${Date.now()}` : src);
        } catch (e) {
          lastErr = e;
          await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        }
      }
      throw lastErr;
    })();
    imageCache.set(src, p);
    p.catch(() => imageCache.delete(src));
  }
  return p;
}

async function photoFromBlob(blob: Blob): Promise<HTMLCanvasElement | HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('unsupported'));
      i.src = url; // browsers apply EXIF orientation for <img> automatically
    });
    await img.decode().catch(() => undefined);
    const big = Math.max(img.naturalWidth, img.naturalHeight);
    if (big <= MAX_PHOTO_DIM) return img;
    const s = MAX_PHOTO_DIM / big;
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s);
    c.height = Math.round(img.naturalHeight * s);
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    // Keep the URL alive until the image has been decoded/copied above.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

async function acceptFile(blob: Blob | null | undefined) {
  if (!blob) return;
  if (blob.type && !blob.type.startsWith('image/')) {
    toast('That file is not an image. Please choose a photo.');
    return;
  }
  try {
    const image = await photoFromBlob(blob);
    data.photo = { image, zoom: 1, ox: 0, oy: 0, turns: 0 };
    photoId++;
    syncZoomInputs();
    go('crop');
  } catch {
    toast("This photo format isn't supported here. Please use a JPG or PNG (a screenshot of the photo works too).");
  }
}

// ---------- steps ----------
type Step = 'upload' | 'crop' | 'finish';
let current: Step = 'upload';

function go(step: Step) {
  current = step;
  for (const s of ['upload', 'crop', 'finish'] as Step[]) $(`step-${s}`).hidden = s !== step;
  const order: Step[] = ['upload', 'crop', 'finish'];
  document.querySelectorAll<HTMLLIElement>('.stepper li').forEach((li) => {
    const i = order.indexOf(li.dataset.step as Step);
    li.classList.toggle('active', li.dataset.step === step);
    li.classList.toggle('done', i < order.indexOf(step));
  });
  if (step === 'crop') requestAnimationFrame(drawCrop);
  if (step === 'finish') {
    schedulePreview();
    loadImage(HD_SRC).catch(() => undefined); // warm up the HD base for export
  }
  document.querySelector('.stepper')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- step 1: upload / paste / drop ----------
const fileInput = $<HTMLInputElement>('file');
fileInput.addEventListener('change', () => {
  void acceptFile(fileInput.files?.[0]);
  fileInput.value = '';
});
$('dropzone').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileInput.click();
  }
});
const pickPhoto = () => fileInput.click();
$('change-photo').addEventListener('click', pickPhoto);
$('change-photo-2').addEventListener('click', pickPhoto);

document.addEventListener('paste', (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      e.preventDefault();
      void acceptFile(item.getAsFile());
      return;
    }
  }
});

const overlay = $('drop-overlay');
let dragDepth = 0;
const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  dragDepth++;
  overlay.classList.add('show');
});
window.addEventListener('dragleave', () => {
  if (--dragDepth <= 0) {
    dragDepth = 0;
    overlay.classList.remove('show');
  }
});
window.addEventListener('dragover', (e) => {
  if (hasFiles(e)) e.preventDefault();
});
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  overlay.classList.remove('show');
  void acceptFile(e.dataTransfer?.files[0]);
});

if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) {
  document.querySelectorAll('kbd.mod').forEach((k) => (k.textContent = '⌘'));
}

// ---------- shared photo controls ----------
const cropZoom = $<HTMLInputElement>('crop-zoom');
const previewZoom = $<HTMLInputElement>('preview-zoom');

function syncZoomInputs() {
  const z = String(data.photo?.zoom ?? 1);
  cropZoom.value = z;
  previewZoom.value = z;
}

function redraw() {
  if (current === 'crop') scheduleCrop();
  else if (current === 'finish') schedulePreview();
}

function setZoom(z: number) {
  const p = data.photo;
  if (!p) return;
  p.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
  clampPhoto(p);
  syncZoomInputs();
  redraw();
}

function pan(dx: number, dy: number) {
  const p = data.photo;
  if (!p) return;
  p.ox += dx;
  p.oy += dy;
  clampPhoto(p);
  redraw();
}

cropZoom.addEventListener('input', () => setZoom(Number(cropZoom.value)));
previewZoom.addEventListener('input', () => setZoom(Number(previewZoom.value)));

$('rotate').addEventListener('click', () => {
  const p = data.photo;
  if (!p) return;
  p.turns = (p.turns + 1) % 4;
  clampPhoto(p);
  redraw();
});
$('reset').addEventListener('click', () => {
  const p = data.photo;
  if (!p) return;
  Object.assign(p, { zoom: 1, ox: 0, oy: 0, turns: 0 });
  syncZoomInputs();
  redraw();
});
$('crop-back').addEventListener('click', () => go('upload'));
$('crop-done').addEventListener('click', () => {
  go('finish');
  if (!data.name) $<HTMLInputElement>('name').focus({ preventScroll: true });
});
$('recrop').addEventListener('click', () => go('crop'));

// ---------- step 2: crop canvas ----------
const cropCanvas = $<HTMLCanvasElement>('crop-canvas');
let cropFrame = { x: 0, y: 0, w: 0, h: 0 }; // CSS px
let cropRaf = 0;
let cropDragging = false;
const scheduleCrop = () => {
  cancelAnimationFrame(cropRaf);
  cropRaf = requestAnimationFrame(drawCrop);
};

function drawCrop() {
  const p = data.photo;
  const box = cropCanvas.parentElement!.getBoundingClientRect();
  const cssW = box.width;
  const cssH = Math.round(cssW * 0.92);
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  cropCanvas.style.height = `${cssH}px`;
  cropCanvas.width = Math.round(cssW * dpr);
  cropCanvas.height = Math.round(cssH * dpr);
  const ctx = cropCanvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingQuality = 'high';

  const fh = cssH * 0.8;
  const fw = fh * (SLOT.w / SLOT.h);
  cropFrame = { x: (cssW - fw) / 2, y: (cssH - fh) / 2, w: fw, h: fh };
  const f = cropFrame;

  ctx.clearRect(0, 0, cssW, cssH);
  if (!p) return;

  // Overflow, dimmed
  ctx.globalAlpha = 0.28;
  drawPhotoInRect(ctx, p, f.x, f.y, f.w, f.h);
  ctx.globalAlpha = 1;

  // Inside the frame
  ctx.save();
  ctx.beginPath();
  ctx.rect(f.x, f.y, f.w, f.h);
  ctx.clip();
  drawPhotoInRect(ctx, p, f.x, f.y, f.w, f.h);
  if (cropDragging) {
    ctx.strokeStyle = 'rgba(255,255,255,.45)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(f.x + (f.w * i) / 3, f.y);
      ctx.lineTo(f.x + (f.w * i) / 3, f.y + f.h);
      ctx.moveTo(f.x, f.y + (f.h * i) / 3);
      ctx.lineTo(f.x + f.w, f.y + (f.h * i) / 3);
      ctx.stroke();
    }
  }
  ctx.restore();

  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 3;
  ctx.strokeRect(f.x - 1.5, f.y - 1.5, f.w + 3, f.h + 3);
}

attachPanZoom(cropCanvas, {
  frameSize: () => (data.photo ? { w: cropFrame.w, h: cropFrame.h } : null),
  pan: (dx, dy) => {
    cropDragging = true;
    pan(dx, dy);
  },
  zoomBy: (f) => setZoom((data.photo?.zoom ?? 1) * f),
  end: () => {
    cropDragging = false;
    scheduleCrop();
  },
});

// ---------- step 3: preview ----------
const preview = $<HTMLCanvasElement>('preview');
let previewRaf = 0;
const schedulePreview = () => {
  cancelAnimationFrame(previewRaf);
  previewRaf = requestAnimationFrame(() => {
    drawPreview().catch((e: Error) => showError(e.message));
  });
};

async function drawPreview() {
  await ensureFonts();
  const tpl = await loadImage(PREVIEW_SRC);
  const cssW = preview.getBoundingClientRect().width || 360;
  const w = Math.min(1080, Math.round(cssW * Math.min(window.devicePixelRatio || 1, 3)));
  renderFlyer(preview, tpl, data, w);
  prepareSoon();
}

// A transparent box over the photo slot takes drags/pinches; the rest of the preview scrolls normally.
const slotHit = $('slot-hit');
attachPanZoom(slotHit, {
  frameSize: () => {
    if (!data.photo) return null;
    const r = slotHit.getBoundingClientRect();
    return { w: r.width, h: r.height };
  },
  pan: (dx, dy) => {
    $('preview-hint').classList.add('hide');
    pan(dx, dy);
  },
  zoomBy: (f) => setZoom((data.photo?.zoom ?? 1) * f),
});

// ---------- details form ----------
const nameInput = $<HTMLInputElement>('name');
const positionInput = $<HTMLInputElement>('position');

const datalist = $('positions');
const chips = $('chips');
for (const p of POSITIONS) {
  const o = document.createElement('option');
  o.value = p;
  datalist.appendChild(o);
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip';
  b.textContent = p;
  b.addEventListener('click', () => {
    positionInput.value = p;
    positionInput.dispatchEvent(new Event('input'));
  });
  chips.appendChild(b);
}

function updateChips() {
  chips.querySelectorAll<HTMLButtonElement>('.chip').forEach((c) => c.classList.toggle('on', c.textContent === data.position.trim()));
}

try {
  const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
  if (typeof saved.name === 'string') nameInput.value = data.name = saved.name;
  if (typeof saved.position === 'string') positionInput.value = data.position = saved.position;
} catch {
  /* ignore */
}
updateChips();

function onDetails() {
  data.name = nameInput.value;
  data.position = positionInput.value;
  updateChips();
  hideError();
  schedulePreview();
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ name: data.name, position: data.position }));
  } catch {
    /* private mode */
  }
}
nameInput.addEventListener('input', onDetails);
positionInput.addEventListener('input', onDetails);

// ---------- download options ----------
const formatsEl = $('formats');
const formatNote = $('format-note');
for (const f of Object.keys(FORMAT_INFO) as Format[]) {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('role', 'radio');
  b.dataset.format = f;
  b.textContent = FORMAT_INFO[f].label;
  b.addEventListener('click', () => {
    format = f;
    syncSeg();
    prepareSoon();
  });
  formatsEl.appendChild(b);
}
$('sizes').querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
  b.addEventListener('click', () => {
    exportWidth = Number(b.dataset.size);
    syncSeg();
    prepareSoon();
  }),
);
function syncSeg() {
  formatsEl.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.format === format)));
  $('sizes').querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.size) === exportWidth)));
  formatNote.textContent = FORMAT_INFO[format].note;
}
syncSeg();

function validate(): boolean {
  if (!data.photo) return showError('Please add your photo first.'), false;
  if (!data.name.trim()) return showError('Please enter your name.'), nameInput.focus(), false;
  if (!data.position.trim()) return showError('Please enter your position, e.g. Chorister.'), positionInput.focus(), false;
  return true;
}

let photoId = 0;
const signature = () => {
  const p = data.photo;
  return JSON.stringify([photoId, data.name, data.position, p?.zoom, p?.ox, p?.oy, p?.turns, format, exportWidth]);
};

// Browsers only allow navigator.share shortly after a tap, so the file is
// prepared in the background whenever the design settles.
let cached: { sig: string; file: Promise<File> } | null = null;
let prepTimer = 0;
function prepareSoon() {
  clearTimeout(prepTimer);
  prepTimer = window.setTimeout(() => {
    if (current === 'finish' && data.photo && data.name.trim() && data.position.trim()) void getFile().catch(() => undefined);
  }, 700);
}
function getFile(): Promise<File> {
  const sig = signature();
  if (cached?.sig !== sig) {
    const file = buildFile();
    cached = { sig, file };
    file.catch(() => {
      if (cached?.sig === sig) cached = null;
    });
  }
  return cached!.file;
}

async function buildFile(): Promise<File> {
  await ensureFonts();
  const tpl = await loadImage(HD_SRC);
  const c = document.createElement('canvas');
  renderFlyer(c, tpl, data, exportWidth);
  const blob = await exportCanvas(c, format);
  const info = FORMAT_INFO[format];
  return new File([blob], `voices-of-hope-${slugify(data.name)}.${info.ext}`, { type: info.mime });
}

async function busy(btn: HTMLButtonElement, fn: () => Promise<void>) {
  if (btn.disabled) return;
  btn.disabled = true;
  btn.classList.add('loading');
  try {
    await fn();
  } catch (err) {
    if ((err as DOMException)?.name !== 'AbortError') showError((err as Error)?.message || 'Something went wrong. Please try again.');
  } finally {
    btn.disabled = false;
    btn.classList.remove('loading');
  }
}

const downloadBtn = $<HTMLButtonElement>('download');
const shareBtn = $<HTMLButtonElement>('share');

downloadBtn.addEventListener('click', () =>
  busy(downloadBtn, async () => {
    if (!validate()) return;
    const file = await getFile();
    downloadBlob(file, file.name);
    toast('Your flyer is downloading. God bless you!');
  }),
);

shareBtn.addEventListener('click', () =>
  busy(shareBtn, async () => {
    if (!validate()) return;
    const file = await getFile();
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Voices of Hope · Weekly Choir Fundraiser', text: SHARE_TEXT });
      return;
    }
    // Desktop fallback: copy the image so it can be pasted into WhatsApp Web, email, etc.
    if (format !== 'pdf' && 'ClipboardItem' in window && navigator.clipboard?.write) {
      try {
        const tpl = await loadImage(HD_SRC);
        const c = document.createElement('canvas');
        renderFlyer(c, tpl, data, exportWidth);
        const png = await exportCanvas(c, 'png');
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
        toast('Flyer copied. Paste it into WhatsApp, Facebook or any chat.');
        return;
      } catch {
        /* fall through */
      }
    }
    downloadBlob(file, file.name);
    toast("Sharing isn't available in this browser, so we downloaded your flyer instead.");
  }),
);

// ---------- feedback ----------
const errorEl = $('error');
function showError(msg: string) {
  errorEl.textContent = msg;
  errorEl.hidden = false;
}
function hideError() {
  errorEl.hidden = true;
}

let toastTimer = 0;
function toast(msg: string) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('show'), 3800);
}

// Position the touch box from the template's slot coordinates.
Object.assign(slotHit.style, {
  left: `${(SLOT.x / TEMPLATE_W) * 100}%`,
  top: `${(SLOT.y / TEMPLATE_H) * 100}%`,
  width: `${(SLOT.w / TEMPLATE_W) * 100}%`,
  height: `${(SLOT.h / TEMPLATE_H) * 100}%`,
});

// ---------- boot ----------
window.addEventListener('resize', redraw);
void ensureFonts().then(() => {
  if (current === 'finish') schedulePreview();
});
loadImage(PREVIEW_SRC).catch(() => undefined);
