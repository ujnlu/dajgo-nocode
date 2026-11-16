// 账号行的状态列变了、但账号对绑定仍然活跃 —— 票据要留着。
//
// 上游 `accountSensitiveFields` 已经把「任何一列变化就撤销票据」收窄到敏感列;这里补的是敏感列里
// 「活跃状态」那一类的另一半:付款人申请延迟关闭(正常 → 待关闭,两者都在 activeWhen 里)不该被
// 当场登出,而 待关闭 → 已关闭 该。真跑适配器函数。
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain');
const unsupported = process.features.typescript ? false : 'this Node has no built-in TypeScript stripping';
let signIn = null;
test.before(async () => { if (unsupported) return; register('./adapter-resolver.mjs', import.meta.url); signIn = await import(path.join(ADAPTER, 'account-sign-in.ts')); });

const payer = { name: 'Payer', label: '付款人', primaryField: 'fullName', stateField: 'accountStatus', fields: [
  { name: 'fullName', label: '姓名', sourceType: 'text', logicalType: 'string' },
  { name: 'companyName', label: '公司名', sourceType: 'text', logicalType: 'string' },
  { name: 'accountStatus', label: '账户状态', sourceType: 'status', logicalType: 'enum', options: ['正常', '待关闭', '已关闭'] },
  { name: 'tenant', label: '经销商', sourceType: 'relation', logicalType: 'relation', relation: 'Tenant' },
  { name: 'active', label: '启用', sourceType: 'boolean', logicalType: 'boolean' },
] };
const plan = { entities: [payer], policies: [
  { kind: 'role', id: 'payer', definition: { subject: { entity: 'Payer', activeWhen: { field: 'accountStatus', values: ['正常', '待关闭'] } }, entities: {} } },
  { kind: 'role', id: 'admin', definition: { access: '*' } },
] };
const base = { id: 'p1', fullName: '严子涵', companyName: '宏图', accountStatus: '正常', tenant: 't1', active: true };

test('the active-state columns are the activeWhen column, the state field and the enabled boolean', { skip: unsupported }, () => {
  assert.deepEqual([...signIn.accountActiveStateFields(plan, payer)].sort(), ['accountStatus', 'active']);
  assert.ok(signIn.accountSensitiveFields(plan, payer).has('accountStatus'), '上游的敏感列仍包含它');
});

test('a move that keeps the row active for its binding keeps the ticket; one that does not, does not', { skip: unsupported }, () => {
  assert.equal(signIn.accountRemainsActive(plan, payer, base, { ...base, accountStatus: '待关闭' }), true, '正常 → 待关闭 仍活跃');
  assert.equal(signIn.accountRemainsActive(plan, payer, base, { ...base, accountStatus: '已关闭' }), false, '已关闭 不活跃');
  assert.equal(signIn.accountRemainsActive(plan, payer, base, { ...base, active: false }), false, '启用=false 不活跃');
  assert.equal(signIn.accountRemainsActive(plan, payer, { ...base, accountStatus: '已关闭' }, base), false, '本来就不活跃的不算「仍活跃」');
});
