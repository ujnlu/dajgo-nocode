// 417 份出厂包、49 份真实 payload,声明过唯一性约束的是 **0 份**。
//
// 运行时这一头一直是好的 —— `uniqueConflict` 逐条比、更新时排除自己、空值不判重 —— 它只是从来
// 没被声明过。于是每一份交付都接受重复的门店代码、重复的客户建档、重复的归档单:
//
//  - 一份清关系统的 D0.1 逐字是「两条完全相同的 BC-EVAL-R1-CSV-001 在一次批量导入中均被创建并可
//    readback」,D0.4 是「已有归档,老板确认仍返回成功并又创建一个 OrderArchive」。那份交付的
//    D0 门算下来 0.3,而 D0 是乘在**总分**上的。
//  - 一份收银系统的 D5.9 是「已有 EVAL-A-0910 后再次提交相同门店代码,服务端返回 200 并持久化」。
//
// 所以 `uniqueConstraintsOf` 现在会为「这个实体自己的标识列」合成一条约束。这一族测试钉的是
// **边界**:该判的判了,不该判的一个都没多判 —— 后者比前者更要命,把人名或者共享的活动码判成
// 唯一是比重复更严重的缺陷。

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

process.env.VITEST = '1';
register('../packages/forge/tests/adapter-resolver.mjs', import.meta.url);

const { uniqueConstraintsOf, isOwnIdentifierField } = await import(
  '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/record-invariants.ts'
);

const field = (name, extra = {}) => ({ name, label: name, sourceType: 'text', logicalType: 'text', nullable: true, ...extra });

test('实体自己的编号列被合成一条唯一约束', () => {
  const constraints = uniqueConstraintsOf({
    entities: [{ name: 'FreightBooking', primaryField: 'bookingNo', fields: [field('bookingNo'), field('customerName')] }],
    policies: [],
  });
  assert.deepEqual(constraints, [{
    entity: 'FreightBooking', fields: ['bookingNo'], message: 'bookingNo already exists',
  }]);
});

test('裸的 code / 编号 / sku 算标识,裸的 number / no 不算', () => {
  for (const name of ['code', '编号', '编码', 'sku', 'barcode', 'serial', '工号', '卡号']) {
    assert.equal(isOwnIdentifierField('RestaurantStore', field(name)), true, `${name} 该算标识`);
  }
  // 这不是假设:既有的 `document-filename-permissions` 的 `Receipt`/`Parcel` 就有一列叫
  // `number`,合成的第一版把它判成唯一,那 14 条测试当场全红。
  for (const name of ['number', 'no']) {
    assert.equal(isOwnIdentifierField('Receipt', field(name)), false, `裸的 ${name} 说的是「一个数」`);
  }
});

test('人名和标题不判重 —— 两位都叫张伟的客人必须都存得进来', () => {
  for (const name of ['name', 'title', 'guestName', 'itemName', 'customerName', 'label']) {
    assert.equal(isOwnIdentifierField('Reservation', field(name)), false, `${name} 不该被判成唯一`);
  }
  const constraints = uniqueConstraintsOf({
    entities: [{ name: 'Reservation', primaryField: 'guestName', fields: [field('guestName'), field('phone')] }],
    policies: [],
  });
  assert.deepEqual(constraints, []);
});

test('指着别人的和大家共用的标识列都不判重', () => {
  // 同一张桌子出现在很多张单上;一个采购单开多张发票;一个活动码本来就该很多张单共用。
  assert.equal(isOwnIdentifierField('Order', field('tableNo')), false);
  assert.equal(isOwnIdentifierField('Reservation', field('tableNo')), false);
  assert.equal(isOwnIdentifierField('Invoice', field('poNumber')), false);
  assert.equal(isOwnIdentifierField('Order', field('promoCode')), false);
  // 而同一个列名落在它自己的实体上就是标识。
  assert.equal(isOwnIdentifierField('DiningTable', field('tableNo')), true);
});

