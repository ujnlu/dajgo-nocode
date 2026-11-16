import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 一条记录的上下游 —— 契约一直知道,客户端从来读不出来。
//
// 关系是单向声明的:`Payment.patient -> Patient` 写在 Payment 上。顺着走是一次字段读取,反着
// 走要把整份契约翻一遍 —— 而没有任何一个函数翻过。后果是一份实验室控制台验收里权重最大的
// 那几条,四条读起来像四个设计问题,成因是同一个:
//
//   D8.2「跨实体任务需自行寻找同名记录,缺少上下文交接」(核心旅程 0.25,权重 20%)
//   「患者详情没有下一步测试/付款动作,付款详情也没有通往结果或对账的上下文链接」
//   「列表页主要通过全局侧栏切换实体,没有患者就诊流程进度或面包屑」
//   D1「把现有独立 CRUD 实体连接为可核验的患者就诊交易链」
const HERE = path.dirname(fileURLToPath(import.meta.url));
const {
  incomingRelations, outgoingRelations, recordsPointingAt, isolatedEntities,
} = await import(path.join(HERE, '../templates/web-db-user/client/src/business/relation-graph.ts'));

const relation = (name, label, to) => ({ name, label, type: 'relation', relationEntity: to });
const text = (name, label) => ({ name, label, type: 'text' });
const CONTRACT = {
  entities: [
    { name: 'Patient', label: '患者', fields: [text('code', '病历号'), text('name', '姓名')] },
    { name: 'Test', label: '检验', fields: [relation('patient', '患者', 'Patient'), text('item', '项目')] },
    {
      name: 'Payment',
      label: '付款',
      fields: [relation('patient', '患者', 'Patient'), relation('test', '关联检验', 'Test')],
    },
    { name: 'Setting', label: '系统配置', fields: [text('key', '键')] },
  ],
};

test('谁指着这个实体 —— 详情页上的子记录区块', () => {
  assert.deepEqual(
    incomingRelations(CONTRACT, 'Patient').map(item => `${item.entity}.${item.field}`),
    ['Test.patient', 'Payment.patient'],
    '按契约声明的顺序,不按字母 —— 字母序和这个业务的次序无关');
  assert.deepEqual(
    incomingRelations(CONTRACT, 'Test').map(item => `${item.entity}.${item.field}`),
    ['Payment.test']);
  assert.deepEqual(incomingRelations(CONTRACT, 'Payment'), [], '没人指着付款');
  assert.equal(incomingRelations(CONTRACT, 'Patient')[0].entityLabel, '检验', '区块标题用产品自己的说法');
});

test('自指的关系不是子记录区块', () => {
  // 一条记录的「父任务」列,在它自己的详情页上是上游,不是子表。
  const tree = { entities: [{ name: 'Task', label: '任务', fields: [relation('parent', '父任务', 'Task')] }] };
  assert.deepEqual(incomingRelations(tree, 'Task'), []);
  assert.deepEqual(outgoingRelations(tree, 'Task').map(item => item.entity), ['Task']);
});

test('这个实体指着谁 —— 面包屑往上走的方向', () => {
  assert.deepEqual(
    outgoingRelations(CONTRACT, 'Payment').map(item => `${item.field}->${item.entity}`),
    ['patient->Patient', 'test->Test']);
  assert.equal(outgoingRelations(CONTRACT, 'Payment')[1].entityLabel, '检验');
  assert.deepEqual(outgoingRelations(CONTRACT, 'Patient'), []);
  assert.deepEqual(outgoingRelations(CONTRACT, 'Missing'), []);
});

test('子记录按 id 和标识值两种存法都匹配得上', () => {
  // 表单写的是 id,种子写的是标识值。只比 id 会让种子行一条都匹配不上 —— 而种子行正是验收
  // 打开产品时看到的全部内容。
  const patient = { id: 'initial-patient-1', code: 'P-001', name: '李伟' };
  const tests = [
    { id: 't1', patient: 'initial-patient-1', item: '血常规' },
    { id: 't2', patient: 'P-001', item: '生化' },
    { id: 't3', patient: 'initial-patient-2', item: '别人的' },
    { id: 't4', item: '没填' },
    { id: 't5', patient: '', item: '空串' },
  ];
  assert.deepEqual(
    recordsPointingAt(tests, 'patient', patient, 'code').map(row => row.id),
    ['t1', 't2']);
  // 不给标识列时只按 id —— 一份没有 primaryField 的实体不该因此把别人的行算进来。
  assert.deepEqual(
    recordsPointingAt(tests, 'patient', patient, null).map(row => row.id), ['t1']);
});

test('两个方向都没有关系的实体,在产品里是一张自己活着的表', () => {
  assert.deepEqual(isolatedEntities(CONTRACT), ['Setting']);
  const allAlone = {
    entities: [
      { name: 'Patient', label: '患者', fields: [text('name', '姓名')] },
      { name: 'Payment', label: '付款', fields: [text('amount', '金额')] },
    ],
  };
  assert.deepEqual(isolatedEntities(allAlone), ['Patient', 'Payment'],
    '「实体很多但关系薄」就是这个,而它读起来像四个不同的设计问题');
});
