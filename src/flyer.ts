// Draws the flyer onto a canvas at any size. All layout numbers are in the
// template's native 1024x1280 coordinate space and scaled at draw time.

export const TEMPLATE_W = 1024;
export const TEMPLATE_H = 1280;

/** Photo area inside the white frame. */
export const SLOT = { x: 307, y: 623, w: 409, h: 412 };
/** White frame drawn over the photo edges (centre line of the stroke). */
const FRAME = { x: 305.5, y: 621.5, w: 412, h: 415, line: 5 };

const NAME = { cx: 512, baseline: 1125, size: 34, maxWidth: 620 };
const POSITION = { cx: 512, baseline: 1083, size: 46, maxWidth: 460 };
const TRIANGLE = { w: 15, h: 17, gap: 10, color: '#eef900' };

export const FONT_NAME = '"Plus Jakarta Sans"';
export const FONT_SCRIPT = '"Sacramento"';

export interface PhotoState {
  image: CanvasImageSource & { width: number; height: number };
  /** 1 = just covers the slot. */
  zoom: number;
  /** Centre offset as a fraction of slot width / height. */
  ox: number;
  oy: number;
  /** Quarter turns clockwise. */
  turns: number;
}

export interface FlyerData {
  name: string;
  position: string;
  photo: PhotoState | null;
}

export async function ensureFonts(): Promise<void> {
  await Promise.all([
    document.fonts.load(`600 40px ${FONT_NAME}`),
    document.fonts.load(`700 40px ${FONT_NAME}`),
    document.fonts.load(`40px ${FONT_SCRIPT}`),
  ]);
}

function rotatedSize(p: PhotoState) {
  const odd = p.turns % 2 !== 0;
  return { w: odd ? p.image.height : p.image.width, h: odd ? p.image.width : p.image.height };
}

/** Largest offset (in slot fractions) that still keeps the slot fully covered. */
export function offsetLimits(p: PhotoState, slotW = SLOT.w, slotH = SLOT.h) {
  const { w, h } = rotatedSize(p);
  const s = Math.max(slotW / w, slotH / h) * p.zoom;
  return {
    x: Math.max(0, (w * s - slotW) / (2 * slotW)),
    y: Math.max(0, (h * s - slotH) / (2 * slotH)),
  };
}

export function clampPhoto(p: PhotoState) {
  const lim = offsetLimits(p);
  p.ox = Math.min(lim.x, Math.max(-lim.x, p.ox));
  p.oy = Math.min(lim.y, Math.max(-lim.y, p.oy));
}

/** Draws the photo so that it fills rect (x,y,w,h) using the photo state. No clipping. */
export function drawPhotoInRect(ctx: CanvasRenderingContext2D, p: PhotoState, x: number, y: number, w: number, h: number) {
  const r = rotatedSize(p);
  const s = Math.max(w / r.w, h / r.h) * p.zoom;
  const cx = x + w / 2 + p.ox * w;
  const cy = y + h / 2 + p.oy * h;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((p.turns % 4) * (Math.PI / 2));
  ctx.drawImage(p.image, (-p.image.width * s) / 2, (-p.image.height * s) / 2, p.image.width * s, p.image.height * s);
  ctx.restore();
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, size: number, maxWidth: number) {
  let px = size;
  ctx.font = font(px);
  while (px > 12 && ctx.measureText(text).width > maxWidth) {
    px -= 1;
    ctx.font = font(px);
  }
  return px;
}

/**
 * Renders the full flyer. `template` must be the clean background image.
 * `outW` is the output width in pixels; height follows the 4:5 ratio.
 */
export function renderFlyer(canvas: HTMLCanvasElement, template: HTMLImageElement, data: FlyerData, outW: number) {
  const k = outW / TEMPLATE_W;
  canvas.width = Math.round(outW);
  canvas.height = Math.round(TEMPLATE_H * k);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.drawImage(template, 0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(k, k);

  // Photo slot
  ctx.save();
  ctx.beginPath();
  ctx.rect(SLOT.x, SLOT.y, SLOT.w, SLOT.h);
  ctx.clip();
  if (data.photo) {
    drawPhotoInRect(ctx, data.photo, SLOT.x, SLOT.y, SLOT.w, SLOT.h);
  } else {
    const g = ctx.createLinearGradient(0, SLOT.y, 0, SLOT.y + SLOT.h);
    g.addColorStop(0, '#2b1145');
    g.addColorStop(1, '#3d1662');
    ctx.fillStyle = g;
    ctx.fillRect(SLOT.x, SLOT.y, SLOT.w, SLOT.h);
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.font = `600 22px ${FONT_NAME}`;
    ctx.textAlign = 'center';
    ctx.fillText('Your photo here', SLOT.x + SLOT.w / 2, SLOT.y + SLOT.h / 2 + 8);
  }
  ctx.restore();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = FRAME.line;
  ctx.strokeRect(FRAME.x, FRAME.y, FRAME.w, FRAME.h);

  // Position: ▶ + script text + flourish, centred as a group
  const position = data.position.trim() || 'Your Position';
  const scriptFont = (px: number) => `${px}px ${FONT_SCRIPT}`;
  const pSize = fitFont(ctx, position, scriptFont, POSITION.size, POSITION.maxWidth);
  const tw = ctx.measureText(position).width;
  const groupW = TRIANGLE.w + TRIANGLE.gap + tw;
  const gx = POSITION.cx - groupW / 2;
  const triMid = POSITION.baseline - 0.2 * pSize;

  ctx.fillStyle = TRIANGLE.color;
  ctx.beginPath();
  ctx.moveTo(gx, triMid - TRIANGLE.h / 2);
  ctx.lineTo(gx + TRIANGLE.w, triMid);
  ctx.lineTo(gx, triMid + TRIANGLE.h / 2);
  ctx.closePath();
  ctx.fill();

  const tx = gx + TRIANGLE.w + TRIANGLE.gap;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(position, tx, POSITION.baseline);

  // Thin tapering flourish off the top-right, like the original lettering.
  const fy = POSITION.baseline - 0.6 * pSize;
  const fx0 = tx + tw * 0.68;
  const fx1 = tx + tw + 0.5 * pSize;
  ctx.beginPath();
  ctx.moveTo(fx0, fy + 1.4);
  ctx.quadraticCurveTo((fx0 + fx1) / 2, fy - 1.2, fx1, fy - 2.4);
  ctx.quadraticCurveTo((fx0 + fx1) / 2, fy + 0.2, fx0, fy + 2.6);
  ctx.closePath();
  ctx.fill();

  // Name
  const name = data.name.trim() || 'Your Name';
  fitFont(ctx, name, (px) => `600 ${px}px ${FONT_NAME}`, NAME.size, NAME.maxWidth);
  ctx.textAlign = 'center';
  ctx.fillText(name, NAME.cx, NAME.baseline);

  ctx.restore();
}
