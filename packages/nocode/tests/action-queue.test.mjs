// 首页第一块「待办与风险」的判据。为什么不按标签猜、为什么终态用出边判，见 action-queue.ts。
// 交付评审：「五张 KPI 权重相同，无法判断今天应该先处理什么」（首页业务价值 7/20）。
import test from 'node:test';
import assert from 'node:assert/strict';
const M = '../template-fragment/structures/action-queue.ts';
const { pendingQueues, terminalStates } = await import(M);
const machine = {
  field: 'stage',
  states: ['简历筛选', '部门筛选', '面试中', 'Offer 阶段', '已录用', '已归档'],
  transitions: [
    { from: ['简历筛选'], to: '部门筛选' }, { from: ['简历筛选'], to: '已归档' },
    { from: ['部门筛选'], to: '面试中' }, { from: ['面试中'], to: 'Offer 阶段' },
    { from: ['Offer 阶段'], to: '已录用' }, { from: ['Offer 阶段'], to: '已归档' },
  ],
};
test('终态是没有出边的状态，不靠标签猜', () => {
  assert.deepEqual([...terminalStates(machine)].sort(), ['已归档', '已录用']);
});
test('只数还停在半路的，终态不进待办', () => {
  const rows = pendingQueues(machine, [
    { stage: '面试中' }, { stage: '面试中' }, { stage: '已录用' }, { stage: '已归档' },
    { stage: '简历筛选' },
  ], null, Date.parse('2026-08-30'));
  assert.deepEqual(rows.map(r => r.state), ['面试中', '简历筛选']);
  assert.equal(rows.reduce((n, r) => n + r.count, 0), 3);
});
test('逾期排最前，且只算非终态的行', () => {
  const now = Date.parse('2026-08-30T00:00:00Z');
  const rows = pendingQueues(machine, [
    { stage: '面试中', appliedAt: '2026-08-01' }, { stage: '面试中', appliedAt: '2026-09-20' },
    { stage: '简历筛选', appliedAt: '2026-09-01' }, { stage: '简历筛选', appliedAt: '2026-09-02' },
    { stage: '简历筛选', appliedAt: '2026-09-03' },
    { stage: '已归档', appliedAt: '2020-01-01' },
  ], 'appliedAt', now);
  assert.equal(rows[0].state, '面试中', `逾期的那一组该排最前：${JSON.stringify(rows)}`);
  assert.equal(rows[0].overdue, 1);
  assert.equal(rows[1].state, '简历筛选');
  assert.equal(rows[1].overdue, 0);
  assert.ok(!rows.some(r => r.state === '已归档'), '终态的逾期不是待办');
});
test('没有日期字段就不谈逾期，也不拿写库时间顶替', () => {
  const rows = pendingQueues(machine, [{ stage: '面试中', updatedAt: 1 }], null, Date.now());
  assert.equal(rows[0].overdue, 0);
});

// 漏斗:验收判「可打开，但只是等高阶段分布柱」。
// 关键是别把相邻两根柱子相除——柱子是「此刻停在这里」，不是「走过这里」。
test('漏斗从快照读出累计到达、转化与流失', async () => {
  const { funnelStages } = await import('../template-fragment/structures/trend-series.ts');
  // 六阶段各 4 条 —— 就是那份交付的形状。
  const even = funnelStages(['简历筛选', '部门筛选', '面试中', 'Offer 阶段', '已录用', '已归档']
    .map(label => ({ label, value: 4 })));
  assert.equal(even[0].reached, 24, '走到第一阶段的是全部');
  assert.equal(even[1].reached, 20);
  assert.equal(even[1].dropped, 4, '停在上一阶段没往前走的就是流失');
  assert.ok(Math.abs(even[1].conversion - 20 / 24) < 1e-9);
  assert.equal(even[0].conversion, null, '第一阶段没有上一阶段可比');
  // 不是把 4/4 读成 100% —— 等高柱在漏斗上恰恰不是等转化。
  assert.ok(even[1].conversion < 1);
  // 上一阶段一个人都没到过时不编 0%。
  const sparse = funnelStages([{ label: 'a', value: 0 }, { label: 'b', value: 0 }]);
  assert.equal(sparse[1].conversion, null);
});