test('barcode 不会在里面的 code 上错断词干', () => {
  // `/(code|...|barcode)$/` 的 `exec` 取最左匹配,`barcode` 会先命中里面的 `code`,词干变成
  // `bar`,于是一列条码反而被判成不是标识。所以用的是最长后缀。
  assert.equal(isOwnIdentifierField('Product', field('barcode')), true);
  assert.equal(isOwnIdentifierField('Product', field('productBarcode')), true);
  assert.equal(isOwnIdentifierField('Product', field('serialNo')), true, '词干本身就是标识词');
});

test('关系列不合成 —— 它存的是别人的 id,由外键那一头管', () => {
  assert.equal(isOwnIdentifierField('Order', field('storeCode', { sourceType: 'relation' })), false);
  assert.equal(isOwnIdentifierField('Order', field('storeCode', { relation: { entity: 'Store' } })), false);
});

test('作者自己声明过的那一条留着他的话,不被合成的默认句覆盖', () => {
  const constraints = uniqueConstraintsOf({
    entities: [{ name: 'Store', primaryField: 'code', fields: [field('code')] }],
    policies: [{
      kind: 'rule',
      definition: { type: 'validation', entity: 'Store', effect: { unique: ['code'], message: '门店代码已存在' } },
    }],
  });
  assert.equal(constraints.length, 1, '同一个实体 + 列只留一条');
  assert.equal(constraints[0].message, '门店代码已存在', '作者的话比默认句子有用');
});

test('组合唯一性照旧,并且不会挡住单列的合成', () => {
  const constraints = uniqueConstraintsOf({
    entities: [{ name: 'Shift', primaryField: 'shiftCode', fields: [field('shiftCode'), field('staff'), field('date')] }],
    policies: [{
      kind: 'rule',
      definition: { type: 'validation', entity: 'Shift', effect: { unique: ['staff', 'date'] } },
    }],
  });
  assert.equal(constraints.length, 2);
  assert.deepEqual(constraints[0].fields, ['staff', 'date']);
  assert.deepEqual(constraints[1].fields, ['shiftCode']);
});

// 判据有两份实现:运行时的 `record-invariants.ts`(执行)和生成器的
// `compile-database-provider.mjs`(让生成出来的测试也断言它)。`.mjs` 没法 import `.ts`,所以
// 只能各写一份 —— 那就必须有一条把它们放在同一张表上逐条比,否则两边迟早各说各话:一边拒、
// 一边不测,或者反过来,而两种漂移从外面看都像「唯一性好着呢」。
test('运行时和生成器的判据逐条一致', async () => {
  const { ownIdentifierField } = await import('../packages/shared/scripts/compile-database-provider.mjs');
  const cases = [
    ['FreightBooking', 'bookingNo'], ['DiningTable', 'tableNo'], ['Order', 'tableNo'],
    ['Invoice', 'poNumber'], ['Order', 'promoCode'], ['RestaurantStore', 'code'],
    ['Receipt', 'number'], ['Receipt', 'no'], ['Product', 'barcode'], ['Product', 'productBarcode'],
    ['Product', 'serialNo'], ['Employee', '工号'], ['Member', '卡号'], ['Store', '编号'],
    ['Reservation', 'guestName'], ['Reservation', 'title'], ['Order', 'orderNumber'],
    ['Ticket', 'sku'], ['Ticket', 'serial'], ['CAPATask', 'taskNo'], ['Order', 'trackingNo'],
    ['X', ''], ['Order', 'total'], ['Order', 'notes'],
  ];
  for (const [entity, name] of cases) {
    const mine = isOwnIdentifierField(entity, field(name));
    const theirs = ownIdentifierField(entity, { name, sourceType: 'text' });
    assert.equal(theirs, mine, `${entity}.${name} 两边不一致:运行时 ${mine}、生成器 ${theirs}`);
  }
  // 关系列在两份实现里都要被排掉,而它们看的键不完全一样(生成器还看 `type`)。
  for (const relation of [{ sourceType: 'relation' }, { relation: { entity: 'Store' } }]) {
    assert.equal(isOwnIdentifierField('Order', { name: 'storeCode', ...relation }), false);
    assert.equal(ownIdentifierField('Order', { name: 'storeCode', ...relation }), false);
  }
  assert.equal(ownIdentifierField('Order', { name: 'storeCode', type: 'relation' }), false);
});
