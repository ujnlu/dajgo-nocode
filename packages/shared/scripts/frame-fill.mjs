// How much of a frame carries something, measured once for two readers.
//
// `design.mjs` measures it on each comp — it is what refuses a set of four wireframes —
// and browser QA measures it again on a screenshot of the delivered page, so the picture
// the user chose and the page that shipped can be put on one scale. That only works if it
// is literally one algorithm: two implementations that agree today drift by a threshold
// tomorrow, and a comparison between two slightly different numbers is worse than no
// comparison, because it looks like evidence.
//
// It cannot be shared as an ordinary function, because both readers run it inside a
// browser page and a function passed to `evaluate` arrives without its imports. A string
// does not work either: Playwright evaluates a string as an *expression* and drops the
// argument, which returns `undefined` rather than failing. So the body is the shared
// artifact and it is compiled into one async function here, called by one exported helper.
//
// This is deliberately not the density measurement next door in `browser-qa-collector.mjs`.
// That one reads layout — glyph rects and replaced content, never the box around them —
// because it answers "does this page carry as much as that page", and a card's ground
// would let an empty card score. This one reads pixels and counts a card's ground as ink,
// because it answers "does this screen look as full as the picture did", and to a reader
// looking at two screenshots side by side the ground is exactly what is there.

export const FILL_COLUMNS = 32;
export const FILL_ROWS = 24;

// Against the modal luminance rather than against white, so the answer does not depend on
// whether the design is light or dark. A cell carries when 2% of its samples differ from
// that background by more than 10 of 255 — the threshold a hairline rule clears and JPEG
// noise does not.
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
  const histogram = new Map();
  for (let index = 0; index < full.length; index += 1) {
    const bucket = Math.round(full[index] / 4);
    histogram.set(bucket, (histogram.get(bucket) ?? 0) + 1);
  }
  let background = 0;
  let commonest = -1;
  for (const [bucket, count] of histogram) {
    if (count > commonest) {
      commonest = count;
      background = bucket * 4;
    }
  }
  const COLUMNS = ${FILL_COLUMNS};
  const ROWS = ${FILL_ROWS};
  const cellWidth = width / COLUMNS;
  const cellHeight = height / ROWS;
  let carrying = 0;
  for (let row = 0; row < ROWS; row += 1) {
    for (let column = 0; column < COLUMNS; column += 1) {
      let hits = 0;
      let sampled = 0;
      for (let y = Math.floor(row * cellHeight); y < Math.floor((row + 1) * cellHeight); y += 2) {
        for (let x = Math.floor(column * cellWidth); x < Math.floor((column + 1) * cellWidth); x += 2) {
          sampled += 1;
          if (Math.abs(full[y * width + x] - background) > 10) hits += 1;
        }
      }
      if (sampled > 0 && hits / sampled >= 0.02) carrying += 1;
    }
  }
  return carrying / (COLUMNS * ROWS);
`;

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const measure = new AsyncFunction('data', BODY);

// `page` is a Playwright page or frame; `pngBase64` is a screenshot of exactly the frame
// being measured. The comp side passes its 1024x683 render, browser QA passes the
// viewport of the View the comp drew.
export async function frameFill(page, pngBase64) {
  return page.evaluate(measure, pngBase64);
}
