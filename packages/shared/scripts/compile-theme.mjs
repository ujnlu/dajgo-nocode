const COLOR_NAMES = Object.freeze({
  canvas: "--business-color-canvas",
  surface: "--business-color-surface",
  text: "--business-color-text",
  accent: "--business-color-accent",
  border: "--business-color-border",
});
const FONT_STACKS = Object.freeze({
  sans: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  serif: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
});
const SAFE_FONT_STACK_PATTERN = /^[\p{L}\p{N}\s"',.-]+$/u;
const FONT_STACK_FALLBACK_PATTERN = /(?:sans-serif|serif|monospace|system-ui)\s*$/iu;
const SPACING = Object.freeze({
  compact: ["0.5rem", "0.75rem", "1rem"],
  spacious: ["0.75rem", "1rem", "2rem"],
  airy: ["1rem", "1.5rem", "2.5rem"],
});
const RADII = Object.freeze({
  sharp: ["0.25rem", "0.375rem"],
  small: ["0.375rem", "0.5rem"],
  medium: ["0.5rem", "0.75rem"],
  soft: ["0.75rem", "1rem"],
});

// Visual recommendations describe density/radius in prose. Classify by keyword
// instead of exact-sentence matching so pack wording variants stop silently
// falling back to a default the recommendation never asked for.
export function classifyDensity(value) {
  if (!value) return null;
  const text = String(value).toLocaleLowerCase("en");
  if (SPACING[text]) return text;
  // Mixed sentences ("generous narrative spacing…, then tighten…") describe
  // the dominant treatment first, so the earliest keyword wins. Pack prose is
  // English or Chinese.
  const candidates = [
    ["airy", /airy|editorial|luxur|奢/u],
    ["compact", /compact|tight|operational|dense|紧凑|密度/u],
    ["spacious", /spacious|generous|narrative|relaxed|疏朗|舒展|宽松|留白/u],
  ]
    .map(([key, pattern]) => ({ key, index: pattern.exec(text)?.index ?? -1 }))
    .filter(({ index }) => index >= 0)
    .sort((left, right) => left.index - right.index);
  return candidates[0]?.key ?? null;
}

export function classifyRadius(value) {
  if (!value) return null;
  const text = String(value).toLocaleLowerCase("en");
  if (RADII[text]) return text;
  // Explicit pixel values ("6px 通行证，2px 议程条", "8-pixel lesson panes")
  // beat adjectives: classify by the mean of every stated radius.
  const pixels = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(?:px|-pixel|像素)/gu)]
    .map(match => Number(match[1]));
  if (/零圆角|zero[- ]radius/u.test(text)) pixels.push(0);
  if (pixels.length > 0) {
    const mean = pixels.reduce((sum, value) => sum + value, 0) / pixels.length;
    if (mean <= 3) return "sharp";
    if (mean <= 7) return "small";
    if (mean <= 11) return "medium";
    return "soft";
  }
  if (/sharp|square|angular|锐利|直角/u.test(text)) return "sharp";
  if (/small|crisp|克制/u.test(text)) return "small";
  if (/restrained|medium|moderate|适中/u.test(text)) return "medium";
  if (/soft|pill|friendly|round|柔和|圆润/u.test(text)) return "soft";
  return null;
}

function hexToHsl(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = ((value >> 16) & 0xff) / 255;
  const g = ((value >> 8) & 0xff) / 255;
  const b = (value & 0xff) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return { h: h * 360, s, l };
}

