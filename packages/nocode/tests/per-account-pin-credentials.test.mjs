// U31:评测用四个账号共用一个 PIN,审计留痕 12/12 同一串遮罩。
//
// 这一组钉运行时和消费方那一半:
//   - 适配器真跑 —— `CredentialStore` 每行 `pin_hash = account.pinHash ?? initialPinHash ?? ''`,
//     各自的 PIN 能过、互换不过、共享标量仍能过没带自己 pinHash 的老账号;
//   - judge / smoke / 收据探针的凭据选择 —— 账号带 `pinHash` 且没有 `NOCODE_EVAL_PIN` 时,按
//     identifier 重算出**不同**的 PIN;环境变量在场时仍是共享的那一个(既有行为);
//   - 交付说明逐账号印 PIN;
//   - nocode 与 forge 各持一份 `evalAccessPins`(静态导入不成立),两份必须是同一个函数。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { forgeFile, scratchDir, sharedFile } from './paths.mjs';
import { evalAccessPins, evalPinFor, evalPinsOf } from '../scripts/lib/eval-access-pins.mjs';
import { evalAccessPins as fromFixtures } from '../scripts/fixtures.mjs';
import { evalCredentialsFor } from '../scripts/visual-judge.mjs';
import { handover } from '../scripts/handover.mjs';

const { CredentialStore } = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/credential-store.ts'));
const { hashAccountPasscode, verifyAccountPasscode } = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts'));
const codec = { hash: hashAccountPasscode, verify: verifyAccountPasscode };

const IDS = ['owner@example.test', 'admin@example.test', 'doctor@example.test', 'tech@example.test'];
const pins = evalAccessPins(IDS);
const passcode = 'EvalOnly!2026';

test('适配器真跑:两个账号各自的 pinHash —— 各自能过、互换不过、共享标量仍能过老账号', () => {
  const [a, b, c] = IDS;
  const sharedPin = '5555';
  const accounts = [
    { identifier: a, pinHash: hashAccountPasscode(pins.get(a)) },
    { identifier: b, pinHash: hashAccountPasscode(pins.get(b)) },
    { identifier: c }, // 没带自己的,落到共享的那一个
  ];
  const store = new CredentialStore(new DatabaseSync(':memory:'), accounts, passcode, hashAccountPasscode(sharedPin), codec);
  assert.equal(store.verify(a, passcode, pins.get(a)), true);
  assert.equal(store.verify(b, passcode, pins.get(b)), true);
  assert.equal(store.verify(a, passcode, pins.get(b)), false, '互换不过 —— 否则留痕仍分不出是谁');
  assert.equal(store.verify(b, passcode, pins.get(a)), false);
  assert.equal(store.verify(a, passcode, sharedPin), false, '带自己 pinHash 的账号不认共享 PIN');
  assert.equal(store.verify(c, passcode, sharedPin), true, '没带自己 pinHash 的老账号仍走共享标量');
  assert.equal(store.verify(c, passcode, pins.get(c)), false);
  assert.equal(store.verify(a, `${passcode}!`, pins.get(a)), false, '口令错时 PIN 对也不放行');
});

test('没有共享标量、只有账号自己的 pinHash 时,门也是武装的;两者都没有时 PIN 关闭', () => {
  const [a, b] = IDS;
  const perAccount = new CredentialStore(new DatabaseSync(':memory:'),
    [{ identifier: a, pinHash: hashAccountPasscode(pins.get(a)) }, { identifier: b }], passcode, undefined, codec);
  assert.equal(perAccount.verifyPin(a, pins.get(a)), true);
  assert.equal(perAccount.verifyPin(b, pins.get(a)), false, '没带 pinHash 又没共享标量的行存空串,任何 PIN 都不过');
  assert.doesNotThrow(() => perAccount.change({ id: 'x', role: 'admin' }, ['admin'], b, { pin: '2468' }),
    'PIN 管理随门一起打开,管理员能给没设 PIN 的账号设一个');
  assert.equal(perAccount.verifyPin(b, '2468'), true);
  const off = new CredentialStore(new DatabaseSync(':memory:'), [{ identifier: a }, { identifier: b }], passcode, undefined, codec);
  assert.equal(off.verifyPin(a, pins.get(a)), false);
  assert.throws(() => off.change({ id: 'x', role: 'admin' }, ['admin'], a, { pin: '2468' }), /PIN management is disabled/u);
  assert.throws(() => new CredentialStore(new DatabaseSync(':memory:'), [{ identifier: a, pinHash: '1234' }], passcode, undefined, codec),
    /salted scrypt hash/u, '明文 PIN 写在 pinHash 上必须被拒');
});

test('两份 evalAccessPins 是同一个函数:nocode 副本与 forge 原本在同一批标识上给同一批 PIN', async () => {
  const forge = await import(pathToFileURL(await forgeFile('scripts/lib/eval-access-pins.mjs')).href);
  const many = Array.from({ length: 60 }, (_, index) => `eval.role${index}@example-${index % 7}.test`);
  for (const sample of [IDS, many, ['a', 'a', '', 'b']]) {
    assert.deepEqual([...forge.evalAccessPins(sample)], [...evalAccessPins(sample)]);
    assert.deepEqual([...fromFixtures(sample)], [...evalAccessPins(sample)], 'fixtures.mjs 的出口还是同一个函数');
  }
  assert.equal(new Set(evalAccessPins(many).values()).size, many.length, '60 个账号 60 个不同 PIN');
});

