// Two fields drawing from one vocabulary pool, run rather than read.
//
// `vocabularyValue(field, index)` takes `index % pattern.values.length`, so the offset that
// separates two fields drawing from one pattern only works if it is counted *within that
// pattern*. It was not: `fixtures.mjs` passed `varianceSlots`'s number, which is a field's
// rank among its own **type family** — unrelated to any pool's size. Two fields whose ranks
// differed by a multiple of the pool length then read the identical value on every record.
//
// Measured on a 44-entity console derived from a real PRD, three pairs, one cause:
//
//   SalesPerformanceView  客户姓名 / 销售姓名        slots 13, 7   diff 6   name pool 6
//   ReservationOrder      客户姓名·性别 / 接待人      slots 23, 11  diff 12  name pool 6
//   Tenant                内容字体颜色 / 类型颜色     slots 6, 34   diff 28  colour pool 4
//
// The fixtures gate reported all three as "one value copied into two fields", correctly,
// and the run was blocked on data rather than on markup. The tell that this is arithmetic
// and not bad luck: every pair's slot difference is an exact multiple of its pool's length.
//
// These assert the arithmetic on the real tables. A pool's contents may be edited; what
// must not come back is two fields on one entity indexing it identically.

import assert from 'node:assert/strict';
import test from 'node:test';
import { valueForField, vocabularySlots, vocabularySpans } from '../scripts/fixtures.mjs';
import { vocabularyPattern, vocabularyValue } from '../scripts/value-vocabulary.mjs';

const field = (name, label, type = 'text') => ({ name, label, type });
const sequence = (candidate, slot, records = 6) => Array.from(
  { length: records },
  (unused, index) => vocabularyValue(candidate, index + slot, 'zh'),
).join('|');

test('a pattern reports the pool it will draw from', () => {
  const names = vocabularyPattern(field('customerName', '客户姓名'), 'zh');
  assert.ok(names, 'a person-name field draws from a pattern');
  // 12，不是 6：人名池与「员工」家族对齐了长度。两处本来一个 6 一个 12，而绝大多数人名列
  // 的标签是「姓名」，于是一张 12 行的员工表里每个名字出现两次——记录轴的取模碰撞，正是这个
  // 文件开头说「不能再回来」的那件事，只是发生在记录轴而不是字段轴上。
  assert.equal(names.size, 12);
  // 接待人 is a different label and the same pool — which is the pair that shipped one
  // name into both columns on all six records, so it has to be numbered against 客户姓名.
  assert.equal(vocabularyPattern(field('receptionist', '接待人'), 'zh').key, names.key);
  // A field matching nothing draws from no pool and is numbered by nobody.
  assert.equal(vocabularyPattern(field('dishCount', '菜品数量', 'number'), 'zh'), undefined);
});

test('the offset is a rank inside the pattern, not inside the type family', () => {
  // The real shape of the SalesPerformanceView failure: two person-name fields with
  // fourteen unrelated text fields between them.
  const fields = [
    field('salesName', '销售姓名'),
    ...Array.from({ length: 14 }, (unused, index) => field(`filler${index}`, `填充${index}`)),
    field('customerName', '客户姓名'),
  ];
  const slots = vocabularySlots(fields, 'zh');
  assert.equal(slots.get('salesName'), 0);
  assert.equal(slots.get('customerName'), 1, 'the second field on this pool is offset by one, not by fourteen');
  assert.notEqual(
    sequence(field('salesName', '销售姓名'), slots.get('salesName')),
    sequence(field('customerName', '客户姓名'), slots.get('customerName')),
  );
});