function hslToHex({ h, s, l }) {
  const hue = ((h % 360) + 360) % 360 / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = t => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  const toByte = value => Math.round(Math.min(1, Math.max(0, value)) * 255)
    .toString(16)
    .padStart(2, "0");
  return `#${toByte(channel(hue + 1 / 3))}${toByte(channel(hue))}${toByte(channel(hue - 1 / 3))}`;
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// WCAG 2.1 relative luminance and contrast ratio, on the sRGB values these
// helpers already work in. Needed because HSL lightness is not luminance: at the
// same `l`, a blue carries roughly a quarter the luminance of a yellow, so any
// fixed lightness floor clears a contrast threshold for warm hues and misses it
// for cool ones.
const relativeLuminance = hex => {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = c => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((value >> 16) & 0xff)
    + 0.7152 * channel((value >> 8) & 0xff)
    + 0.0722 * channel(value & 0xff);
};
const contrastRatio = (a, b) => {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// `color-mix(in srgb, a P%, b)` as the browser computes it, so the pairs below are
// solved against the colours a page actually paints rather than against the raw
// tokens. Four of the ten light pairs are read through `--muted-foreground`, which
// is a mix, and one through `--muted`, which is a mix of a mix.
function mixHex(a, percent, b) {
  const parse = hex => {
    const v = Number.parseInt(hex.slice(1), 16);
    return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
  };
  const [ar, ag, ab] = parse(a);
  const [br, bg, bb] = parse(b);
  const w = percent / 100;
  const byte = (x, y) => Math.round(x * w + y * (1 - w)).toString(16).padStart(2, "0");
  return `#${byte(ar, br)}${byte(ag, bg)}${byte(ab, bb)}`;
}

// Move a token's lightness -- never its hue, never its saturation -- to the FIRST
// value that satisfies `ok`, starting from where the author put it. Darker first,
// then lighter: on a light ground darkening is what raises contrast, and the second
// direction is what silently rescues the 15 packs whose own surface is near-black
// (`#0d1b18`, `#141a27`), where the same solve has to lighten instead. No mode flag
// decides that -- the satisfiable direction does.
//
// Returns the author's colour untouched when neither direction works, so a palette
// this cannot rescue is reported rather than repainted.
function nudgeLightness(hsl, ok) {
  const at = l => hslToHex({ ...hsl, l });
  if (ok(at(hsl.l))) return { hex: at(hsl.l), moved: 0 };
  for (const target of [0, 1]) {
    if (!ok(at(target))) continue;
    let lo = hsl.l;
    let hi = target;
    for (let i = 0; i < 40; i += 1) {
      const mid = (lo + hi) / 2;
      if (ok(at(mid))) hi = mid; else lo = mid;
    }
    return { hex: at(hi), moved: Math.abs(hi - hsl.l) };
  }
  return { hex: at(hsl.l), moved: 0, unsatisfiable: true };
}

// `darkAccent` already solves the DARK accent against the dark surface, because a
// fixed lightness floor cleared 4.5:1 for some hues and missed it for others. The
// identical problem exists in light mode and nothing solved it: a pack's light
// palette shipped exactly as authored. Measured over the 416 shipped packs, 324 of
// them paint at least one text pair below 4.5:1 -- 825 failures in all, worst a
// primary button label at 1.78:1. Confirmed at render time, not just on paper:
// repainting a running generated app with `tob/aquaculture-pond-operations`'s
// palette and reading `getComputedStyle` off the real buttons measures 2.73:1 on
// four of them, the same number this arithmetic predicts for that pack.
//
// So solve the light palette the same way, against the pairs the generic renderer
// actually reads each token at. Hue and saturation are held fixed (measured: 0 of
// 416 packs move saturation by >0.02, and the single hue that moves >1 degree is a
// near-grey olive at s=0.10 where one byte of rounding is a degree) -- a terracotta
// pack stays terracotta, it only goes dark enough to read. 84 packs come through
// byte-identical, and only tokens whose own pairs fail move at all: text in 261
// packs (median 3.8 lightness points of 100), accent in 124 (median 5.4), border in
// 51. Variety survives intact: 385 distinct accents before and after, 24 hue buckets
// before and after.
export function repairPaletteContrast(colors, { sourceName } = {}) {
  const canvas = colors["--business-color-canvas"];
  const surface = colors["--business-color-surface"];
  const authoredText = colors["--business-color-text"];
  const accent = colors["--business-color-accent"];
  // 4.55 rather than 4.5, and 1.45 rather than 1.4, so a byte of rounding on the way
  // to hex cannot land a solved colour a hundredth below the threshold it solved for.
  const AA = 4.55;
  const SEPARATION = 1.45;

  // One text colour has to read on BOTH grounds. When the author's two grounds sit on
  // opposite sides of it no lightness satisfies both -- the palette wants two text
  // colours and the contract has one. That is an authoring contradiction, not a
  // contrast miss, and it is reported rather than papered over: the one pack in 416
  // that hits it (canvas #18251e near-black against surface #e7e2d3 cream) was tried
  // both ways, and dragging a ground across to agree pulled its terracotta accent to
  // #f9ebe1 cream to keep the button label readable, which is a repaint, not a repair.
  const irreconcilable = nudgeLightness(
    hexToHsl(authoredText),
    hex => contrastRatio(hex, canvas) >= AA && contrastRatio(hex, surface) >= AA,
  ).unsatisfiable;
  if (irreconcilable) {
    process.stderr.write(
      `compile-theme: ${sourceName ?? "pack"} canvas ${canvas} and surface ${surface} sit on `
      + `opposite sides of text ${authoredText}; no single text colour reads on both, `
      + "so the palette is compiled as authored and some text will be unreadable\n",
    );
  }

  // border, against its own visibility only. Folding the table head in here
  // over-determines it: darkening a border raises its contrast against the surface but
  // LOWERS the head row's, because `--muted` is a 30% wash of the border and the head a
  // 50% wash of that, so a darker rule means a darker head means less room for the
  // muted foreground on top of it. Measured on tob/construction-site-safety, taking
  // border lightness .71 -> 0 moves vs-surface 1.87 -> 20.66 while the head row falls
  // 4.46 -> 3.43. Opposite gradients, so the head row is enforced on `text` below --
  // the token it is actually read in.
  const border = nudgeLightness(
    hexToHsl(colors["--business-color-border"]),
    hex => contrastRatio(hex, surface) >= SEPARATION,
  ).hex;

  // text carries six of the nine light pairs, four of them through
  // `--muted-foreground` (`color-mix(text 66%, surface)`).
  //
  // The full-strength `--muted` ground is a pair this does NOT carry, and that is a
  // decision rather than the omission it looks like. `--muted` is a ground twice over:
  // the 50% `headRow` wash under a table head, and its own full strength under every chip
  // and hovered row -- the record count above each list is `bg-muted` +
  // `text-muted-foreground`. On the *generated* path the fix is free, and landed:
  // `visual-system.mjs` solves the border for visibility first and then holds the text to
  // the real ground, clearing 960 of 960 swept palettes with the body-to-secondary
  // hierarchy unmoved. Here the border is the author's, already repaired above against
  // its own visibility, so the only lever left is the text -- and enforcing the pair on
  // tob/immersive-retreat's palette drives its authored #163B3E to #081618, lightness
  // .165 -> .063. That is a repaint of the pack's identity, which `repairPaletteContrast`
  // exists not to do, and the shipped packs carry no palettes in `precomputed/` to
  // calibrate the cost across. Stated rather than enforced until it can be measured.
  const headRow = mixHex(mixHex(border, 30, surface), 50, surface);
  const secondary = mixHex(accent, 10, surface);
  const text = nudgeLightness(hexToHsl(authoredText), hex => {
    const muted = mixHex(hex, 66, surface);
    return contrastRatio(hex, canvas) >= AA && contrastRatio(hex, surface) >= AA
      && contrastRatio(muted, surface) >= AA && contrastRatio(muted, canvas) >= AA
      && contrastRatio(muted, headRow) >= AA && contrastRatio(hex, secondary) >= AA;
  }).hex;

  // Solving the accent against the surface covers both the primary button (a
  // surface-coloured label on the accent) and every `text-primary` link (the accent on
  // the surface), because contrast is symmetric: ratio(surface, accent) IS
  // ratio(accent, surface). It does NOT cover the third place the accent is read --
  // its own 10% wash, which `--accent` and `--secondary` both map to and which the
  // shipped chips, badges and selected rows pair with `text-primary`. Found in a
  // browser rather than on paper: after the two solves above, a real chip on a real
  // page still measured 4.03:1 (accent #b5551b on the wash), because a colour read
  // against a ground tinted 10% toward itself needs to be darker than one read against
  // the untinted surface. The pair the token is actually read at is the one to solve.
  return {
    ...colors,
    "--business-color-text": text,
    "--business-color-border": border,
    "--business-color-accent": nudgeLightness(
      hexToHsl(accent),
      hex => contrastRatio(hex, surface) >= AA
        && contrastRatio(hex, mixHex(hex, 10, surface)) >= AA,
    ).hex,
  };
}

// Five distinguishable, brand-anchored series colors: the accent itself plus
// analogous hue offsets with staggered lightness. Charts stop defaulting to
// the template's blue ramp regardless of the selected accent.
export function deriveChartPalette(accentHex) {
  const accent = hexToHsl(accentHex);
  const s = clamp(accent.s, 0.28, 0.72);
  return [
    accentHex.toLowerCase(),
    hslToHex({ h: accent.h + 26, s, l: clamp(accent.l + 0.16, 0.3, 0.74) }),
    hslToHex({ h: accent.h - 24, s, l: clamp(accent.l - 0.12, 0.22, 0.6) }),
    hslToHex({ h: accent.h + 52, s: s * 0.9, l: clamp(accent.l + 0.26, 0.4, 0.8) }),
    hslToHex({ h: accent.h - 50, s: s * 0.85, l: clamp(accent.l - 0.22, 0.18, 0.52) }),
  ];
}

// Auto-derived dark counterpart of the five business tokens. Emitted under
// `:root:root.dark` so the template's ThemeProvider `.dark` class outranks the
// light `:root:root` mapping; without this block dark mode could never win.
export function deriveDarkPalette(colors) {
  const canvas = hexToHsl(colors["--business-color-canvas"]);
  const surface = hexToHsl(colors["--business-color-surface"]);
  const text = hexToHsl(colors["--business-color-text"]);
  const border = hexToHsl(colors["--business-color-border"]);
  const accent = hexToHsl(colors["--business-color-accent"]);
  const surfaceHex = hslToHex({ h: surface.h, s: surface.s * 0.3, l: 0.15 });
  return {
    "--business-color-canvas": hslToHex({ h: canvas.h, s: canvas.s * 0.3, l: 0.11 }),
    "--business-color-surface": surfaceHex,
    "--business-color-text": hslToHex({ h: text.h, s: text.s * 0.15, l: 0.92 }),
    "--business-color-border": darkBorder(border, surfaceHex),
    "--business-color-accent": darkAccent(accent, surfaceHex),
  };
}

// Same fixed-lightness trap as `darkAccent`, one token over: the dark border shipped
// at a flat `l: 0.28` regardless of hue, and every card edge and table rule in the app
// is read against the dark surface at `l: 0.15`. HSL lightness is not luminance, so
// that flat value clears the 1.4:1 separation floor for most hues and misses it for
// the ones whose luminance runs low there -- 1 of the 416 shipped packs, at 1.38:1.
// One pack is not a crisis; assuming a number where the ratio can be solved is, and it
// is the same assumption that cost 66 packs their dark accent.
function darkBorder(border, surfaceHex) {
  const s = border.s * 0.2;
  const at = l => hslToHex({ h: border.h, s, l });
  let lo = 0.28;
  const hi = 0.6;
  if (contrastRatio(at(lo), surfaceHex) >= 1.45) return at(lo);
  if (contrastRatio(at(hi), surfaceHex) < 1.45) return at(hi);
  let high = hi;
  for (let i = 0; i < 20; i += 1) {
    const mid = (lo + high) / 2;
    if (contrastRatio(at(mid), surfaceHex) >= 1.45) high = mid; else lo = mid;
  }
  return at(high);
}

// The dark accent is the background of every default `Button` (`bg-primary`) and
// the colour of every `text-primary` link, read against the dark surface. It used
// to be `Math.max(accent.l, 0.62)` -- a fixed lightness floor, which fails the
// 4.5:1 threshold for exactly the hues whose luminance is low at that lightness:
// measured over the 416 shipped packs, 0 failures in the yellow/green/cyan bands
// and 66 across blue (37), magenta-red (27) and violet (2), worst 2.82:1. So
// solve the lightness against the measured ratio instead of assuming one. 350 of
// the 416 already clear it at the old floor and keep their exact colour; the 66
// that did not move by a median of 2.4 lightness points.
function darkAccent(accent, surfaceHex) {
  const s = clamp(accent.s, 0.4, 0.8);
  const at = l => hslToHex({ h: accent.h, s, l });
  // Both readings of the accent, not just the button: `--accent` and `--secondary`
  // map to its 10% wash and the shipped chips pair that wash with `text-primary`.
  // Solving only against the surface left 148 of the 416 packs' dark chips between
  // 3.88:1 and 4.50:1 -- the same gap the light solve had until a browser measured
  // it. Both improve as the dark accent lightens, so one solve still serves them.
  const ok = l => contrastRatio(surfaceHex, at(l)) >= 4.5
    && contrastRatio(at(l), mixHex(at(l), 10, surfaceHex)) >= 4.5;
  let lo = Math.max(accent.l, 0.62);
  let hi = 0.95;
  if (ok(lo)) return at(lo);
  if (!ok(hi)) return at(hi);
  for (let i = 0; i < 20; i += 1) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) hi = mid; else lo = mid;
  }
  return at(hi);
}

// The four hues Tailwind's own emerald/blue/amber/red occupy, kept fixed rather than
// derived from the accent: "success reads green, danger reads red" is a UX convention
// the reader brings to the page, not a brand choice, and tying it to the accent hue
// would make a pack whose own accent is not green read every success state as if
// something else was happening. What *does* follow the pack is how saturated and how
// pale these read -- the accent's own saturation register, the same clamp
// `deriveChartPalette` already uses to keep a derived series in a pack's own material
// language instead of Tailwind's.
//
// Without this, `--business-status-success-background` and its eleven siblings never
// had a compiled value at all: the template's own `index.css` declares them once,
// hard-coded to `var(--color-emerald-50)` / `var(--color-blue-800)` / etc, and nothing
// in this file ever touched them -- confirmed by grep, zero hits for
// `business-status` anywhere in this module before this. Every generated app's status
// pills read as the same fixed Tailwind swatch regardless of the pack's own palette,
// which is the literal shape of the "a shadcn neutral grey or a Tailwind blue next to a
// compiled palette reads as unfinished at a glance" rule this pipeline already states
// for everything else -- just never applied to this one role.
const STATUS_HUES = Object.freeze({ success: 160, info: 217, warning: 38, danger: 4 });

