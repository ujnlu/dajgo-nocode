// The new skill owns no components, no packs and no indexes. It is a projection
// layer over the assets the main skill already ships, so an install that carries
// both directories carries one copy of the 41MB corpus, not two.
import { access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// The one asset forge owns outright. Everything else is a projection over the main
// skill's corpus, but the runtime template is what the product is built *from*:
// a generated app inherits its server, its Drizzle schema, its tRPC wiring and its
// client shell from here, so a forge that borrowed it would change shape whenever
// the other skill's template moved. 1.3MB is a cheap price for that independence.
export const FORGE_TEMPLATE = 'web-db-user';
export function forgeTemplatesRoot() {
  return path.resolve(here, '../../templates');
}

// In source, packages/forge and packages/shared are siblings. A packaged skill keeps the
// same relative shape, so one candidate list covers both layouts.
const CANDIDATES = [
  path.resolve(here, '../../../shared'),
  path.resolve(here, '../../assets/manus-web-dev'),
  path.resolve(here, '../../../../assets/manus-web-dev'),
];

let cached = null;

export async function sharedAssetsRoot() {
  if (cached) return cached;
  const fromEnv = process.env.DAJGO_ASSETS_ROOT;
  for (const candidate of [fromEnv, ...CANDIDATES].filter(Boolean)) {
    try {
      await access(path.join(candidate, 'indexes'));
      cached = candidate;
      return cached;
    } catch {
      // try the next layout
    }
  }
  throw new Error(
    'Shared assets not found. Expected assets/manus-web-dev beside this skill; '
      + 'set DAJGO_ASSETS_ROOT to override.',
  );
}

export async function assetPaths() {
  const root = await sharedAssetsRoot();
  return {
    root,
    indexes: path.join(root, 'indexes'),
    packs: path.join(root, 'IndustryPacks'),
    businessComponents: path.join(root, 'BusinessComponents'),
    // The main skill's templates directory is deliberately NOT exposed: forge builds
    // from its own copy so the two can diverge without breaking each other.
    forgeTemplates: forgeTemplatesRoot(),
    scripts: path.join(root, 'scripts'),
  };
}

// Re-exported so the projection scripts read indexes through the same gzip-aware
// reader the main skill uses rather than a second implementation of it.
export async function readIndex(filename) {
  const { indexes, scripts } = await assetPaths();
  const { readIndexLines } = await import(path.join(scripts, 'read-index.mjs'));
  return readIndexLines(indexes, filename);
}