async function appRootWith(evalAccess) {
  const root = await scratchDir('per-account-pin-');
  const appRoot = path.join(root, 'generated-app');
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await writeFile(path.join(appRoot, 'industry', 'domain-plan.json'), JSON.stringify({
    template: 'web-db-user',
    policies: [
      { kind: 'role', id: 'admin', definition: { label: '管理员' } },
      { kind: 'role', id: 'guard', definition: { label: '保安' } },
    ],
    evalAccess,
  }));
  return { root, appRoot };
}

const perAccountAccess = () => ({
  passcode, scope: 'all', idleMs: 120_000, credentialAdminRoles: ['admin'],
  accounts: [
    { identifier: IDS[0], role: 'admin', pinHash: hashAccountPasscode(pins.get(IDS[0])) },
    { identifier: IDS[1], role: 'guard', pinHash: hashAccountPasscode(pins.get(IDS[1])) },
  ],
});

test('judge/smoke 的凭据选择:账号带 pinHash 且没有 NOCODE_EVAL_PIN 时,按 identifier 取到不同的 PIN', async () => {
  const saved = process.env.NOCODE_EVAL_PIN;
  delete process.env.NOCODE_EVAL_PIN;
  try {
    const { appRoot } = await appRootWith(perAccountAccess());
    const credentials = await evalCredentialsFor(appRoot);
    assert.equal(credentials.pin, undefined, '没有共享 PIN 可送');
    assert.equal(evalPinFor(credentials, 'admin'), pins.get(IDS[0]));
    assert.equal(evalPinFor(credentials, 'guard'), pins.get(IDS[1]));
    assert.notEqual(evalPinFor(credentials, 'admin'), evalPinFor(credentials, 'guard'));
    // 重算出来的正是入库散列对应的明文 —— 换票时服务端会放行。
    for (const account of perAccountAccess().accounts) {
      assert.equal(verifyAccountPasscode(account.pinHash, evalPinFor(credentials, account.role)), true);
    }
    // 共享标量、没有环境变量:PIN 不在盘上,什么都送不了(既有行为)。
    const shared = await evalCredentialsFor((await appRootWith({
      passcode, accounts: [{ identifier: IDS[0], role: 'admin' }], pinHash: hashAccountPasscode('4321'),
    })).appRoot);
    assert.equal(evalPinFor(shared, 'admin'), undefined);
    // 没有 PIN 的门:一个 pin 键都不出现,换票体逐字节不变。
    const plain = await evalCredentialsFor((await appRootWith({
      passcode, accounts: [{ identifier: IDS[0], role: 'admin' }],
    })).appRoot);
    assert.equal('pin' in plain, false);
    assert.equal('pinByRole' in plain, false);
    assert.equal(evalPinFor(plain, 'admin'), undefined);
    assert.equal(evalPinFor(null, 'admin'), undefined);
  } finally {
    if (saved !== undefined) process.env.NOCODE_EVAL_PIN = saved;
  }
});

test('NOCODE_EVAL_PIN 在场时压过重算 —— 每个角色都送环境变量里那一个', () => {
  const byRole = new Map([['admin', IDS[0]], ['guard', IDS[1]]]);
  const shared = evalPinsOf(perAccountAccess(), byRole, { NOCODE_EVAL_PIN: '8642' });
  assert.equal(shared.pin, '8642');
  assert.equal(shared.pinByRole, undefined);
  assert.equal(evalPinFor(shared, 'admin'), '8642');
  assert.equal(evalPinFor(shared, 'guard'), '8642');
  const derived = evalPinsOf(perAccountAccess(), byRole, {});
  assert.equal(derived.pin, undefined);
  assert.deepEqual([...derived.pinByRole], [['admin', pins.get(IDS[0])], ['guard', pins.get(IDS[1])]]);
});

test('交付说明逐账号印 PIN;共享标量的门印「另行交付」;没有 PIN 的门不多一列', async () => {
  const perAccount = await handover((await appRootWith(perAccountAccess())).root);
  assert.equal(perAccount.status, 'ok');
  assert.match(perAccount.body, /\| 角色 \| 登录标识 \| 口令 \| PIN \|/u);
  assert.match(perAccount.body, new RegExp(`\`${IDS[0]}\` \\| \`${passcode}\` \\| \`${pins.get(IDS[0])}\` \\|`, 'u'));
  assert.match(perAccount.body, new RegExp(`\`${IDS[1]}\` \\| \`${passcode}\` \\| \`${pins.get(IDS[1])}\` \\|`, 'u'));
  assert.match(perAccount.body, /每个账号一个自己的 PIN/u);
  const shared = await handover((await appRootWith({
    passcode, accounts: [{ identifier: IDS[0], role: 'admin' }], pinHash: hashAccountPasscode('4321'), idleMs: 120_000,
  })).root);
  assert.match(shared.body, /\| PIN \|/u);
  assert.match(shared.body, /PIN 另行交付：声明的是共享 pinHash/u);
  assert.equal(shared.body.includes('4321'), false);
  const plain = await handover((await appRootWith({ passcode, accounts: [{ identifier: IDS[0], role: 'admin' }] })).root);
  assert.equal(plain.body.includes('| PIN |'), false);
  assert.match(plain.body, /\| 角色 \| 登录标识 \| 口令 \|\n/u);
});