export function deriveStatusPalette(colors, { dark = false } = {}) {
  const accent = hexToHsl(colors["--business-color-accent"]);
  const s = clamp(accent.s, 0.35, 0.8);
  const [bgL, fgL, borderL] = dark ? [0.22, 0.82, 0.36] : [0.94, 0.28, 0.78];
  const entries = {};
  for (const [key, hue] of Object.entries(STATUS_HUES)) {
    entries[`--business-status-${key}-background`] = hslToHex({ h: hue, s: s * (dark ? 0.35 : 0.55), l: bgL });
    entries[`--business-status-${key}-foreground`] = hslToHex({ h: hue, s: clamp(s, 0.4, 0.75), l: fgL });
    entries[`--business-status-${key}-border`] = hslToHex({ h: hue, s: s * 0.6, l: borderL });
  }
  // shadcn's `--destructive` / `--destructive-foreground` -- a different job from the
  // danger pill above (a light-tinted background with dark, readable text) and unmapped
  // here until now, same gap this whole function exists to close: `Button
  // variant="destructive"`, every delete confirmation, and `aria-invalid` form borders
  // across `button.tsx`, `input.tsx`, `checkbox.tsx`, `select.tsx` and half a dozen more
  // primitives all read this pair, and before this it was `index.css`'s fixed default
  // red regardless of the pack. This one is a solid fill a light foreground sits on top
  // of, so it wants a saturated mid lightness rather than the pill's pale background --
  // same `danger` hue so it does not clash with the status colour above it.
  //
  // Both lightnesses used to be constants (0.5 light, 0.62 dark), and a constant
  // lightness is not a constant contrast: the pale label failed 4.5:1 on 115 of the 416
  // shipped packs in light mode and on all 416 in dark, worst 3.04 -- while the danger
  // pill three lines up, which solves its pair instead of fixing it, passes 416/416 in
  // both modes at worst 7.20. So solve this one too.
  //
  // Three readings, and only one of them was ever solved. `--destructive` paints
  //   as a solid fill under a label -- `Button variant="destructive"`, `Badge`;
  //   as TEXT -- `text-destructive` is every validation message (`form.tsx`,
  //     `field.tsx`, `entity-form.tsx`), every required-field asterisk, the
  //     destructive `Alert`, `ErrorBoundary`, the delete item in `dropdown-menu` /
  //     `context-menu` / `menubar`, and the outline delete button;
  //   as a border -- `aria-invalid:border-destructive`, a 3:1 non-text use.
  // A browser found the delete button (`border-destructive/40 bg-background
  // text-destructive`) at 3.88:1 on a page whose every other pair had just been
  // repaired. Corpus-wide the token fails 4.5:1 as text on 369 of the 416 packs
  // against the light canvas (worst 3.26) and on all 416 against the dark surface
  // (worst 3.00).
  //
  // The text reading is the constraint with no free variable -- `text-destructive`
  // has nothing but the token. The fill reading has one, because shadcn ships
  // `--destructive-foreground` for exactly this. So solve the token for the text
  // and let the label follow whatever fill that produces, rather than the other way
  // round. That is only possible because `button.tsx` and `badge.tsx` now read
  // `text-destructive-foreground` instead of a hardcoded `text-white`: the
  // hardcoding is what removed the degree of freedom the token pair exists to
  // provide, and on the 87 packs whose "light" mode authors a near-black canvas no
  // single red can be both a dark fill under white and a light text on a dark page.
  //
  // In dark mode the fill is not the token: `dark:bg-destructive/60` composites it
  // 60% over whatever sits behind, so the label is checked against that composite
  // over both grounds a destructive control can sit on -- the page and a dialog.
  //
  // `--business-color-surface` / `--canvas` are read when the caller supplied them
  // and ignored when it did not: this function's only *required* input is still the
  // accent, so a caller that (correctly, elsewhere in this file) hands it a partial
  // `colors` object keeps working. It just gets the label solved without the text
  // constraint, which is the right answer when there is no known ground to read on.
  const grounds = [colors["--business-color-surface"], colors["--business-color-canvas"]]
    .filter(Boolean);
  const danger = { h: STATUS_HUES.danger, s: clamp(s, 0.4, 0.8), l: dark ? 0.62 : 0.5 };
  // Same solve as the palette repair, and the same reason it needs both directions:
  // on a light ground legible-as-text means darker, on a dark ground it means
  // lighter, and the mode flag does not tell them apart -- 87 packs ship a
  // near-black canvas in light mode. Where no lightness reads on both grounds the
  // palette is already contradictory and `repairPaletteContrast` has named it; this
  // keeps the author's fill rather than warning about the same pack twice.
  const destructive = grounds.length
    ? nudgeLightness(danger, hex => grounds.every(g => contrastRatio(hex, g) >= 4.5)).hex
    : hslToHex(danger);
  const paintedOver = ground => (dark ? mixHex(destructive, 60, ground) : destructive);
  const painted = grounds.length ? grounds.map(paintedOver) : [destructive];
  // Starts at the near-white the fixed label used to be, so the packs whose fill
  // already carries a pale label keep byte-for-byte the colour they shipped, and
  // darkens only where the fill itself had to go light.
  entries['--destructive'] = destructive;
  entries['--destructive-foreground'] = nudgeLightness(
    { h: STATUS_HUES.danger, s: 0.1, l: 0.98 },
    hex => painted.every(fill => contrastRatio(hex, fill) >= 4.5),
  ).hex;
  // A product may author a dark palette without the `.dark` class. Solve row
  // action text on its real surfaces instead of selecting a fixed mode swatch.
  const surface = colors['--business-color-surface'];
  const actionGrounds = [...grounds];
  if (surface) {
    if (colors['--business-color-border']) actionGrounds.push(mixHex(colors['--business-color-border'], 30, surface));
    actionGrounds.push(mixHex(colors['--business-color-accent'], 10, surface), mixHex(destructive, 10, surface));
  }
  for (const [name, initial] of [['edit', '#1d4ed8'], ['delete', '#b91c1c']]) {
    entries[`--action-${name}`] = actionGrounds.length
      ? nudgeLightness(hexToHsl(initial), hex => actionGrounds.every(ground => contrastRatio(hex, ground) >= 4.55)).hex
      : initial;
  }
  return entries;
}

// The console rail is a plane, and until this it was not one.
//
// A generated ToB console paints three things: the rail down the left, the page canvas,
// and the cards on it. Measured over all 416 packs with `repairPaletteContrast` already
// applied, canvas and surface sit 1.05-1.20:1 apart on 401 of them -- a real step, but a
// gentle one, and it was the only step the console had. The rail itself was drawn
// `bg-muted/30`, and `--muted` is `color-mix(border 30%, surface)`: at 30% alpha over the
// body's own canvas that resolves back to within a percent of the canvas. So the rail had
// no plane of its own, and the console read as one sheet of paper with lines ruled on it.
//
// `[data-app-navigation="operational-rail"]` below has always painted forge's own compiled
// console dark, and the instinct is right: it borrows the pack's own ink rather than
// inventing a navy. Two things it cannot do alone. It carries only the *background* -- a
// dark plane also needs its own body text, secondary text, hairline and accent, each
// solved against it, and a rail whose text is still `--muted-foreground` is a dark box
// with invisible writing in it. And it inverts under `.dark`, where
// `--business-color-text` is the light colour, so the rule paints a white rail into a
// dark product.
//
// Hence a token family, derived once per palette -- `compileThemeCss` runs it over the
// light one and again over the dark one, and the function reads which kind it was handed
// rather than being told. The rail comes out the recessed plane of the three, which is
// the whole point: it is chrome, and the content floats in front of it.
//
// Recessed, not inverted. The first cut solved the rail to ink on *every* palette, so a
// light product carried a near-black column down its left edge and the theme switch
// only ever repainted the right two thirds of the screen: light page beside a dark
// rail, then dark page beside the same dark rail. Reported from a running app
// (`连锁经营商户中心`, light scheme): 「左边黑色 右边白色 太难看了 最好一致」. The rail
// is chrome, and chrome belongs to the scheme the reader chose -- so a light palette
// now gets a light rail one step below its canvas (`RAIL_PLANE` deeper, the same step
// the dark branch takes), with text, muted, hairline and accent each solved against
// that light plane. The dark branch is byte-identical to before: a dark palette still
// inks or recesses, and `.dark` still gets its own solve.
const RAIL_INK = 11; // vs white: a deep plane rather than a grey one
const RAIL_TEXT = 7; // floor for the brand line, which is set bright rather than solved
const RAIL_MUTED = 6.5; // every other destination -- the rail's main content, so not the AA floor
const RAIL_SEPARATION = 1.5; // a hairline that survives a dark ground
const RAIL_ACCENT = 4.5;
// How far the current destination's row is tinted toward the accent. Read by the accent
// solve above as well as by the token itself -- see the note there.
const RAIL_ACTIVE_TINT = 16;
const RAIL_PLANE = 1.12; // vs the canvas: a different surface, not a shade of the same one

// The dimmest lightness of this hue that still reads on `ground`.
//
// Solved rather than picked, for the reason `relativeLuminance` above already gives: at
// one fixed lightness a blue carries roughly a quarter of a yellow's luminance, so a
// single number is two different legibilities. The search assumes contrast rises with
// lightness, which holds because `ground` is always dark here by construction -- the rail
// is solved to RAIL_INK against white before anything is solved against the rail.
function dimmestOn(ground, { h, s }, minRatio, ceiling = 0.97) {
  const at = l => hslToHex({ h, s, l });
  if (contrastRatio(at(ceiling), ground) < minRatio) return at(ceiling);
  let lo = 0;
  let hi = ceiling;
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2;
    if (contrastRatio(at(mid), ground) >= minRatio) hi = mid;
    else lo = mid;
  }
  return at(hi);
}

// `dimmestOn` for a ground on either side. It starts *at* the ground's own lightness and
// lets `nudgeLightness` find the nearest lightness that clears `minRatio`, so on a light
// ground it walks down into grey and on a dark one up into it -- the "closest colour
// that still reads", which is what a hairline and secondary text both want. Kept apart
// from `dimmestOn` rather than replacing it so the dark branch below does not move by a
// byte: `dimmestOn` caps at 0.97 and searches from black, and every compiled dark rail
// in the corpus was measured against that.
function quietestOn(ground, { h, s }, minRatio) {
  return nudgeLightness({ h, s, l: hexToHsl(ground).l }, hex => contrastRatio(hex, ground) >= minRatio).hex;
}

// Which side of mid-grey the page canvas sits on, asked of the colour rather than of a
// mode flag (`nudgeLightness` above gives the reason). A canvas nearer to white than to
// black in contrast terms is a light page, whatever `.dark` says about it.
function isLightGround(hex) {
  return contrastRatio(hex, "#000000") >= contrastRatio(hex, "#ffffff");
}

export function deriveRailPalette(colors) {
  if (isLightGround(colors["--business-color-canvas"])) return deriveLightRailPalette(colors);
  return deriveDarkRailPalette(colors);
}

