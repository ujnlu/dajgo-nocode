// 一条边自己声明的前置条件，从 payload 活到运行时。
//
// `evaluateTransitionConstraints` 一直强制四个键 —— `allowedRoles`、`requireFields`、
// `condition`、`guard` —— 而 `payload-help.mjs` 一个都没写过。语料里的使用率把这件事说得很
// 清楚：3,982 条 transition 里 27 条 `allowedRoles`、65 条 `requireFields`、`condition` 和
// `guard` 各 1 条。写 payload 的人不知道它们存在。
//
// 代价记在一份交付的检验台账上：验收把「balance-gated delivery」列进这个产品缺失的能力里，
// 而运行时其实做得到 —— 只是没有任何一句话告诉作者「一个状态可以被记录自己的列卡住」，于是
// 那条规则被写成散文，产品在余额未清时把货交了出去。
//
// 这不是 approval_gate 那次的第二遍：那次是**运行时的键没人读**，这次是**契约说不出**。
// 同一条教训的另一半 —— 一个机制要能用，实现和授权契约都得在。
//
// 所以这里钉两件事：说明确实在作者读到的那份文本里，以及四个键确实一路活到那个拒绝。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { deriveDomain } from '../scripts/derive-domain.mjs';
import { payloadHelp } from '../scripts/payload-help.mjs';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';
import { loadDomainModules } from '../../../tests/domain-modules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PACKS = path.join(ROOT, 'packages/shared/IndustryPacks');

const GUARDED = {
  from: '可交付',
  to: '已交付',
  label: '交付',
  allowedRoles: ['admin'],
  requireFields: ['note'],
  // `<=` 而不是 `==`：这条端到端用的就是新加的比较运算符，所以整条链路（payload → derive →
  // compileDomainPlan → 运行时）连同它一起被证明走得通。
  condition: { field: 'balance', operator: '<=', value: 0 },
  guard: 'record.ownerId == user.id',
};

const PAYLOAD = {
  name: '检验交付',
  locale: 'zh-CN',
  entities: [{
    name: 'Order',
    label: '订单',
    primaryField: 'code',
    fields: [
      { name: 'code', label: '单号', type: 'text', required: true },
      { name: 'balance', label: '余额', type: 'number' },
      { name: 'note', label: '交付说明', type: 'text' },
      {
        name: 'status',
        label: '状态',
        type: 'status',
        options: [{ value: '待结清' }, { value: '可交付' }, { value: '已交付' }],
        transitions: [{ from: '待结清', to: '可交付', label: '结清' }, GUARDED],
      },
    ],
  }],
  roles: [{ id: 'admin', label: '管理员' }],
  views: [{ id: 'orders', type: 'EntityList', title: '订单', entity: 'Order' }],
  navigation: [{ label: '订单', view: 'orders' }],
  actions: [{ id: 'deliver', label: '交付', entity: 'Order', type: 'update_record' }],
};

const KEYS = ['allowedRoles', 'requireFields', 'condition', 'guard'];

test('授权契约说得出这四个键，并且说清哪一个是交付闸门', () => {
  const note = String(payloadHelp('derive').note ?? '');
  for (const key of KEYS) {
    assert.match(note, new RegExp(`\`${key}`, 'u'), `\`${key}\` 没有出现在作者读到的说明里`);
  }
  // 运算符集合要写出来：`conditionMatches` 对别的一律返回 false，而一条静默永假的条件
  // 比没有条件更糟。
  for (const operator of ['==', '!=', 'in', 'not_in', '<', '<=', '>', '>=']) {
    assert.ok(note.includes(`\`${operator}\``), `运算符 ${operator} 没写出来`);
  }
  // 拼错的运算符会拒绝而不是「不满足」,说明必须把这件事说破 —— 否则作者调试的是一条
  // 「记录没准备好」的假象。
  assert.match(note, /Unsupported condition operator/u);
  // `guard` 读的是实体自己声明的 `ownerId` 列,不是平台的记录归属 —— 两个问题只是长得像。
  assert.match(note, /ownerOnly/u);
  // `guard` 只认一个字面量，别的一概拒绝 —— 说明必须把这件事说破。
  assert.match(note, /record\.ownerId == user\.id/u);
  assert.match(note, /Unsupported guard/u);
});

