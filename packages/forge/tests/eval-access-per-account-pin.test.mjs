// U31:评测用四个账号共用一个 PIN,审计留痕 12/12 同一串遮罩。
//
// 这一组钉编译那一半:`evalAccess.pin: "per-account"` 在 `derive` 里变成每账号一个
// `accounts[].pinHash`(明文不进域),`domain-plan.mjs` 原样投影它并按「共享 pinHash 或任一
// 账号有 pinHash」决定门要不要第二个因子;没写这些键的契约投影逐字节不变。
// 散列由适配器自己的 `verifyAccountPasscode` 反验 —— `derive` 那一侧不导入 .ts,格式漂移
// 只能在这里被抓住。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';
import { compileEvalAccessPins, evalAccessPins, hashPasscodeScryptV1 } from '../scripts/lib/eval-access-pins.mjs';
import { deriveDomain } from '../scripts/derive-domain.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { verifyAccountPasscode } = await import(pathToFileURL(path.join(
  ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts',
)).href);

const SHARED = 'scrypt-v1$abcdefghijklmnopqrstuv$abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ';
const ACCOUNTS = [
  { identifier: 'owner@example.test', role: 'admin' },
  { identifier: 'guard@example.test', role: 'guard' },
];

function console_(evalAccess) {
  return {
    audience: 'tob',
    app: {
      id: 'security-desk',
      entities: [{
        name: 'Vehicle', label: '车辆', primaryField: 'plate',
        fields: [{ name: 'plate', label: '车牌', type: 'text' }],
      }],
      roles: {
        defaultRole: 'guard',
        roles: {
          admin: { label: '管理员', access: '*' },
          guard: { label: '保安', entities: { Vehicle: { read: true, create: false, update: true, delete: false } } },
        },
      },
      ...(evalAccess === undefined ? {} : { evalAccess }),
    },
  };
}

test('domain-plan 投影每账号的 pinHash,不再需要共享的标量;idleMs 与 credentialAdminRoles 随之武装', () => {
  const pins = ACCOUNTS.map(account => hashPasscodeScryptV1('1234'));
  const plan = compileDomainPlan(console_({
    passcode: 'Eval!2026', credentialAdminRoles: ['admin', 'undeclared'],
    accounts: ACCOUNTS.map((account, index) => ({ ...account, pinHash: pins[index] })),
  }));
  assert.equal(plan.evalAccess.pinHash, undefined, '没写共享标量就不该出现共享标量');
  assert.deepEqual(plan.evalAccess.accounts.map(account => account.pinHash), pins);
  assert.equal(plan.evalAccess.idleMs, 120_000, '任一账号有 pinHash 就武装空闲锁,默认 2 分钟');
  assert.deepEqual(plan.evalAccess.credentialAdminRoles, ['admin']);
  assert.throws(() => compileDomainPlan(console_({
    passcode: 'Eval!2026', accounts: [{ ...ACCOUNTS[0], pinHash: '1234' }],
  })), /accounts\[\]\.pinHash/u, '明文 PIN 写在 pinHash 上必须被拒,不能静默入域');
});

test('不声明每账号 pinHash 的契约,投影逐字节不变', () => {
  // 期望值按 `stableContractValue` 的键序写,和改动前的 HEAD 投影逐字节相同(改动时用
  // `git show HEAD:` 那一份并排跑过四种形状,全部 IDENTICAL)。
  const shared = compileDomainPlan(console_({ passcode: 'Eval!2026', accounts: ACCOUNTS })).evalAccess;
  assert.equal(JSON.stringify(shared), JSON.stringify({ accounts: ACCOUNTS, passcode: 'Eval!2026', scope: 'all' }));
  const sharedPin = compileDomainPlan(console_({
    passcode: 'Eval!2026', pinHash: SHARED, idleMs: 300_000, credentialAdminRoles: ['admin'], accounts: ACCOUNTS,
  })).evalAccess;
  assert.equal(JSON.stringify(sharedPin), JSON.stringify({
    accounts: ACCOUNTS, credentialAdminRoles: ['admin'], idleMs: 300_000,
    passcode: 'Eval!2026', pinHash: SHARED, scope: 'all',
  }));
});

