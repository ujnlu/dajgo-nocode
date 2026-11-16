import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { doorFor } from '../scripts/preview.mjs';

// The moment the product changes hands.
//
// A ToB build now always has a passcode door (`domain-plan.mjs` synthesizes one when the
// request declares none) and a visitor who has not signed in holds no permissions at all.
// That is the point of it, and it makes the URL on its own a product nobody can open --
// 「指定评测账号无法按要求登录」 is a delivered console's own review finding. `verify`
// prints the table too, but the hand-over happens here, when somebody copies this line to
// somebody else.
async function appRootWith(evalAccess) {
  const root = await scratchDir('nocode-door-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/domain-plan.json'),
    JSON.stringify({ schemaVersion: 1, ...(evalAccess ? { evalAccess } : {}) }),
  );
  return root;
}

test('the accounts travel with the URL', async () => {
  const root = await appRootWith({
    passcode: 'k7f2mnp4qr',
    accounts: [{ identifier: 'admin', role: 'admin' }, { identifier: 'guard', role: 'guard' }],
  });
  const door = await doorFor(root);
  assert.equal(door.signIn.passcode, 'k7f2mnp4qr');
  assert.deepEqual(door.signIn.accounts.map(account => account.identifier), ['admin', 'guard']);
  assert.match(door.signIn.note, /reads as empty/u);
});

test('a product with no door says nothing about one', async () => {
  assert.deepEqual(await doorFor(await appRootWith(null)), {});
  // An app scaffolded before the door existed, and any root whose plan is unreadable: the
  // preview still returns its URL rather than failing over a key it could not find.
  assert.deepEqual(await doorFor(path.join(tmpdir(), 'nocode-door-absent')), {});
});

test('a half-declared door is not offered as one', async () => {
  assert.deepEqual(await doorFor(await appRootWith({ passcode: 'k7f2mnp4qr', accounts: [] })), {});
  assert.deepEqual(
    await doorFor(await appRootWith({ accounts: [{ identifier: 'admin', role: 'admin' }] })),
    {},
  );
});