test('四个键从 payload 一路活到那个拒绝', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'transition-guards-'));
  const derived = await deriveDomain(root, PAYLOAD, { prompt: '检验交付台账' });
  const { app } = JSON.parse(
    await readFile(path.join(derived.packDir, 'app-definition.json'), 'utf8'));

  // derive 逐字段重建实体，而一次静默丢键在这里长得和「作者没写」一模一样。
  const authored = app.entities.find(entity => entity.name === 'Order')
    .fields.find(field => field.name === 'status')
    .transitions.find(transition => transition.to === '已交付');
  for (const key of KEYS) {
    assert.deepEqual(authored[key], GUARDED[key], `derive 把 \`${key}\` 丢了`);
  }

  const plan = compileDomainPlan({ app });
  const compiled = plan.stateMachines.find(machine => machine.entity === 'Order')
    .transitions.find(transition => transition.to === '已交付');
  for (const key of KEYS) {
    assert.deepEqual(compiled[key], GUARDED[key], `compileDomainPlan 把 \`${key}\` 丢了`);
  }

  const { repository } = await loadDomainModules(['repository']);
  const refuse = (record, actor) =>
    repository.evaluateTransitionConstraints(compiled, { actor, record });
  const admin = { id: 'u1', role: 'admin' };
  assert.equal(refuse({ balance: 0, note: '已交付', ownerId: 'u1' }, admin), undefined,
    '四条都满足时放行');
  // 这一条就是验收点名的那个闸门。
  assert.match(refuse({ balance: 300, note: '已交付', ownerId: 'u1' }, admin),
    /condition rejected/u, '余额未清仍然交得出去，就是那份交付被扣分的地方');
  assert.match(refuse({ balance: 0, ownerId: 'u1' }, admin), /required field is missing: note/u);
  assert.match(refuse({ balance: 0, note: 'x', ownerId: 'u2' }, admin), /guard rejected/u);
  assert.match(refuse({ balance: 0, note: 'x', ownerId: 'u1' }, { id: 'u1', role: 'clerk' }),
    /Role is not allowed/u);
});

// ---------------------------------------------------------------------------
// 比较运算符，以及一条拼错的条件该怎么失败。

const conditionModule = () => loadDomainModules(['transition-condition'])
  .then(loaded => loaded['transition-condition']);

test('四个比较运算符：阈值现在写得出来', async () => {
  const { conditionRefusal } = await conditionModule();
  const met = (condition, record) => conditionRefusal(condition, record) === undefined;
  // 「余额结清才能交付」——那份交付被扣分的那道闸门。
  assert.equal(met({ field: 'balance', operator: '<=', value: 0 }, { balance: 0 }), true);
  assert.equal(met({ field: 'balance', operator: '<=', value: 0 }, { balance: 300 }), false);
  // 「折扣不超过 20%」——四个运算符出现之前，这句话根本写不出来。
  assert.equal(met({ field: 'discount', operator: '<=', value: 0.2 }, { discount: 0.35 }), false);
  assert.equal(met({ field: 'stock', operator: '>', value: 0 }, { stock: 5 }), true);
  assert.equal(met({ field: 'stock', operator: '<', value: 10 }, { stock: 10 }), false);
  assert.equal(met({ field: 'stock', operator: '>=', value: 10 }, { stock: 10 }), true);
});

// 存下来的列不是可靠地带类型的：SQLite 交回 JSON 放进去的东西，表单发的是 "300"。一个只在
// 「记录是这样建的」时才成立的阈值，比没有阈值更难查。
test('数字就是数字，无论它存成了什么', async () => {
  const { conditionRefusal } = await conditionModule();
  const met = (condition, record) => conditionRefusal(condition, record) === undefined;
  assert.equal(met({ field: 'balance', operator: '<=', value: 0 }, { balance: '0' }), true);
  assert.equal(met({ field: 'balance', operator: '<=', value: '0' }, { balance: 0 }), true);
  // ISO 日期的字典序就是它的时间序，字符串比较允许存在正是为了这一条。
  assert.equal(met({ field: 'dueAt', operator: '<', value: '2026-09-02' }, { dueAt: '2026-03-01' }), true);
  assert.equal(met({ field: 'dueAt', operator: '<', value: '2026-09-02' }, { dueAt: '2026-12-01' }), false);
});

// 空列不是 0。`Number('')` 和 `Number(null)` 都是 0，照着走会让 `balance <= 0` 在一条余额
// 从来没填过的记录上通过——那是这道闸门唯一不能出的错。
test('空列不是一个数量，不许当 0 溜过去', async () => {
  const { conditionRefusal } = await conditionModule();
  for (const record of [{}, { balance: null }, { balance: '' }, { balance: true }, { balance: [] }]) {
    const refusal = conditionRefusal({ field: 'balance', operator: '<=', value: 0 }, record);
    assert.ok(refusal, `${JSON.stringify(record)} 不该被当成 0`);
    assert.match(refusal, /cannot be compared/u);
  }
});

// 一条认不出的运算符必须**说出来**，不能读成「条件不满足」。
//
// 旧写法对任何不认识的运算符返回 false，而那和「这条记录确实还不满足」在外面看起来一模一样：
// 作者写了 `lt`，得到的是一条在每一行上都走不通的边，产品自己的拒绝语还在附和「记录没准备好」。
// 一道在拼写错误上失败关闭的闸门，比一道失败开放的更糟——它是从外部无法调试的生命周期死胡同。
test('认不出的运算符是一句拒绝，不是一次「不满足」', async () => {
  const { conditionRefusal, CONDITION_OPERATORS } = await conditionModule();
  const refusal = conditionRefusal({ field: 'balance', operator: 'lt', value: 0 }, { balance: 0 });
  assert.match(refusal, /Unsupported condition operator: lt/u);
  // 名单要出现在那句话里，否则读者还得去翻源码。
  for (const operator of CONDITION_OPERATORS) assert.ok(refusal.includes(operator));
  assert.match(
    conditionRefusal({ field: 'x', operator: 'in', value: 'held' }, { x: 'held' }),
    /needs an array `value`/u, '`in` 配一个字符串在肉眼上是对的，而它什么都匹配不到');
  assert.match(conditionRefusal({ field: 'x' }, { x: 1 }), /needs both a `field` and an `operator`/u);
});

