// How a dajgo-forge package tree is laid out, as a function rather than as a
// procedure inside one build script.
//
// Two builds assemble this exact tree: forge's own `build.mjs`, and dajgo-nocode's,
// which vendors a copy inside its archive. The second one used to *copy forge's dist
// directory* instead — which made every dajgo-nocode package a function of when forge
// was last packaged rather than of what forge's sources say. The failure was silent in
// the direction that matters: a forge template edited after forge's last build was
// simply absent from the nocode archive, and the nocode build succeeded and printed its
// size. It was caught once for real (a `ViewLink` change adding `aria-current="page"`,
// missing from an archive built 52 minutes later) and guarded after that by a staleness
// warning — a warning about a middle step that did not need to exist.
//
// So the middle step is gone and the layout lives here, imported by both. Nothing about
// *when* to build is decided here: this function copies files. Running tests, running
// `precompute`, and deciding whether the working tree is fit to package are each build's
// own business, and they answer those differently — see the note in dajgo-nocode's
// build.mjs about packaging another session's half-written state.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import path from 'node:path';

// The seven modules forge imports or spawns. The closure below is computed from
// them and reported, but every script ships regardless -- see the copy note at the
// call site.
export const SHARED_ENTRIES = [
  'binding-shapes.mjs',
  'bootstrap-selection.mjs',
  'component-required-inputs.mjs',
  'cost-audit.mjs',
  'create-vite-app.mjs',
  'manus-app-workflow.mjs',
  'resolve-industry-prompt.mjs',
];

// Only the indexes something in the closure actually opens. The other ten exist
// for `search-business-fragments.mjs`, which forge never calls -- and the pack
// knowledge they carry is already in `precomputed/packs/`.
export const SHARED_INDEXES = [
  'manus-industry-index.jsonl.gz',
  'manus-component-index.jsonl.gz',
  'manus-primitive-index.jsonl.gz',
];

// Forge's own directories, in the package's own layout.
// `evals` is 112KB of real request prompts, and it is here because two shipped tests
// calibrate against it: a check that "stays silent on the request corpus" is a claim about
// requests, and with the corpus absent those tests are two red lines at the receiving end
// rather than the evidence they were written to be. Measured on the first package that
// carried this file list: 1354 tests, 2 failing, both `ENOENT .../evals/evals.json` — the
// same failure mode `references` had before it was added here.
export const FORGE_OWN = ['SKILL.md', 'README.md', 'forge.mjs', 'scripts', 'references', 'templates', 'precomputed', 'evals'];

export function scriptClosure(root, entries) {
  const found = new Set();
  const pending = [...entries];
  const reference = /['"]\.\/([a-z0-9.-]+\.mjs)['"]|join\([^)]*?['"]([a-z0-9-]+\.mjs)['"]/gu;
  while (pending.length > 0) {
    const name = pending.pop();
    if (found.has(name)) continue;
    const file = path.join(root, name);
    if (!existsSync(file)) continue;
    found.add(name);
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(reference)) {
      const target = match[1] ?? match[2];
      if (target && !found.has(target)) pending.push(target);
    }
  }
  return [...found].sort();
}

export function gzipTree(root) {
  let saved = 0;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const target = path.join(root, entry.name);
    if (entry.isDirectory()) {
      saved += gzipTree(target);
      continue;
    }
    if (target.endsWith('.gz')) continue;
    const raw = readFileSync(target);
    const packed = gzipSync(raw, { level: 9 });
    writeFileSync(`${target}.gz`, packed);
    rmSync(target);
    saved += raw.length - packed.length;
  }
  return saved;
}

