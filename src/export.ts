export type Format = 'png' | 'jpg' | 'webp' | 'pdf';

export const FORMAT_INFO: Record<Format, { label: string; mime: string; ext: string; note: string }> = {
  png: { label: 'PNG', mime: 'image/png', ext: 'png', note: 'Best quality, larger file' },
  jpg: { label: 'JPG', mime: 'image/jpeg', ext: 'jpg', note: 'Smaller file, great for WhatsApp' },
  webp: { label: 'WebP', mime: 'image/webp', ext: 'webp', note: 'Small and sharp, modern devices' },
  pdf: { label: 'PDF', mime: 'application/pdf', ext: 'pdf', note: 'For printing' },
};

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create image'))), mime, quality),
  );
}

export async function exportCanvas(canvas: HTMLCanvasElement, format: Format): Promise<Blob> {
  switch (format) {
    case 'png':
      return canvasToBlob(canvas, 'image/png');
    case 'jpg':
      return canvasToBlob(canvas, 'image/jpeg', 0.95);
    case 'webp': {
      const b = await canvasToBlob(canvas, 'image/webp', 0.95);
      // Older Safari silently falls back to PNG when WebP encoding is unsupported.
      if (b.type !== 'image/webp') throw new Error('This browser cannot save WebP. Please choose PNG or JPG.');
      return b;
    }
    case 'pdf': {
      const { jsPDF } = await import('jspdf');
      // Page sized to the flyer at 300 dpi so it prints at true size without borders.
      const wIn = canvas.width / 300, hIn = canvas.height / 300;
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'in', format: [wIn, hIn], compress: true });
      const jpeg = canvas.toDataURL('image/jpeg', 0.95);
      pdf.addImage(jpeg, 'JPEG', 0, 0, wIn, hIn, undefined, 'NONE');
      return pdf.output('blob');
    }
  }
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function slugify(s: string) {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'flyer'
  );
}