// 真跑产物抓到的：招聘漏斗六根柱子全是 0，标题写着「投递编号 按 招聘阶段」——
// 图表挑了 `applicationNo`（autonumber，值形如 JA-0002）当度量，每个值解析成 0。
// 「是数字」和「加得起来」是两个问题，只在单据号上分岔。
test('单据号不是可加的度量，但仍然是数字', async () => {
  const { isAdditiveMeasure } = await import(
    '../template-fragment/structures/measure-additivity.ts');
  const { isNumericField } = await import(
    '../template-fragment/structures/field-render.tsx').catch(() => ({ isNumericField: null }));
  for (const type of ['autonumber', 'sequence', 'serial']) {
    assert.equal(isAdditiveMeasure(type), false, type);
  }
  for (const type of ['currency', 'number', 'decimal', 'percent', 'rating', 'duration']) {
    assert.equal(isAdditiveMeasure(type), true, type);
  }
  // 大小写与空白不该改变答案 —— 契约里两种拼法都出现过。
  assert.equal(isAdditiveMeasure(' AutoNumber '), false);
  // 排版那一边不动：单据号照旧右对齐。
  if (isNumericField) assert.equal(isNumericField('autonumber'), true);
});

// 数据完整性：契约自己说得出口的那一半——字段写着必填，行上是空的。
test('缺必填值的行被数出来，0 和 false 不算空', async () => {
  const { incompleteRows } = await import('../template-fragment/structures/action-queue.ts');
  const fields = [
    { name: 'name', label: '姓名', required: true },
    { name: 'count', label: '数量', required: true },
    { name: 'note', label: '备注' },
  ];
  const rows = incompleteRows(fields, [
    { name: '陈伟', count: 0, note: '' },
    { name: '', count: 3 },
    { name: '   ', count: null },
    { name: '李娜', count: 2 },
  ]);
  assert.deepEqual(rows.map(r => [r.field, r.count]), [['name', 2], ['count', 1]]);
  // 非必填的空值不报——种子答不上来的字段被有意留空，那不是缺陷。
  assert.ok(!rows.some(r => r.field === 'note'));
});

// —— 逾期只对期限成立 ————————————————————————————————————————————————
//
// `pendingQueues` 把 `dateField` 跟此刻比大小,所以喂进去哪一列决定了这个数字是不是真的。
// 上一版喂的是「实体第一个日期字段」。就诊日期、付款日期、出生日期在过去是它们的常态,
// 不是欠了谁什么 —— 一份交付的实验室控制台因此把 Active 患者和 Posted 付款整列标成逾期,
// 验收判「通用逻辑标记 overdue,业务含义错误」。
test('a date that records when something happened is not a deadline', async () => {
  const { dueDateFieldOf, isDueDate } = await import(M);
  const isDate = type => type === 'date' || type === 'datetime';

  // 转录里那份患者实体,原样:出生日期在前,就诊日期在后,两条都不是期限。
  assert.equal(dueDateFieldOf([
    { name: 'patientId', label: 'PMP ID', type: 'text' },
    { name: 'dateOfBirth', label: 'Date of birth', type: 'date' },
    { name: 'visitDate', label: 'Visit date', type: 'date' },
  ], isDate), null, '出生日期和就诊日期都不是承诺过的时间点');

  // 付款也一样:付款日期是它发生的时间。
  assert.equal(dueDateFieldOf([
    { name: 'paymentDate', label: 'Payment date', type: 'date' },
  ], isDate), null);

  // 有真的期限时照旧要认出来 —— 语料里 306 台状态机走的是这条路径。
  assert.equal(dueDateFieldOf([
    { name: 'createdOn', label: '创建日期', type: 'date' },
    { name: 'dueDate', label: '截止日期', type: 'date' },
  ], isDate), 'dueDate', '期限列排在后面也要挑出来');
  assert.equal(dueDateFieldOf([
    { name: 'releaseAt', label: '预计出报告日期', type: 'date' },
  ], isDate), 'releaseAt');

  // 类型仍然是硬门:一个叫「截止」的文本列不是日期,不能拿来判逾期。
  assert.equal(dueDateFieldOf([{ name: 'deadlineNote', label: '截止说明', type: 'text' }], isDate), null);
  assert.equal(isDueDate({ name: 'dateOfBirth', label: 'Date of birth' }), false);
  assert.equal(isDueDate({ name: 'expiresAt', label: '有效期至' }), true);
});

// 认不出期限时队列还在,只是不报一个假的紧急程度 —— 少一个数字好过一个反着的数字。
test('with no deadline column the queue still counts what is in progress', async () => {
  const { pendingQueues } = await import(M);
  const machine = {
    field: 'status',
    states: ['Posted', 'Refunded'],
    transitions: [{ from: ['Posted'], to: ['Refunded'] }],
  };
  const records = [
    { status: 'Posted', paymentDate: '2020-01-01' },
    { status: 'Posted', paymentDate: '2020-02-01' },
  ];
  const rows = pendingQueues(machine, records, null, Date.parse('2026-09-01'));
  assert.deepEqual(rows, [{ state: 'Posted', count: 2, overdue: 0 }]);
});
