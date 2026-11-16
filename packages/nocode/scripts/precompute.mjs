// Offline build step. Scans the shared pack corpus once and writes precomputed/, so
// `doctor` and `render-app.mjs` can check/consume a small file instead of re-walking
// 416 packs' nested view trees on every scaffold. Mirrors dajgo-forge's own
// `forge precompute` in shape (a manifest plus sharded output under precomputed/),
// but the content is different: forge precomputes pack bundles for its brief, this
// precomputes the archetype-normalization coverage report dajgo-nocode's renderer
// depends on.
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { TYPE_MAP, structuralFallback } from './archetype-map.mjs';
import { allPhotoIds, verifyPhotos } from './photo-library.mjs';
import { assetPaths } from './lib/assets.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const PRECOMPUTED_ROOT = path.resolve(here, '../precomputed');

function walkViews(views, fn) {
  for (const v of views ?? []) {
    if (v.inline) walkViews([v.inline], fn);
    if (v.type) fn(v);
    if (Array.isArray(v.children)) walkViews(v.children, fn);
    if (Array.isArray(v.tabs)) walkViews(v.tabs, fn);
  }
}

async function listPacks(packsRoot) {
  const audiences = (await readdir(packsRoot)).filter(async () => true);
  const out = [];
  for (const audience of audiences) {
    const audienceDir = path.join(packsRoot, audience);
    if (!(await stat(audienceDir)).isDirectory()) continue;
    for (const packId of await readdir(audienceDir)) {
      const defPath = path.join(audienceDir, packId, 'app-definition.json');
      try {
        await stat(defPath);
      } catch {
        continue;
      }
      out.push({ audience, packId, defPath });
    }
  }
  return out;
}

// Every distinct raw `type` string in the corpus, with its occurrence count and
// whether TYPE_MAP names it explicitly or it falls through to the structural
// heuristic. Nothing here is allowed to be silently unclassified — a raw type not in
// TYPE_MAP still gets a canonical kind, just via `structuralFallback` on a
// representative sample view rather than a curated table entry; this report exists so
// that fallback list is visible instead of assumed.
async function scanCorpus() {
  const { packs: packsRoot } = await assetPaths();
  const packs = await listPacks(packsRoot);
  const counts = new Map();
  const sampleView = new Map();
  for (const { defPath } of packs) {
    let def;
    try {
      def = JSON.parse(await readFile(defPath, 'utf8'));
    } catch {
      continue;
    }
    walkViews(def.app?.views, (v) => {
      counts.set(v.type, (counts.get(v.type) ?? 0) + 1);
      if (!sampleView.has(v.type)) sampleView.set(v.type, v);
    });
  }
  const types = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
  const curated = [];
  const fallback = [];
  for (const type of types) {
    const count = counts.get(type);
    if (Object.prototype.hasOwnProperty.call(TYPE_MAP, type)) {
      curated.push({ type, count, canonicalKind: TYPE_MAP[type] });
    } else {
      const resolved = structuralFallback(sampleView.get(type));
      fallback.push({ type, count, canonicalKind: resolved, via: 'structural-fallback' });
    }
  }
  return {
    packsScanned: packs.length,
    distinctTypes: types.length,
    curatedTypes: curated.length,
    fallbackTypes: fallback.length,
    curated,
    fallback,
  };
}

// `root` 可换，默认才是真的 `precomputed/`。
//
// 这个函数第一件事是把整个输出目录 `rm -rf` 掉再逐个写回,而 `node --test tests/*.test.mjs`
// ——仓库自己的 `npm test`——是**并行**跑所有测试文件的。于是调用它的那个测试在删目录的同时,
// 别的文件正在读同一个目录。竞争窗口里读到的是「空目录」而不是一个错误,所以它不报「读不到」,
// 它报「语料没读全:只看到 0 个」「声明多个金额列的实体数变了——重新标定」,读起来像判据漂了。
//
// 这一类假红的代价不是浪费一次重跑:那些阈值是从 416 个包的语料上量出来的,照假红去调阈值
// 等于把标定作废,而这正是最顺手的「修法」。
//
// 所以测试传一个自己的临时目录进来(`tests/paths.mjs` 的 `scratchDir()`),真实目录只有
// 真的 `nocode precompute` 才会碰。默认参数不变,命令行一个字都不用改。
export async function precompute({ onProgress, skipPhotoCheck = false, root = PRECOMPUTED_ROOT } = {}) {
  onProgress?.('scanning pack corpus for view-type coverage');
  const coverage = await scanCorpus();

  await rm(root, { recursive: true, force: true });
  await mkdir(root, { recursive: true });
  await writeFile(
    path.join(root, 'type-coverage.json'),
    JSON.stringify(coverage, null, 2),
  );

  // The photo library is checked here and never at scaffold time. Two reasons, and the
  // first is the bug: this skill shipped a *fabricated* Unsplash path that returned 404
  // while passing every gate, because nothing anywhere had ever asked whether the picture
  // loads. Checking it offline is what makes "these ids resolve" a fact rather than an
  // assumption. The second is that a scaffold must not depend on the network being up —
  // so the run reads the table, and only this build step reaches the internet.
  //
  // `skipPhotoCheck` exists for an offline build: the table is still written, just
  // unverified, and the manifest says so rather than implying a check that did not run.
  onProgress?.('verifying the tagged photo library resolves');
  const photos = skipPhotoCheck
    ? { checked: allPhotoIds().length, ok: null, failed: [], skipped: true }
    : await verifyPhotos();
  if (!skipPhotoCheck && photos.failed.length > 0) {
    onProgress?.(`${photos.failed.length} photo id(s) do not resolve — see manifest.photoLibrary.failed`);
  }

  const manifest = {
    schemaVersion: 1,
    generatedAt: 'build-time',
    photoLibrary: {
      ids: allPhotoIds().length,
      ...(photos.skipped
        ? { verified: false, note: 'checked with --skip-photo-check; the ids in the table were not requested.' }
        : {
          verified: true,
          resolving: photos.ok,
          failed: photos.failed,
          note: photos.failed.length === 0
            ? 'every id in scripts/photo-library.mjs returned HTTP 200.'
            : `${photos.failed.length} id(s) did not return 200 — replace them in `
              + 'scripts/photo-library.mjs, because a fixture pointing at one ships a broken image '
              + 'that every gate will still pass.',
        }),
    },
    packsScanned: coverage.packsScanned,
    distinctViewTypes: coverage.distinctTypes,
    curatedViewTypes: coverage.curatedTypes,
    fallbackViewTypes: coverage.fallbackTypes,
    note: coverage.fallbackTypes > 0
      ? `${coverage.fallbackTypes} raw view types have no curated TYPE_MAP entry and `
        + 'resolve through structuralFallback() instead — see type-coverage.json#fallback '
        + 'for the full list. Every one of them still resolves to a canonical kind; none '
        + 'are dropped.'
      : 'Every raw view type in the corpus has a curated TYPE_MAP entry.',
  };
  await writeFile(
    path.join(root, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
  );

  onProgress?.(`covered ${coverage.curatedTypes}/${coverage.distinctTypes} view types by name, `
    + `${coverage.fallbackTypes} by structural fallback`);
  return manifest;
}

export async function readManifest() {
  const raw = await readFile(path.join(PRECOMPUTED_ROOT, 'manifest.json'), 'utf8');
  return JSON.parse(raw);
}

export async function readTypeCoverage() {
  const raw = await readFile(path.join(PRECOMPUTED_ROOT, 'type-coverage.json'), 'utf8');
  return JSON.parse(raw);
}
