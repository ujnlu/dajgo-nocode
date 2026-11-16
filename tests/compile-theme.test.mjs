import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyDensity,
  classifyRadius,
  compileFontLinks,
  compileThemeCss,
  deriveChartPalette,
  deriveDarkPalette,
  deriveRailPalette,
  deriveStatusPalette,
  repairPaletteContrast,
} from '../packages/shared/scripts/compile-theme.mjs';

const recommendation = {
  visualSystem: {
    colorTokens: [
      { token: 'canvas', value: '#f5f3ee' },
      { token: 'surface', value: '#ffffff' },
      { token: 'text', value: '#1f2a24' },
      { token: 'accent', value: '#0f766e' },
      { token: 'border', value: '#d8d3c8' },
    ],
    typography: [
      { role: 'display', family: '"IBM Plex Sans", "Segoe UI", sans-serif' },
      { role: 'body', family: 'sans' },
      { role: 'utility', family: '"IBM Plex Mono", Menlo, monospace' },
    ],
    density: 'compact density, adjusted by task importance instead of uniform card spacing.',
    radius: 'Use restrained radii on controls and drawers; keep tables, timelines, and queues structurally crisp.',
  },
};

test('edit and delete text follow actual light and dark surfaces, independently of the mode class', () => {
  for (const colors of [
    { '--business-color-accent': '#b0ff59', '--business-color-surface': '#111c1d', '--business-color-canvas': '#070d0e', '--business-color-border': '#36464a', '--business-color-text': '#edf8f4' },
    { '--business-color-accent': '#0f766e', '--business-color-surface': '#ffffff', '--business-color-canvas': '#f5f3ee', '--business-color-border': '#d8d3c8', '--business-color-text': '#1f2a24' },
  ]) {
    for (const dark of [false, true]) {
      const palette = dark ? deriveDarkPalette(colors) : colors;
      const tokens = deriveStatusPalette(palette, { dark });
      const surface = palette['--business-color-surface'];
      const grounds = [surface, palette['--business-color-canvas'],
        mixHex(palette['--business-color-border'], 30, surface),
        mixHex(palette['--business-color-accent'], 10, surface),
        mixHex(tokens['--destructive'], 10, surface)];
      for (const key of ['--action-edit', '--action-delete']) {
        assert.match(tokens[key] ?? '', /^#[\da-f]{6}$/u, `${key} needs a compiled palette value`);
        for (const ground of grounds) assert.ok(contrastRatio(tokens[key], ground) >= 4.5,
          `${key} ${tokens[key]} on ${ground} must remain readable (${dark ? 'dark mode' : 'authored mode'})`);
      }
    }
  }
  const css = compileThemeCss(recommendation);
  const [normal, dark] = css.split(':root:root.dark');
  for (const scope of [normal, dark]) {
    assert.match(scope, /--action-edit: #[\da-f]{6};/u);
    assert.match(scope, /--action-delete: #[\da-f]{6};/u);
  }
});

test('prose density and radius wording classifies instead of silently defaulting', () => {
  assert.equal(classifyDensity(recommendation.visualSystem.density), 'compact');
  assert.equal(classifyDensity('spacious density, adjusted by task importance instead of uniform card spacing.'), 'spacious');
  assert.equal(classifyDensity('compact operational density with clear row grouping and a larger active-record region.'), 'compact');
  assert.equal(classifyDensity('Use generous narrative spacing around key content, then tighten repeated catalog metadata.'), 'spacious');
  assert.equal(classifyRadius(recommendation.visualSystem.radius), 'small');
  assert.equal(classifyRadius('Use restrained rounding that supports the brand without making every region a floating card.'), 'medium');
  assert.equal(classifyRadius('totally novel wording'), null);
  assert.equal(classifyDensity('首页疏朗、brief 紧凑。'), 'spacious');
  assert.equal(classifyDensity('目录中高密度但有清晰分组。'), 'compact');
  assert.equal(classifyRadius('6px 通行证，2px 议程条'), 'small');
  assert.equal(classifyRadius('近乎零圆角，表单控件仅 2px。'), 'sharp');
  assert.equal(classifyRadius('Use 8-pixel lesson panes and 4-pixel timeline markers; avoid a field of floating cards.'), 'small');
  assert.equal(classifyRadius('10px。'), 'medium');
});

test('chart palette derives five distinct brand-anchored colors from the accent', () => {
  const palette = deriveChartPalette('#0f766e');
  assert.equal(palette.length, 5);
  assert.equal(palette[0], '#0f766e');
  assert.equal(new Set(palette).size, 5);
  for (const value of palette) assert.match(value, /^#[\da-f]{6}$/u);
});

test('dark palette keeps accent legible on a dark canvas', () => {
  const dark = deriveDarkPalette({
    '--business-color-canvas': '#f5f3ee',
    '--business-color-surface': '#ffffff',
    '--business-color-text': '#1f2a24',
    '--business-color-accent': '#0f766e',
    '--business-color-border': '#d8d3c8',
  });
  assert.match(dark['--business-color-canvas'], /^#[\da-f]{6}$/u);
  assert.notEqual(dark['--business-color-canvas'], '#f5f3ee');
  assert.notEqual(dark['--business-color-accent'], dark['--business-color-canvas']);
});

// The dark accent is `bg-primary` under `text-primary-foreground` (which maps to
// the surface token) and every `text-primary` link. It used to be a fixed
// lightness floor of 0.62, which is a lightness, not a luminance: across the 416
// shipped packs that floor cleared 4.5:1 for every yellow/green/cyan accent and
// missed for 66 blue, magenta-red and violet ones, worst 2.82:1. The assertion is
// the measured ratio on the hues that failed, not that the value merely changed.
const relativeLuminance = (hex) => {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (c) => {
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

test('the dark accent is solved against the dark surface, not floored at a lightness', () => {
  // One accent per hue band, including the four that the old floor could not
  // reach: blue, indigo, violet and magenta-red.
  const accents = [
    '#3b5bdb', '#4c6ef5', '#5f3dc4', '#c2255c', '#e03131', '#d6336c',
    '#0f766e', '#2f6f5b', '#1098ad', '#f59f00', '#74b816', '#7048e8',
  ];
  for (const accent of accents) {
    const dark = deriveDarkPalette({
      '--business-color-canvas': '#f5f3ee',
      '--business-color-surface': '#ffffff',
      '--business-color-text': '#1f2a24',
      '--business-color-accent': accent,
      '--business-color-border': '#d8d3c8',
    });
    const ratio = contrastRatio(dark['--business-color-surface'], dark['--business-color-accent']);
    assert.ok(
      ratio >= 4.5,
      `dark accent for ${accent} reads ${ratio.toFixed(2)}:1 against the dark surface, below 4.5:1`,
    );
  }
});

test('an accent that already clears the dark threshold keeps its exact colour', () => {
  // The solve only ever raises lightness, and only when it has to: 350 of the 416
  // shipped packs are unaffected by it. A change that repainted those would be a
  // regression even though every ratio still passed.
  const colors = {
    '--business-color-canvas': '#f5f3ee',
    '--business-color-surface': '#ffffff',
    '--business-color-text': '#1f2a24',
    '--business-color-accent': '#0f766e',
    '--business-color-border': '#d8d3c8',
  };
  const dark = deriveDarkPalette(colors);
  // The exact byte-for-byte value the fixed floor produced for this teal, pinned
  // so a future change to the solve cannot quietly restyle the majority of packs.
  assert.equal(dark['--business-color-accent'], '#53e9dd');
});

test('font links load Google-served families and skip system stacks', () => {
  const links = compileFontLinks(recommendation);
  assert.equal(links.length, 3);
  const stylesheet = links[2];
  assert.match(stylesheet, /fonts\.googleapis\.com\/css2\?/u);
  assert.match(stylesheet, /family=IBM\+Plex\+Sans:wght@/u);
  assert.match(stylesheet, /family=IBM\+Plex\+Mono:wght@/u);
  assert.doesNotMatch(stylesheet, /Segoe/u);
  const systemOnly = {
    visualSystem: {
      ...recommendation.visualSystem,
      typography: [
        { role: 'display', family: 'sans' },
        { role: 'body', family: 'sans' },
        { role: 'utility', family: 'mono' },
      ],
    },
  };
  assert.deepEqual(compileFontLinks(systemOnly), []);
});

test('a single-static-weight family is requested at its own weight, not the role default', () => {
  // Google's css2 API does not degrade an unavailable weight to the family's nearest
  // one -- it drops the family's `@font-face` rule entirely, so the font silently
  // never loads and the stack falls through to whatever comes after it. These four
  // ship one static weight (400) each; the `display` role's default weights are
  // 500/600/700/800, none of which any of them has -- confirmed live against every
  // family in `GOOGLE_FONT_FAMILIES`, and two of these four were already in use as
  // `display` on shipped packs (`Archivo Black`, `Bebas Neue`) and silently never
  // loading. `family=<name>:wght@500;600;700;800` alongside a valid family returns
  // zero rules for each of them; `family=<name>:wght@400` returns one.
  for (const family of ['Archivo Black', 'Bebas Neue', 'DM Serif Display', 'Ma Shan Zheng']) {
    const singleWeight = {
      visualSystem: {
        ...recommendation.visualSystem,
        typography: [
          { role: 'display', family: `"${family}", "Noto Sans SC", sans-serif` },
          { role: 'body', family: recommendation.visualSystem.typography[1].family },
          { role: 'utility', family: recommendation.visualSystem.typography[2].family },
        ],
      },
    };
    const stylesheet = compileFontLinks(singleWeight).at(-1);
    const escaped = family.replaceAll(' ', '\\+');
    assert.match(
      stylesheet,
      new RegExp(`family=${escaped}:wght@400(?:&|$)`, 'u'),
      `${family} should be requested at weight 400`,
    );
    assert.doesNotMatch(
      stylesheet,
      new RegExp(`family=${escaped}:wght@[^4]`, 'u'),
      `${family} should not be requested at any weight other than 400`,
    );
  }
});

test('a display-only or body-only CJK typeface warns about the lopsided pairing', () => {
  // The `toc-restaurant` incident this test locks in: a pack named `Ma Shan Zheng` (a
  // brush-calligraphy face) for `display` but left `body` on a Latin-only stack, so
  // Chinese body text fell through to whatever the OS ships (PingFang SC on Mac) --
  // disconnected from the deliberately artistic heading. An audit of the shipped
  // IndustryPacks library found the same asymmetry, in both directions, on ~25% of
  // packs, so this is compiled generically rather than special-cased to one pack.
  //
  // The silent side names no Chinese family at all, which is now the only shape that
  // reaches this warning. A stack that names `PingFang SC` used to be silent too -- the
  // face is macOS-only and nothing fetches it -- and `withBackedCjk` repairs exactly
  // that case, so a fixture written that way no longer warns because it is no longer
  // lopsided. What is left is the case the compiler deliberately will not touch: adding
  // a Chinese family where the author named none would be a decision, not a repair.
  const captured = [];
  const originalWrite = process.stderr.write;
  process.stderr.write = message => { captured.push(message); return true; };
  try {
    const displayOnly = {
      visualSystem: {
        ...recommendation.visualSystem,
        typography: [
          { role: 'display', family: '"DM Sans", "Manrope", "Ma Shan Zheng", "Noto Sans SC", sans-serif' },
          { role: 'body', family: '"Gill Sans", "Avenir Next", sans-serif' },
          { role: 'utility', family: recommendation.visualSystem.typography[2].family },
        ],
      },
    };
    compileThemeCss(displayOnly);
    assert.equal(captured.length, 1);
    assert.match(captured[0], /"display" names a real CJK typeface \("Ma Shan Zheng"\) but "body" does not/u);

    captured.length = 0;
    const bodyOnly = {
      visualSystem: {
        ...recommendation.visualSystem,
        typography: [
          { role: 'display', family: '"Charter", "Georgia", serif' },
          { role: 'body', family: '"Source Sans 3", "Noto Sans SC", sans-serif' },
          { role: 'utility', family: recommendation.visualSystem.typography[2].family },
        ],
      },
    };
    compileThemeCss(bodyOnly);
    assert.equal(captured.length, 1);
    assert.match(captured[0], /"body" names a real CJK typeface \("Noto Sans SC"\) but "display" does not/u);

    captured.length = 0;
    const paired = {
      visualSystem: {
        ...recommendation.visualSystem,
        typography: [
          { role: 'display', family: '"DM Sans", "Manrope", "Ma Shan Zheng", "Noto Sans SC", sans-serif' },
          { role: 'body', family: '"Gill Sans", "Avenir Next", "Noto Serif SC", serif' },
          { role: 'utility', family: recommendation.visualSystem.typography[2].family },
        ],
      },
    };
    compileThemeCss(paired);
    assert.deepEqual(captured, [], 'both roles naming a CJK typeface should not warn');

    captured.length = 0;
    compileThemeCss(recommendation);
    assert.deepEqual(captured, [], 'an all-Latin product with no CJK anywhere has nothing to pair');
  } finally {
    process.stderr.write = originalWrite;
  }
});

test('compiled theme css themes charts, dark mode, and keeps the token contract', () => {
  const css = compileThemeCss(recommendation);
  assert.match(css, /--business-color-accent: #0f766e;/u);
  assert.match(css, /--chart-1: #0f766e;/u);
  assert.match(css, /--chart-5: #[\da-f]{6};/u);
  assert.match(css, /:root:root\.dark \{/u);
  assert.match(css, /--business-space-inline: 0\.5rem;/u);
  assert.match(css, /--business-radius-control: 0\.375rem;/u);
  assert.match(css, /\[data-view="KanbanBoard"\]/u);
  assert.match(css, /font-variant-numeric: tabular-nums;/u);
});

// Sampled all 416 packs' `elevation` field: the overwhelming majority reserve shadow for
// the one active/current record, everything else told apart by border or tone -- but the
// compiled CSS gave every `EntityList` card the same shadow regardless (partly this file's
// own `[data-shell="card"]` rule, partly the shadcn `Card` primitive's own hardcoded
// `shadow-sm`, which neither this file nor a pack's own compiled tokens can see). Only
// `EntityList`'s card presentation is narrowed -- it already tracks the selected record
// (`data-selected`) for an unrelated reason (the browser pass reading selection state) --
// not `[data-shell="card"]` (a View's own single outer workspace chrome, not a record) or
// Kanban (no selected-state marker to key off yet).
test('a card in an EntityList only carries elevation while it is the selected record', () => {
  const css = compileThemeCss(recommendation);
  assert.match(
    css,
    /\[data-entity-list-presentation="cards"\] \[data-record-id\]:not\(\[data-selected="true"\]\) \{\n\s*box-shadow: none;/u,
    'an unselected EntityList card is not told to override the shadcn Card primitive\'s own shadow-sm',
  );
  assert.match(
    css,
    /\[data-entity-list-presentation="cards"\] \[data-selected="true"\] \{\n\s*box-shadow: var\(--business-shadow-surface\);/u,
    'the selected EntityList card is not wired to the pack\'s own compiled shadow token',
  );
  // Untouched: the View-level workspace card and Kanban's per-record shadow are
  // deliberately out of scope for this pass, not silently narrowed along with EntityList.
  assert.match(css, /\[data-business-component="surface"\]\[data-shell="card"\] \{\n\s*border-color: var\(--business-color-border\);\n\s*box-shadow: var\(--business-shadow-surface\);/u);
  assert.match(css, /\[data-view="KanbanBoard"\] \[data-record-id\] \{\n\s*border-left: 3px solid var\(--business-color-accent\);\n\s*box-shadow: var\(--business-shadow-surface\);/u);
});

// `--business-status-success-background` and its eleven siblings had no compiled value
// at all before this: the template's own index.css declares them once, hard-coded to
// `var(--color-emerald-50)` / `var(--color-blue-800)` / etc, so every generated app's
// status pills read as the same fixed Tailwind swatch regardless of the pack's own
// palette -- a real screenshot showed a muted, restrained pack next to a bright stock-green
// "已发布" pill that had no relationship to anything else on the page. `:root:root` beats
// the template's plain `:root` on specificity, so a compiled value here is what wins.
test('status pills carry the pack\'s own saturation register, not a fixed Tailwind swatch', () => {
  const muted = {
    visualSystem: {
      ...recommendation.visualSystem,
      colorTokens: recommendation.visualSystem.colorTokens.map(
        token => (token.token === 'accent' ? { ...token, value: '#8a6f5c' } : token),
      ),
    },
  };
  const vivid = {
    visualSystem: {
      ...recommendation.visualSystem,
      colorTokens: recommendation.visualSystem.colorTokens.map(
        token => (token.token === 'accent' ? { ...token, value: '#e0243c' } : token),
      ),
    },
  };
  const hex = /^#[\da-f]{6}$/u;
  const mutedStatus = deriveStatusPalette({ '--business-color-accent': '#8a6f5c' });
  const vividStatus = deriveStatusPalette({ '--business-color-accent': '#e0243c' });
  for (const value of Object.values(mutedStatus)) assert.match(value, hex);
  // Same semantic hue family (still reads as green/blue/amber/red) — a muted pack does
  // not turn "success" into some other colour — but a visibly different saturation
  // register from a vivid one, so it is not the same fixed swatch either.
  assert.notEqual(mutedStatus['--business-status-success-background'], vividStatus['--business-status-success-background']);
  assert.notEqual(mutedStatus['--business-status-danger-foreground'], vividStatus['--business-status-danger-foreground']);
  // Never the literal Tailwind stock swatch the template's own base index.css falls
  // back to when nothing compiled overrides it.
  const stockEmerald50 = '#ecfdf5';
  assert.notEqual(mutedStatus['--business-status-success-background'].toLowerCase(), stockEmerald50);

  const css = compileThemeCss(muted);
  assert.match(css, /--business-status-success-background: #[\da-f]{6};/u);
  assert.match(css, /--business-status-danger-foreground: #[\da-f]{6};/u);
  // Compiled into the same `:root:root` / `:root:root.dark` blocks the rest of the
  // token contract uses, so specificity beats the template's plain `:root` fallback.
  const [light, darkBlock] = css.split(':root:root.dark');
  assert.match(light, /--business-status-info-border: #[\da-f]{6};/u);
  assert.match(darkBlock, /--business-status-info-border: #[\da-f]{6};/u);
});

test('the destructive token reads in all three of the places a page paints it', () => {
  // A constant lightness is not a constant contrast. Both values were constants
  // (0.5 light, 0.62 dark), and the token was solved for exactly one of its three
  // readings -- the label on the fill. It is also `text-destructive` (every
  // validation message, every required-field asterisk, the destructive Alert,
  // ErrorBoundary, the delete item in dropdown/context/menubar, the outline delete
  // button) and `aria-invalid:border-destructive`. Corpus-wide it failed as text on
  // 369 of 416 packs against the light canvas and on all 416 against the dark
  // surface; a browser found the delete button at 3.88:1.
  //
  // Sweep the whole accent-saturation range the function clamps to, in both modes,
  // and read every ratio off the emitted hex.
  for (const dark of [false, true]) {
    for (let s = 0; s <= 100; s += 4) {
      // A near-grey accent clamps up to 0.35 and a vivid one clamps down to 0.8;
      // sweeping the red channel walks the saturation range across both clamps rather
      // than assuming where they bite.
      const value = 0x80 + Math.round((s / 100) * 0x7f);
      const accentHex = `#${value.toString(16).padStart(2, '0')}2040`;
      const surface = dark ? '#1b1d1d' : '#ffffff';
      const canvas = dark ? '#111413' : '#f5f3ee';
      const entries = deriveStatusPalette(
        {
          '--business-color-accent': accentHex,
          '--business-color-surface': surface,
          '--business-color-canvas': canvas,
        },
        { dark },
      );
      const token = entries['--destructive'];
      const label = entries['--destructive-foreground'];
      const where = `${dark ? 'dark' : 'light'} accent ${accentHex}`;

      // 1. as text, on both grounds `text-destructive` can land on
      for (const [name, ground] of [['canvas', canvas], ['surface', surface]]) {
        const ratio = contrastRatio(token, ground);
        assert.ok(ratio >= 4.5, `${where}: token ${token} as text on ${name} ${ground} is ${ratio.toFixed(2)}:1`);
      }

      // 2. as a fill under its own label -- and in dark mode the painted fill is
      // NOT the token: `button.tsx` composites it as `dark:bg-destructive/60`, so
      // asserting on the raw token here would be asserting on a colour the page
      // never paints.
      for (const ground of [surface, canvas]) {
        const fill = dark ? mixHex(token, 60, ground) : token;
        const ratio = contrastRatio(label, fill);
        assert.ok(ratio >= 4.5, `${where}: label ${label} on painted fill ${fill} is ${ratio.toFixed(2)}:1`);
      }

      // 3. as a border -- `aria-invalid:border-destructive` is a non-text UI
      // component, so 3:1, and the text solve above already carries it.
      assert.ok(contrastRatio(token, surface) >= 3, `${where}: border ${token} on ${surface}`);
    }
  }
});

test('a pack whose own ground is near-black gets a light fill and a dark label', () => {
  // 87 of the 416 packs author a near-black canvas in *light* mode, so "light mode
  // means a light ground" is wrong for a fifth of the corpus and the fill has to go
  // the other way. The label follows it, which is only possible because
  // `button.tsx` / `badge.tsx` read `text-destructive-foreground` rather than a
  // hardcoded `text-white` -- with the hardcoding there is no lightness that is both
  // a dark fill under white and a light text on a dark page.
  const dark = deriveStatusPalette({
    '--business-color-accent': '#B9F227',
    '--business-color-canvas': '#050806',
    '--business-color-surface': '#101611',
  });
  const light = deriveStatusPalette({
    '--business-color-accent': '#0f766e',
    '--business-color-canvas': '#f5f3ee',
    '--business-color-surface': '#ffffff',
  });
  const lum = relativeLuminance;
  // near-black ground: the fill is lighter than the one a white ground gets, and the
  // label is dark rather than the near-white every other pack ships
  assert.ok(lum(dark['--destructive']) > lum(light['--destructive']));
  assert.ok(lum(dark['--destructive-foreground']) < 0.1, `label ${dark['--destructive-foreground']} should be dark`);
  assert.ok(lum(light['--destructive-foreground']) > 0.8, `label ${light['--destructive-foreground']} should be near-white`);
});

test('a caller that supplies no surface still gets a legible destructive pair', () => {
  // The function's only required input is the accent; `compileThemeCss` hands it the
  // full variables object, but a partial one must keep working. Without a ground the
  // text constraint is unknowable, so it is dropped -- the label must not be.
  for (const dark of [false, true]) {
    const entries = deriveStatusPalette({ '--business-color-accent': '#2f6f5b' }, { dark });
    assert.match(entries['--destructive'], /^#[\da-f]{6}$/u);
    assert.ok(contrastRatio(entries['--destructive-foreground'], entries['--destructive']) >= 4.5);
  }
});

// hex -> HSL, so the "lightness only" assertion below can read the axes the solve
// promises not to touch. compile-theme keeps its own copy private.
const hexToHsl = hex => {
  const v = Number.parseInt(hex.slice(1), 16);
  const r = ((v >> 16) & 0xff) / 255;
  const g = ((v >> 8) & 0xff) / 255;
  const b = (v & 0xff) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) : max === g ? ((b - r) / d + 2) : ((r - g) / d + 4);
  return { h: h * 60, s, l };
};

// `color-mix(in srgb, a P%, b)`, so a test asserts on the colour the browser
// actually paints. Four of the pairs below are read through `--muted-foreground`,
// which is a mix, and one through `--muted`, which is a mix of a mix.
const mixHex = (a, percent, b) => {
  const parse = hex => {
    const v = Number.parseInt(hex.slice(1), 16);
    return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
  };
  const [ar, ag, ab] = parse(a);
  const [br, bg, bb] = parse(b);
  const w = percent / 100;
  const byte = (x, y) => Math.round(x * w + y * (1 - w)).toString(16).padStart(2, '0');
  return `#${byte(ar, br)}${byte(ag, bg)}${byte(ab, bb)}`;
};

// Every text pair the shipped `:root:root` mapping produces, named by the class
// that reads it. Written once so the light solve and the dark solve are held to
// the same list rather than to two lists that drift.
function textPairs({ canvas, surface, text, accent, border }) {
  const muted = mixHex(border, 30, surface);
  const mutedFg = mixHex(text, 66, surface);
  const wash = mixHex(accent, 10, surface);
  return {
    'body-text': [text, canvas],                       // text-foreground on bg-background
    'card-text': [text, surface],                      // text-card-foreground on bg-card
    'muted-on-canvas': [mutedFg, canvas],              // text-muted-foreground
    'muted-on-surface': [mutedFg, surface],
    'table-head': [mutedFg, mixHex(muted, 50, surface)], // TableHead: bg-muted/50
    'secondary-label': [text, wash],                   // text-secondary-foreground on bg-secondary
    'primary-label': [surface, accent],                // bg-primary + --primary-foreground = surface
    'link-text': [accent, surface],                    // text-primary
    'accent-on-wash': [accent, wash],                  // text-primary on bg-accent / bg-secondary
  };
}
const paletteOf = colors => ({
  canvas: colors['--business-color-canvas'],
  surface: colors['--business-color-surface'],
  text: colors['--business-color-text'],
  accent: colors['--business-color-accent'],
  border: colors['--business-color-border'],
});

test('an authored palette is repaired until every text pair a page paints clears 4.5:1', () => {
  // tob/aquaculture-pond-operations exactly as it ships. Chosen because a browser
  // measured this one: swapping it into a running generated app and reading
  // getComputedStyle off four real primary buttons gave 2.73:1 -- the same number
  // `primary-label` reports below, which is what makes the arithmetic here
  // trustworthy as a stand-in for the page.
  const authored = {
    '--business-color-canvas': '#DDECE8',
    '--business-color-surface': '#F4F8F5',
    '--business-color-text': '#163B3E',
    '--business-color-accent': '#E27C3E',
    '--business-color-border': '#83A9A5',
  };
  const before = textPairs(paletteOf(authored));
  assert.ok(
    contrastRatio(...before['primary-label']) < 3,
    'the authored palette is supposed to be one of the broken ones; if this now passes, pick another',
  );

  const repaired = repairPaletteContrast(authored);
  for (const [name, [fg, bg]] of Object.entries(textPairs(paletteOf(repaired)))) {
    const ratio = contrastRatio(fg, bg);
    assert.ok(ratio >= 4.5, `${name} reads ${ratio.toFixed(2)}:1 after the repair, below 4.5:1`);
  }
  // The border is not text, so it answers to the 3:1 non-text rule; the repair
  // only has to keep it distinguishable from the surface it separates.
  assert.ok(contrastRatio(repaired['--business-color-border'], repaired['--business-color-surface']) >= 1.45);
});

test('a palette that already reads is returned byte for byte', () => {
  // 73 of the 416 shipped packs come through untouched. tob/contingent-workforce-operations
  // is one: a repair that repainted it would be a regression even though every
  // ratio still passed, because the pack's own authored colour is the design.
  const authored = {
    '--business-color-canvas': '#f1f3f4',
    '--business-color-surface': '#ffffff',
    '--business-color-text': '#18242b',
    '--business-color-accent': '#355b73',
    '--business-color-border': '#c9d1d5',
  };
  assert.deepEqual(repairPaletteContrast(authored), authored);
});

test('the repair moves lightness only, never hue and never saturation', () => {
  // The point of solving rather than substituting: the pack's colour identity is
  // its hue and its saturation, and those survive. Across all 416 packs no
  // saturation moves by more than 0.02 and one hue moves 1.57 degrees, at s=0.10
  // where a byte of rounding is a degree.
  const authored = {
    '--business-color-canvas': '#DDECE8',
    '--business-color-surface': '#F4F8F5',
    '--business-color-text': '#163B3E',
    '--business-color-accent': '#E27C3E',
    '--business-color-border': '#83A9A5',
  };
  const repaired = repairPaletteContrast(authored);
  for (const token of ['text', 'accent', 'border']) {
    const key = `--business-color-${token}`;
    const from = hexToHsl(authored[key]);
    const to = hexToHsl(repaired[key]);
    const hueGap = Math.min(Math.abs(to.h - from.h), 360 - Math.abs(to.h - from.h));
    assert.ok(hueGap <= 2, `${token} hue moved ${hueGap.toFixed(2)} degrees`);
    assert.ok(Math.abs(to.s - from.s) <= 0.02, `${token} saturation moved ${(to.s - from.s).toFixed(3)}`);
  }
  assert.notEqual(repaired['--business-color-accent'], authored['--business-color-accent']);
});

test('a palette whose two grounds contradict each other is reported, not repainted', () => {
  // toc/toc-immersive-retreat-booking authors a near-black canvas and a cream
  // surface under one near-white text colour. No single text colour reads on both
  // -- the contract has one text token and the palette wants two. Repainting it
  // would drag the whole design toward one ground; the honest answer is to ship
  // what the author wrote and say so.
  const authored = {
    '--business-color-canvas': '#18251e',
    '--business-color-surface': '#e7e2d3',
    '--business-color-text': '#f2eedf',
    '--business-color-accent': '#c9a227',
    '--business-color-border': '#3c4a41',
  };
  const warnings = [];
  const write = process.stderr.write.bind(process.stderr);
  process.stderr.write = chunk => { warnings.push(String(chunk)); return true; };
  let repaired;
  try {
    repaired = repairPaletteContrast(authored, { sourceName: 'toc/toc-immersive-retreat-booking' });
  } finally {
    process.stderr.write = write;
  }
  const warning = warnings.join('');
  assert.match(warning, /toc-immersive-retreat-booking/u);
  assert.match(warning, /#18251e/u);
  assert.match(warning, /#e7e2d3/u);
  assert.equal(repaired['--business-color-text'], authored['--business-color-text']);
});

test('the dark border stays visible against the dark surface it separates', () => {
  // Same fixed-lightness trap as the dark accent, one token over: the dark border
  // used to ship at a flat l:0.28 whatever the hue, and toc/whimsical-event-landing's
  // lilac border landed at 1.38:1 on its own dark surface. One pack is not a
  // crisis; assuming a ratio where it can be solved is.
  const palettes = [
    { '--business-color-canvas': '#fff5d7', '--business-color-surface': '#fffdf6', '--business-color-text': '#33294a', '--business-color-accent': '#e84d7a', '--business-color-border': '#c8aee3' },
    { '--business-color-canvas': '#f2efdf', '--business-color-surface': '#fffdf0', '--business-color-text': '#111111', '--business-color-accent': '#f2b705', '--business-color-border': '#111111' },
    { '--business-color-canvas': '#f5f3ee', '--business-color-surface': '#ffffff', '--business-color-text': '#1f2a24', '--business-color-accent': '#0f766e', '--business-color-border': '#d8d3c8' },
  ];
  for (const colors of palettes) {
    const dark = deriveDarkPalette(colors);
    const ratio = contrastRatio(dark['--business-color-border'], dark['--business-color-surface']);
    assert.ok(
      ratio >= 1.45,
      `dark border for ${colors['--business-color-border']} reads ${ratio.toFixed(2)}:1 against ${dark['--business-color-surface']}`,
    );
  }
});

test('the accent reads on its own 10% wash, in both modes', () => {
  // `--accent` and `--secondary` both map to color-mix(accent 10%, surface), and
  // the shipped chips, badges and selected rows pair that wash with text-primary.
  // It is a stricter constraint than the accent on the untinted surface -- a
  // colour read against a ground tinted 10% toward itself has to go further --
  // and both solvers satisfied only the looser one until a browser measured a
  // real chip on a real page at 4.03:1 with the untinted pair passing.
  const accents = ['#0f766e', '#E27C3E', '#3b5bdb', '#c2255c', '#f2b705', '#74b816', '#7048e8', '#1098ad'];
  for (const accent of accents) {
    const authored = {
      '--business-color-canvas': '#f5f3ee',
      '--business-color-surface': '#ffffff',
      '--business-color-text': '#1f2a24',
      '--business-color-accent': accent,
      '--business-color-border': '#d8d3c8',
    };
    const light = paletteOf(repairPaletteContrast(authored));
    const lightRatio = contrastRatio(light.accent, mixHex(light.accent, 10, light.surface));
    assert.ok(lightRatio >= 4.5, `light accent ${accent} on its own wash reads ${lightRatio.toFixed(2)}:1`);

    const dark = paletteOf(deriveDarkPalette(repairPaletteContrast(authored)));
    const darkRatio = contrastRatio(dark.accent, mixHex(dark.accent, 10, dark.surface));
    assert.ok(darkRatio >= 4.5, `dark accent ${accent} on its own wash reads ${darkRatio.toFixed(2)}:1`);
  }
});

// The current-page destination is painted `--business-rail-accent` on
// `--business-rail-active`, and `active` is the rail surface tinted toward the accent —
// so solving the accent against `surface` solves it against a ground it is never painted
// on. Measured before the fix, over the 354 packs in `precomputed/packs` that carry a
// palette, both schemes each: 301 of 708 put that label below WCAG AA, worst 3.63:1, and
// it is on every page of every one of those products. A running app read 3.74:1 for
// #7077d6 on #25263a, the number the arithmetic predicts for that pack.
//
// Asserted at the pair, not at the token: the failure was never a token being wrong on
// its own, it was two tokens that only disagree where they meet.
test('the current-page nav label reads on the row it is painted on', () => {
  const luminance = hex => {
    const [r, g, b] = [1, 3, 5]
      .map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
      .map(value => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [x, y] = [luminance(a), luminance(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };

  // Two light palettes: one whose rail sits a step below a warm canvas, and one whose
  // authored accent is close to the plane it will sit on.
  for (const colors of [
    {
      '--business-color-canvas': '#f5f3ee', '--business-color-surface': '#ffffff',
      '--business-color-text': '#1f2a24', '--business-color-accent': '#0f766e',
      '--business-color-border': '#d8d3c8',
    },
    {
      '--business-color-canvas': '#f5f5f7', '--business-color-surface': '#ffffff',
      '--business-color-text': '#24242e', '--business-color-accent': '#5961cf',
      '--business-color-border': '#d5d5dd',
    },
  ]) {
    const rail = deriveRailPalette(colors);
    const onActive = ratio(rail['--business-rail-accent'], rail['--business-rail-active']);
    const onSurface = ratio(rail['--business-rail-accent'], rail['--business-rail-surface']);
    assert.ok(onActive >= 4.5,
      `current-page label reads ${onActive.toFixed(2)}:1 on ${rail['--business-rail-active']}`);
    // And the plane it was already solved against has not been given up to buy that.
    assert.ok(onSurface >= 4.5,
      `rail accent reads ${onSurface.toFixed(2)}:1 on the rail plane itself`);
  }
});

// The rail follows the page's scheme. It was solved to ink on every palette, so a light
// product wore a near-black column down its left edge and the theme switch only ever
// repainted the page beside it — light page, dark rail; dark page, same dark rail.
// Reported from a running app in the light scheme: 「左边黑色 右边白色 太难看了 最好一致」.
//
// Asserted at the side, not at a hex: a light canvas gets a rail on the light side of
// mid-grey and one step below the canvas *and* the cards (so it still has an edge), a
// dark canvas keeps its inked rail, and every rail token still clears the floor it is
// solved for on the plane it is painted on.
test('the rail sits in the same scheme as the page beside it', () => {
  const side = hex => (contrastRatio(hex, '#000000') >= contrastRatio(hex, '#ffffff') ? 'light' : 'dark');
  const light = {
    '--business-color-canvas': '#f5f3ee', '--business-color-surface': '#ffffff',
    '--business-color-text': '#1f2a24', '--business-color-accent': '#0f766e',
    '--business-color-border': '#d8d3c8',
  };
  const rail = deriveRailPalette(light);
  const plane = rail['--business-rail-surface'];
  assert.equal(side(plane), 'light', `light page beside a ${plane} rail`);
  assert.ok(contrastRatio(plane, light['--business-color-canvas']) >= 1.12, 'a rail with no edge against the canvas');
  assert.ok(contrastRatio(plane, light['--business-color-surface']) >= 1.12, 'a rail the same white as the cards');
  assert.ok(contrastRatio(rail['--business-rail-foreground'], plane) >= 7);
  assert.ok(contrastRatio(rail['--business-rail-muted'], plane) >= 6.5);
  assert.ok(contrastRatio(rail['--business-rail-border'], plane) >= 1.5);
  assert.ok(contrastRatio(rail['--business-rail-accent'], rail['--business-rail-active']) >= 4.5);

  // And the same pack under `.dark`: the rail flips with the page, and the dark solve is
  // the one the corpus was measured on — inked, on the dark side.
  const darkRail = deriveRailPalette(deriveDarkPalette(light));
  assert.equal(side(darkRail['--business-rail-surface']), 'dark');
  assert.ok(contrastRatio(darkRail['--business-rail-foreground'], darkRail['--business-rail-surface']) >= 7);

  // A pack authored dark in `:root` (the 87 the comment on `repairPaletteContrast`
  // names) never had a light rail and still does not.
  const authoredDark = deriveRailPalette({
    '--business-color-canvas': '#1a1d1e', '--business-color-surface': '#24282a',
    '--business-color-text': '#e9ebec', '--business-color-accent': '#5ec8b8',
    '--business-color-border': '#3a4043',
  });
  assert.equal(side(authoredDark['--business-rail-surface']), 'dark');
});

test('input boundaries retain 3:1 contrast on light, authored dark and generated dark surfaces', () => {
  const darkRecommendation = {
    ...recommendation,
    visualSystem: { ...recommendation.visualSystem, colorTokens: [
      { token: 'canvas', value: '#070d0e' },
      { token: 'surface', value: '#111c1d' },
      { token: 'text', value: '#e5fff5' },
      { token: 'accent', value: '#9dff47' },
      { token: 'border', value: '#294443' },
    ] },
  };
  for (const input of [recommendation, darkRecommendation]) {
    const css = compileThemeCss(input);
    const values = block => Object.fromEntries([...block.matchAll(/(--[\w-]+): (#[\da-f]{6});/gu)].map(m => [m[1], m[2]]));
    const light = values(css.match(/:root \{([^}]+)\}/u)[1]);
    const dark = { ...light, ...values(css.match(/:root:root\.dark \{([^}]+)\}/u)[1]) };
    for (const palette of [light, dark]) {
      assert.match(palette['--business-color-input'] ?? '', /^#[\da-f]{6}$/u);
      for (const ground of ['--business-color-canvas', '--business-color-surface']) {
        assert.ok(contrastRatio(palette['--business-color-input'], palette[ground]) >= 3,
          `input ${palette['--business-color-input']} must be visible on ${palette[ground]}`);
      }
      assert.ok(contrastRatio(palette['--business-rail-input'], palette['--business-rail-surface']) >= 3);
      assert.ok(contrastRatio(palette['--business-rail-input'], palette['--business-rail-hover']) >= 3);
      assert.notEqual(palette['--business-color-input'], palette['--business-color-border'],
        'quiet decorative separators must not set the control boundary contrast');
    }
    assert.match(css, /--input: var\(--business-color-input\);/u);
  }
});
