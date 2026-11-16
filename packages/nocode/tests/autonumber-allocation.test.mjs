// 一个「服务端分配的单号」列，在派生出来的产品里从来没被分配过。
//
// `payload-help.mjs` 把它文档化成 `{ type: "text", sourceType: "autonumber" }`，
// `derive-payload.md` 又重复了一遍；416 个出厂包里有 91 处却写的是 `type: "autonumber"`。
// `domain-plan.mjs` 只读后者（`sourceType: field.type`），于是前一种写法编译出来的
// `sourceType` 是 `text`，而 `applyCreateGeneratedFields` 判的是 `!== 'autonumber'`——
// 序号一次都没分配。`contract-defects.mjs` 两种拼法都认，所以静态门全绿：每一条从产品里
// 建出来的记录，第一列都是空的。
//
// 第二半是形状。分配器读的是 `Number(stored)`，而种子写的是 `JA-0001` 这种真单号，
// `Number('JA-0001')` 是 NaN——十二行种子全被跳过，计数器从 1 重新开始，于是列表第一列一半
// 写着 `JA-00xx`、一半写着 `1`。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { sharedFile } from './paths.mjs';

const PLAN = await sharedFile('scripts/domain-plan.mjs');
const REPOSITORY = await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/repository.ts');

test('声明出来的 autonumber 编译得进 plan，其余 sourceType 一个不改', async () => {
  const source = await readFile(PLAN, 'utf8');
  assert.match(source, /sourceType: field\.sourceType === 'autonumber' \? 'autonumber' : field\.type/u);
  // logicalType 仍然由 type 算——存储与控件读的是它，这条不能跟着动。
  assert.match(source, /const logicalType = logicalTypeOf\(field\?\.type\);/u);
});

test('两种拼法都到得了分配器', async () => {
  const source = await readFile(REPOSITORY, 'utf8');
  // 运行时只认 `sourceType`，所以上面那条编译规则是这两种写法唯一的会合点。
  assert.match(source, /field\.sourceType !== 'autonumber'/u);
});

// 执行随产品交付的分配器和格式化器；数据库也使用真实 SQLite，不能在测试里复制序列算法。
const source = await readFile(REPOSITORY, 'utf8');
const shape = source.match(/^const AUTONUMBER_SHAPE = .+;$/mu)?.[0];
const allocator = source.match(/^function nextAutonumber\([\s\S]*?^\}/mu)?.[0];
assert.ok(shape && allocator, '必须定位到真实分配器，不能退回测试自己的实现');
const { formattedAutonumber } = await import(pathToFileURL(await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/autonumber-format.ts')).href);

function allocationHarness(t, entities = [{ name: 'Order', fields: [{ name: 'number', sourceType: 'autonumber' }] }]) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE manus_records (entity TEXT, data TEXT);
    CREATE TABLE manus_trash (entity TEXT, snapshot TEXT);
    CREATE TABLE manus_autonumber_reservations (scope TEXT, value TEXT, UNIQUE(scope, value));
  `);
  const next = runInNewContext(`${stripTypeScriptTypes(`${shape}\n${allocator}`)}\nnextAutonumber`, {
    domainDatabase: db,
    domainPlan: { entities },
    entityPlan: name => {
      const entity = entities.find(candidate => candidate.name === name);
      assert.ok(entity, `未知实体 ${name}`);
      return entity;
    },
    formattedAutonumber,
  }, { filename: REPOSITORY });
  return {
    next: (entity = 'Order', field = 'number') => next(entity, field),
    seed: (values, entity = 'Order', field = 'number', trash = false) => {
      const insert = db.prepare(trash
        ? 'INSERT INTO manus_trash(entity,snapshot) VALUES(?,?)'
        : 'INSERT INTO manus_records(entity,data) VALUES(?,?)');
      for (const value of values) insert.run(entity, JSON.stringify({ [field]: value }));
    },
    reservations: () => db.prepare('SELECT scope,value FROM manus_autonumber_reservations ORDER BY rowid')
      .all().map(row => ({ ...row })),
  };
}

test('真实分配器延续最大序号的前缀、补零和数值类型', t => {
  for (const [stored, expected] of [
    [['JA-0001', 'JA-0012'], 'JA-0013'],
    [['WO-0009'], 'WO-0010'],
    [[], 1],
    [[1, 2, 3], 4],
    [['0009'], '0010'],
    [['JA-0007', '待补充', null, ''], 'JA-0008'],
    [['NEW-0012', 'OLD-0002'], 'NEW-0013'],
  ]) {
    const h = allocationHarness(t);
    h.seed(stored);
    assert.equal(h.next(), expected, JSON.stringify(stored));
    assert.deepEqual(h.reservations(), [{ scope: 'Order.number', value: String(expected) }]);
  }
});

test('分配后尚未落库的编号也已预约：裸整数、推断形状、显式格式都不可重发', t => {
  for (const [format, stored, expected] of [
    [undefined, [], [1, 2, 3]],
    [undefined, ['JA-0009'], ['JA-0010', 'JA-0011', 'JA-0012']],
    [{ prefix: 'INV-', padding: 3 }, [], ['INV-001', 'INV-002', 'INV-003']],
  ]) {
    const h = allocationHarness(t, [{ name: 'Order', fields: [
      { name: 'number', sourceType: 'autonumber', autonumberFormat: format },
    ] }]);
    h.seed(stored);
    assert.deepEqual([h.next(), h.next(), h.next()], expected);
    assert.deepEqual(h.reservations(), expected.map(value => ({ scope: 'Order.number', value: String(value) })));
  }
});

test('回收站里的最大编号不能被重新分配', t => {
  const h = allocationHarness(t);
  h.seed(['JA-0002']);
  h.seed(['JA-0012'], 'Order', 'number', true);
  assert.equal(h.next(), 'JA-0013');
  assert.equal(h.next(), 'JA-0014');
});

test('共享 scope 跨实体和字段读记录、回收站及预约，独立 scope 不串号', t => {
  const format = { prefix: 'DOC-', padding: 3, scope: 'documents' };
  const h = allocationHarness(t, [
    { name: 'Order', fields: [{ name: 'number', sourceType: 'autonumber', autonumberFormat: format }] },
    { name: 'Invoice', fields: [{ name: 'code', sourceType: 'autonumber', autonumberFormat: format }] },
    { name: 'Other', fields: [{ name: 'number', sourceType: 'autonumber', autonumberFormat: { ...format, scope: 'other' } }] },
  ]);
  h.seed(['DOC-003']);
  h.seed(['DOC-007'], 'Invoice', 'code');
  h.seed(['DOC-010'], 'Invoice', 'code', true);
  h.seed(['DOC-099'], 'Other');
  assert.equal(h.next(), 'DOC-011');
  assert.equal(h.next('Invoice', 'code'), 'DOC-012');
  assert.equal(h.next('Other'), 'DOC-100');
  assert.deepEqual(h.reservations(), [
    { scope: 'documents', value: 'DOC-011' },
    { scope: 'documents', value: 'DOC-012' },
    { scope: 'other', value: 'DOC-100' },
  ]);
});
