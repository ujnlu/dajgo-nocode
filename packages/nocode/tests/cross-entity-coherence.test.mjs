// 「三个老人样例全部与床位状态冲突：退住老人仍占床、在住老人使用维修床、请假老人床位被标记
// 空闲」——一份养老控制台交付后的验收评审，三条都在「示例数据违反业务常识」下面。
//
// 三条是同一个成因：床位和老人各自成批生成，床位状态轮着发，老人的 `bed` 从池子里取，两边
// 没有一处对过账。这份测试拿的就是那趟真实运行的形状（床位 [空闲/已占用/维护中]、老人
// [在住/请假中/转院中/已退住]），并且钉住两侧的边界：第三态不许被翻，非占用方不许触发。
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  notYetStates, occupancyStateField, reconcileOccupancy, releasedStates,
} from '../scripts/fixtures.mjs';

const BED_FIELDS = [
  { name: 'bedCode', label: '床位编号', type: 'text' },
  { name: 'roomNo', label: '房间号', type: 'text' },
  { name: 'status', label: '管理状态', type: 'select', options: ['空闲', '已占用', '维护中'] },
];
const ELDERLY_FIELDS = [
  { name: 'fullName', label: '姓名', type: 'text' },
  { name: 'bed', label: '所在床位', type: 'relation', relationEntity: 'Bed' },
  { name: 'status', label: '在住状态', type: 'select', options: ['在住', '请假中', '转院中', '已退住'] },
];

const plan = () => [
  {
    entity: 'Bed',
    identityField: 'bedCode',
    records: [
      { bedCode: '床位1号', roomNo: 'A-101', status: '空闲' },
      { bedCode: '床位2号', roomNo: 'A-102', status: '已占用' },
      { bedCode: '床位3号', roomNo: 'A-103', status: '维护中' },
    ],
  },
  {
    entity: 'Elderly',
    identityField: 'fullName',
    records: [
      { fullName: '翟茂宏', bed: '床位3号', status: '在住' },
      { fullName: '钟家桐', bed: '床位1号', status: '请假中' },
      { fullName: '佘晨迈', bed: '床位2号', status: '已退住' },
    ],
  },
];
const fields = new Map([['Bed', BED_FIELDS], ['Elderly', ELDERLY_FIELDS]]);
const bedsOf = entities => Object.fromEntries(
  entities[0].records.map(record => [record.bedCode, record.status]),
);

test('评审报的三条冲突，一次对账全部消失', () => {
  const entities = plan();
  const report = reconcileOccupancy(entities, fields);
  const beds = bedsOf(entities);
  const [, elderly] = entities;

  assert.equal(beds['床位2号'], '空闲', '退住的人不再占着床');
  assert.equal(beds['床位1号'], '已占用', '请假中的人床位仍然是他的');
  assert.equal(elderly.records[0].bed, '床位1号', '在住的人不该住在维护中的床上');
  assert.equal(beds['床位3号'], '维护中', '第三态是契约声明的，没有任何引用能证伪它');
  assert.deepEqual(report.map(line => line.resource), ['Bed']);
});

test('只在空/占之间翻，维护中的床永远不会被写成占用', () => {
  const entities = plan();
  // 三个人全在住，床位不够：谁都不该把「维护中」顶掉。
  entities[1].records.forEach(record => { record.status = '在住'; });
  reconcileOccupancy(entities, fields);
  assert.equal(bedsOf(entities)['床位3号'], '维护中');
});

test('没人指着的资源不动它的第三态，也不会凭空造出占用', () => {
  const entities = plan();
  entities[1].records = [];
  reconcileOccupancy(entities, fields);
  assert.deepEqual(bedsOf(entities), { 床位1号: '空闲', 床位2号: '空闲', 床位3号: '维护中' });
});