// A light page: the rail is the canvas taken one plane deeper, and everything on it is
// the pack's own vocabulary solved against that plane. It stays in the same scheme as
// the page it sits beside, which is the whole reason this branch exists.
function deriveLightRailPalette(colors) {
  const canvas = colors["--business-color-canvas"];
  // One step below the canvas. `nudgeLightness` tries darker first, and on a light canvas
  // darker is always satisfiable, so the rail recedes rather than lifting off the page.
  // Also held apart from the page's `surface` (the cards): on a pack whose canvas is
  // already close to white, one step below the canvas can land on the card colour, and
  // a rail the same white as the cards has no edge either.
  const surface = nudgeLightness(
    hexToHsl(canvas),
    hex => contrastRatio(hex, canvas) >= RAIL_PLANE
      && contrastRatio(hex, colors["--business-color-surface"]) >= RAIL_PLANE,
  ).hex;
  const tint = hexToHsl(surface);
  const hue = { h: tint.h, s: Math.min(tint.s, 0.16) };
  // The pack's own text, pushed darker only if the light rail has cost it its floor --
  // the brand line and the current destination are set in it, so it is checked against
  // the same `RAIL_TEXT` the dark branch asserts, not just against AA.
  const foreground = nudgeLightness(
    hexToHsl(colors["--business-color-text"]),
    hex => contrastRatio(hex, surface) >= RAIL_TEXT,
  ).hex;
  // Same predicate as the dark branch: the accent has to read on the plane and on the
  // current-page row tinted toward itself, and the row is a function of the candidate.
  const accent = nudgeLightness(
    hexToHsl(colors["--business-color-accent"]),
    hex => contrastRatio(hex, surface) >= RAIL_ACCENT
      && contrastRatio(hex, mixHex(hex, RAIL_ACTIVE_TINT, surface)) >= RAIL_ACCENT,
  ).hex;
  if (contrastRatio(foreground, surface) < RAIL_TEXT) {
    process.stderr.write(
      `compile-theme: rail foreground ${foreground} reads ${contrastRatio(foreground, surface).toFixed(2)}:1`
        + ` on rail ${surface}, under ${RAIL_TEXT}:1\n`,
    );
  }
  return {
    "--business-rail-surface": surface,
    "--business-rail-foreground": foreground,
    "--business-rail-muted": quietestOn(surface, hue, RAIL_MUTED),
    "--business-rail-border": quietestOn(surface, hue, RAIL_SEPARATION),
    "--business-rail-accent": accent,
    "--business-rail-hover": mixHex(foreground, 9, surface),
    "--business-rail-active": mixHex(accent, RAIL_ACTIVE_TINT, surface),
  };
}

// A dark page. Unchanged from the first cut, comments included: the rail borrows the
// pack's ink or recesses the canvas, and the corpus numbers below were measured on it.
function deriveDarkRailPalette(colors) {
  const canvas = hexToHsl(colors["--business-color-canvas"]);
  // Two ways to make a plane, and which one applies is measured rather than passed in.
  //
  // `inked` borrows the pack's own text colour, one shade past it -- the same
  // `color-mix(text 94%, black)` the chrome rule has always used, solved so that a pack
  // whose text is a soft charcoal still gets a plane rather than a grey box. `recessed`
  // takes the canvas a step further down instead, which is the only move available when
  // there is no ink to borrow because `text` is the light colour.
  //
  // The first cut took `inked` whenever the caller did not say `{ dark: true }`, and a
  // caller saying it about the scheme is not the same claim as the palette being light.
  // Caught on a real scaffold: this pack's `:root` is itself dark (canvas #1a1d1e, text
  // #e9ebec -- the 87 packs the comment on `repairPaletteContrast` already names), so the
  // light branch ran against light text and darkened it only as far as RAIL_INK, landing
  // on #393c3e. A mid grey, *lighter than the canvas it sits beside*: the rail floated
  // in front of the page instead of receding behind it, which is the whole relationship
  // inverted. `nudgeLightness` above states the principle this now follows -- "no mode
  // flag decides that, the satisfiable direction does".
  const inked = nudgeLightness(
    hexToHsl(mixHex(colors["--business-color-text"], 94, "#000000")),
    hex => contrastRatio(hex, "#ffffff") >= RAIL_INK,
  ).hex;
  const recessed = hslToHex({ ...canvas, l: clamp(canvas.l * 0.55, 0.03, 0.1) });
  const chosen = relativeLuminance(inked) <= relativeLuminance(recessed) ? inked : recessed;
  // And then far enough from the canvas to read as a second surface at all. Measured
  // before this line existed: 66 of the 832 compiled palettes (416 packs x two schemes)
  // put the rail within 1.08:1 of their own canvas, worst 1.006 -- `#060907` beside
  // `#070a08` -- which is a rail nobody can see the edge of. They are the near-black
  // canvases, where `recessed` has almost nothing left to recess into.
  //
  // Direction is not fixed, for the reason `nudgeLightness` is written the way it is:
  // against a near-black canvas there is no darker to go, so the only separation
  // available is upward and the rail becomes elevated chrome rather than a recess. That
  // is the right answer there and it is not a case anything here has to special-case --
  // asking for the separation and letting the satisfiable direction supply it gets it.
  const surface = nudgeLightness(
    hexToHsl(chosen),
    hex => contrastRatio(hex, colors["--business-color-canvas"]) >= RAIL_PLANE,
  ).hex;
  // Text on the rail keeps the rail's own hue at a fraction of its saturation, so a navy
  // rail carries a slightly cool white and a warm one a slightly warm white. Capped at
  // 0.16 because past that the "white" reads as a colour and the rail as a brand banner.
  const tint = hexToHsl(surface);
  const hue = { h: tint.h, s: Math.min(tint.s, 0.16) };
  // Bright, and asserted afterwards -- not solved down to a floor like the two below it.
  // `dimmestOn` answers "the dimmest that still reads", which is the right question for a
  // hairline and for text the reader is *not* meant to land on. Asking it for the brand
  // line returns exactly RAIL_TEXT:1 and paints the product's own name in the same grey
  // as the destinations under it, which is the hierarchy backwards: solved to 7:1 on a
  // real pack it came out #99afb5, a mid grey-blue, where the rail wants near-white.
  const foreground = hslToHex({ ...hue, l: 0.95 });
  // The pack's accent moved the least it can to read on the rail -- the same minimal
  // solve `repairPaletteContrast` makes elsewhere, so a teal pack keeps its teal.
  //
  // Against BOTH planes, because the accent is text on two different grounds and only
  // one of them was solved. `--business-rail-active` below is `mixHex(accent, 16,
  // surface)`, and `RAIL_LINK` paints `aria-[current=page]:text-[--business-rail-accent]`
  // on exactly that: the destination the reader is standing on is accent-on-active, never
  // accent-on-surface. Tinting the row 16% *toward the accent* moves the ground closer to
  // the text, so a pair solved to 4.5:1 against `surface` lands under it in the only place
  // it is ever painted. Measured across the corpus (354 packs x two schemes): 301 of 708
  // put the current-page label below AA, worst 3.63:1, and it is on every page of every
  // one of those products because the current-page link is. Confirmed on a running app --
  // `getComputedStyle` reads 3.74:1 for #7077d6 on #25263a, which is the number this
  // arithmetic predicts for that pack.
  //
  // Solved as one predicate rather than a loop: `active` is a function of the candidate,
  // so the search recomputes it per candidate and both terms rise together as the accent
  // moves away from the rail, which keeps `nudgeLightness`'s binary search monotone. Hue
  // and saturation are still held, so a teal pack still keeps its teal.
  const accent = nudgeLightness(
    hexToHsl(colors["--business-color-accent"]),
    hex => contrastRatio(hex, surface) >= RAIL_ACCENT
      && contrastRatio(hex, mixHex(hex, RAIL_ACTIVE_TINT, surface)) >= RAIL_ACCENT,
  ).hex;
  // The rail is solved to RAIL_INK against white above, so a 0.95 lightness of its own
  // hue clears RAIL_TEXT by a wide margin on every pack -- but "by construction" is the
  // claim that has been wrong here before, so it is checked rather than asserted in prose.
  if (contrastRatio(foreground, surface) < RAIL_TEXT) {
    process.stderr.write(
      `compile-theme: rail foreground ${foreground} reads ${contrastRatio(foreground, surface).toFixed(2)}:1`
        + ` on rail ${surface}, under ${RAIL_TEXT}:1\n`,
    );
  }
  return {
    "--business-rail-surface": surface,
    "--business-rail-foreground": foreground,
    "--business-rail-muted": dimmestOn(surface, hue, RAIL_MUTED),
    "--business-rail-border": dimmestOn(surface, hue, RAIL_SEPARATION),
    "--business-rail-accent": accent,
    // The two states, as colours rather than as an opacity modifier on one. A
    // `bg-[var(--x)]/15` would say the same thing in a class, and would say it through
    // Tailwind's `color-mix` rewriting of an arbitrary value that already carries a
    // `var()` fallback -- a composition this fragment has no test for and one that fails
    // silently, as a class that compiles to nothing. Two more tokens cost two lines here
    // and remove the question.
    "--business-rail-hover": mixHex(foreground, 9, surface),
    // Named, because `accent` above is solved against this expression and a literal in
    // two places is how the two drift apart into an unreadable pair again.
    "--business-rail-active": mixHex(accent, RAIL_ACTIVE_TINT, surface),
  };
}

function compileFontStack(family) {
  const semanticStack = FONT_STACKS[family];
  if (semanticStack) return semanticStack;
  if (
    typeof family !== "string"
    || family.length > 256
    || !family.includes(",")
    || !SAFE_FONT_STACK_PATTERN.test(family)
    || !FONT_STACK_FALLBACK_PATTERN.test(family)
  ) {
    throw new Error(`Invalid font stack: ${family ?? "unknown"}`);
  }
  return family;
}

