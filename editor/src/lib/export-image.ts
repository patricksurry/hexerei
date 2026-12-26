/** Rasterizes a rendered map for PNG export. */
import type { Size } from './map-geometry';

const PREFERRED_SCALE = 2;
/** Larger canvases come out blank in some browsers. */
const MAX_CANVAS_SIDE = 8192;

/** Pixels per world unit for a PNG of a map of the given size. */
export function pngExportScale({ width, height }: Size): number {
  return Math.min(PREFERRED_SCALE, MAX_CANVAS_SIDE / Math.max(width, height));
}

/** Draws the SVG onto a canvas at high resolution and encodes it as PNG. */
export async function svgToPng(svg: string, size: Size): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = pngExportScale(size);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(size.width * scale);
    canvas.height = Math.round(size.height * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D canvas available');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('The map is too large to export as PNG');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
