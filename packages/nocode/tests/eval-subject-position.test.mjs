// 评测账号绑到的那一行存在，但不是它能用的那一行。
//
// 播种器的两条轮转规则都在 `fixtures.mjs`：角色这类闭集列第 N 行拿 `options[(N-1) % 列数]`，
// 状态列同理（`activeWhen` 里的状态先被 `activeFirstStates` 挪到最前）。所以「第 2 行是谁、
// 登不登得进来」在载荷这一步就是一道算术题。
//
// 实测的那份 AI SaaS 载荷把 `member` 绑在 `initial-user-2` 上：角色列 `guest/member/admin`
// 轮到第 2 行确实是 `member`，而状态列 `正常/已禁用` 轮到第 2 行是「已禁用」，
// `activeWhen: { values: ['正常'] }` 于是把这个账号挡在门外。三道静态门全绿，
// `smoke` 三个阶段之后才会报 `persona-unbound`。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';

async function root() {
  const dir = await scratchDir('nocode-evalposition-');
  await mkdir(path.join(dir, 'forge'), { recursive: true });
  await writeFile(path.join(dir, 'forge/user-prompt.md'), '用户可以发起 AI 对话，管理员管理用户。');
  return dir;
}

const subject = { entity: 'User', roleField: 'role', activeWhen: { field: 'status', values: ['正常'] } };
const base = {
  name: 'AI 平台',
  entities: [
    { name: 'User', label: '用户', primaryField: 'name', fields: [
      { name: 'name', label: '昵称', type: 'text', required: true },
      { name: 'role', label: '角色', type: 'status', options: [
        { value: 'guest', label: '游客' }, { value: 'member', label: '注册用户' }, { value: 'admin', label: '管理员' }] },
      { name: 'status', label: '账号状态', type: 'status',
        options: [{ value: '正常' }, { value: '已禁用' }],
        transitions: [{ from: '正常', to: '已禁用', label: '禁用' }, { from: '已禁用', to: '正常', label: '启用' }] }] },
    { name: 'Conversation', label: 'AI 对话', primaryField: 'title', fields: [
      { name: 'title', label: '会话标题', type: 'text', required: true },
      { name: 'owner', label: '发起用户', type: 'relation', relationEntity: 'User', required: true }] },
  ],
  roles: { defaultRole: 'guest', roles: {
    admin: { label: '管理员', access: '*' },
    member: { label: '注册用户', subject, entities: { User: { read: true }, Conversation: { read: true, create: true } } },
    guest: { label: '游客', subject, entities: { User: { read: true }, Conversation: { read: true } } },
  } },
};
const accounts = list => ({ ...base, evalAccess: { passcode: '123456', accounts: list } });
const found = rows => rows.find(row => row.code === 'NOCODE_EVAL_SUBJECT_POSITION_MISBOUND');

test('绑在禁用那一行的账号被拦下，并指向轮转里第一行能登录的同角色记录', async () => {
  const payload = accounts([
    { identifier: 'admin', role: 'admin' },
    { identifier: 'member', role: 'member', subject: { entity: 'User', id: 'initial-user-2' } },
    { identifier: 'guest', role: 'guest', subject: { entity: 'User', id: 'initial-user-1' } },
  ]);
  const finding = found(await derivePrecheck(await root(), JSON.stringify(payload)));
  assert.ok(finding, '第 2 行的状态是「已禁用」，这个账号登不进来');
  assert.equal(finding.severity, 'block');
  assert.equal(finding.accounts.length, 1, 'guest 绑的第 1 行是「正常」，不该被点名');
  assert.equal(finding.accounts[0].role, 'member');
  assert.equal(finding.accounts[0].seededState, '已禁用');
  assert.equal(finding.accounts[0].why, 'inactive');
  // 角色列 3 个值、状态列 2 个值：第 5 行才同时是 member 和「正常」。
  assert.equal(finding.accounts[0].expected, 'initial-user-5');
  assert.match(finding.fix, /initial-user-5/u);
});

test('绑到别人角色那一行也被拦下', async () => {
  const payload = accounts([
    { identifier: 'member', role: 'member', subject: { entity: 'User', id: 'initial-user-3' } },
  ]);
  const finding = found(await derivePrecheck(await root(), JSON.stringify(payload)));
  assert.ok(finding, '第 3 行轮到的是 admin，不是 member');
  assert.equal(finding.accounts[0].why, 'role');
  assert.equal(finding.accounts[0].seededRole, 'admin');
});

test('绑对了的账号不出声', async () => {
  const payload = accounts([
    { identifier: 'admin', role: 'admin' },
    { identifier: 'member', role: 'member', subject: { entity: 'User', id: 'initial-user-5' } },
    { identifier: 'guest', role: 'guest', subject: { entity: 'User', id: 'initial-user-1' } },
  ]);
  assert.equal(found(await derivePrecheck(await root(), JSON.stringify(payload))), undefined);
});

// 算不准的时候闭嘴，而不是按一个可能错的预测把正确的载荷拦下来。
//
// 分歧只来自一件事：计划挑哪一列当 `stateField` —— 被挑中的那列会先过 `activeFirstStates`
// 把能登录的状态挪到最前，没挑中的按声明顺序轮转。所以判据不是「有没有歧义」，而是
// 「两种读法给不给出同一个答案」。
const withSecondLifecycle = order => {
  const payload = JSON.parse(JSON.stringify(base));
  payload.entities[0].fields.find(field => field.name === 'status').options = order.map(value => ({ value }));
  payload.entities[0].fields.push({
    name: 'tier', label: '等级', type: 'status',
    options: [{ value: '普通' }, { value: '高级' }],
    transitions: [{ from: '普通', to: '高级', label: '升级' }],
  });
  return { ...payload, evalAccess: { passcode: '123456', accounts: [
    { identifier: 'member', role: 'member', subject: { entity: 'User', id: 'initial-user-2' } }] } };
};

test('两种读法给出不同状态时不表态', async () => {
  // 声明顺序是「已禁用, 正常」：挑中 status 时重排成「正常, 已禁用」，第 2 行是「已禁用」；
  // 挑中 tier 时 status 按声明顺序轮，第 2 行是「正常」。一个该拦一个不该拦，所以闭嘴。
  const finding = found(await derivePrecheck(await root(), JSON.stringify(withSecondLifecycle(['已禁用', '正常']))));
  assert.equal(finding, undefined);
});

test('有歧义但两种读法一致时照样开口', async () => {
  // 声明顺序是「正常, 已禁用」：重排是恒等变换，两种读法都说第 2 行是「已禁用」。
  const finding = found(await derivePrecheck(await root(), JSON.stringify(withSecondLifecycle(['正常', '已禁用']))));
  assert.ok(finding, '两条读法同一个答案，歧义不构成沉默的理由');
  assert.equal(finding.accounts[0].seededState, '已禁用');
});

// 没声明 `activeWhen` 时，禁用与否不影响登录，只剩角色那一半要对。
test('没有 activeWhen 时只查角色', async () => {
  const noActive = JSON.parse(JSON.stringify(base));
  for (const id of ['member', 'guest']) delete noActive.roles.roles[id].subject.activeWhen;
  const payload = { ...noActive, evalAccess: { passcode: '123456', accounts: [
    { identifier: 'member', role: 'member', subject: { entity: 'User', id: 'initial-user-2' } }] } };
  assert.equal(found(await derivePrecheck(await root(), JSON.stringify(payload))), undefined,
    '第 2 行就是 member 的行，状态无关');
});