// Families from visual recommendations that Google Fonts can actually serve.
// Anything else keeps working through its declared fallback stack.
const GOOGLE_FONT_FAMILIES = new Set([
  "Archivo", "Archivo Black", "Archivo Narrow", "Atkinson Hyperlegible",
  "Barlow", "Barlow Condensed", "Barlow Semi Condensed", "Bebas Neue",
  "Cascadia Code", "Cormorant Garamond", "Courier Prime", "Crimson Pro",
  "DM Sans", "DM Serif Display", "Fraunces", "Geist", "Geist Mono",
  "IBM Plex Mono", "IBM Plex Sans",
  "IBM Plex Sans Condensed", "IBM Plex Serif", "Inter", "Inter Tight",
  "JetBrains Mono", "League Spartan", "Libre Baskerville", "Libre Franklin",
  "Lora", "Ma Shan Zheng", "Manrope", "Newsreader", "Noto Sans Mono", "Noto Sans SC",
  "Noto Serif SC", "Nunito Sans", "Open Sans", "Outfit", "Playfair Display",
  "Public Sans", "Rajdhani", "Roboto", "Roboto Mono", "Roboto Slab", "Sora",
  // 阿拉伯语。这四个是 Google 服务的、有真实阿拉伯字形覆盖的族,和上面的 Noto Sans SC
  // 在这份名单里是同一个身份:既可加载,又能承担一种书写系统。
  "Cairo", "IBM Plex Sans Arabic", "Noto Kufi Arabic", "Noto Sans Arabic",
  "Source Sans 3", "Source Serif 4", "Space Grotesk", "Space Mono", "Work Sans",
  // 请求里点名最多的一批「普通」Google 族。一份意大利语育儿测验点名了 Nunito(不是 Nunito
  // Sans),名单里没有,于是 `typography` 写着 Nunito、页面上是系统无衬线,而每道门都绿——
  // 字体是最容易被评审一眼看穿的承诺。每一个都是 Google Fonts 真实存在的族名。
  "Nunito", "Poppins", "Montserrat", "Lato", "Raleway", "Merriweather", "Oswald", "Quicksand",
  "Rubik", "Josefin Sans", "Karla", "Mulish", "Figtree", "Plus Jakarta Sans", "Lexend", "Urbanist",
  "PT Sans", "PT Serif", "Cabin", "Nunito Sans", "Noto Sans JP", "Noto Serif JP", "Noto Sans KR",
  "Noto Sans", "Noto Serif", "EB Garamond", "Cormorant", "Bitter", "Zilla Slab", "Comfortaa",
  "Pacifico", "Dancing Script", "Caveat", "Kalam", "Baloo 2", "Fredoka", "Righteous",
]);
// The only Google-servable families with real CJK glyph coverage. A stack that names one
// of these is a deliberate, reliably-loaded choice for non-Latin text; a stack that names
// none of these falls through to whatever CJK font the visitor's OS happens to ship
// (Mac: PingFang SC; Windows: Microsoft YaHei; elsewhere: unpredictable) the instant a
// Chinese character needs to render, regardless of how carefully the Latin families were
// chosen. See `warnOnLopsidedCjkPairing`.
const CJK_GOOGLE_FONT_FAMILIES = new Set(["Ma Shan Zheng", "Noto Sans SC", "Noto Serif SC"]);

// 同一句话的另一种书写系统。
//
// 「优先修复 RTL/Arabic shaping」—— 一份 ar 交付的验收结论。方向本身是对的(`main.tsx` 按
// 语言写 `documentElement.dir`),错的是字形:那份产品的三个字体角色全是拉丁族(Inter、
// Geist、DM Sans 这一类),而拉丁族没有阿拉伯字形,于是每一个字都掉到访问者操作系统碰巧装
// 着的那个阿拉伯字体上 —— 连写成形好不好看,由别人的机器决定。这个编译器为中文做了整套保障
// (可服务名单、配对告警、字体回填),为阿拉伯语一个字都没有。
//
// 判据和 CJK 那边不同,而且必须不同。`withBackedCjk` 只在作者**已经命名了**一个中文族时才
// 补,理由写在它自己的注释里:一个拉丁产品里出现中文是偶然,替它做决定是越界。而一个
// `locale: "ar"` 的产品里,阿拉伯文不是偶然出现的东西 —— 它是这个产品的全部内容。所以这里
// 问的是产品说的是哪种语言,不是作者写了什么。
const ARABIC_GOOGLE_FONT_FAMILIES = new Set([
  "Cairo", "IBM Plex Sans Arabic", "Noto Kufi Arabic", "Noto Sans Arabic",
]);

// 用阿拉伯字母书写的语言,按 BCP-47 的主子标签。`he`(希伯来语)是 RTL 但用另一套字母,
// 补阿拉伯字体对它没有用,所以不在这里 —— 方向和字形是两件事。
const ARABIC_SCRIPT_LANGUAGES = new Set(["ar", "fa", "ur", "ps", "ckb", "sd", "ug"]);

export function usesArabicScript(locale) {
  return ARABIC_SCRIPT_LANGUAGES.has(String(locale ?? "").split(/[-_]/u)[0].toLowerCase());
}

/**
 * 给一个阿拉伯语产品的字体栈补上能画出阿拉伯字形的那一族。
 *
 * 追加在末尾的通用族之前,所以拉丁字符仍然由作者选的那个族来画 —— 浏览器逐字符回退,拉丁
 * 族有拉丁字形就轮不到这一个。作者的选择一个字没被覆盖,补的是它答不了的那部分。
 *
 * 栈里已经有覆盖就原样返回:作者自己写了 Cairo 或 Noto Kufi Arabic,那是他的决定。
 */
