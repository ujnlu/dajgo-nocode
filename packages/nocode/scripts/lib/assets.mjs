// dajgo-nocode owns no pack corpus, no component library and no compiler of its own —
// it still calls `forge scaffold` for all of that rather than re-deriving it (that
// compiler is the one part of forge's own README that reads as a list of fixed bugs,
// not a spec; reimplementing it risks reintroducing them). What changed is *where*
// forge's code has to live for that to work: the first version of this file required
// dajgo-forge installed as a second, separate skill beside this one, and a real
// install target can be one that will not have that — one skill only, not two. So
// `build.mjs` now vendors a full copy of dajgo-forge's own packaged output into
// `vendor/dajgo-forge/` *inside* this skill's install, the same way dajgo-forge
// itself vendors a copy of `assets/manus-web-dev` instead of requiring it installed
// separately. `forgeRoot()` checks that bundled copy first.
import { access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// Three layouts, checked in this order:
//   1. Vendored — a packaged dajgo-nocode install carries its own copy of
//      dajgo-forge at vendor/dajgo-forge, which itself carries its own copy of
//      assets/manus-web-dev. One zip, no second skill to install. This is the
//      shipped shape and should resolve first.
//   2. Sibling skill — dajgo-forge installed alongside this one as its own skill
//      (~/.claude/skills/dajgo-forge next to ~/.claude/skills/dajgo-nocode). Kept as
//      a fallback for anyone who would rather share one forge install across
//      several tools than carry a copy in each.
//   3. Source checkout: packages/nocode, packages/forge, and packages/shared are siblings.
const ASSET_CANDIDATES = [
  path.resolve(here, '../../vendor/dajgo-forge/assets/manus-web-dev'),
  path.resolve(here, '../../../shared'),
  path.resolve(here, '../../../assets/manus-web-dev'),
  path.resolve(here, '../../assets/manus-web-dev'),
];

const FORGE_CANDIDATES = [
  path.resolve(here, '../../vendor/dajgo-forge'),
  path.resolve(here, '../../../forge'),
  path.resolve(here, '../../../dajgo-forge'),
  path.resolve(here, '../../dajgo-forge'),
];

let cachedAssets = null;
let cachedForge = null;

async function firstExisting(candidates, marker, envVar) {
  const fromEnv = process.env[envVar];
  for (const candidate of [fromEnv, ...candidates].filter(Boolean)) {
    try {
      await access(path.join(candidate, marker));
      return candidate;
    } catch {
      // try the next layout
    }
  }
  return null;
}

export async function sharedAssetsRoot() {
  if (cachedAssets) return cachedAssets;
  const direct = await firstExisting(ASSET_CANDIDATES, 'indexes', 'DAJGO_ASSETS_ROOT');
  if (direct) {
    cachedAssets = direct;
    return cachedAssets;
  }
  // Not found beside this skill directly — fall back to the sibling dajgo-forge
  // install's own bundled copy, which is where it actually lives once this is
  // installed standalone rather than run inside dajago-app-template. forgeRoot()
  // throws its own clear error when forge itself is not installed either, which is
  // the real missing piece in that case — this one only covers "forge is there but
  // has no assets/manus-web-dev inside it," a dev-checkout-of-forge shape this skill
  // does not otherwise expect.
  const forge = await forgeRoot();
  const nested = path.join(forge, 'assets/manus-web-dev');
  try {
    await access(path.join(nested, 'indexes'));
  } catch {
    throw new Error(
      `Shared assets not found beside dajgo-nocode, and dajgo-forge at ${forge} has no `
        + 'assets/manus-web-dev of its own (expected for a dev checkout of forge rather '
        + 'than its packaged install). Set DAJGO_ASSETS_ROOT to the corpus directly.',
    );
  }
  cachedAssets = nested;
  return cachedAssets;
}

export async function assetPaths() {
  const root = await sharedAssetsRoot();
  return {
    root,
    indexes: path.join(root, 'indexes'),
    packs: path.join(root, 'IndustryPacks'),
    businessComponents: path.join(root, 'BusinessComponents'),
    scripts: path.join(root, 'scripts'),
  };
}

// dajgo-forge's own root, resolved the same way its SKILL.md resolves SKILL_ROOT:
// several candidate install layouts plus an explicit override. `forge.mjs` and
// `scripts/preview.mjs` are the only two forge files dajgo-nocode ever touches —
// `forge.mjs` by shelling out (the scaffold/contract compiler stays forge's own
// process), `preview.mjs` by direct import (a generic dev-server lifecycle for the
// one template both skills' apps are built from, not compiler logic).
export async function forgeRoot() {
  if (cachedForge) return cachedForge;
  const found = await firstExisting(FORGE_CANDIDATES, 'forge.mjs', 'DAJGO_FORGE_ROOT');
  if (!found) {
    throw new Error(
      'dajgo-forge not found. dajgo-nocode scaffolds through forge\'s own compiler '
        + 'rather than re-deriving it, and expects to find it at vendor/dajgo-forge '
        + 'inside this install (the shipped, self-contained shape — see build.mjs) '
        + 'or installed as a sibling skill. Neither was found; set DAJGO_FORGE_ROOT '
        + 'to its install directory, or rebuild this package so vendoring runs.',
    );
  }
  cachedForge = found;
  return cachedForge;
}

export async function readIndex(filename) {
  const { indexes, scripts } = await assetPaths();
  const { readIndexLines } = await import(path.join(scripts, 'read-index.mjs'));
  return readIndexLines(indexes, filename);
}
