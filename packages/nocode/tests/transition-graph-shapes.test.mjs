// 转移图那道门报得准不准 —— 在 417 个出厂包上复核过的那两处收紧。
//
// ## 为什么这个文件必须存在
//
// `NOCODE_TRANSITION_GRAPH_DEFECT` 是 warn 而不是 block,这是对的:一个孤立的终态可以是
// 作者有意留的导入入口。但**warn 不拒绝**不等于「报错了也没关系」——一道门指名一个字段说它
// 写错了,作者去看,发现那一行是对的,第二次之后这道门就没人读了。一条 warn 的准确率决定的
// 不是这一次的交付,是这道门还有没有人读。
//
// R17 在 417 个出厂包上跑过一遍,未知状态实测 4 条,其中 **3 条是误报**(75%)。成因不是
// 「判据太松」,是**判据读错了声明的形状**:
//
//   1. `from: '*'` 是「从任何状态出发」,不是一个状态名。运行时四处都读成通配
//      (`repository.ts` / `state-move-authority.ts` / `available-commands.ts` /
//      `declared-state.ts`)。
//   2. `from` 可以是数组。`precompute.mjs` 自己写着「索引里是数组,pack 里是单值」并归一化。
//
// 收紧后:未知状态 4 → 0,孤立点 16 → 15。剩下的 15 条抽查 10 条,逐条都是真孤立
// (`WorkBay.已锁定`、`Instrument.Booked/Offline`、`Technician.Off duty/Blocked`、
// `YardSlot.预留/封锁`、`ReleasePermit.已放行/已撤销`、`SubsidyRecord.已核准/已拨付`、
// `ReeferTruck.Pre-cooling/Loading/In transit`、`CinemaSeatHold.cancelled`)——
// 每一个都是 `options` 里有、而没有任何一条边能走到的取值。误报率 0%,远低于 5% 的红线,
// 所以这道门留在 warn 通道,不降级到 `toAuthor`。
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';
import { scratchDir } from './paths.mjs';

const CODE = 'NOCODE_TRANSITION_GRAPH_DEFECT';

// 这道门只读 `entities`,所以一份最小 payload 就够。`options`/`transitions` 是它读的全部。
async function defectFor(field) {
  const root = await scratchDir('nocode-transitions-');
  const payload = {
    name: 'x',
    entities: [{ name: 'Ticket', label: '工单', fields: [{ name: 'title', type: 'text' }, field] }],
  };
  await writeFile(path.join(root, 'payload.json'), JSON.stringify(payload));
  const findings = await derivePrecheck(root, JSON.stringify(payload), {});
  return findings.find(finding => finding.code === CODE) ?? null;
}

const statusField = extra => ({
  name: 'status', label: '状态', type: 'status', ...extra,
});

test("from: '*' 是「从任何状态出发」,不是一个拼错的状态名", async () => {
  // 出厂语料里 3 条边这样写,而收紧之前这道门把 `*` 报成一个不存在的取值 ——
  // 报的是一条运行时完全正常的边。
  const defect = await defectFor(statusField({
    options: [{ value: 'draft' }, { value: 'active' }, { value: 'closed' }],
    transitions: [
      { from: 'draft', to: 'active', label: '启用' },
      { from: '*', to: 'closed', label: '关闭' },
    ],
  }));
  assert.equal(defect, null,
    "`*` 既不该报成未知状态,也不该让任何取值算孤立 —— 它把每一个取值都碰到了");
});

test("from: ['*'] 数组形式的通配同样不报", async () => {
  const defect = await defectFor(statusField({
    options: [{ value: 'draft' }, { value: 'void' }],
    transitions: [{ from: ['*'], to: 'void', label: '作废' }],
  }));
  assert.equal(defect, null, '数组里的 `*` 和裸 `*` 是同一件事');
});