export function withArabicCoverage(stack, locale) {
  if (typeof stack !== "string" || !usesArabicScript(locale)) return stack;
  const entries = stack.split(",").map(entry => entry.trim()).filter(Boolean);
  const bare = entry => entry.replace(/^["']|["']$/gu, "");
  if (entries.some(entry => ARABIC_GOOGLE_FONT_FAMILIES.has(bare(entry)))) return stack;
  // 通用族(sans-serif / serif / monospace)是栈的最后一道,补在它前面。没有通用族就补在末尾。
  const generic = entries.findIndex(entry => GENERIC_FONT_FAMILIES.has(bare(entry)));
  const substitute = '"Noto Sans Arabic"';
  return generic < 0
    ? [...entries, substitute].join(", ")
    : [...entries.slice(0, generic), substitute, ...entries.slice(generic)].join(", ");
}

const GENERIC_FONT_FAMILIES = new Set([
  "sans-serif", "serif", "monospace", "cursive", "fantasy", "system-ui", "ui-sans-serif",
  "ui-serif", "ui-monospace", "ui-rounded",
]);

// A signature family the browser cannot load is not a fallback -- it is a silent
// deletion. 68 families sit at the head of a role's stack across the corpus and none
// of them is servable, so 612 declarations render as whatever came next: 128 packs
// declare a display/body pairing that resolves to a single font, 100 of them landing
// on Noto Sans SC and 27 on bare `sans-serif`, which is the visitor's browser default
// and no design decision at all.
//
// The substitute is INSERTED after the authored family rather than replacing it. A
// visitor who has Avenir Next installed still gets Avenir Next; everyone else gets a
// loadable face of the same class instead of falling through to the CJK fallback. The
// author's intent is never overwritten, only backed.
//
// Classes are matched, not vibes: condensed industrial stays condensed industrial
// (DIN -> Barlow, which is a DIN derivative), a Franklin Gothic revival substitutes
// for Franklin Gothic, a Courier revival for Courier. The four CJK entries are not
// approximations at all -- Source Han Sans SC and Noto Sans SC are the same typeface
// released under two names, as are Source Han Serif SC and Noto Serif SC.
const SUBSTITUTE_FONT_FAMILY = Object.freeze({
  // CJK -- identical typefaces under a second name, not a near match.
  "Source Han Sans SC": "Noto Sans SC",
  "Source Han Serif SC": "Noto Serif SC",
  "Noto Serif CJK SC": "Noto Serif SC",
  "PingFang SC": "Noto Sans SC",
  "Microsoft YaHei": "Noto Sans SC",
  "Songti SC": "Noto Serif SC",
  "Hiragino Mincho ProN": "Noto Serif SC",
  // Geometric and humanist sans.
  "Avenir Next": ["Manrope", "Outfit"],
  "Avenir Next Rounded": "Nunito Sans",
  "Arial Rounded MT Bold": "Nunito Sans",
  "Cooper Hewitt": "Outfit",
  "Futura": "League Spartan",
  "Futura PT": "League Spartan",
  "ITC Avant Garde Gothic": "League Spartan",
  "Gill Sans": ["Work Sans", "Source Sans 3"],
  "Optima": ["Source Sans 3", "Work Sans"],
  "Frutiger": ["Source Sans 3", "Libre Franklin"],
  "Segoe UI": ["Open Sans", "Public Sans"],
  "Trebuchet MS": ["Open Sans", "Nunito Sans"],
  // Neo-grotesques. Inter is the web's standing substitute for this whole family.
  "Helvetica": "Inter",
  "Helvetica Neue": ["Inter", "Inter Tight"],
  "Neue Haas Grotesk": "Inter",
  "Neue Haas Grotesk Text": "Inter",
  "Neue Haas Grotesk Text Pro": "Inter",
  "Akzidenz-Grotesk": "Inter",
  "Aktiv Grotesk": "Inter",
  "Suisse Intl": ["Inter", "Inter Tight"],
  "Univers": "Inter",
  "Söhne": "Inter",
  "SF Pro Display": ["Inter", "Inter Tight"],
  "SF Pro Text": ["Inter", "Public Sans"],
  "Aptos": "Inter",
  "Arial": "Inter",
  // Gothics.
  "Franklin Gothic Medium": "Libre Franklin",
  "News Gothic": "Libre Franklin",
  // Industrial / DIN. Barlow is a DIN derivative; its condensed cut serves the rest.
  "DIN": "Barlow",
  "DIN 2014": "Barlow",
  "DIN Next": "Barlow",
  "DIN Alternate": "Barlow",
  "DIN Condensed": "Barlow Condensed",
  "Bahnschrift Condensed": "Barlow Condensed",
  // Condensed grotesques and gothics.
  "Arial Narrow": "Archivo Narrow",
  "Avenir Next Condensed": "Archivo Narrow",
  "Helvetica Neue Condensed": "Archivo Narrow",
  "Helvetica Neue Condensed Bold": "Archivo Narrow",
  "Helvetica Neue Condensed Black": "Archivo Narrow",
  "Univers Condensed": "Archivo Narrow",
  "Gotham Condensed": "Archivo Narrow",
  "Franklin Gothic Condensed": "Archivo Narrow",
  "Trade Gothic Next Condensed": "Archivo Narrow",
  // Ultra-condensed display caps.
  "Impact": "Bebas Neue",
  "Druk Condensed": "Bebas Neue",
  "Arial Black": "Archivo Black",
  // Squarish techno.
  "Eurostile": "Rajdhani",
  "Eurostile Extended": "Rajdhani",
  // Serifs, by sub-class.
  "Baskerville": "Libre Baskerville",
  "Charter": ["Source Serif 4", "Lora"],
  "Georgia": ["Lora", "Newsreader"],
  "Palatino": "Lora",
  "Iowan Old Style": "Lora",
  "Hoefler Text": "Crimson Pro",
  "Rockwell": "Roboto Slab",
  "Bodoni 72": "Playfair Display",
  "Didot": "Playfair Display",
  "Canela": "Playfair Display",
  "Freight Display": "Playfair Display",
  "Freight Display Pro": "Playfair Display",
  "Cooper Black": "Fraunces",
  "Recoleta": "Fraunces",
  // Monospace.
  "Menlo": "JetBrains Mono",
  "SFMono-Regular": "Geist Mono",
  "Consolas": "JetBrains Mono",
  "Courier": "Courier Prime",
  "Courier New": "Courier Prime",
});

// The authored stack with one loadable family inserted behind an unloadable head. A
// head that is already servable, or one with no substitute, is returned untouched --
// this widens what loads, it never narrows it.
export function backedFontStack(stack, avoid = []) {
  if (typeof stack !== "string" || !stack.includes(",")) return stack;
  const entries = stack.split(",").map(entry => entry.trim());
  const bare = entry => entry.replace(/^["']|["']$/gu, "");
  const head = bare(entries[0]);
  if (GOOGLE_FONT_FAMILIES.has(head) || CJK_GOOGLE_FONT_FAMILIES.has(head)) return withBackedCjk(stack);
  const candidates = SUBSTITUTE_FONT_FAMILY[head];
  const ordered = Array.isArray(candidates) ? candidates : [candidates].filter(Boolean);
  const present = new Set(entries.map(bare));
  // Any candidate already in the stack means this stack is backed: the face loads from
  // where it stands. Checked across ALL candidates rather than per-candidate, or a family
  // with alternates backs itself a second time on the next pass -- the preferred name is
  // found present, the alternate is not, and a stack gains a family on every call.
  if (ordered.some(name => present.has(name))) return withBackedCjk(stack);
  // `avoid` holds what the other text role resolved to. Taking it would close the pairing
  // the author opened -- trading a silent collapse for a louder one.
  const substitute = ordered.find(name => !avoid.includes(name));
  if (!substitute) return stack;
  const quoted = substitute.includes(" ") ? `"${substitute}"` : substitute;
  return withBackedCjk([entries[0], quoted, ...entries.slice(1)].join(", "));
}

// The same rule applied to the CJK entry rather than the head, because a stack has two
// heads: the family that renders Latin text and the family that renders the rest. 265
// role stacks name a Chinese face the browser cannot fetch -- `PingFang SC` is a macOS
// font, `Microsoft YaHei` a Windows one -- with no servable Chinese family behind it, so
// every Chinese character falls to whatever the visitor's OS ships and the carefully
// chosen Latin face decides nothing about the text the product is actually written in.
//
// Nothing is invented here: this only fires where the author named a Chinese family, and
// the substitute matches the one they named -- a Mincho or Song face is backed by Noto
// Serif SC, a Hei or Hiragana face by Noto Sans SC, both through the same table the head
// uses. A stack that names no Chinese family at all is left alone; adding one there would
// be a decision, not a repair.
export function withBackedCjk(stack) {
  if (typeof stack !== "string" || !stack.includes(",")) return stack;
  const entries = stack.split(",").map(entry => entry.trim());
  const bare = entry => entry.replace(/^["']|["']$/gu, "");
  if (entries.some(entry => CJK_GOOGLE_FONT_FAMILIES.has(bare(entry)))) return stack;
  const index = entries.findIndex(entry => {
    const candidate = SUBSTITUTE_FONT_FAMILY[bare(entry)];
    const first = Array.isArray(candidate) ? candidate[0] : candidate;
    return Boolean(first) && CJK_GOOGLE_FONT_FAMILIES.has(first);
  });
  if (index < 0) return stack;
  const candidate = SUBSTITUTE_FONT_FAMILY[bare(entries[index])];
  const substitute = Array.isArray(candidate) ? candidate[0] : candidate;
  const quoted = substitute.includes(" ") ? `"${substitute}"` : substitute;
  return [...entries.slice(0, index + 1), quoted, ...entries.slice(index + 1)].join(", ");
}

// The first family in a stack the browser will actually fetch, which is the font a
// visitor without the authored one really sees.
export function firstLoadableFamily(stack) {
  for (const entry of String(stack ?? "").split(",")) {
    const name = entry.trim().replace(/^["']|["']$/gu, "");
    if (GOOGLE_FONT_FAMILIES.has(name) || CJK_GOOGLE_FONT_FAMILIES.has(name)) return name;
  }
  return null;
}

// The one place a role's stack is resolved. Both the CSS variables and the Google Fonts
// links read it, because two resolutions of the same input is how the CSS stack and the
// `@font-face` set drift apart -- the stack naming a family nothing fetches, which is
// the defect this whole table exists to close.
//
// Body before display, deliberately: display is the signature role, so it is the one
// that must yield when a substitute would collide, and it can only yield if body has
// already spoken.
export function backedTypography(typography, { locale = null } = {}) {
  const declared = new Map();
  for (const item of typography ?? []) {
    if (item?.role && item?.family && !declared.has(item.role)) declared.set(item.role, item.family);
  }
  const backed = {};
  for (const role of ["body", "utility", "display"]) {
    if (!declared.has(role)) continue;
    const avoid = role === "display" && backed.body ? [firstLoadableFamily(backed.body)] : [];
    // 书写系统的覆盖补在最后,补在回填之后:回填解决的是「作者选的这一族取不到」,这一步
    // 解决的是「取到了也画不出这个产品写的字」。两件事,顺序不能反 —— 反了的话补进去的
    // 阿拉伯族会被当成作者的选择再回填一次。
    backed[role] = withArabicCoverage(
      backedFontStack(declared.get(role), avoid.filter(Boolean)),
      locale,
    );
  }
  return backed;
}

const FONT_ROLE_WEIGHTS = Object.freeze({
  display: "500;600;700;800",
  body: "400;500;600;700",
  utility: "400;500;600",
});

// A handful of Google Fonts families ship one static weight rather than the
// variable range every role's default weights assume. Requesting a weight the
// family does not have does not degrade to its nearest weight -- verified against
// the live API, `family=Ma+Shan+Zheng:wght@500;600;700;800` alongside a valid
// family returns zero `@font-face` rules for it, so the family silently never
// loads and the stack falls through to whatever comes after it, unnoticed. This
// bites `display` specifically: its role weights are 500-800, and every single-
// weight family below only has 400 -- the one weight `body`/`utility` already
// request, which is why this only ever surfaced on `display`.
//
// Audited against the live API, every family in `GOOGLE_FONT_FAMILIES`: these
// four are the only ones with no weight in common with any role's default set.
// Two are already in use as `display` on shipped packs (`Archivo Black` on
// `toc/toc-accordion-case-study-portfolio` and `toc/app-promo-portal`, `Bebas
// Neue` on `toc/toc-barbershop-booking-site`) and were silently never loading
// before this fix -- their fallback fonts rendered instead, unnoticed because
// those happen to be real system fonts (`Arial Black`/`Arial Narrow`) rather
// than a visibly missing glyph.
const FONT_FAMILY_WEIGHTS = Object.freeze({
  "Archivo Black": "400",
  "Bebas Neue": "400",
  "DM Serif Display": "400",
  "Ma Shan Zheng": "400",
});

function loadableFamilies(family, role) {
  if (FONT_STACKS[family] || typeof family !== "string") return [];
  return family
    .split(",")
    .map(entry => entry.trim().replace(/^["']|["']$/gu, ""))
    .filter(entry => GOOGLE_FONT_FAMILIES.has(entry))
    .map(entry => ({ family: entry, role }));
}

// The Google Fonts stylesheet links required by the recommendation's
// typography. The template only ships Inter; without these links every
// non-system family silently falls back and typography loses its signature.
export function compileFontLinks(recommendation, { locale = null } = {}) {
  // The same resolution the CSS variables get. Reading `typography` directly here is
  // what let a stack name a family this function never requested.
  const backed = backedTypography(recommendation?.visualSystem?.typography ?? [], { locale });
  const weightsByFamily = new Map();
  for (const [role, stack] of Object.entries(backed)) {
    for (const { family } of loadableFamilies(stack, role)) {
      const weights = new Set(weightsByFamily.get(family) ?? []);
      const wanted = FONT_FAMILY_WEIGHTS[family] ?? FONT_ROLE_WEIGHTS[role] ?? FONT_ROLE_WEIGHTS.body;
      for (const weight of wanted.split(";")) weights.add(weight);
      weightsByFamily.set(family, weights);
    }
  }
  if (weightsByFamily.size === 0) return [];
  const params = [...weightsByFamily.entries()]
    .sort(([left], [right]) => left.localeCompare(right, "en"))
    .map(([family, weights]) => {
      const sorted = [...weights].sort((a, b) => Number(a) - Number(b)).join(";");
      return `family=${family.replaceAll(" ", "+")}:wght@${sorted}`;
    })
    .join("&");
  return [
    '<link rel="preconnect" href="https://fonts.googleapis.com" />',
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />',
    `<link href="https://fonts.googleapis.com/css2?${params}&display=swap" rel="stylesheet" />`,
  ];
}

function declaredCjkFamily(compiledStack) {
  if (typeof compiledStack !== "string") return null;
  for (const entry of compiledStack.split(",")) {
    const name = entry.trim().replace(/^["']|["']$/gu, "");
    if (CJK_GOOGLE_FONT_FAMILIES.has(name)) return name;
  }
  return null;
}

// A pack that names a real CJK typeface for `display` but not for `body` (or the reverse)
// shipped an art direction that only half applies to non-Latin text: whichever role has no
// CJK entry silently falls back to the visitor's OS default the moment Chinese characters
// render, unrelated in weight, era or character to whatever the other role was deliberately
// given. This is exactly the "brush-calligraphy heading over a plain system sans body"
// defect reported on `toc-restaurant` -- an audit of the full IndustryPacks library found
// the same asymmetry on ~25% of packs (50 display-only, 56 body-only, out of 416), so this
// is a pack-authoring mistake worth catching for every pack, not a one-off. Warn rather than
// throw: an app whose product is genuinely Latin-only, with no CJK content anywhere, has
// nothing to pair and should not fail to compile over it.
function warnOnLopsidedCjkPairing(fonts) {
  const display = declaredCjkFamily(fonts.display);
  const body = declaredCjkFamily(fonts.body);
  if (Boolean(display) === Boolean(body)) return;
  const [namedRole, namedFamily, silentRole] = display
    ? ["display", display, "body"]
    : ["body", body, "display"];
  process.stderr.write(
    `compile-theme: "${namedRole}" names a real CJK typeface ("${namedFamily}") but "${silentRole}" `
      + `does not -- non-Latin text in "${silentRole}" falls through to whatever CJK font the `
      + "visitor's OS provides instead of a deliberate, matching choice. Give \"" + silentRole
      + "\" a family from Ma Shan Zheng / Noto Sans SC / Noto Serif SC too, chosen to read as the "
      + `same product as "${namedRole}".\n`,
  );
}

function compileVariables(recommendation, { locale = null } = {}) {
  const visualSystem = recommendation?.visualSystem;
  if (!visualSystem) throw new Error("Missing visualSystem");
  const colors = {};
  for (const item of visualSystem.colorTokens ?? []) {
    const variable = COLOR_NAMES[item.token];
    if (!variable || !/^#[\da-f]{6}$/iu.test(item.value) || colors[variable]) {
      throw new Error(`Invalid visual color token: ${item.token ?? "unknown"}`);
    }
    colors[variable] = item.value.toLowerCase();
  }
  if (Object.keys(colors).length !== Object.keys(COLOR_NAMES).length) {
    throw new Error("Missing required visual color token");
  }
  // Before anything downstream reads them: `deriveChartPalette`, `deriveDarkPalette`
  // and `deriveStatusPalette` all take their input from here, so the repaired accent
  // is the one the chart series, the dark palette and the status pills are built from.
  const repaired = repairPaletteContrast(colors, { sourceName: recommendation?.sourceName });
  const seen = new Set();
  for (const item of visualSystem.typography ?? []) {
    if (!["display", "body", "utility"].includes(item.role) || seen.has(item.role)) {
      throw new Error(`Invalid visual typography: ${item.role ?? "unknown"}`);
    }
    seen.add(item.role);
  }
  // Resolved once, then validated -- the substitute is held to the same shape rules as
  // an authored stack rather than trusted because this file inserted it.
  const backed = backedTypography(visualSystem.typography, { locale });
  const fonts = {};
  for (const [role, stack] of Object.entries(backed)) fonts[role] = compileFontStack(stack);
  if (Object.keys(fonts).length !== 3) throw new Error("Missing required visual typography");
  warnOnLopsidedCjkPairing(fonts);
  const densityKey = classifyDensity(visualSystem.density) ?? classifyDensity(visualSystem.spacing);
  const radiusKey = classifyRadius(visualSystem.radius);
  if (!densityKey && (visualSystem.density || visualSystem.spacing)) {
    process.stderr.write(
      `compile-theme: unrecognized density/spacing "${visualSystem.density ?? visualSystem.spacing}"; using spacious\n`,
    );
  }
  if (!radiusKey && visualSystem.radius) {
    process.stderr.write(
      `compile-theme: unrecognized radius "${visualSystem.radius}"; using medium\n`,
    );
  }
  const spacing = SPACING[densityKey ?? "spacious"];
  const radii = RADII[radiusKey ?? "medium"];
  return {
    ...repaired,
    "--business-font-display": fonts.display,
    "--business-font-body": fonts.body,
    "--business-font-utility": fonts.utility,
    "--business-space-inline": spacing[0],
    "--business-space-stack": spacing[1],
    "--business-space-region": spacing[2],
    "--business-radius-control": radii[0],
    "--business-radius-surface": radii[1],
    "--business-shadow-surface": "0 1px 2px rgb(0 0 0 / 0.04), 0 8px 24px rgb(0 0 0 / 0.035)",
    "--business-shadow-overlay": "0 20px 48px rgb(0 0 0 / 0.16)",
    "--business-image-fit": "cover",
    // Sharpens the prose `density` classification above with a number: the occupancy
    // ratio measured off this pack's own former visual-reference.webp before it and
    // `forge design` were removed (see `scripts/extract-reference-features.mjs`).
    // Optional -- a hand-authored `visualSystem` that never had a reference image to
    // measure simply has no `fillTarget`, and this key is omitted rather than guessed.
    ...(typeof visualSystem.fillTarget === "number"
      ? { "--business-density-fill": String(visualSystem.fillTarget) }
      : {}),
  };
}

function variableBlock(selector, variables) {
  return `${selector} {\n${Object.entries(variables)
    .map(([name, value]) => `  ${name}: ${value};`)
    .join("\n")}\n}`;
}

// Per-view chrome kept separate from the token layer so the theme block stays
// pure design tokens; both are still emitted into one business-theme.css.
//
// The two `data-entity-list-presentation="cards"` rules below are the one place this file
// scopes a shadow to a *selected* record rather than handing every card the same one.
// Sampled across all 416 packs' `elevation` field: the overwhelming majority ask for
// exactly this -- shadow reserved for the one active/current record, everything else told
// apart by border or tone. `EntityList` (`BusinessComponents/core/EntityList/index.tsx`)
// already tracks which record is active (`data-selected`/`data-selected-record-id`, added
// for a different reason -- the browser pass reading selection state); this only wires
// that existing marker into the shadow token. `[data-shell="card"]` below and
// `[data-view="KanbanBoard"] [data-record-id]` two rules down are deliberately untouched:
// the former is a View's own single outer workspace chrome, not a record, and the latter
// has no selected-state marker to key off yet -- narrowing its shadow the same way would
// leave every Kanban card with no elevation and no way to tell them apart. `:not(...)`
// rather than leaving unselected cards alone is necessary, not decorative: the shadcn
// `Card` primitive itself ships a hardcoded `shadow-sm` utility class
// (`components/ui/card.tsx`), so without a rule that explicitly overrides it, every card
// would still carry a shadow regardless of what this file compiles.
const VIEW_CHROME_CSS = `[data-app-navigation="operational-rail"] {\n  background: var(--business-rail-surface);\n  color: var(--business-rail-foreground);\n  border-color: var(--business-rail-border);\n}\n\n[data-visual-contract] [data-business-component="surface"][data-shell="card"] {\n  border-color: var(--business-color-border);\n  box-shadow: var(--business-shadow-surface);\n}\n\n[data-visual-contract] [data-entity-list-presentation="cards"] [data-record-id]:not([data-selected="true"]) {\n  box-shadow: none;\n}\n\n[data-visual-contract] [data-entity-list-presentation="cards"] [data-selected="true"] {\n  box-shadow: var(--business-shadow-surface);\n}\n\n[data-visual-contract] [data-slot="card"][data-selected="true"] {\n  box-shadow: var(--business-shadow-surface);\n}\n\n[data-visual-contract] [data-kanban-card-fields] {\n  border-left: 3px solid var(--business-color-accent);\n  background: linear-gradient(90deg, color-mix(in srgb, var(--business-color-accent) 10%, var(--business-color-surface)), var(--business-color-surface));\n}\n\n[data-visual-contract] [data-view="KanbanBoard"] {\n  align-items: start;\n  gap: var(--business-space-inline);\n  padding-bottom: 0.25rem;\n  scroll-snap-type: x proximity;\n}\n\n[data-visual-contract] [data-view="KanbanBoard"] > section {\n  min-width: 14rem;\n  min-height: 10rem;\n  padding: var(--business-space-inline);\n  border: 1px solid var(--business-color-border);\n  border-radius: var(--business-radius-surface);\n  background: color-mix(in srgb, var(--business-color-border) 16%, var(--business-color-surface));\n  scroll-snap-align: start;\n}\n\n[data-visual-contract] [data-view="KanbanBoard"] [data-record-id] {\n  border-left: 3px solid var(--business-color-accent);\n  box-shadow: var(--business-shadow-surface);\n}\n\n@media (max-width: 639px) {\n  [data-visual-contract] [data-view="KanbanBoard"] > section {\n    min-width: 100%;\n  }\n}\n`;

// A control boundary must remain visible on each surface it can occupy. Decorative
// separators have a quieter contrast target and must not determine --input.
function inputBoundaryPalette(colors, rail) {
  const surface = colors["--business-color-surface"];
  const grounds = [colors["--business-color-canvas"], surface,
    mixHex(colors["--business-color-border"], 30, surface),
    mixHex(colors["--business-color-accent"], 10, surface)];
  return {
    "--business-color-input": nudgeLightness(
      hexToHsl(colors["--business-color-border"]),
      hex => grounds.every(ground => contrastRatio(hex, ground) >= 3.05),
    ).hex,
    "--business-rail-input": nudgeLightness(
      hexToHsl(rail["--business-rail-border"]),
      hex => [rail["--business-rail-surface"], rail["--business-rail-hover"]]
        .every(ground => contrastRatio(hex, ground) >= 3.05),
    ).hex,
  };
}

/**
 * `--muted-foreground` solved against the ground it is actually read on.
 *
 * 这个 token 一直是一条固定配比 `color-mix(text 66%, surface)`。它在 `surface` 上通常
 * 过得去,而它**最常被读到的那块底不是 surface** —— 是 `--muted`(`color-mix(border 30%,
 * surface)`):每个 chip、每个 hover 行、每张列表标题旁的那句「共 N 条」。本文件第 233 行
 * 那段注释早就点名了这一对,并写着「Stated rather than enforced until it can be measured」,
 * 理由是出厂 pack 里没有调色板可以标定代价。
 *
 * 那个前提这次被绕开了:这一对的输入不是作者的调色板,而是编译出来的三个色
 * (text / surface / border),所以可以按它们的合理取值域直接扫。280 个合法三元组上量到:
 *
 *   固定 66%                     达标  54/280 (19%)
 *   固定 70% / 72% / 74%         达标 101 / 126 / 148  —— 提到 74% 也只有 53%,
 *                                而正文与 muted 的亮度差从 .152 掉到 .104
 *   调浅 `--muted` 那块底         达标 120/280 (43%),而且 24 个把底调到与 surface 无分界
 *   **按真实底色给前景加地板**    达标 **280/280**,平均亮度差 .152 -> .098,
 *                                只有 7/280 (2.5%) 被压到与正文几乎同色
 *
 * 所以固定配比是错的杠杆,不论取哪个数。地板是对的那个,代价是层级收窄,已量化在上面。
 *
 * 关键是它**只动派生色**:`--business-color-text` 一个字节不改。第 233 行拒绝的是
 * 压作者的 text(把 tob/immersive-retreat 的 #163B3E 压成 #081618,那是重画身份),
 * 这里压的是 text 混出来的那个衍生值,不是身份。
 *
 * 发成自己的 token 并在映射里带回退,和 `--business-rail-*` 一族同一个写法:
 * 没有编译主题的 app 读不到它,`color-mix` 原样生效,逐字节与从前相同。
 */
export function deriveMutedForeground(colors) {
  const surface = colors["--business-color-surface"];
  const text = colors["--business-color-text"];
  const border = colors["--business-color-border"];
  if (!surface || !text || !border) return null;
  // 它被读到的那几块底里最暗的一块。对最暗的那块达标,其余自动达标。
  const ground = mixHex(border, 30, surface);
  const base = mixHex(text, 66, surface);
  return nudgeLightness(hexToHsl(base), hex => contrastRatio(hex, ground) >= 4.55).hex;
}

export function compileThemeCss(recommendation, { locale = null } = {}) {
  // 产品说的是哪种语言 —— 字体栈要不要补一族画得出这种文字的,由它决定(见
  // `withArabicCoverage`)。缺省 `null` 时行为与从前逐字节相同。
  const variables = compileVariables(recommendation, { locale });
  const chart = deriveChartPalette(variables["--business-color-accent"]);
  const dark = deriveDarkPalette(variables);
  const darkChart = deriveChartPalette(dark["--business-color-accent"]);
  const status = deriveStatusPalette(variables);
  const darkStatus = deriveStatusPalette(dark, { dark: true });
  const rail = deriveRailPalette(variables);
  const darkRail = deriveRailPalette(dark);
  // 亮暗各解一次:这个 token 是对着**那一套**的 surface/border 求的,
  // 和 `deriveRailPalette` 被调用两次是同一个理由。
  const mutedText = deriveMutedForeground(variables);
  const darkMutedText = deriveMutedForeground(dark);
  const chartVariables = palette => Object.fromEntries(
    palette.map((value, index) => [`--chart-${index + 1}`, value]),
  );
  const statusLines = entries => Object.entries(entries)
    .map(([name, value]) => `  ${name}: ${value};`)
    .join("\n");
  // `--sidebar*` is a shadcn token family the base template's `index.css` defines
  // with its own fixed light/dark oklch greys (`:root` / `.dark`), independent of
  // this mapping -- every other shadcn token a page reaches for (`--card`,
  // `--popover`, `--accent`...) is remapped onto the pack's own colour here, but
  // this family was never added to that list. A pack whose compiled canvas is
  // itself dark (its own brand palette, not Tailwind's `.dark` class) renders every
  // surface built on `--card`/`--popover` correctly dark while the shipped
  // `<Sidebar>` primitive -- the one surface still reading the un-remapped
  // `:root` default -- stays at its literal near-white default: reported live, a
  // fully dark product with one bright white rail down the left edge. Mapped onto
  // the same business colours `--card`/`--accent`/`--border`/`--ring` already use,
  // for the same reason: any surface built from shadcn tokens should track the
  // pack's palette, not a second, unrelated grey scale.
  // `--radius` is what every shadcn primitive's `rounded-sm/md/lg/xl` actually scales
  // from (`--radius-lg: var(--radius)` and the rest offset off it, in `index.css`), and
  // it shipped fixed at `0.65rem` with no reference to the pack at all -- a pack
  // classified `sharp` (`RADII.sharp`, ~4-6px) or `soft` (~12-16px) already compiles
  // `--business-radius-control`/`-surface` correctly, but nothing before this actually
  // fed either into the token shadcn's own components read, so a "zero-radius" pack's
  // buttons, cards, dialogs and inputs kept the same fixed rounded corners as every
  // other pack. `--business-radius-control` (the smaller of the pair, closest to what
  // `--radius` itself gates) rather than `-surface`: the derived `--radius-xl` (`+4px`)
  // lands on or near `-surface` for the medium/soft buckets, close enough for the
  // sharp/small ones that nothing reads as mismatched.
  const mapping = `:root:root {\n  --background: var(--business-color-canvas);\n  --foreground: var(--business-color-text);\n  --card: var(--business-color-surface);\n  --card-foreground: var(--business-color-text);\n  --popover: var(--business-color-surface);\n  --popover-foreground: var(--business-color-text);\n  --primary: var(--business-color-accent);\n  --primary-foreground: var(--business-color-surface);\n  --secondary: color-mix(in srgb, var(--business-color-accent) 10%, var(--business-color-surface));\n  --secondary-foreground: var(--business-color-text);\n  --muted: color-mix(in srgb, var(--business-color-border) 30%, var(--business-color-surface));\n  --muted-foreground: var(--business-color-muted-text, color-mix(in srgb, var(--business-color-text) 66%, var(--business-color-surface)));\n  --accent: color-mix(in srgb, var(--business-color-accent) 10%, var(--business-color-surface));\n  --accent-foreground: var(--business-color-text);\n  --border: var(--business-color-border);\n  --input: var(--business-color-input);\n  --ring: var(--business-color-accent);\n  --radius: var(--business-radius-control);\n  --sidebar: var(--business-color-surface);\n  --sidebar-foreground: var(--business-color-text);\n  --sidebar-primary: var(--business-color-accent);\n  --sidebar-primary-foreground: var(--business-color-surface);\n  --sidebar-accent: color-mix(in srgb, var(--business-color-accent) 10%, var(--business-color-surface));\n  --sidebar-accent-foreground: var(--business-color-text);\n  --sidebar-border: var(--business-color-border);\n  --sidebar-ring: var(--business-color-accent);\n${chart
    .map((value, index) => `  --chart-${index + 1}: ${value};`)
    .join("\n")}\n${statusLines(status)}\n}`;
  const darkBlock = variableBlock(":root:root.dark", {
    ...dark,
    ...inputBoundaryPalette(dark, darkRail),
    ...chartVariables(darkChart),
    ...darkStatus,
    ...darkRail,
    ...(darkMutedText ? { "--business-color-muted-text": darkMutedText } : {}),
    "--business-shadow-surface": "0 1px 2px rgb(0 0 0 / 0.5), 0 8px 24px rgb(0 0 0 / 0.45)",
    "--business-shadow-overlay": "0 20px 48px rgb(0 0 0 / 0.7)",
  });
  const body = `body {\n  background: var(--business-color-canvas);\n  color: var(--business-color-text);\n  font-family: var(--business-font-body);\n  font-variant-numeric: tabular-nums;\n}`;
  return `${variableBlock(":root", { ...variables, ...rail, ...inputBoundaryPalette(variables, rail),
    ...(mutedText ? { "--business-color-muted-text": mutedText } : {}) })}\n\n${mapping}\n\n${darkBlock}\n\n${body}\n\n${VIEW_CHROME_CSS}`;
}

// The compiled theme maps each business token onto a shadcn variable, so every
// literal a slice hardcodes has an exact utility class that means the same thing.
// A gate that says only "use the theme tokens" makes the reader rediscover this
// table; naming the class turns the repair into a substitution.
export const BUSINESS_TOKEN_UTILITIES = {
  canvas: { variable: "--background", utility: "bg-background" },
  surface: { variable: "--card", utility: "bg-card" },
  text: { variable: "--foreground", utility: "text-foreground" },
  accent: { variable: "--primary", utility: "bg-primary / text-primary" },
  border: { variable: "--border", utility: "border-border" },
};
