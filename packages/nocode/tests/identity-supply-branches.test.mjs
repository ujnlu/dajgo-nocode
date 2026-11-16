import assert from 'node:assert/strict';
import test from 'node:test';

// The seed floor asked one of the three questions `identityFor` answers.
//
// `identityFor` writes an identity three ways: a serial when the identity field is a code
// (`INC-0001`), a reporting period when it is one (`2026年8月`), and a real name out of a
// family keyed on the entity's label. `seedFloorFor` only ever asked the third --
// `identityCapacity(label)` -- so a code-keyed entity was floored at 0 and fell back to its
// state count, however many rows it could honestly have carried. Two readings of one rule,
// which is the drift this file's neighbours keep catching.
//
// Measured over the eight acceptance products: 66 of 82 entities answered 0. Five of the
// eight were graded with `whitespace` findings whose stated cause was the record count, and
// two of the eight recorded the ceiling in words -- 「种子记录数由生成器的『姓名供给』决定」.
// Replaying every product's own definition and plan through both versions: 15 entities had
// a floor before and 21 after, 292 planned rows before and 307 after, with four products
// unchanged.
//
// A serial is unbounded, and "unbounded" is not a record count -- so it is capped at the
// largest name family any entity gets (`IDENTITY_CAPACITY_CEILING`, derived from the
// families rather than written down) and then bounded again by how many rows the rest of
// the record can actually tell apart. A floor over a supply that does not exist is what
// `validateFixturePlan` calls "repeats one record".

const { identitySupplyFor, seedFloorFor, recordCountFor, identityFor, openValueSupply } =
  await import('../scripts/fixtures.mjs');
const { IDENTITY_CAPACITY_CEILING } = await import('../scripts/value-vocabulary.mjs');

const zh = { language: 'zh', productText: '' };

test('a code-keyed entity has an identity supply, and it is the serial branch', () => {
  const pending = { entity: 'Incident', label: '事件', identityField: 'referenceNumber' };
  const fields = [{ name: 'referenceNumber', label: '参考编号', type: 'text' }];
  const supply = identitySupplyFor(pending, fields, 'zh');
  assert.deepEqual(supply, { count: IDENTITY_CAPACITY_CEILING, serial: true });
  // And the identity the generator writes for it is in fact a serial, so the supply and
  // the value agree.
  assert.match(identityFor('事件', 0, true, 'zh', fields[0], 'Incident'), /^[A-Z]+-\d{4}$/u);
});

test('a period-keyed entity is the same branch', () => {
  const pending = { entity: 'Turnover', label: '营业额', identityField: 'periodLabel' };
  const fields = [{ name: 'periodLabel', label: '统计周期', type: 'text' }];
  assert.equal(identitySupplyFor(pending, fields, 'zh').serial, true);
  assert.match(identityFor('营业额', 0, true, 'zh', fields[0], 'Turnover'), /^\d{4}年\d{1,2}月$/u);
});

test('an entity keyed by a plain name keeps exactly the family answer', () => {
  // The branch that already existed, unmoved: a label no family names is still 0, and one
  // a family names is still the family's own length.
  const nameless = { entity: 'Widget', label: '某种记录', identityField: 'name' };
  assert.deepEqual(identitySupplyFor(nameless, [{ name: 'name', type: 'text' }], 'zh'),
    { count: 0, serial: false });
  assert.equal(seedFloorFor(nameless, [{ name: 'note', type: 'text' }], zh), 0,
    '「某种记录5号」比三条空白更不像真的');
});

test('a serial-keyed entity is floored, where it used to fall back to its state count', () => {
  const pending = {
    entity: 'TestOrder', label: '患者测试', identityField: 'orderNumber',
    stateField: 'status', expectedStates: ['待采样', '已出结果'],
  };
  const fields = [
    { name: 'orderNumber', label: '测试单号', type: 'text' },
    { name: 'status', type: 'status', options: [{ value: '待采样' }, { value: '已出结果' }] },
    { name: 'collectionDate', label: '采样日期', type: 'date' },
  ];
  assert.ok(seedFloorFor(pending, fields, zh) > 2, '两条记录是状态数,不是这个实体的供给');
  assert.ok(recordCountFor(pending, fields, null, zh) > 2);
});

test('the serial floor yields to what the rest of the record can tell apart', () => {
  // A code identity is unbounded and the record is not. With nothing to vary but closed
  // lists, six serials would be six rows that "repeat one record" -- the validator's own
  // words, and the reason this branch is bounded twice.
  const pending = {
    entity: 'Batch', label: '批次', identityField: 'batchCode',
    stateField: 'status', expectedStates: ['启用', '停用'],
  };
  const closedOnly = [
    { name: 'batchCode', label: '批次编号', type: 'text' },
    { name: 'kind', label: '类型', type: 'status', options: [{ value: '甲' }, { value: '乙' }] },
  ];
  assert.equal(seedFloorFor(pending, closedOnly, zh), 0);
});

test('the serial supply never exceeds the richest name family', () => {
  const pending = {
    entity: 'Order', label: '工单', identityField: 'orderCode',
    stateField: 'status', expectedStates: ['新建'],
  };
  const fields = [
    { name: 'orderCode', label: '工单编号', type: 'text' },
    { name: 'openedAt', label: '开始时间', type: 'datetime' },
    { name: 'amount', label: '金额', type: 'currency' },
  ];
  assert.ok(seedFloorFor(pending, fields, zh) <= IDENTITY_CAPACITY_CEILING);
});