test('from 是数组时逐个读,而不是拼成一个不存在的状态名', async () => {
  // 收紧之前 `String(['待审核','已联系'])` 得到 `'待审核,已联系'`,被报成未知状态 ——
  // 一个作者从没写过的名字。`precompute.mjs` 自己就在归一化这两种形状。
  const defect = await defectFor(statusField({
    options: [{ value: '待审核' }, { value: '已联系' }, { value: '未通过' }],
    transitions: [
      { from: '待审核', to: '已联系', label: '联系' },
      { from: ['待审核', '已联系'], to: '未通过', label: '拒绝' },
    ],
  }));
  assert.equal(defect, null, '数组里每一个元素都是一个真的状态名,逐个读就都认得');
});

test('to 也可以是数组', async () => {
  const defect = await defectFor(statusField({
    options: [{ value: 'a' }, { value: 'b' }, { value: 'c' }],
    transitions: [{ from: 'a', to: ['b', 'c'], label: '分流' }],
  }));
  assert.equal(defect, null);
});

test('真的拼错了照旧报 —— 收紧不许把这一半弄丢', async () => {
  const defect = await defectFor(statusField({
    options: [{ value: 'draft' }, { value: 'active' }],
    transitions: [{ from: 'draft', to: 'activee', label: '启用' }],
  }));
  assert.ok(defect, '一条指向不存在取值的边必须报');
  assert.deepEqual(defect.unknownStates, ['Ticket.status: activee']);
});

test('数组里混进一个拼错的取值,只报那一个', async () => {
  const defect = await defectFor(statusField({
    options: [{ value: '待审核' }, { value: '已联系' }, { value: '未通过' }],
    transitions: [{ from: ['待审核', '已联系x'], to: '未通过', label: '拒绝' }],
  }));
  assert.ok(defect);
  assert.deepEqual(defect.unknownStates, ['Ticket.status: 已联系x']);
});

test('真的孤立的取值照旧报 —— 出厂语料里剩下的 15 条就是这一类', async () => {
  // `ReleasePermit.status` 的形状:四个取值,一条边,两个取值谁也走不到。
  const defect = await defectFor(statusField({
    options: [{ value: '草稿' }, { value: '审批中' }, { value: '已放行' }, { value: '已撤销' }],
    transitions: [{ from: '草稿', to: '审批中', label: '提交审批' }],
  }));
  assert.ok(defect);
  assert.deepEqual(defect.orphanOptions,
    ['Ticket.status: 已放行', 'Ticket.status: 已撤销']);
  assert.equal(defect.unknownStates, undefined, '孤立点不该同时报成未知状态');
});

test('通配把孤立点也覆盖掉:一个只由 `*` 到达的终态不是孤立的', async () => {
  // `cinema-programming-operations` 与 `warehouse-wms-fulfillment` 各有一条这样的边,
  // 收紧之前它们被报成孤立点。
  const defect = await defectFor(statusField({
    options: [{ value: 'held' }, { value: 'converted' }, { value: 'cancelled' }],
    transitions: [
      { from: 'held', to: 'converted', label: '确认' },
      { from: '*', to: 'cancelled', label: '取消' },
    ],
  }));
  assert.equal(defect, null);
});

test('没有声明 transitions 的下拉框一个字都不说', async () => {
  // 城市、型号、部门 —— 一个下拉框的取值本来就不在任何图里,对它们出声就是对整个语料出声。
  const defect = await defectFor(statusField({
    options: [{ value: '北京' }, { value: '上海' }, { value: '广州' }],
  }));
  assert.equal(defect, null);
});

test('这道门是 warn,不拒绝', async () => {
  const defect = await defectFor(statusField({
    options: [{ value: 'a' }, { value: 'b' }, { value: 'orphan' }],
    transitions: [{ from: 'a', to: 'b' }],
  }));
  assert.ok(defect);
  assert.equal(defect.severity, 'warn',
    '一个孤立终态可以是作者有意留的导入入口,而这道门分不出那和一个笔误');
});
