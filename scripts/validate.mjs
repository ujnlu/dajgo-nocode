import assert from 'node:assert/strict';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const repoRoot = resolve(import.meta.dirname, '..');
const requiredFiles = [
  'SKILL.md',
  'dajgo.mjs',
  'agents/openai.yaml',
  'packages/shared/indexes/manus-industry-index.jsonl.gz',
  'packages/shared/package.json',
  'packages/shared/package-lock.json',
  'packages/shared/scripts/bootstrap-selection.mjs',
  'packages/shared/scripts/manus-app-workflow.mjs',
  'packages/shared/scripts/verify-generated-app.mjs',
];
const forbiddenText = [
  /\/Users\//u,
  /dajgo-deck/u,
  /packages\/frontend/u,
  /dist\/skills/u,
];
const textExtensions = new Set([
  '.css', '.html', '.js', '.json', '.jsonl', '.jsx', '.md', '.mjs', '.ts', '.tsx', '.txt', '.yaml', '.yml',
]);
// node_modules and .git are third-party/VCS internals at any depth; the repo's
// own build tooling is excluded only at the root so shipped content such as
// packages/shared/scripts stays validated.
//
// `temp` is `/temp/` in .gitignore -- local scratch that no build reads and no
// archive carries. This scan asks whether the *shipped* Skill leaks a Deck path, and
// a pasted failure transcript parked there is full of `/Users/...` by construction:
// the very thing the workflow is for. Scanning it turned every debugging session into
// a red `pnpm build`, which is a validator failing on evidence rather than on output.
const skipAnywhere = new Set(['.git', 'node_modules']);
const skipAtRoot = new Set(['dist', 'scripts', 'temp', 'tests', 'docs', 'bench']);

function extension(path) {
  const dot = path.lastIndexOf('.');
  return dot === -1 ? '' : path.slice(dot);
}

function walk(root) {
  const entries = [];
  for (const item of readdirSync(root, { withFileTypes: true })) {
    if (skipAnywhere.has(item.name)) continue;
    if (root === repoRoot && skipAtRoot.has(item.name)) continue;
    const path = resolve(root, item.name);
    const stat = lstatSync(path);
    assert.equal(stat.isSymbolicLink(), false, `Skill source cannot contain symlinks: ${relative(repoRoot, path)}`);
    if (stat.isDirectory()) entries.push(...walk(path));
    else entries.push(path);
  }
  return entries;
}

for (const file of requiredFiles) {
  assert.doesNotThrow(() => readFileSync(resolve(repoRoot, file)), `Missing required Skill file: ${file}`);
}

const skill = readFileSync(resolve(repoRoot, 'SKILL.md'), 'utf8');
assert.match(skill, /^---\nname: dajago-app-template\n[\s\S]*?\n---\n/u);
const skillVersion = skill.match(/\nversion:\s*['"]?(\d+\.\d+\.\d+)['"]?\n/u);
assert.ok(skillVersion, 'SKILL.md must declare a semver version');
const packageVersion = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')).version;
assert.equal(skillVersion[1], packageVersion, 'SKILL.md version must match package.json version');

const legacyContent = [
  resolve(repoRoot, 'SKILL.md'),
  resolve(repoRoot, 'dajgo.mjs'),
  ...['agents', 'references', 'packages/shared'].flatMap(dir => walk(resolve(repoRoot, dir))),
];
for (const file of legacyContent) {
  if (!textExtensions.has(extension(file))) continue;
  const source = readFileSync(file, 'utf8');
  for (const pattern of forbiddenText) {
    assert.doesNotMatch(source, pattern, `${relative(repoRoot, file)} contains a Deck-only path`);
  }
}

// Industry-pack scale gate: an oversized app-definition multiplies planning
// rows, page families, and implementation batches for every build that picks
// the pack. Known outliers are allowlisted explicitly so growth stays a
// conscious decision instead of drift.
const PACK_DEFINITION_MAX_BYTES = 160_000;
const PACK_MAX_VIEWS = 60;
const OVERSIZED_PACK_ALLOWLIST = new Set(['tob/smart-eldercare-platform']);
const oversizedSeen = new Set();
const packsRoot = resolve(repoRoot, 'packages/shared/IndustryPacks');
// IndustryPacks/registry.json duplicated what discoverSourcePacks derives by
// scanning pack directories, and rotted as packs were added; keep it deleted.
assert.ok(
  !existsSync(resolve(packsRoot, 'registry.json')),
  'IndustryPacks/registry.json is derived data; discoverSourcePacks scans directories instead',
);
for (const audience of ['tob', 'toc']) {
  for (const packName of readdirSync(resolve(packsRoot, audience))) {
    const packId = `${audience}/${packName}`;
    let packManifest = null;
    try {
      packManifest = JSON.parse(
        readFileSync(resolve(packsRoot, audience, packName, 'pack.json'), 'utf8'),
      );
    } catch {}
    if (packManifest) {
      assert.equal(packManifest.id, packName, `${packId} pack.json id must match its directory name`);
      assert.equal(
        packManifest.audience,
        audience,
        `${packId} pack.json audience must match its parent directory`,
      );
    }
    let raw;
    try {
      raw = readFileSync(resolve(packsRoot, audience, packName, 'app-definition.json'), 'utf8');
    } catch {
      continue;
    }
    const bytes = Buffer.byteLength(raw);
    const definition = JSON.parse(raw);
    const views = (definition.app?.views ?? definition.views ?? []).length;
    if (bytes <= PACK_DEFINITION_MAX_BYTES && views <= PACK_MAX_VIEWS) continue;
    oversizedSeen.add(packId);
    assert.ok(
      OVERSIZED_PACK_ALLOWLIST.has(packId),
      `${packId} app-definition is oversized (${bytes} bytes, ${views} views; limits ${PACK_DEFINITION_MAX_BYTES} bytes / ${PACK_MAX_VIEWS} views); split the pack or allowlist it deliberately`,
    );
  }
}
for (const packId of OVERSIZED_PACK_ALLOWLIST) {
  assert.ok(oversizedSeen.has(packId), `${packId} is allowlisted as oversized but is now within limits; remove it from OVERSIZED_PACK_ALLOWLIST`);
}

console.log(`validated standalone Skill (${walk(repoRoot).length} files)`);