test('观测类实体指向资源，不构成占用', () => {
  // QCResult [Pending review/Reviewing/Passed/Failed] 是语料里的真实形状：它指向仪器，
  // 但没有一个状态说「交回去了」，所以它不是占用方。
  const reading = [
    { name: 'note', label: '结论', type: 'text' },
    { name: 'bed', label: '床位', type: 'relation', relationEntity: 'Bed' },
    { name: 'status', label: '状态', type: 'select', options: ['待复核', '复核中', '合格', '不合格'] },
  ];
  const entities = plan();
  entities[1] = { entity: 'QCResult', identityField: 'note', records: [{ note: '巡检1号', bed: '床位1号', status: '合格' }] };
  const before = bedsOf(entities);
  assert.equal(reconcileOccupancy(entities, new Map([['Bed', BED_FIELDS], ['QCResult', reading]])).length, 0);
  assert.deepEqual(bedsOf(entities), before);
});

test('借出中不是归还——图书馆那一对不能被读反', () => {
  const loan = [
    { name: 'code', label: '借阅号', type: 'text' },
    { name: 'copy', label: '副本', type: 'relation', relationEntity: 'CopyItem' },
    { name: 'status', label: '状态', type: 'select', options: ['Checked out', 'Overdue', 'Returned', 'Lost'] },
  ];
  const released = releasedStates(loan);
  assert.deepEqual([...released], ['Returned'], 'Checked out 是持有中，读成释放会让在借的书全部显示在架上');
});

test('资源认的是词表，不是实体名', () => {
  assert.deepEqual(occupancyStateField(BED_FIELDS), { field: 'status', free: '空闲', busy: '已占用' });
  assert.equal(occupancyStateField([
    { name: 'status', options: ['Available', 'Low stock', 'Reserved', 'Blocked'] },
  ]), null, '预留是一种声索，不是一次占用——语料里 5 个库存态实体全靠这一条排除');
  assert.equal(occupancyStateField([{ name: 'status', options: ['待处理', '处理中', '已处理'] }]), null);
});

test('状态是唯一在变的那一列时整个跳过——否则去重会把 --apply 挡下来', () => {
  const bays = [
    { name: 'name', label: '名称', type: 'text' },
    { name: 'status', label: '状态', type: 'select', options: ['空闲', '已占用'] },
  ];
  const holder = [
    { name: 'code', label: '编号', type: 'text' },
    { name: 'bay', label: '工位', type: 'relation', relationEntity: 'Bay' },
    { name: 'status', label: '状态', type: 'select', options: ['进行中', '已归还'] },
  ];
  const entities = [
    { entity: 'Bay', identityField: 'name', records: [{ name: '工位1号', status: '空闲' }, { name: '工位2号', status: '已占用' }] },
    { entity: 'Job', identityField: 'code', records: [{ code: 'J1', bay: '工位1号', status: '进行中' }, { code: 'J2', bay: '工位2号', status: '进行中' }] },
  ];
  const report = reconcileOccupancy(entities, new Map([['Bay', bays], ['Job', holder]]));
  assert.deepEqual(report, [{ resource: 'Bay', skipped: 'state is the only column that varies' }]);
  assert.equal(entities[0].records[0].status, '空闲', '跳过就是真的没动');
});

// 「库存当前数量与出入库流水无法对账」——同一份评审的另一条，另一个机制：不是谁占着谁，
// 而是一个数字对不上它自己的账。这里钉住的是那条明说出来的口径——只有无歧义的进出词签符号；
// `退货`/`调拨` 已拍板为不改变在库量（报进 `neutral`），三家词表都不认的词才进 `unsigned`，
// 那才是需要人来答的一句。
import { movementLedger, reconcileStock, stockLevelField } from '../scripts/fixtures.mjs';

