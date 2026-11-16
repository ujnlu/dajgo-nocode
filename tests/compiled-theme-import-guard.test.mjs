// The compiled pack theme has to actually reach the client.
//
// `create-vite-app.mjs` writes `client/src/business-theme.css` — the pack's whole
// compiled vocabulary, `--business-color-*`, `--business-font-*`, `--business-space-*`,
// `--business-radius-*`, `--business-shadow-*` — and then prepends an `@import` for it
// to `client/src/index.css`, once. The "once" was enforced by asking whether the file
// already contained the string `business-theme.css`.
//
// That guard could not tell an import from a sentence. When the template's own
// `index.css` gained a comment explaining that `--radius-xl` reads a token
// `business-theme.css` defines, the comment satisfied the guard, the `@import` stopped
// being written, and every app generated from that template ran with no compiled theme
// at all.
//
// Measured on the generated coffee product before the fix, reading the live page:
//
//     --business-radius-surface  ""        (compiled file says 0.5rem)
//     --business-radius-control  ""        (compiled file says 0.375rem)
//     --business-color-accent    ""        (compiled file says #4264d6)
//
// Nothing failed. Every `--business-*` reference fell back, and a fallback is a
// plausible value — which is why this shipped past a green typecheck, a green build and
// eighteen green static gates. The only symptom that surfaced was two radii disagreeing,
// because the two fallbacks happened to differ: `<Card>`'s `rounded-xl` resolved through
// `calc(var(--radius) + 4px)` to 14px while the renderer's `SURFACE_RADIUS` resolved
// through its own literal to 12px. Restoring the import collapsed all of it to one
// answer — `r8|border:yes|shadow:no` on every View, the pack's compiled surface radius —
// and brought the accent, the fonts and the spacing back with it.
//
// So the guard asks for the at-rule now, and this file pins it against the exact input
// that broke it: the real shipped template, which still carries that filename in prose.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { THEME_ALREADY_IMPORTED } from '../packages/shared/scripts/create-vite-app.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE_INDEX_CSS = path.join(REPO, 'packages/forge/templates/web-db-user/client/src/index.css');

test('the shipped template is not mistaken for one that already imports the theme', () => {
  const css = readFileSync(TEMPLATE_INDEX_CSS, 'utf8');
  // The premise. Without a prose mention of the filename this test passes for the wrong
  // reason: the old guard would agree with the new one, and the regression it exists to
  // catch could return the next time someone documents the token.
  assert.ok(
    css.includes('business-theme.css'),
    'the template no longer names business-theme.css anywhere, so this test can no longer '
      + 'tell the two guards apart — pin it against whatever text now mentions the file',
  );
  assert.equal(
    THEME_ALREADY_IMPORTED.test(css),
    false,
    'the template mentions business-theme.css without importing it; treating that as an '
      + 'existing import drops the compiled pack theme from every generated app',
  );
});

test('a real import is recognised in each syntax CSS allows', () => {
  const template = readFileSync(TEMPLATE_INDEX_CSS, 'utf8');
  for (const statement of [
    '@import "./business-theme.css";',
    "@import './business-theme.css';",
    '@import url("./business-theme.css");',
    '@import "business-theme.css";',
  ]) {
    assert.equal(
      THEME_ALREADY_IMPORTED.test(`${statement}\n${template}`),
      true,
      `${statement} is an import of the compiled theme and must not be written twice`,
    );
  }
});

test('the import is what create-vite-app writes', () => {
  // The guard and the statement it guards have to agree, or the import is appended on
  // every run. Read the written form out of the source rather than restating it here.
  const source = readFileSync(
    path.join(REPO, 'packages/shared/scripts/create-vite-app.mjs'),
    'utf8',
  );
  const written = source.match(/`(@import [^`]*business-theme\.css[^`]*?;)/u)?.[1];
  assert.ok(written, 'could not find the @import create-vite-app prepends to index.css');
  assert.equal(THEME_ALREADY_IMPORTED.test(written), true);
});
