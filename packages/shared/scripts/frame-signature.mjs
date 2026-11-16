// The structural signature of a frame: what it looks like with the colour taken out.
//
// A 24x16 greyscale downscale thresholded at its own mean, as a bit per cell. Thresholded
// at the frame's *own* mean rather than at a fixed level, so a shared palette cannot pass
// for a shared design and a dark product is read the same way as a light one — the whole
// point is to compare structure while ignoring colour.
//
// `design.mjs` has computed this since the four-variant gate was written, to refuse a set
// of comps that are one skeleton in four palettes. It lived inline in the render's
// `page.evaluate` and had exactly one reader.
//
// The second reader is the reason it is a module now. Nothing ever compared the comp the
// user chose against the product that came out: `chosen.json` was an input to no check in
// the flow, so "how close is the app to the picture" had no answer, not a bad one. The
// same bits over the delivered screenshot answer it, and only if it is literally one
// algorithm — two implementations that agree today drift by a threshold tomorrow, and a
// distance between two slightly different measurements looks like evidence while being
// noise. Same reasoning, same shape, as `frame-fill.mjs` next door.
//
// It cannot be shared as an ordinary function: both readers run it inside a browser page
// and a function passed to `evaluate` arrives without its imports. A plain string does not
// work either — Playwright evaluates a string as an expression and drops the argument. So
// the body is the shared artifact, compiled into one async function here.

export const SIGNATURE_COLUMNS = 24;
export const SIGNATURE_ROWS = 16;

const BODY = `
  const image = new Image();
  image.src = 'data:image/png;base64,' + data;
  await image.decode();
  const COLUMNS = ${SIGNATURE_COLUMNS};
  const ROWS = ${SIGNATURE_ROWS};
  const canvas = document.createElement('canvas');
  canvas.width = COLUMNS;
  canvas.height = ROWS;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, COLUMNS, ROWS);
  const pixels = context.getImageData(0, 0, COLUMNS, ROWS).data;
  const grey = new Float32Array(COLUMNS * ROWS);
  for (let index = 0; index < COLUMNS * ROWS; index += 1) {
    grey[index] = 0.299 * pixels[index * 4]
      + 0.587 * pixels[index * 4 + 1]
      + 0.114 * pixels[index * 4 + 2];
  }
  const mean = grey.reduce((total, value) => total + value, 0) / grey.length;
  return Array.from(grey, value => (value > mean ? 1 : 0));
`;

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const measure = new AsyncFunction('data', BODY);

// `page` is a Playwright page or frame; `pngBase64` is the frame being measured.
export async function frameSignature(page, pngBase64) {
  return page.evaluate(measure, pngBase64);
}

// How much of the structure differs, 0 to 1. Pure, and exported, because the judgement is
// the half worth testing offline — the measurement above needs a browser and this does not.
export function signatureDistance(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length === 0
    || left.length !== right.length) return null;
  let differing = 0;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) differing += 1;
  }
  return differing / left.length;
}

// Rail vs top bar, read off the same bits `signatureDistance` compares comps on.
//
// A rail is a tall narrow strip along the left edge that disagrees with the rest of the
// frame and holds that disagreement down every row. A top bar is the same shape turned
// ninety degrees: a short wide band along the top that disagrees with the rest of the
// frame and holds it across every column. Both are read as contrast against the
// complementary region, not as a fixed colour, because the signature already threw the
// colour away at its own mean — a dark rail on a light page and a light rail on a dark
// page produce the same shape from here.
//
// This exists because the shape a direction is *labelled* with and the shape its drawn
// picture actually shows can come apart. A boutique restaurant's four comps were
// conditioned on a generic operations-console reference image, and `edit_image` anchored
// on that reference's own top bar regardless of what three of the four directions' text
// asked for — the picture the user chose from read as a top bar under this measurement
// on a direction declared `rail`, and the page that got built from the declaration
// instead of the picture shipped a rail nobody had seen.
export const SHELL_LEFT_COLUMNS = 5; // ~190px of a 1024-wide frame, near every measured rail
export const SHELL_TOP_ROWS = 2; // ~85px of a 683-tall frame, near every measured top bar

// How far the region and its complement have to disagree before it counts as a shape at
// all, and how far ahead of the other candidate one has to be to call it rather than
// call both ambiguous. Calibrated against rendered fixtures, not asserted: a plain rail
// and a plain top bar both clear 0.5 by a wide margin, and a page with neither shape
// (a centred card, a bare hero) lands under the floor on both axes.
const SHELL_CONTRAST_FLOOR = 0.35;
const SHELL_MARGIN = 1.15;

function regionMean(signature, cells) {
  let total = 0;
  for (const index of cells) total += signature[index];
  return total / cells.length;
}

// `signature` is the flat 0/1 array `frameSignature` returns, row-major over
// `columns` x `rows`. Returns `null` for a signature that is not that shape (a stale one
// measured at a different grid, say); returns `{ shell, railContrast, topContrast }`
// otherwise, `shell` one of `'rail' | 'topBar' | 'ambiguous'`.
export function shellFromSignature(signature, { columns = SIGNATURE_COLUMNS, rows = SIGNATURE_ROWS } = {}) {
  if (!Array.isArray(signature) || signature.length !== columns * rows) return null;
  const leftCells = [];
  const restOfLeft = [];
  const topCells = [];
  const restOfTop = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const index = row * columns + column;
      (column < SHELL_LEFT_COLUMNS ? leftCells : restOfLeft).push(index);
      (row < SHELL_TOP_ROWS ? topCells : restOfTop).push(index);
    }
  }
  const railContrast = Math.abs(regionMean(signature, leftCells) - regionMean(signature, restOfLeft));
  const topContrast = Math.abs(regionMean(signature, topCells) - regionMean(signature, restOfTop));
  const railWins = railContrast >= SHELL_CONTRAST_FLOOR && railContrast >= topContrast * SHELL_MARGIN;
  const topWins = topContrast >= SHELL_CONTRAST_FLOOR && topContrast >= railContrast * SHELL_MARGIN;
  const shell = railWins && !topWins ? 'rail' : topWins && !railWins ? 'topBar' : 'ambiguous';
  return { shell, railContrast, topContrast };
}