const ITEM_FIELDS = [
  { name: 'name', label: '物品名称', type: 'text' },
  { name: 'stock', label: '库存数量', type: 'number' },
  { name: 'warehouse', label: '所在仓库', type: 'relation', relationEntity: 'Warehouse' },
];
const RECORD_FIELDS = [
  { name: 'item', label: '物品', type: 'relation', relationEntity: 'Item' },
  { name: 'recordType', label: '类型', type: 'select', options: ['入库', '出库', '退货', '调拨'] },
  { name: 'quantity', label: '数量', type: 'number' },
  { name: 'operator', label: '经办人', type: 'text' },
];
const stockFields = new Map([['Item', ITEM_FIELDS], ['StockRecord', RECORD_FIELDS]]);

test('库存数量按它自己的流水重算', () => {
  const entities = [
    {
      entity: 'Item',
      identityField: 'name',
      records: [{ name: '轮椅', stock: 10 }, { name: '护理床', stock: 20 }, { name: '血压计', stock: 30 }],
    },
    {
      entity: 'StockRecord',
      identityField: 'operator',
      records: [
        { operator: '甲', item: '轮椅', recordType: '入库', quantity: 40 },
        { operator: '乙', item: '轮椅', recordType: '出库', quantity: 15 },
        { operator: '丙', item: '护理床', recordType: '出库', quantity: 50 },
        { operator: '丁', item: '护理床', recordType: '入库', quantity: 10 },
        { operator: '戊', item: '血压计', recordType: '调拨', quantity: 8 },
      ],
    },
  ];
  const [line] = reconcileStock(entities, stockFields);
  const stock = Object.fromEntries(entities[0].records.map(record => [record.name, record.stock]));

  assert.equal(stock['轮椅'], 25, '40 入 − 15 出');
  assert.equal(stock['护理床'], 0, '出多于入不会写成负数，货架就是空的');
  assert.equal(stock['血压计'], 30, '只有调拨提到它，调拨不改变在库量，期初数字不动');
  assert.deepEqual(line.neutral, ['退货', '调拨'], '已拍板的口径要报出来，读账的人才看得见怎么算的');
  assert.equal(line.unsigned, undefined, '拍过板的词不该继续摆成待决策');
  assert.equal(line.restated, 2);
});

test('没有流水提到的物品是期初结存，不是账不平', () => {
  const entities = [
    { entity: 'Item', identityField: 'name', records: [{ name: '轮椅', stock: 10 }, { name: '拐杖', stock: 20 }] },
    {
      entity: 'StockRecord',
      identityField: 'operator',
      records: [{ operator: '甲', item: '轮椅', recordType: '入库', quantity: 7 }],
    },
  ];
  reconcileStock(entities, stockFields);
  assert.equal(entities[0].records[1].stock, 20, '没人提过它，就没有账可以对');
});

test('阈值不是存量：安全库存、最低库存不许被改写', () => {
  assert.equal(stockLevelField([{ name: 'minStock', label: '最低库存', type: 'number' }]), null);
  assert.equal(stockLevelField([{ name: 'safeStock', label: '安全库存', type: 'number' }]), null);
  assert.equal(stockLevelField(ITEM_FIELDS).name, 'stock');
});

test('三样缺一样就不算账：指向谁、进还是出、多少', () => {
  assert.ok(movementLedger(RECORD_FIELDS, 'Item'));
  assert.equal(movementLedger(RECORD_FIELDS.filter(f => f.name !== 'quantity'), 'Item'), null);
  assert.equal(movementLedger(RECORD_FIELDS.filter(f => f.name !== 'recordType'), 'Item'), null);
  assert.equal(movementLedger(RECORD_FIELDS, 'Warehouse'), null, '指的是别的实体');
  // 只有出没有入的清单不是流水账——领用记录不该被拿来当账本重算库存。
  const issuesOnly = RECORD_FIELDS.map(field => (field.name === 'recordType'
    ? { ...field, options: ['领用', '报损'] } : field));
  assert.equal(movementLedger(issuesOnly, 'Item'), null);
});