test('the failure this replaces is reproduced by the offset it replaced', () => {
  // Not a claim about the fix — a check that the old arithmetic really was the cause, so a
  // future edit cannot quietly reintroduce it believing the pairs were coincidence.
  const names = vocabularyPattern(field('customerName', '客户姓名'), 'zh');
  // 偏移量按池长算出来，不写死：这条测试要证明的是「相差一个池长就会撞」，而池长是供给，
  // 会变。写死一对数字的话，池一加长这条测试就不再是在检查它自己声称检查的东西。
  for (const [a, b] of [[7 + names.size, 7], [11 + names.size, 11]]) {
    assert.equal((a - b) % names.size, 0, 'the recorded slots differ by a multiple of the pool length');
    assert.equal(
      sequence(field('customerName', '客户姓名'), a),
      sequence(field('receptionist', '接待人'), b),
      'which is exactly what made the two columns identical on every record',
    );
  }
  const colours = vocabularyPattern(field('field59', '内容字体颜色', 'longText'), 'zh');
  assert.equal(colours.size, 4);
  assert.equal((34 - 6) % colours.size, 0);
});

test('a pool is numbered across types, because the pool does not care about them', () => {
  // 内容字体颜色 is `longText` and 类型颜色 is `text`. `varianceSlots` numbers those in two
  // separate sequences — which is why both could land on the same colour — and this must
  // number them in one.
  const slots = vocabularySlots([
    field('field59', '内容字体颜色', 'longText'),
    field('other', '备注', 'longText'),
    field('field61', '类型颜色', 'text'),
  ], 'zh');
  assert.equal(slots.get('field59'), 0);
  assert.equal(slots.get('field61'), 1);
});

test('a vocabulary value is never the record identity, and never a sibling either', () => {
  // The other way one value reaches two columns, and the one the slot arithmetic above
  // cannot see: the identity does not come from the vocabulary at all. `identityFor` names
  // a 包厢 record 兰亭包厢 and the vocabulary answers a 包厢 *field* from a list that also
  // holds 兰亭包厢, so 小程序预订配置 shipped 包厢选项 = 包厢缩略图 = 兰亭包厢 on 2 of its
  // 12 records — and since `fixture-quality`'s pairing check became a `verify` failure, that
  // blocked the whole run on the 59-module hotel PRD.
  const family = [
    field('field3', '包厢选项'),
    field('field5', '包厢缩略图'),
    field('field7', '包厢提示语'),
  ];
  const slots = vocabularySlots(family, 'zh');
  const spans = vocabularySpans(family, 'zh');
  assert.equal(spans.get('field5'), 3, 'three fields stand on this one pool');
  const valueAt = (candidate, index) => valueForField(
    { ...candidate, vocabularySlot: slots.get(candidate.name), vocabularySpan: spans.get(candidate.name) },
    index, true, new Map(), identityOf(index), 0,
  );
  // The identities this entity's records are actually given, in order.
  const pool = vocabularyPattern(field('x', '包厢选项'), 'zh');
  function identityOf(index) {
    return vocabularyValue(field('x', '包厢选项'), index, 'zh');
  }
  for (let index = 0; index < pool.size * 2; index += 1) {
    assert.notEqual(valueAt(family[1], index), identityOf(index), 'the value repeats the record identity');
    // Stepping off the identity by one lands on the next sibling's value, which is the same
    // defect with different columns — the first cut of this fix moved 包厢缩略图 onto
    // 包厢提示语 and the same gate failed on that pair instead.
    assert.notEqual(valueAt(family[1], index), valueAt(family[2], index), 'two fields on one pool read alike');
  }
});

test('more fields than the pool holds repeats, and says nothing false about it', () => {
  // Seven person-name fields over a pool of six: the seventh must repeat the first. That is
  // supply, not arithmetic — the same fact `dealPhotoStarts` states for a single-photo pool
  // — and the honest behaviour is to repeat rather than to invent a name.
  const names = vocabularyPattern(field('a', '姓名'), 'zh');
  const fields = Array.from({ length: names.size + 1 }, (unused, index) => field(`n${index}`, `联系人${index}姓名`));
  const slots = vocabularySlots(fields, 'zh');
  assert.equal(slots.get(`n${names.size}`), names.size);
  assert.equal(
    sequence(fields[0], slots.get('n0')),
    sequence(fields[names.size], slots.get(`n${names.size}`)),
  );
  // And every pair below the ceiling is still distinct.
  for (let index = 1; index < names.size; index += 1) {
    assert.notEqual(sequence(fields[0], 0), sequence(fields[index], slots.get(`n${index}`)));
  }
});