// 拒绝要说得出是哪一列、它现在是什么、被要求的是什么。旧的那句只有
// `Transition condition rejected`——它告诉按按钮的人「有什么不对」，不告诉他该去改哪一列，
// 而这道闸门存在的全部意义就是先把他送到别处去。
test('拒绝语说得出该去改哪一列', async () => {
  const { conditionRefusal } = await conditionModule();
  const refusal = conditionRefusal({ field: 'balance', operator: '<=', value: 0 }, { balance: 300 });
  assert.match(refusal, /balance is 300/u);
  assert.match(refusal, /needs balance <= 0/u);
});

// 画按钮那一侧和按下去那一侧，必须给同一个答案。
//
// `evaluateTransitionConstraints` 一直在按下时查 `condition` 和 `guard`，而
// `transitionRestrictionRefuses`（画时）从来没查过——于是一条余额未清的边照画，点了才 403。
// 给 `condition` 加上比较运算符正是让这条路第一次值得写，而一道人们真会写的闸门，必须画对。
test('条件与 guard 在画时和按下时给同一个答案', async () => {
  const { repository } = await loadDomainModules(['repository']);
  const PLAN = { policies: [], stateMachines: [], actions: [], workflows: [], entities: [] };
  const edge = {
    id: 'deliver', from: ['可交付'], to: '已交付',
    condition: { field: 'balance', operator: '<=', value: 0 },
    guard: 'record.ownerId == user.id',
  };
  const actor = { id: 'u1', role: 'admin' };
  const drawn = record => !repository.transitionRestrictionRefuses(PLAN, 'Order', edge, actor, record);
  const pressed = record => repository.evaluateTransitionConstraints(edge, { actor, record }) === undefined;
  for (const record of [
    { balance: 0, ownerId: 'u1' },
    { balance: 300, ownerId: 'u1' },
    { balance: 0, ownerId: 'u2' },
    { ownerId: 'u1' },
  ]) {
    assert.equal(drawn(record), pressed(record),
      `画时和按下时对 ${JSON.stringify(record)} 说了不同的话`);
  }
  assert.equal(drawn({ balance: 0, ownerId: 'u1' }), true, '两边都满足时确实画得出来');
});

// `requireFields` 有意留在按下那一侧，差别在于「谁能补上它」。
//
// 条件是读者必须先去别处改的东西；必填字段是迁移对话框在这一趟里就会收集的东西——
// `transitionRequiredFieldValues` 存在就是为了把那张清单交给它。把控件收起来，等于把唯一
// 能满足它的那张表单也藏了。
test('requireFields 不参与画时判断', async () => {
  const { repository } = await loadDomainModules(['repository']);
  const PLAN = { policies: [], stateMachines: [], actions: [], workflows: [], entities: [] };
  const edge = { id: 'deliver', from: ['A'], to: 'B', requireFields: ['note'] };
  const actor = { id: 'u1', role: 'admin' };
  assert.equal(
    repository.transitionRestrictionRefuses(PLAN, 'Order', edge, actor, {}), false,
    '控件要留着，因为它打开的那张表单正是来填这个字段的');
  assert.match(
    repository.evaluateTransitionConstraints(edge, { actor, record: {} }),
    /required field is missing: note/u);
});

// 标定：说明写下的使用率是从语料量出来的，语料变了这行会先红。
test('语料标定：3,982 条 transition 里这四个键各用了几次', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const counts = { transitions: 0, allowedRoles: 0, requireFields: 0, condition: 0, guard: 0 };
  for (const audience of ['tob', 'toc']) {
    for (const slug of readdirSync(path.join(PACKS, audience))) {
      let app;
      try {
        ({ app } = JSON.parse(
          readFileSync(path.join(PACKS, audience, slug, 'app-definition.json'), 'utf8')));
      } catch { continue; }
      for (const entity of app.entities ?? []) {
        for (const field of entity.fields ?? []) {
          for (const transition of field.transitions ?? []) {
            counts.transitions += 1;
            if (transition.allowedRoles?.length) counts.allowedRoles += 1;
            if (transition.requireFields?.length) counts.requireFields += 1;
            if (transition.condition) counts.condition += 1;
            if (transition.guard) counts.guard += 1;
          }
        }
      }
    }
  }
  assert.deepEqual(counts,
    { transitions: 3982, allowedRoles: 27, requireFields: 65, condition: 1, guard: 1 });
});