test('没人拍过板的词才进 unsigned，而退回入库仍然是一笔入库', () => {
  const kinds = RECORD_FIELDS.map(field => (field.name === 'recordType'
    ? { ...field, options: ['入库', '出库', '退回入库', '调拨', '封存'] } : field));
  const ledger = movementLedger(kinds, 'Item');
  assert.deepEqual(ledger.neutral, ['调拨'], '退回入库先命中入库，不是中性移动');
  assert.deepEqual(ledger.unsigned, ['封存'], '封存没人定过方向，这一条才该问');

  const entities = [
    { entity: 'Item', identityField: 'name', records: [{ name: '轮椅', stock: 10 }] },
    {
      entity: 'StockRecord',
      identityField: 'operator',
      records: [
        { operator: '甲', item: '轮椅', recordType: '退回入库', quantity: 6 },
        { operator: '乙', item: '轮椅', recordType: '封存', quantity: 99 },
      ],
    },
  ];
  const [line] = reconcileStock(entities, new Map([['Item', ITEM_FIELDS], ['StockRecord', kinds]]));
  assert.equal(entities[0].records[0].stock, 6, '退回入库计入，封存不计入');
  assert.deepEqual(line.unsigned, ['封存']);
});

// 实测 2026-09-08（医养 f22）：12 位老人里 4 位「待入住」、4 位「已退住」，12 张床全被指着。
// 待入住的人也被算成持有，12 张床没有一张空闲，`--apply` 以 `Bed missing states 空闲` 拒绝
// 自己生成的计划，模型绕了 7 次 fixtures、改了 4 次分片才过。还没住进来的人不占床。
test('待入住的人不占床，契约标了 pending 的状态也一样', () => {
  const pendingByWord = [{ name: 'status', options: ['待入住', '在住', '已退住'] }];
  assert.deepEqual([...notYetStates(pendingByWord)], ['待入住']);
  const pendingByCategory = [{ name: 'status', options: [
    { value: 'Applied', category: 'pending' }, { value: 'Active', category: 'positive' },
  ] }];
  assert.deepEqual([...notYetStates(pendingByCategory)], ['Applied'], '契约自己的极性优先于词表');

  const entities = plan();
  entities[1].records = [
    { fullName: '翟茂宏', bed: '床位1号', status: '待入住' },
    { fullName: '钟家桐', bed: '床位2号', status: '在住' },
  ];
  const fieldsWithPending = new Map([['Bed', BED_FIELDS], ['Elderly', [
    ...ELDERLY_FIELDS.slice(0, 2),
    { name: 'status', label: '在住状态', type: 'select', options: ['待入住', '在住', '请假中', '已退住'] },
  ]]]);
  const report = reconcileOccupancy(entities, fieldsWithPending);
  const beds = bedsOf(entities);
  assert.equal(beds['床位1号'], '空闲', '待入住的人还没住进来，床还是空的');
  assert.equal(beds['床位2号'], '已占用');
  assert.equal(report[0]?.shortage, undefined, '还有空床，不算供给不足');
});

// 同一次实测的另一半：拒绝发生在 `--apply`，离写值的那一步隔着一个阶段，而算术在计划阶段
// 就已经定了。这里把它说在计划阶段，`--apply` 才不会拿着一句 `missing states` 让人回头猜。
test('一张空床都不剩时，计划阶段就报出供给不足', () => {
  const entities = plan();
  entities[1].records = [
    { fullName: '翟茂宏', bed: '床位1号', status: '在住' },
    { fullName: '钟家桐', bed: '床位2号', status: '在住' },
  ];
  const [line] = reconcileOccupancy(entities, fields);
  assert.equal(line.resource, 'Bed');
  assert.deepEqual(line.shortage, { free: '空闲', liveOccupants: 2, holdable: 2 }, '维护中的床不算可持有');

  // 没有人在住就没有短缺可言，哪怕床全是维护中的。
  const idle = plan();
  idle[1].records = [{ fullName: '佘晨迈', bed: '床位2号', status: '已退住' }];
  const idleReport = reconcileOccupancy(idle, fields);
  assert.ok(idleReport.every(entry => !entry.shortage));
});