test('a camelCase code field is seen for what it is', () => {
  // The regexes are ascii word-boundary matchers and the haystack was lowercased, so
  // `plateNumber` read as `platenumber` -- `number` with a letter in front of it, no
  // boundary, no match. One field in 80 across the acceptance set, and it is on the only
  // product whose locale has no vocabulary at all: with `vocabularyLanguage('ko-KR')` null
  // every name family is empty, so the serial branch is the whole supply there.
  const pending = { entity: 'Vehicle', label: '차량', identityField: 'plateNumber' };
  const fields = [{ name: 'plateNumber', label: '번호판', type: 'text' }];
  assert.equal(identitySupplyFor(pending, fields, null).serial, true);
  assert.match(identityFor('차량', 0, false, null, fields[0], 'Vehicle'), /^[A-Z]+-\d{4}$/u);
});

test('opening the camel humps does not re-deal the names', async () => {
  // The widened haystack is for the two regexes only. `identityValue` seeds its offset off
  // the string it is handed, so widening that one would hand every entity in every product
  // a different name than the run before -- a silent, total change of the seeded data.
  //
  // Pinned against `identityValue` itself rather than against a literal dish. The offset is
  // `seedFor(haystack) % family.values.length`, so a literal is an assertion about the
  // *length of the family* as much as about the haystack -- and the families grow: 菜品 went
  // from six values to twelve, which turned this guard red over a change it was never
  // written to watch. What it is for is that the two strings do not swap places.
  const { identityValue } = await import('../scripts/value-vocabulary.mjs');
  const field = { label: '菜品名称', name: 'name' };
  const narrow = `${field.label} ${field.name}`.toLowerCase();
  const widened = `${field.label} ${field.name} ${field.name}`.toLowerCase();

  // The seed is the entity label beside the *unwidened* shape -- two entities keyed by one
  // 「全名」 start at different names -- and never the camel-split haystack.
  assert.equal(
    identityFor('菜品', 0, true, 'zh', field, 'Dish'),
    identityValue(narrow, 0, 'zh', `菜品 ${narrow}`),
    '名字必须按写下来的那个串发，不是按 `identityShape` 拆开驼峰后的那个',
  );
  // And the widened string really does deal a different name -- without this the assertion
  // above would hold for a widening that changed nothing, and guard nothing.
  assert.notEqual(identityValue(widened, 0, 'zh', `菜品 ${widened}`), identityValue(narrow, 0, 'zh', `菜品 ${narrow}`));
});

// A self-relation is not the relation the exemption is written for.
//
// `seedFloorFor` lets a relational entity keep its whole name supply, because a relation
// holds another entity's record and this function cannot count those. A relation pointing
// back at the *same* entity holds nothing: `relationPool.set(pending.entity, …)` runs after
// that entity's own record loop, so the pool is empty while the rows are being written,
// `valueForField` answers `undefined`, and the column is dropped from every record. It
// tells two rows apart exactly as well as an absent column does.
//
// Measured on the derived HR domain that found it: 部门 = 部门名称 (10 names) + 上级部门
// (self) + 部门编码 (6 values). The exemption returned 10, six of which were distinguishable,
// and `fixtures --apply` hard-blocked on 「Department repeats one record」 — four times, across
// three `redomain`s, because a regenerated plan comes back with the same count every time.
test('a relation to the same entity does not exempt the supply clamp', () => {
  const pending = { entity: 'Department', label: '部门', identityField: 'name', expectedStates: [] };
  const selfRelation = { name: 'parentDepartment', label: '上级部门', type: 'relation', relationEntity: 'Department' };
  const rest = [
    { name: 'name', label: '部门名称', type: 'text', required: true },
    { name: 'code', label: '部门编码', type: 'text' },
  ];
  const withSelf = seedFloorFor(pending, [rest[0], selfRelation, rest[1]], zh);
  const without = seedFloorFor(pending, rest, zh);
  assert.equal(withSelf, without,
    '自关联填不出值,不该把记录数放到这条记录能区分的行数之上');
  // The clamp is the point, not the number: the floor must not exceed what the open-value
  // fields can actually vary, which is what `validateFixturePlan` measures.
  assert.ok(withSelf <= openValueSupply(pending, [rest[0], selfRelation, rest[1]], zh, withSelf || 1));
});

// …and a real relation beside a self one keeps the exemption it earned.
test('a genuine relation still exempts an entity that also self-relates', () => {
  const pending = { entity: 'Employee', label: '员工', identityField: 'name', expectedStates: [] };
  const fields = [
    { name: 'name', label: '姓名', type: 'text', required: true },
    { name: 'reportsTo', label: '汇报对象', type: 'relation', relationEntity: 'Employee' },
    { name: 'department', label: '所属部门', type: 'relation', relationEntity: 'Department' },
    { name: 'jobTitle', label: '职位', type: 'text' },
  ];
  const noSelf = fields.filter(field => field.name !== 'reportsTo');
  assert.equal(seedFloorFor(pending, fields, zh), seedFloorFor(pending, noSelf, zh),
    '同一实体上还有真关系时,豁免应当照旧由那条真关系给出');
});
