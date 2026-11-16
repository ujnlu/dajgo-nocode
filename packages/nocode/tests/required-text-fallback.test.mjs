// 必填自由文本列的三族确定性兜底——「待补充」原样印在页面上的那一半。
//
// 缺陷是实测的：一次 NightPOS 跑出 30 个必填 text/longText 字段、每字段 12 条记录全是
// 「待补充」，为此付了一次约 3 分钟的 redomain；`payload-lint` 报同一条谓词在 417 个行业包
// 上命中 388 个字段 / 151 个包。验收把页面上的占位符记进 D0（内容可信度）。
//
// 这份测试钉的是三件事，一件不能少：
//   ① 三族各自真的作答（快照复制关系目标、原因/说明给句子、类型/操作者给中性值或人名）；
//   ② 它们**没有抢走**已有词表命中的字段——这是 `value-vocabulary.mjs` 头注释里
//      「gain / lost / re-routed」那条纪律，新族只准在其余全部拒答之后开口；
//   ③ 语料上的占位字段数不高于改后量到的那个数——回归门，防止哪天某一族被悄悄削回去。
//
// 语料实测（417 个分片，`placeholderFields` 自己的探针）：改前 499 字段 / 152 包，
// 改后 400 / 149；逐字段对照 gain 99、lost 0、re-routed 0。
import assert from 'node:assert/strict';
import test from 'node:test';

import { valueForField } from '../scripts/fixtures.mjs';
import { placeholderFields } from '../scripts/unfillable-fields.mjs';
import { allPacks } from './paths.mjs';

const PLACEHOLDER = /待补充|示例|占位|to be provided/iu;

const seeded = (field, index, { siblings = [], pool = new Map(), language = 'zh', zh = true } = {}) =>
  valueForField(
    { ownerEntity: 'ServiceOrder', ownerLabel: '服务工单', productText: '', language, ...field,
      siblingFields: siblings },
    index, zh, pool, `服务工单${index + 1}号`, 0,
  );

test('快照列复制它旁边那个关系列的目标，逐行一致', () => {
  const fields = [
    { name: 'orderNo', label: '单号', type: 'text' },
    { name: 'storeId', label: '所属门店', type: 'relation', relationEntity: 'Store' },
    { name: 'storeNameSnapshot', label: '门店名称快照', type: 'text', required: true },
  ];
  const pool = new Map([['Store', ['和平路旗舰店', '滨江路店', '解放大道店']]]);
  const both = index => ({
    relation: seeded(fields[1], index, { siblings: fields, pool }),
    snapshot: seeded(fields[2], index, { siblings: fields, pool }),
  });
  for (const index of [0, 1, 2, 3]) {
    const row = both(index);
    assert.equal(row.snapshot, row.relation,
      '快照就是「当时那条记录的名字」，两列在同一行上必须是同一个值');
    assert.doesNotMatch(String(row.snapshot), PLACEHOLDER);
  }
  // 值随行走，不是一整列同一个字符串。
  assert.notEqual(both(0).snapshot, both(1).snapshot);
});

test('对不上关系时，快照按前缀那个名词取名，仍然不是占位符', () => {
  const fields = [
    { name: 'productNameSnapshot', label: '商品名称快照', type: 'text', required: true },
  ];
  const values = [0, 1, 2].map(index => seeded(fields[0], index, { siblings: fields }));
  for (const value of values) assert.doesNotMatch(String(value), PLACEHOLDER);
  assert.equal(new Set(values).size, values.length, '按 index 变化，不是一列同一个值');
  // 前缀是 `product`，取到的是货品族的名字，而不是「服务工单1号·商品名称」这种回声。
  assert.doesNotMatch(String(values[0]), /服务工单|快照|名称/u);
});

test('原因/说明族给的是句子，按 index 轮换，中英各说各的语言', () => {
  const zhField = { name: 'cargoDescription', label: '货物说明', type: 'richText', required: true };
  const zh = [0, 1, 2].map(index => seeded(zhField, index));
  for (const value of zh) {
    assert.doesNotMatch(value, PLACEHOLDER);
    assert.match(value, /^货物/u, '复合标签的主语是它的中心词，不是这条记录');
    assert.match(value, /。$/u);
  }
  assert.equal(new Set(zh).size, 3);

  const en = seeded(
    { name: 'issueDescription', label: 'Issue description', type: 'richText', required: true },
    0, { language: 'en', zh: false },
  );
  assert.doesNotMatch(en, PLACEHOLDER);
  assert.match(en, /^Issue /u);
  assert.doesNotMatch(en, /[一-鿿]/u, '英文产品里不能出现中文种子');
});

test('类型/范围/结果按标签给中性值，操作者一类给人名', () => {
  const rotation = field => [0, 1, 2].map(index => seeded(field, index, {}));
  assert.deepEqual(
    rotation({ name: 'serviceType', label: '服务类型', type: 'select', required: true }),
    ['常规', '重点', '临时'],
  );
  assert.deepEqual(
    rotation({ name: 'handleResult', label: '处理结果', type: 'text', required: true }),
    ['成功', '拒绝', '待确认'],
  );
  assert.deepEqual(
    rotation({ name: 'effectScope', label: '生效范围', type: 'text', required: true }),
    ['平台级', '商户级', '门店级'],
  );
  const people = rotation({ name: 'acceptedBy', label: '验收人', type: 'text', required: true });
  for (const name of people) {
    assert.doesNotMatch(name, PLACEHOLDER);
    assert.match(name, /^[一-鿿]{2,3}$/u, '验收人是个人，不是一个中性词');
  }
  assert.equal(new Set(people).size, 3);
  // 词尾锚定：`目标受众` 里的「目标」是定语，不是中心词——这一族不该认领它。
  assert.match(
    String(seeded({ name: 'targetAudience', label: '目标受众', type: 'text', required: true }, 0)),
    PLACEHOLDER,
  );
});

test('新族不抢已有词表命中的字段，也不碰非必填列', () => {
  // 备注走的是 `PATTERNS_ZH` 那条 `exact` 的处理语，不是新族的句子。
  assert.equal(seeded({ name: 'remark', label: '备注', type: 'text', required: true }, 0),
    '按既定流程处理，无异常');
  assert.equal(seeded({ name: 'phone', label: '电话', type: 'text', required: true }, 0), '13801357924');
  // 非必填仍然诚实地缺席——兜底只在「下一行就要印标记」的位置说话。
  assert.equal(seeded({ name: 'cargoDescription', label: '货物说明', type: 'richText' }, 0), undefined);
  assert.equal(seeded({ name: 'serviceType', label: '服务类型', type: 'text' }, 0), undefined);
});

test('语料回归：占位字段数不高于改后量到的那个数', async () => {
  const packs = await allPacks();
  let fields = 0;
  let packsWithAny = 0;
  for (const pack of packs) {
    const marked = placeholderFields(pack);
    if (marked.length === 0) continue;
    packsWithAny += 1;
    fields += marked.length;
  }
  // 改前 499 / 152，改后 400 / 149（417 个分片，逐包调 `placeholderFields`）。
  // 上界而不是等号：语料会增删，而这道门要挡的是「兜底被削回去」这一个方向。
  assert.ok(fields <= 400, `语料占位字段数回升到 ${fields}（改后量到 400）`);
  assert.ok(packsWithAny <= 149, `带占位字段的包回升到 ${packsWithAny}（改后量到 149）`);
});