test('pin: "per-account" 编译出的每个散列都能对上 evalAccessPins 的明文,且互不相同', () => {
  const given = { passcode: 'Eval!2026', pin: 'per-account', pinHash: SHARED, accounts: ACCOUNTS };
  const compiled = compileEvalAccessPins(given);
  const pins = evalAccessPins(ACCOUNTS.map(account => account.identifier));
  assert.equal(compiled.pin, undefined, '`pin` 是作者的指令,不是契约键');
  assert.equal(compiled.pinHash, undefined, '共享标量不再写出 —— 它正是 U31 的成因');
  assert.equal(compiled.passcode, 'Eval!2026');
  for (const account of compiled.accounts) {
    assert.match(account.pinHash, /^scrypt-v1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/u);
    assert.equal(verifyAccountPasscode(account.pinHash, pins.get(account.identifier)), true,
      `${account.identifier} 的散列必须能用适配器自己的校验函数对上派生的明文`);
    assert.equal(verifyAccountPasscode(account.pinHash, '0000'), false);
  }
  const [first, second] = compiled.accounts;
  assert.equal(verifyAccountPasscode(first.pinHash, pins.get(second.identifier)), false, '互换不过');
  assert.notEqual(pins.get(first.identifier), pins.get(second.identifier));
  // 已经自带 pinHash 的账号保留自己的;没写 `pin` 的载荷原样(同一个引用)返回。
  const own = hashPasscodeScryptV1('9876');
  const kept = compileEvalAccessPins({ pin: 'per-account', accounts: [{ ...ACCOUNTS[0], pinHash: own }] });
  assert.equal(kept.accounts[0].pinHash, own);
  const untouched = { passcode: 'x', accounts: ACCOUNTS };
  assert.equal(compileEvalAccessPins(untouched), untouched);
  assert.equal(compileEvalAccessPins(false), false);
  assert.throws(() => compileEvalAccessPins({ pin: '1234', accounts: ACCOUNTS }), /DERIVE_INVALID/u);
});

test('derive 端到端:载荷写 pin: "per-account",契约里只有散列,再经 domain-plan 投影仍能对上', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'per-account-pin-derive-'));
  const payload = {
    name: 'Security desk', locale: 'en-US', audience: 'tob',
    entities: console_().app.entities.map(entity => ({
      ...entity, fields: entity.fields.map(field => ({ ...field, label: field.label ?? field.name })),
    })),
    roles: console_().app.roles,
    evalAccess: { passcode: 'Eval!2026', pin: 'per-account', credentialAdminRoles: ['admin'], accounts: ACCOUNTS },
  };
  const result = await deriveDomain(root, payload, { prompt: 'A guard logs vehicles; an administrator manages the desk.' });
  const def = JSON.parse(await readFile(path.join(result.packDir, 'app-definition.json'), 'utf8'));
  const declared = def.app?.evalAccess ?? def.evalAccess;
  assert.equal(declared.pin, undefined);
  assert.equal(declared.pinHash, undefined);
  assert.equal(JSON.stringify(def).includes('"pin":'), false, '明文 PIN 一个字都不该进契约');
  const pins = evalAccessPins(ACCOUNTS.map(account => account.identifier));
  const plan = compileDomainPlan(def);
  assert.equal(plan.evalAccess.accounts.length, ACCOUNTS.length);
  for (const account of plan.evalAccess.accounts) {
    assert.equal(verifyAccountPasscode(account.pinHash, pins.get(account.identifier)), true, account.identifier);
  }
  assert.equal(plan.evalAccess.idleMs, 120_000);
  assert.deepEqual(plan.evalAccess.credentialAdminRoles, ['admin']);
});
