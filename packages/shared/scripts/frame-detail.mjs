// How much variation lives inside a frame, not just how much of it carries something.
//
// `frame-fill.mjs` answers "does this cell differ from the background" and stops there —
// a cell holding one flat icon and a cell holding a dozen small chart labels both read as
// "carrying" once 2% of samples clear its threshold. A comp with a Sankey diagram and
// eight signal cards measured composition 10% (deep in `followed`) and occupancy
// comp 76% → page 72% against a delivered page holding four bare cards and one plain line
// chart — both existing signals said the page matched the comp, because neither one asks
// how much detail fills the area that already reads as carrying something. This is the
// third question: per cell, the standard deviation of luminance among its own sampled
// pixels, averaged across the grid. A flat card or a solid icon contributes little
// regardless of how sharply it differs from the page around it; a legend, a stacked
// ribbon chart, a table of small text contributes a lot — and it does so independently of
// `frame-fill.mjs`'s carrying threshold, so a cell that already counts as "full" can still
// be reported as plain.
//
// Same grid as `frame-fill.mjs` (32x24), same sampling stride, same image-loading
// boilerplate, and the same reason for both: `page.evaluate` drops a function's closed-over
// imports, so the body is compiled into an `AsyncFunction` once and shared by one export,
// exactly as `frame-fill.mjs`'s own header explains.
//
// Report-only, the same way `frame-fill.mjs`'s occupancy was before it had a floor
// (`primaryViewFillShortfall`'s fillTarget × 0.6 ratio in `browser-qa-collector.mjs`)
// measured against real renders. No floor is set here yet.

export const DETAIL_COLUMNS = 32;
export const DETAIL_ROWS = 24;

const BODY = `
  const image = new Image();
  image.src = 'data:image/png;base64,' + data;
  await image.decode();
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  const full = new Float32Array(width * height);
  for (let index = 0; index < width * height; index += 1) {
    full[index] = 0.299 * pixels[index * 4]
      + 0.587 * pixels[index * 4 + 1]
      + 0.114 * pixels[index * 4 + 2];
  }
  const COLUMNS = ${DETAIL_COLUMNS};
  const ROWS = ${DETAIL_ROWS};
  const cellWidth = width / COLUMNS;
  const cellHeight = height / ROWS;
  let total = 0;
  for (let row = 0; row < ROWS; row += 1) {
    for (let column = 0; column < COLUMNS; column += 1) {
      let sum = 0;
      let sumSquares = 0;
      let sampled = 0;
      for (let y = Math.floor(row * cellHeight); y < Math.floor((row + 1) * cellHeight); y += 2) {
        for (let x = Math.floor(column * cellWidth); x < Math.floor((column + 1) * cellWidth); x += 2) {
          const value = full[y * width + x];
          sum += value;
          sumSquares += value * value;
          sampled += 1;
        }
      }
      if (sampled === 0) continue;
      const mean = sum / sampled;
      const variance = Math.max(0, sumSquares / sampled - mean * mean);
      total += Math.sqrt(variance);
    }
  }
  return total / (COLUMNS * ROWS);
`;

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const measure = new AsyncFunction('data', BODY);

// `page` is a Playwright page or frame; `pngBase64` is a screenshot of exactly the frame
// being measured. Returns the grid's mean per-cell luminance standard deviation — a
// single float, unbounded but typically single digits for a plain surface and climbing
// into the 20s–40s for one dense with small text, edges and colour transitions.
export async function frameDetail(page, pngBase64) {
  return page.evaluate(measure, pngBase64);
}