// 416 个分片各压各的，还是一条流压到底。
//
// `gzipTree` 给每个 shard 单独 gzip，于是 416 个 8KB 的流各带一本字典，而这些 shard 之间几乎
// 全是同一套键名和同一批行业词。实测：解压后合计 10.5MB，逐个压是 2.44MB，合成一条流再压是
// **1.73MB**——同样的字节，少 0.71MB，而这 0.71MB 在 zip 里是原样带过去的（已压缩的内容 zip
// 再压不动）。整个包 10.78MB，这一项就是 7%。
//
// 代价说清楚：只要一个包的调用方（`shell-topology`、`resolve-domain`）第一次读时要解整条流，
// 实测 70ms 解压 + 95ms 解析 416 条，进程内缓存一次。原本是 5ms 读一个 8KB 分片。换来的是
// 语料先验那条路径从 416 次 open 变成 1 次——`industry-view-prior` 本来就要全读，而 SKILL.md
// 说的「加载全部 416 个分片不到一秒」就是它。
//
// 源码树保持一个分片一个文件（那是人要读要 diff 的形态）；合并只发生在打包时，读取端两种都认。
export function bundlePackShards(root) {
  const dir = path.join(root, 'precomputed/packs');
  if (!existsSync(dir)) return 0;
  const lines = [];
  let raw = 0;
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith('.json')) continue;
    const text = readFileSync(path.join(dir, name), 'utf8').trim();
    raw += Buffer.byteLength(text);
    // 一行一个 shard，逐字节照抄：shard 自己第一个键就是 `pack`，读取端按它建索引，
    // 所以这里不需要再包一层 `{id, bundle}` 把字节数加回去。
    lines.push(text);
  }
  if (lines.length === 0) return 0;
  const packed = gzipSync(Buffer.from(`${lines.join('\n')}\n`), { level: 9 });
  writeFileSync(path.join(root, 'precomputed/packs.jsonl.gz'), packed);
  rmSync(dir, { recursive: true, force: true });
  return raw - packed.length;
}

// 缩进不是内容。
//
// 语料是 1,250 个两空格缩进的 JSON：15.73MB 压平成 9.95MB，zip 从 3.72MB 降到 3.29MB。
// zip 对空白压得好但不是免费。解析出来的对象一模一样，所以这一步没有语义风险——唯一的代价是
// 装好的包里那些 JSON 不再适合人直接读，而它们本来就是给编译器读的（源码树不动）。
export function minifyJsonTree(root) {
  let saved = 0;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const target = path.join(root, entry.name);
    if (entry.isDirectory()) {
      saved += minifyJsonTree(target);
      continue;
    }
    if (!entry.name.endsWith('.json')) continue;
    const raw = readFileSync(target, 'utf8');
    let minified;
    try {
      minified = JSON.stringify(JSON.parse(raw));
    } catch {
      // JSONL、带注释的配置、半写的文件：原样留下。压缩率不值得赌一个装不起来的包。
      continue;
    }
    if (minified.length >= raw.length) continue;
    writeFileSync(target, minified);
    saved += Buffer.byteLength(raw) - Buffer.byteLength(minified);
  }
  return saved;
}

export function treeSize(root) {
  let total = 0;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const target = path.join(root, entry.name);
    total += entry.isDirectory() ? treeSize(target) : statSync(target).size;
  }
  return total;
}

// The outermost `node_modules` on each branch inside an already-copied `node_modules`.
//
// It stops at the first one rather than collecting all of them: removing that directory
// takes the whole subtree with it, and a cycle copied 21 levels deep is 21 nested
// directories that are all one `rmSync` away. So the results are siblings — never nested
// in each other — and the order they come back in cannot matter.
//
// Real directories only. `withFileTypes` reports a symlink as neither file nor directory
// here, so a surviving link is skipped: it is not a tree to recurse into, and unlinking it
// would be a different operation than the one this is for.
/**
 * Every symlink under `root`, without following any of them. The counterpart of
 * `nestedNodeModules`: that one lists directories to delete, this one lists links, and the
 * two are kept apart because a link is not a tree -- recursing into it is how a cycle turns
 * into an infinite walk.
 */
export function packageSymlinks(root, found = []) {
  if (!existsSync(root)) return found;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const target = path.join(root, entry.name);
    if (entry.isSymbolicLink()) found.push(target);
    else if (entry.isDirectory()) packageSymlinks(target, found);
  }
  return found;
}

export function nestedNodeModules(root, found = []) {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const target = path.join(root, entry.name);
    if (entry.name === 'node_modules') found.push(target);
    else nestedNodeModules(target, found);
  }
  return found;
}

/**
 * Assemble a complete dajgo-forge package tree at `target`.
 *
 * @param {string} skillRoot forge's own source root (`new-sKills`)
 * @param {string} sharedRoot `assets/manus-web-dev`
 * @param {string} target directory to build the tree into; created if absent
 * @returns {{closure: string[], precomputedGzipSaved: number}} what a build reports
 */
