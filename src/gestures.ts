// Drag to pan, pinch / wheel to zoom. Works with mouse, touch and pen.

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 6;

export interface PanZoomHandlers {
  /** CSS-pixel size of the photo frame on screen, used to convert drags to slot fractions. */
  frameSize(): { w: number; h: number } | null;
  /** Return false to ignore a gesture that starts at this point (CSS px relative to element). */
  accepts?(x: number, y: number): boolean;
  pan(dxFrac: number, dyFrac: number): void;
  zoomBy(factor: number): void;
  end?(): void;
}

export function attachPanZoom(el: HTMLElement, h: PanZoomHandlers) {
  const pointers = new Map<number, { x: number; y: number }>();
  let lastDist = 0;

  const dist = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  el.addEventListener('pointerdown', (e) => {
    const r = el.getBoundingClientRect();
    if (pointers.size === 0 && h.accepts && !h.accepts(e.clientX - r.left, e.clientY - r.top)) return;
    if (!h.frameSize()) return;
    el.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) lastDist = dist();
    el.classList.add('is-dragging');
    e.preventDefault();
  });

  el.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const fs = h.frameSize();
    if (!fs) return;
    const cur = { x: e.clientX, y: e.clientY };
    if (pointers.size === 1) {
      h.pan((cur.x - prev.x) / fs.w, (cur.y - prev.y) / fs.h);
      pointers.set(e.pointerId, cur);
    } else if (pointers.size === 2) {
      // Pan by the midpoint movement and zoom by the spread change.
      const before = [...pointers.values()];
      pointers.set(e.pointerId, cur);
      const after = [...pointers.values()];
      const mid = (p: { x: number; y: number }[]) => ({ x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 });
      const m0 = mid(before), m1 = mid(after);
      h.pan((m1.x - m0.x) / fs.w, (m1.y - m0.y) / fs.h);
      const d = dist();
      if (lastDist > 0) h.zoomBy(d / lastDist);
      lastDist = d;
    }
  });

  const up = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size < 2) lastDist = 0;
    if (pointers.size === 0) {
      el.classList.remove('is-dragging');
      h.end?.();
    }
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);

  el.addEventListener(
    'wheel',
    (e) => {
      const r = el.getBoundingClientRect();
      if (h.accepts && !h.accepts(e.clientX - r.left, e.clientY - r.top)) return;
      if (!h.frameSize()) return;
      e.preventDefault();
      h.zoomBy(Math.exp(-e.deltaY * 0.0015));
      h.end?.();
    },
    { passive: false },
  );
}
