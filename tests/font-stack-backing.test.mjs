import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  backedFontStack,
  backedTypography,
  compileFontLinks,
  firstLoadableFamily,
} from '../packages/shared/scripts/compile-theme.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const packsRoot = path.join(here, '..', 'packages', 'shared', 'IndustryPacks');

const head = stack => String(stack).split(',')[0].trim().replace(/^["']|["']$/gu, '');
const rendered = stack => firstLoadableFamily(stack) ?? String(stack).split(',').pop().trim();

function eachPack(visit) {
  for (const audience of ['toc', 'tob']) {
    for (const slug of readdirSync(path.join(packsRoot, audience))) {
      const file = path.join(packsRoot, audience, slug, 'visual-recommendation.json');
      if (!existsSync(file)) continue;
      const typography = JSON.parse(readFileSync(file, 'utf8')).visualSystem?.typography;
      if (Array.isArray(typography)) visit(`${audience}/${slug}`, typography);
    }
  }
}

// Backing widens what loads; it must never narrow it. The authored head stays in front
// so a visitor who owns the real face still sees it, and nothing after it is dropped.
test('backing inserts behind the authored family and removes nothing', () => {
  const stack = '"Avenir Next", "Helvetica Neue", sans-serif';
  const backed = backedFontStack(stack);

  assert.equal(head(backed), 'Avenir Next', 'the authored face stays at the head');
  for (const entry of stack.split(',').map(part => part.trim())) {
    assert.ok(backed.includes(entry), `backing dropped ${entry}`);
  }
  assert.ok(backed.split(',').length === stack.split(',').length + 1, 'exactly one family added');
  assert.equal(backedFontStack(backed), backed, 're-backing an already-backed stack is a no-op');
  assert.equal(
    backedFontStack('Inter, sans-serif'), 'Inter, sans-serif',
    'a head that already loads is left exactly as authored',
  );
});

// The reason `avoid` exists. Substituting display onto the family body already uses
// would close the pairing the author opened -- the same silent collapse, differently
// caused, which would make the fix indistinguishable from the defect.
test('a substitute never lands on the family the other text role resolved to', () => {
  const typography = [
    { role: 'display', family: '"Frutiger", sans-serif' },
    { role: 'body', family: '"Source Sans 3", sans-serif' },
    { role: 'utility', family: '"IBM Plex Mono", monospace' },
  ];
  const backed = backedTypography(typography);

  assert.equal(rendered(backed.body), 'Source Sans 3', 'a loadable body is left alone');
  assert.notEqual(
    rendered(backed.display), rendered(backed.body),
    'display fell back to its alternate rather than colliding with body',
  );
  assert.equal(head(backed.display), 'Frutiger', 'the authored display face is still first');
});

// The corpus invariant. 128 packs declared a two-typeface pairing that resolved to one
// font -- 100 landing on Noto Sans SC and 27 on bare `sans-serif`, the visitor's browser
// default and no decision at all.
//
// Scoped to the case the mechanism is for: a head that cannot load with no loadable
// family behind it, where the authored intent is deleted without trace. `toc/toc-saas-landing`
// is deliberately NOT in scope -- its author wrote `"Suisse Intl", Inter, ...` for display
// and `Inter` for body, so the pairing closes by their own declared fallback. Inserting a
// face ahead of a fallback someone chose is re-deciding, not backing.
test('a silently deleted pairing survives resolution across the corpus', () => {
  const collapsed = [];
  const created = [];
  let inScope = 0;
  eachPack((pack, typography) => {
    const declared = {};
    for (const item of typography) {
      if (item?.role && item?.family && !declared[item.role]) declared[item.role] = item.family;
    }
    if (!declared.display || !declared.body) return;
    if (head(declared.display) === head(declared.body)) return;

    const backed = backedTypography(typography);
    const was = rendered(declared.display) === rendered(declared.body);
    const now = rendered(backed.display) === rendered(backed.body);
    if (!was && now) created.push(`${pack}: ${head(declared.display)} + ${head(declared.body)}`);

    // In scope only when the authored stack names nothing loadable ahead of the tail.
    if (firstLoadableFamily(declared.display) && firstLoadableFamily(declared.body)) return;
    inScope += 1;
    if (now) {
      collapsed.push(`${pack}: ${head(declared.display)} + ${head(declared.body)} both render ${rendered(backed.display)}`);
    }
  });

  assert.ok(inScope > 100, `expected the corpus-wide defect, saw ${inScope} packs in scope`);
  assert.equal(
    collapsed.length, 0,
    `silently deleted pairings still collapsing:\n  ${collapsed.slice(0, 8).join('\n  ')}`,
  );
  // The other direction, and the one a substitution table gets wrong: landing display on
  // the family body already uses turns a fix into the same defect with a different cause.
  assert.equal(
    created.length, 0,
    `pairings collapsed BY backing:\n  ${created.slice(0, 8).join('\n  ')}`,
  );
});

// A stack whose head loads is a design decision; one whose head does not is whatever the
// visitor's machine happens to own. Every role of every pack must reach a family the
// browser will fetch.
test('every role of every pack resolves to a family the browser can fetch', () => {
  const unfetchable = [];
  let roles = 0;
  eachPack((pack, typography) => {
    for (const [role, stack] of Object.entries(backedTypography(typography))) {
      roles += 1;
      if (!firstLoadableFamily(stack)) unfetchable.push(`${pack} ${role}: ${stack}`);
    }
  });

  assert.ok(roles > 1200, `expected three roles per pack, saw ${roles}`);
  assert.equal(
    unfetchable.length, 0,
    `stacks with no loadable family:\n  ${unfetchable.slice(0, 8).join('\n  ')}`,
  );
});

// The CSS stack and the `@font-face` set are two readings of one input, and two readings
// is how they drift: a stack naming a family the links never requested renders as the
// fallback while looking correct in the compiled CSS.
test('every family the resolved stacks lead with is one the font links request', () => {
  const missing = [];
  eachPack((pack, typography) => {
    const backed = backedTypography(typography);
    const requested = new Set();
    const link = compileFontLinks({ visualSystem: { typography } }).join(' ');
    for (const match of link.matchAll(/family=([^:&]+)/gu)) {
      requested.add(decodeURIComponent(match[1]).replaceAll('+', ' '));
    }
    for (const [role, stack] of Object.entries(backed)) {
      const family = firstLoadableFamily(stack);
      if (family && !requested.has(family)) missing.push(`${pack} ${role}: ${family}`);
    }
  });

  assert.equal(
    missing.length, 0,
    `families in the stack that no link fetches:\n  ${missing.slice(0, 8).join('\n  ')}`,
  );
});

// The other head. A stack has two: the family that renders Latin text and the family
// that renders the rest. 265 role stacks across 135 packs named a Chinese face nothing
// can fetch -- `PingFang SC` is macOS-only, `Microsoft YaHei` Windows-only -- with no
// servable Chinese family behind it, so every Chinese character fell to whatever the
// visitor's OS ships while the carefully chosen Latin face decided nothing about the
// language the product is actually written in.
test('a Chinese family the author named is one the browser can fetch', () => {
  const dead = ['PingFang SC', 'Songti SC', 'Source Han Sans SC', 'Source Han Serif SC',
    'Microsoft YaHei', 'Hiragino Mincho ProN', 'Noto Serif CJK SC'];
  const servable = new Set(['Ma Shan Zheng', 'Noto Sans SC', 'Noto Serif SC']);
  const bare = entry => entry.trim().replace(/^["']|["']$/gu, '');

  const silent = [];
  eachPack((pack, typography) => {
    for (const [role, stack] of Object.entries(backedTypography(typography))) {
      const families = stack.split(',').map(bare);
      if (!families.some(family => dead.includes(family))) continue;
      if (!families.some(family => servable.has(family))) silent.push(`${pack} ${role}: ${stack}`);
    }
  });

  assert.equal(
    silent.length, 0,
    `Chinese named but never fetched:\n  ${silent.slice(0, 8).join('\n  ')}`,
  );
});

// The class is matched, not merely the script: a Song or Mincho face is a serif and a
// Hei face is not, and backing a serif heading with a sans would change the design while
// claiming to repair it.
test('a Chinese serif is backed by a serif and a sans by a sans', () => {
  assert.match(
    backedFontStack('"Songti SC", serif'), /Noto Serif SC/u,
    'a Song face is a serif',
  );
  assert.match(
    backedFontStack('Georgia, "Source Han Serif SC", serif'), /Noto Serif SC/u,
    'and so is a Source Han Serif, wherever it sits in the stack',
  );
  assert.match(
    backedFontStack('"PingFang SC", sans-serif'), /Noto Sans SC/u,
    'a Hei face is a sans',
  );
  assert.doesNotMatch(
    backedFontStack('"PingFang SC", sans-serif'), /Noto Serif SC/u,
    'and is never backed by a serif',
  );
  // The line the compiler will not cross. Naming no Chinese family is a gap in the
  // authored design, and filling it here would be inventing a decision rather than
  // making a declared one work -- `warnOnLopsidedCjkPairing` reports it instead.
  assert.equal(
    backedFontStack('Inter, sans-serif'), 'Inter, sans-serif',
    'a stack that names no Chinese family gains none',
  );
});