export function assembleForgePackage(skillRoot, sharedRoot, target) {
  mkdirSync(target, { recursive: true });
  const skipped = [];
  for (const own of FORGE_OWN) {
    const source = path.join(skillRoot, own);
    // Absent is allowed, because this list carries two kinds of entry: the ones a forge
    // checkout cannot be without (`scripts`, `templates`, `precomputed`) and the ones a
    // *partial* tree legitimately lacks. Throwing on the second kind makes packaging fail
    // on a tree that would have produced a working skill. What must not happen instead is a
    // silent omission, so the caller is told which ones were not there.
    if (!existsSync(source)) {
      skipped.push(own);
      continue;
    }
    cpSync(source, path.join(target, own), { recursive: true });
  }
  // 416 pack bundles are 10.5MB of JSON that decompresses to the same bytes either way,
  // and they ship as one stream rather than 416 — see `bundlePackShards`.
  const precomputedGzipSaved = bundlePackShards(target);

  const sharedTarget = path.join(target, 'assets/manus-web-dev');
  mkdirSync(path.join(sharedTarget, 'scripts'), { recursive: true });
  const closure = scriptClosure(path.join(sharedRoot, 'scripts'), SHARED_ENTRIES);
  // Every script ships, not just the import closure. `createViteApp` *copies*
  // `verify-generated-app.mjs` into the generated app's `.manus/quality/` -- a
  // runtime data dependency that no import graph can see, and the packaged install
  // died on it. The closure trimming was worth 200KB against a 26MB pack directory;
  // being wrong about it costs a broken install, so the closure is now reported
  // rather than enforced.
  cpSync(path.join(sharedRoot, 'scripts'), path.join(sharedTarget, 'scripts'), { recursive: true });
  mkdirSync(path.join(sharedTarget, 'indexes'), { recursive: true });
  for (const name of SHARED_INDEXES) {
    cpSync(path.join(sharedRoot, 'indexes', name), path.join(sharedTarget, 'indexes', name));
  }
  cpSync(path.join(sharedRoot, 'BusinessComponents'), path.join(sharedTarget, 'BusinessComponents'), { recursive: true });
  // Maintainer references. No installed flow opens them.
  rmSync(path.join(sharedTarget, 'BusinessComponents/examples'), { force: true, recursive: true });
  cpSync(path.join(sharedRoot, 'IndustryPacks'), path.join(sharedTarget, 'IndustryPacks'), { recursive: true });
  // No offline reference image ships and no comp-drawing/choosing stage exists to open one
  // -- both removed together. `visual-recommendation.json` still ships and still compiles
  // into every generated app's theme (`compile-theme.mjs`), including the `shell`/
  // `fillTarget`/`composition`/`visualTone` facts folded in from the former reference
  // images before they were deleted from the corpus. Stripped explicitly here (as well as
  // absent from the source tree) so a stray file added back later does not silently start
  // shipping again.
  // The per-pack prose the index was built from. Its facts ship inside
  // `precomputed/packs/`, and `select-industry-pack` stopped loading it.
  for (const audience of ['tob', 'toc']) {
    const audienceRoot = path.join(sharedTarget, 'IndustryPacks', audience);
    for (const pack of readdirSync(audienceRoot)) {
      rmSync(path.join(audienceRoot, pack, 'knowledge.json'), { force: true });
      rmSync(path.join(audienceRoot, pack, 'visual-reference.webp'), { force: true });
    }
  }
  cpSync(path.join(sharedRoot, 'ProviderAdapters'), path.join(sharedTarget, 'ProviderAdapters'), { recursive: true });
  cpSync(path.join(sharedRoot, 'package.json'), path.join(sharedTarget, 'package.json'));
  cpSync(path.join(sharedRoot, 'package-lock.json'), path.join(sharedTarget, 'package-lock.json'));
  // The package's `node_modules` comes from the lockfile, not from this machine.
  //
  // It used to be `cpSync(sharedRoot/node_modules, …, { dereference: true })` -- whatever the
  // build box had installed, links followed. Twice that shipped a `node_modules` symlink cycle
  // as 21 copies of playwright-core (34.4MB where 16MB was content; then 36.1MB where 14.4MB
  // was), and a third time it would have shipped whichever version happened to be on disk.
  // Every prune and gate added afterwards (`nestedNodeModules`, `packageSymlinks`, the archive
  // audit in build.mjs) was a fence around a copy that should not have been made from there.
  //
  // `npm ci` reads `package.json` + `package-lock.json` -- both tracked, the lock carrying
  // `resolved` and `integrity` -- and installs exactly that into the target: same bytes on any
  // machine, no relation to what the checkout's own `node_modules` holds or links to. Measured:
  // 0.4s from a warm cache, one package, 1.55.0. `--prefer-offline` uses the cache when the
  // tarball is there and only then reaches the registry; `--ignore-scripts` because nothing in
  // playwright-core needs to run at install and a build must not run somebody's postinstall.
  //
  // A failure is loud and final. Falling back to copying from the checkout would put the
  // machine-state dependency straight back, silently, on exactly the machine where it is most
  // likely wrong (no cache, no network). The message says how to warm the cache once.
  try {
    execFileSync('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline'],
      { cwd: sharedTarget, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' });
  } catch (error) {
    const stderr = String(error?.stderr ?? error?.message ?? error).trim().split('\n').slice(-6).join('\n');
    throw new Error('FORGE_VENDOR_NPM_CI_FAILED: `npm ci` could not install assets/manus-web-dev/package-lock.json '
      + `into the package (cwd ${sharedTarget}). The package's node_modules comes from that lockfile and `
      + 'nowhere else; there is no fallback to copying from this checkout. If this machine is offline, '
      + 'warm the cache once while online: `npm cache add playwright-core@<version in package.json>`.\n'
      + stderr);
  }
  // `npm ci` writes `.bin/playwright-core -> ../playwright-core/cli.js`: a symlink, which the
  // archive must not carry (`zip -r` follows links; see build.mjs), and a CLI nobody in the
  // package runs -- `loadChromium` requires the module. `.package-lock.json` is npm's own
  // record of the tree and stays.
  rmSync(path.join(sharedTarget, 'node_modules/.bin'), { force: true, recursive: true });
  // Two prunes kept as fences, not as the plan: a lockfile install writes no nested
  // `node_modules` for a single dependency and no other links, so both should find nothing.
  // They stay because the cost is a directory walk and the thing they catch is 21 copies.
  // An empty lockfile (the miniature tree the test assembles) installs nothing and writes no
  // `node_modules` at all; the fences then have nothing to walk.
  if (existsSync(path.join(sharedTarget, 'node_modules'))) {
    for (const nested of nestedNodeModules(path.join(sharedTarget, 'node_modules'))) {
      rmSync(nested, { force: true, recursive: true });
    }
    for (const link of packageSymlinks(path.join(sharedTarget, 'node_modules'))) {
      rmSync(link, { force: true });
    }
  }
  // playwright-core ships a trace viewer and its TypeScript declarations. Browser QA
  // launches headless Chromium and never loads either.
  for (const unused of ['lib/vite', 'types']) {
    rmSync(path.join(sharedTarget, 'node_modules/playwright-core', unused), { force: true, recursive: true });
  }
  return { closure, precomputedGzipSaved, ...(skipped.length > 0 ? { skipped } : {}) };
}

/**
 * The `package-identity.json` an assembled tree carries. `skill-identity.mjs` reads it
 * at runtime to say which build an install came from, so a vendored copy needs one too.
 *
 * @param {string} skillRoot forge's source root
 * @param {string} target the assembled tree
 * @param {object} extra fields the calling build wants recorded (e.g. `vendoredBy`)
 */
export function forgeIdentity(skillRoot, target, extra = {}, hash = null) {
  const manifest = JSON.parse(readFileSync(path.join(skillRoot, 'precomputed/manifest.json'), 'utf8'));
  return {
    name: 'dajgo-forge',
    version: JSON.parse(readFileSync(path.join(skillRoot, 'package.json'), 'utf8')).version,
    builtFrom: 'dajago-app-template shared assets',
    precomputed: manifest,
    ...extra,
    ...(hash
      ? {
        entrypoints: Object.fromEntries(
          ['SKILL.md', 'forge.mjs', 'scripts/brief.mjs', 'scripts/stages.mjs'].map(file => [
            file, hash(readFileSync(path.join(target, file))),
          ]),
        ),
      }
      : {}),
  };
}
