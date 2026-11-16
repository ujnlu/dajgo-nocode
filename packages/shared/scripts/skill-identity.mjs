import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

// One `git` invocation, never interactive, never touching the index. `--no-optional-locks`
// is load-bearing: this repository is worked by several sessions at once, and a plain
// `git status` refreshes (and locks) the index underneath whichever of them is mid-commit.
function defaultGit(root, args) {
  return execFileSync('git', ['--no-optional-locks', '-C', root, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 10_000,
    maxBuffer: 64 * 1024 * 1024,
  });
}

/**
 * The build id of a source checkout: its commit, plus a digest of whatever is not
 * committed.
 *
 * An installed package carries `content.treeSha256`, so two redeploys of one version
 * number stay distinguishable. A source checkout carried nothing, and reported
 * `build: null` — so every app it generated stamped an identical
 * `.manus/skill-build.json`. Measured over an 8-PRD evaluation run: 8/8 apps recorded
 * `{"version":"1.64.0","build":null,"source":"source-checkout"}`. Two Skill trees under
 * A/B — a baseline worktree and a candidate one — were therefore indistinguishable from
 * their own output, which is the single question an A/B exists to answer, and the
 * build-drift notice that reads this field was dead in the mode all development uses.
 *
 * `dirty` is reported rather than folded away. A digest keeps two uncommitted trees
 * apart, but it cannot make either of them reproducible: an arm generated from a dirty
 * tree cannot be regenerated from its own record, and an acceptance run has to be able
 * to say so instead of quietly scoring it.
 *
 * Returns `null` when the checkout is not a git repository or git is unavailable —
 * exactly the value this field held before, so nothing that reads it gains a new shape
 * to handle.
 */
export function checkoutBuild(root, { git = defaultGit } = {}) {
  let commit;
  try {
    commit = String(git(root, ['rev-parse', 'HEAD'])).trim();
  } catch {
    return null;
  }
  if (!/^[0-9a-f]{40}$/u.test(commit)) return null;
  const short = commit.slice(0, 12);
  let status = '';
  try {
    status = String(git(root, ['status', '--porcelain']));
  } catch {
    // A commit with an unknown working tree is still a better identity than none. Say
    // the tree is unreadable rather than implying it was clean.
    return { commit, build: short, dirty: null };
  }
  const changed = status.split('\n').filter(line => line.trim() !== '');
  if (changed.length === 0) return { commit, build: short, dirty: false };
  // The porcelain lines alone name the changed files without their contents, so two
  // different edits to one file would collide. `diff HEAD` supplies the contents for
  // everything tracked; an untracked file contributes its path, which is all the
  // porcelain knows about it.
  let diff = '';
  try {
    diff = String(git(root, ['diff', 'HEAD']));
  } catch {
    diff = '';
  }
  const digest = createHash('sha256').update(`${changed.join('\n')}\0${diff}`).digest('hex').slice(0, 8);
  return { commit, build: `${short}+${digest}`, dirty: true };
}

// Resolves the identity of the skill installation that owns scriptDir, for
// diagnostics: an installed package carries package-identity.json at its
// root (written by scripts/build.mjs); a source checkout falls back to the
// repo package.json version and the commit it is parked on. Failure output that
// names an exact installed version lets a stale cloud install be distinguished
// from a real defect before any repair or reinstall (see SOURCES.md).
export function installedSkillIdentity(scriptDir, { git } = {}) {
  for (let dir = scriptDir; ; ) {
    try {
      const identity = JSON.parse(readFileSync(path.join(dir, 'package-identity.json'), 'utf8'));
      if (identity?.skill?.name) {
        // The content-tree hash distinguishes two installs of the same
        // version number — repeated redeploys during template debugging
        // otherwise all report the identical version.
        const build = typeof identity?.content?.treeSha256 === 'string'
          ? identity.content.treeSha256.slice(0, 12)
          : null;
        return { ...identity.skill, build, source: 'installed-package', root: dir };
      }
    } catch {
      // keep walking
    }
    try {
      const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
      if (manifest?.name && manifest?.version && statSync(path.join(dir, 'SKILL.md')).isFile()) {
        const checkout = checkoutBuild(dir, git ? { git } : {});
        return {
          name: manifest.name,
          version: manifest.version,
          build: checkout?.build ?? null,
          source: 'source-checkout',
          root: dir,
          ...(checkout ? { commit: checkout.commit, dirty: checkout.dirty } : {}),
        };
      }
    } catch {
      // keep walking
    }
    const parent = path.dirname(dir);
    if (parent === dir) return { name: 'unknown', version: 'unknown', source: 'unresolved', root: null };
    dir = parent;
  }
}
