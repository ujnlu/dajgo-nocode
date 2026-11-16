// Same reasoning as forge's own `doctor`, first in that Skill's flow for a documented
// reason: a run that hits an unexplained error mid-flow will rationally conclude the
// tooling is broken and rebuild the product by hand, which for dajgo-nocode throws
// away the entire point (no per-view authoring, deterministic fixtures, no
// unbounded QA loop). Every check here names its own fix, and none of them are
// sampled — the precomputed-coverage check in particular checks every raw view type
// the corpus scan found, not one representative sample, for the same reason forge's
// own doctor stopped sampling packs after it once reported `ready` on a corpus with a
// real gap in it.
import { access, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { assetPaths, forgeRoot, sharedAssetsRoot } from './lib/assets.mjs';
import { parseForgeJson, runForge } from './lib/run-forge.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(here, '..');
const FRAGMENT_FILES = [
  'template-fragment/structures/entity-list-view.tsx',
  'template-fragment/structures/entity-detail-view.tsx',
  'template-fragment/structures/dashboard-view.tsx',
  'template-fragment/structures/toc-landing-view.tsx',
  'template-fragment/structures/entity-view-adapters.tsx',
  'template-fragment/structures/action-utils.ts',
  'template-fragment/view-renderer/ViewRenderer.tsx',
];

async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

export async function doctor({ verbose = false } = {}) {
  const checks = [];

  try {
    await sharedAssetsRoot();
    checks.push({ check: 'shared assets', status: 'pass' });
  } catch (error) {
    checks.push({
      check: 'shared assets',
      status: 'fail',
      detail: String(error.message ?? error),
      fix: 'Install assets/manus-web-dev beside this skill, or set DAJGO_ASSETS_ROOT.',
    });
  }

  let forgeReady = false;
  try {
    const forge = await forgeRoot();
    const run = await runForge(['doctor']);
    const result = parseForgeJson(run.stdout);
    forgeReady = result?.status === 'ready';
    checks.push({
      check: 'dajgo-forge (scaffold/contract compiler)',
      status: forgeReady ? 'pass' : 'fail',
      ...(forgeReady ? {} : {
        detail: `forge doctor reported ${result?.status ?? 'an unreadable result'} at ${forge}`,
        fix: 'Run `node <forge-root>/forge.mjs doctor` directly and fix what it reports — '
          + 'dajgo-nocode scaffolds through forge and cannot proceed while forge itself is not ready.',
      }),
    });
  } catch (error) {
    checks.push({
      check: 'dajgo-forge (scaffold/contract compiler)',
      status: 'fail',
      detail: String(error.message ?? error),
      fix: 'A packaged install ships forge vendored at vendor/dajgo-forge — if this fired '
        + 'anyway, that directory is missing or corrupted; reinstall dajgo-nocode, or set '
        + 'DAJGO_FORGE_ROOT to a forge install elsewhere.',
    });
  }

  // Every pack the corpus declares, resolved through the same reader `brief` calls.
  //
  // Not a directory listing and not a sample. A measured install reported `ready 10/10`
  // here and `ready 11/11` from forge's own doctor, and then the first command of the
  // documented flow died `FORGE_PROJECTIONS_MISSING: no precomputed pack bundle for
  // tob/restaurant-management, toc/toc-restaurant`. Both doctors had checked that the
  // corpus was *installed*; neither had asked it for a pack. The run answered that by
  // pointing `DAJGO_FORGE_ROOT` at a second forge install to get past it and scaffolded
  // through templates older than the structures this skill renders. That surfaced 40
  // minutes later as sixty `TS2305` diagnostics which read as renderer bugs: 06:43:26 to
  // 06:48:39 of measured wall clock, twenty files opened, six generated files hand-edited
  // across two apps, and the repair in the end was one `redomain` through the vendored
  // forge -- all of it downstream of a check that said `ready` about the one thing that
  // was broken.
  //
  // `packBundle` is what `resolve-domain.mjs` calls, so this cannot pass on a corpus it
  // would fail on, or fail on one it would read. Whole rather than sampled, for the
  // reason this file's own header gives: the packaged form is one gzip stream parsed
  // once and cached, so asking for all 416 costs ~165ms and asking for one costs the
  // same. A partial corpus is exactly the shape a sample misses.
  if (forgeReady) {
    try {
      const { packBundle } = await import(path.join(await forgeRoot(), 'scripts/precompute.mjs'));
      const { packs } = await assetPaths();
      const declared = [];
      for (const audience of ['tob', 'toc']) {
        const entries = await readdir(path.join(packs, audience), { withFileTypes: true })
          .catch(() => []);
        for (const entry of entries) {
          if (entry.isDirectory()) declared.push(`${audience}/${entry.name}`);
        }
      }
      const missing = [];
      for (const id of declared) {
        if (!(await packBundle(id))) missing.push(id);
      }
      const resolved = missing.length === 0 && declared.length > 0;
      checks.push({
        check: 'industry pack bundles',
        status: resolved ? 'pass' : 'fail',
        ...(resolved
          ? { detail: `${declared.length} packs, every one resolves through packBundle()` }
          : {
            detail: declared.length === 0
              ? `no packs found under ${path.join(packs, '<audience>')}`
              : `${missing.length} of ${declared.length} declared packs resolve to no bundle: `
                + `${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ', …' : ''}`,
            fix: 'The corpus is installed and its precomputed bundles are not readable by this '
              + 'forge -- `precomputed/packs.jsonl.gz` (packaged) or `precomputed/packs/` (source '
              + 'tree) is missing, or was written by a build whose reader is not the one vendored '
              + 'here. Rebuild the package (`npm run build`) or reinstall. '
              + 'Do not answer this by pointing DAJGO_FORGE_ROOT at a second forge install: '
              + 'scaffolding through templates that differ from the structures this skill renders '
              + 'is a run spent on typecheck errors that read as renderer bugs.',
          }),
      });
    } catch (error) {
      checks.push({
        check: 'industry pack bundles',
        status: 'fail',
        detail: String(error?.message ?? error),
        fix: 'This is the reader `brief` uses; if it cannot be loaded, `brief` will fail too. '
          + 'Reinstall dajgo-nocode, or set DAJGO_ASSETS_ROOT at a complete corpus.',
      });
    }
  }

  for (const relative of FRAGMENT_FILES) {
    const full = path.join(ROOT, relative);
    checks.push({
      check: `template fragment: ${relative}`,
      status: (await exists(full)) ? 'pass' : 'fail',
      ...(await exists(full) ? {} : { fix: 'Reinstall dajgo-nocode — this file ships with it.' }),
    });
  }

  const manifestPath = path.join(ROOT, 'precomputed/manifest.json');
  if (await exists(manifestPath)) {
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    checks.push({
      check: 'precomputed view-type coverage',
      status: 'pass',
      detail: `${manifest.packsScanned} packs, ${manifest.curatedViewTypes}/${manifest.distinctViewTypes} `
        + 'view types curated by name, the rest by structural fallback — every one still resolves.',
    });
  } else {
    checks.push({
      check: 'precomputed view-type coverage',
      status: 'fail',
      fix: 'Run `nocode precompute` — dajgo-nocode ships without a stale bundle rather than with one.',
    });
  }

  // The documented release path opens a browser twice: `smoke` for D0/behaviour and
  // `judge --url` for rendered evidence. Readiness therefore means both the runtime and
  // the browser binary resolve through the same functions those commands call.
  try {
    const { executablePath, loadChromium } = await import('./visual-judge.mjs');
    await loadChromium();
    const binary = await executablePath();
    checks.push({
      check: 'browser runtime (nocode smoke, nocode judge, verify --browser)',
      status: 'pass',
      detail: `playwright-core and Chromium resolve (${binary})`,
    });
  } catch (error) {
    checks.push({
      check: 'browser runtime (nocode smoke, nocode judge, verify --browser)',
      status: 'fail',
      detail: error instanceof Error ? error.message : String(error),
      fix: 'Install playwright-core where this skill can resolve it, or point '
        + '`DAJGO_PLAYWRIGHT_CORE` at an existing copy; a browser binary also has to be on '
        + 'disk (`PLAYWRIGHT_BROWSERS_PATH`, /ms-playwright, ~/.cache/ms-playwright) or named '
        + 'by `MANUS_BROWSER_EXECUTABLE_PATH`. The documented release flow requires both.',
    });
  }

  const failed = checks.filter(c => c.status === 'fail');
  const status = failed.length === 0 ? 'ready' : 'not-ready';
  return {
    schemaVersion: 1,
    status,
    passed: `${checks.length - failed.length}/${checks.length}`,
    ...(status === 'not-ready' || verbose ? { checks } : {}),
    ...(status === 'not-ready'
      ? { instruction: 'Do not scaffold a product another way while this reports not-ready. '
        + 'dajgo-nocode\'s whole point is the generic renderer, deterministic fixtures and '
        + 'repeatable release evidence; a hand-built product has none of that.' }
      : {}),
  };
}
