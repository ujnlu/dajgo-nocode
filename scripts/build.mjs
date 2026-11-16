import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { computePackageIdentity } from './package-identity.mjs';

const repoRoot = resolve(import.meta.dirname, '..');
const distRoot = resolve(repoRoot, 'dist');
const packageRoot = resolve(distRoot, 'dajago-app-template');
const archive = resolve(distRoot, 'dajago-app-template.zip');
const sources = ['SKILL.md', 'dajgo.mjs', 'agents', 'references'];

execFileSync(process.execPath, ['scripts/validate.mjs'], { cwd: repoRoot, stdio: 'inherit' });
// node_modules is not tracked in git but ships inside the archive so an
// unzip-only install stays self-contained (browser QA imports playwright-core).
const runtimeRoot = resolve(repoRoot, 'packages/shared');
try {
  readFileSync(resolve(runtimeRoot, 'node_modules/playwright-core/package.json'));
} catch {
  execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: runtimeRoot, stdio: 'inherit' });
}
rmSync(distRoot, { force: true, recursive: true });
mkdirSync(packageRoot, { recursive: true });
for (const source of sources) {
  cpSync(resolve(repoRoot, source), resolve(packageRoot, source), { recursive: true });
}
cpSync(runtimeRoot, resolve(packageRoot, 'assets/manus-web-dev'), { recursive: true });
// BusinessComponents/examples are maintainer references; no installed-Skill
// flow reads them, so they stay out of the shipped archive.
rmSync(resolve(packageRoot, 'assets/manus-web-dev/BusinessComponents/examples'), {
  force: true,
  recursive: true,
});
// playwright-core ships its trace viewer, HTML report and codegen recorder UI under
// lib/vite, and its TypeScript declarations under types/. Browser QA launches headless
// Chromium and drives pages; that path loads 268 modules and not one of them is in
// either directory -- the only reference into lib/vite is a lazy require.resolve inside
// the recorder, which no collector opens, and .d.ts files are never read at runtime.
// Together they are 4.5MB of an 8.5MB dependency in an archive that installs by unzip.
for (const unusedRuntimePath of ['lib/vite', 'types']) {
  rmSync(
    resolve(packageRoot, 'assets/manus-web-dev/node_modules/playwright-core', unusedRuntimePath),
    { force: true, recursive: true },
  );
}
// knowledge.json is the maintainer source the knowledge index is built from;
// the index ships instead, and no installed-Skill flow reads the per-pack file,
// so it stays out of the archive the same way.
const packsRoot = resolve(packageRoot, 'assets/manus-web-dev/IndustryPacks');
for (const audience of ['tob', 'toc']) {
  const audienceRoot = resolve(packsRoot, audience);
  for (const pack of readdirSync(audienceRoot)) {
    rmSync(resolve(audienceRoot, pack, 'knowledge.json'), { force: true });
  }
}
const manifest = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'));
writeFileSync(
  resolve(packageRoot, 'package-identity.json'),
  `${JSON.stringify(
    computePackageIdentity(packageRoot, {
      skill: { name: manifest.name, version: manifest.version },
      exclude: ['assets/manus-web-dev/node_modules'],
      entrypoints: [
        'SKILL.md',
        'dajgo.mjs',
        'assets/manus-web-dev/scripts/bootstrap-selection.mjs',
        'assets/manus-web-dev/scripts/manus-app-workflow.mjs',
      ],
    }),
    null,
    2,
  )}\n`,
);
// No symlink may reach the archive: `zip -r` follows links, and a single self-referencing
// `node_modules/node_modules` link (hand-made, twice, on 2026-09-07) turned 10.6MB / 3,046
// entries into 32.2MB / 9,906 -- 21 nested copies of playwright-core. Refuse by name rather
// than prune: the link is somebody's mistake in the checkout, and the build is where it shows.
//
// Not every link is a mistake: `npm ci` writes `node_modules/.bin/<cmd> -> ../<pkg>/cli.js`.
// `cpSync` rewrites such a link to the *absolute* path of its source, so the copy in the
// package points at this machine and would ship broken. A link whose source resolves inside
// the checkout and is not its own ancestor is therefore replaced with a copy of what it points
// at -- what `zip -r` would have produced anyway, minus the machine path. A link that leaves
// the checkout, dangles, or points at an ancestor (the cycle above) is refused by name.
const symlinksInPackage = [];
const walkForLinks = dir => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name);
    if (entry.isSymbolicLink()) {
      let target = null;
      try { target = realpathSync(full); } catch { target = null; }
      const insideCheckout = target !== null && target.startsWith(`${repoRoot}/`) && !target.startsWith(`${distRoot}/`);
      const sourceDir = resolve(repoRoot, dir.slice(packageRoot.length + 1).replace(/^assets\/manus-web-dev/u, 'packages/shared'));
      const cyclic = target !== null && (sourceDir === target || sourceDir.startsWith(`${target}/`));
      if (insideCheckout && !cyclic) {
        rmSync(full);
        cpSync(target, full, { recursive: true, dereference: true });
        continue;
      }
      symlinksInPackage.push(`${full.slice(packageRoot.length + 1)} -> ${target ?? '(dangling)'}`);
    } else if (entry.isDirectory()) walkForLinks(full);
  }
};
walkForLinks(packageRoot);
if (symlinksInPackage.length > 0) {
  rmSync(distRoot, { force: true, recursive: true });
  throw new Error(`BUILD_SYMLINK_IN_PACKAGE: ${symlinksInPackage.length} symlink(s) would ship; remove them from the checkout first:\n  ${symlinksInPackage.join('\n  ')}`);
}
try {
  execFileSync('zip', ['-q', '-r', '-X', 'dajago-app-template.zip', 'dajago-app-template'], {
    cwd: distRoot,
    stdio: 'inherit',
  });
} catch (error) {
  if (error?.code === 'ENOENT') {
    throw new Error('The `zip` command is required to build the Skill archive; install zip and retry.');
  }
  throw error;
}

const digest = createHash('sha256').update(readFileSync(archive)).digest('hex');
writeFileSync(`${archive}.sha256`, `${digest}  dajago-app-template.zip\n`);
console.log(`built ${archive}`);