// 编码列不能跨行重复。
//
// 实测来源：一个 HR 产品播了 10 个部门，`部门编码` 从 6 个固定值取模发放 —— 行政部 和
// 采购部 都是 `GBJD-021`，财务部 和 运营部 都是 `XLRP-118`，后面还有两对。没有任何检查
// 抓得到：fixtures 门的同值检查是**一行之内两列**相同，而这是**一列跨多行**重复。它还是
// 那条 `repeats one record` 拒绝的来源之一 —— 当编码是标识之外唯一会变的东西时，第 7 行
// 和第 1 行就成了同一条记录。
test('编码类的池跨圈递增而不是回头，其它池照旧循环', async () => {
  const { vocabularyValue } = await import('../scripts/value-vocabulary.mjs');
  const code = { label: '部门编码', name: 'code', type: 'text' };

  const first = [...Array(6)].map((_, index) => vocabularyValue(code, index, 'zh'));
  // 第一圈逐字节不变：这是把池加宽，不是换一个池。
  assert.deepEqual(first, ['GBJD-021', 'XLRP-118', 'QZYP-347', 'MSTC-506', 'HXSC-274', 'LSGT-693']);

  const fourteen = [...Array(14)].map((_, index) => vocabularyValue(code, index, 'zh'));
  assert.equal(new Set(fourteen).size, 14, '十四行要十四个不同的编码');
  // 形状还是编码的形状，位宽也保持住 —— `021` 进位成 `022`，不是 `22`。
  assert.equal(fourteen[6], 'GBJD-022');
  assert.equal(fourteen[7], 'XLRP-119');
  for (const value of fourteen) assert.match(value, /^[A-Z]{4}-\d{3}$/u);

  // 别的池没有这个保证,也不该有：两个人可以同岗位。
  const job = { label: '岗位', name: 'jobTitle', type: 'text' };
  const titles = [...Array(8)].map((_, index) => vocabularyValue(job, index, 'zh'));
  assert.equal(titles[6], titles[0], '非唯一池照旧回头');
});

// `vocabularyPattern` 必须答得出 `vocabularyValue` 走过的**每一条**路。
//
// 实测来源：一次 PRD 全流程跑，`租户与门店` 的 `支付方式名称` 和 `订金类型名称` 在 7 条记录里
// 4 条同值(`SK-20260827-024`),`fixtures` 门判「一个值抄进两列」而挡住 --apply。
//
// 两列的值都来自 `<头词>名称` 那条委派 —— 支付方式 和 订金类型 落在同一个身份族上 —— 而
// `vocabularyPattern` 只报告 `patternFor` 那一条路,对这条委派返回 undefined。于是
// `vocabularySlots` 认为这两列不共享池、不需要偏移,`valueForField` 退回按类型族排的名次
// (7 和 8),而两个头词各自的种子恰好差 11(池长 12),一加一减正好抵消。
//
// 钉的是机制:同族要报得出同一个键,并且报出来之后两列在同一行上不能再相等。
test('同一族的两个 `<头词>名称` 必须被编号,而不是各自带种子', async () => {
  const { vocabularyPattern, vocabularyValue } = await import('../scripts/value-vocabulary.mjs');
  const { vocabularySlots } = await import('../scripts/fixtures.mjs');
  const fields = [
    { name: 'field32', label: '支付方式名称', type: 'text' },
    { name: 'field33', label: '订金类型名称', type: 'text' },
  ];
  const keys = fields.map(field => vocabularyPattern(field, 'zh')?.key);
  assert.ok(keys[0], '`<头词>名称` 的委派也要报得出自己的池');
  assert.equal(keys[0], keys[1], '两列落在同一族,就要报同一个键');

  const slots = vocabularySlots(fields, 'zh');
  assert.notEqual(slots.get('field32'), slots.get('field33'), '同池的两列要拿到不同的偏移');
  for (let index = 0; index < 12; index += 1) {
    const left = vocabularyValue(fields[0], index + slots.get('field32'), 'zh');
    const right = vocabularyValue(fields[1], index + slots.get('field33'), 'zh');
    assert.notEqual(left, right, `第 ${index} 行两列仍然同值:${left}`);
  }
});
