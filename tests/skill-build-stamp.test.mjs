import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { compactWorkflowCommandResult } from '../packages/shared/scripts/manus-app-workflow.mjs';
import { checkoutBuild, installedSkillIdentity } from '../packages/shared/scripts/skill-identity.mjs';

// Four times in one session a failure was analysed against source the installed
// package did not contain, because answering "which build produced this" meant
// hashing a file by hand. A failure that cannot identify its own build turns every
// diagnosis into a guess about staleness.

test('a failed result names the build that produced it', () => {
  const compacted = compactWorkflowCommandResult('complete-release', {
    status: 'failed',
    problems: ['desktop.identityFailures: missing-active-role-projection:admin'],
  });

  assert.equal(typeof compacted.skillBuild, 'string');
  assert.ok(compacted.skillBuild.length > 0);
});

test('a passing result stays clean', () => {
  const compacted = compactWorkflowCommandResult('complete-release', {
    status: 'released',
    releaseReady: true,
  });

  assert.equal('skillBuild' in compacted, false);
});

test('an installed package reports version plus content build, not just version', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-identity-'));
  await mkdir(path.join(root, 'assets/scripts'), { recursive: true });
  await writeFile(
    path.join(root, 'package-identity.json'),
    JSON.stringify({
      skill: { name: 'dajago-app-template', version: '1.64.0' },
      content: { treeSha256: 'abcdef0123456789abcdef' },
    }),
  );
  const identity = installedSkillIdentity(path.join(root, 'assets/scripts'));

  assert.equal(identity.source, 'installed-package');
  // Two redeploys of the same version number must be distinguishable.
  assert.equal(identity.build, 'abcdef012345');
});

// A source checkout stamped `build: null`, so every app it generated recorded the same
// identity. Measured over an 8-PRD evaluation suite: 8/8 apps carried
// `{"version":"1.64.0","build":null,"source":"source-checkout"}` — a baseline arm and a
// candidate arm were indistinguishable from their own output, which is the one question
// an A/B exists to answer.
function fakeGit(responses) {
  return (root, args) => {
    const key = args[0];
    if (!(key in responses)) throw new Error(`unexpected git ${args.join(' ')}`);
    if (responses[key] instanceof Error) throw responses[key];
    return responses[key];
  };
}

const COMMIT = '17603a891ebc78d163a08139413d8e9687c09f3c';

test('a clean checkout is identified by its commit', () => {
  const build = checkoutBuild('/repo', { git: fakeGit({ 'rev-parse': `${COMMIT}\n`, status: '' }) });

  assert.equal(build.commit, COMMIT);
  assert.equal(build.build, '17603a891ebc');
  assert.equal(build.dirty, false);
});

test('two different uncommitted trees on one commit get different build ids', () => {
  const first = checkoutBuild('/repo', { git: fakeGit({
    'rev-parse': COMMIT,
    status: ' M packages/nocode/scripts/verify.mjs\n',
    diff: '@@ -1 +1 @@\n-const a = 1;\n+const a = 2;\n',
  }) });
  const second = checkoutBuild('/repo', { git: fakeGit({
    'rev-parse': COMMIT,
    status: ' M packages/nocode/scripts/verify.mjs\n',
    diff: '@@ -1 +1 @@\n-const a = 1;\n+const a = 3;\n',
  }) });

  assert.equal(first.dirty, true);
  assert.equal(second.dirty, true);
  assert.match(first.build, /^17603a891ebc\+[0-9a-f]{8}$/u);
  // The porcelain names the same file in both, so a digest over names alone would collide.
  assert.notEqual(first.build, second.build);
});

test('a checkout that is not a git repository reports what it always did', () => {
  const build = checkoutBuild('/repo', { git: fakeGit({ 'rev-parse': new Error('not a git repository') }) });

  assert.equal(build, null);
});

test('an unreadable working tree is reported as unknown, not as clean', () => {
  const build = checkoutBuild('/repo', { git: fakeGit({ 'rev-parse': COMMIT, status: new Error('index.lock') }) });

  assert.equal(build.dirty, null, 'null is "not known"; false would claim the tree was clean');
  assert.equal(build.build, '17603a891ebc');
});

test('a source checkout carries its commit into the identity the app is stamped with', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-checkout-'));
  await mkdir(path.join(root, 'assets/scripts'), { recursive: true });
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'dajago-app-template', version: '1.64.0' }));
  await writeFile(path.join(root, 'SKILL.md'), '# skill\n');

  const identity = installedSkillIdentity(path.join(root, 'assets/scripts'), {
    git: fakeGit({ 'rev-parse': COMMIT, status: '' }),
  });

  assert.equal(identity.source, 'source-checkout');
  assert.equal(identity.build, '17603a891ebc');
  assert.equal(identity.dirty, false);
  assert.equal(identity.commit, COMMIT);
});
