// 请求逐字写着「报价编号 ETA-YYYYMM-NNNN」，而 `autonumberFormat` 收的是拆开的对象。写成
// 字符串模板会被一路收下：契约里有、typecheck 红（且被归类成「生成器的缺陷，不是这次运行
// 的」）、种子回落成 `QUO-0001`、服务端新建的又是另一套 —— 同一张表里两种单号，三处都不报错。
import test from 'node:test';
import assert from 'node:assert/strict';
import { autonumberFormatShapes } from '../scripts/derive-precheck.mjs';

const payload = format => ({
  entities: [{ name: 'Quote', fields: [
    { name: 'quoteNo', type: 'text', sourceType: 'autonumber', ...(format === undefined ? {} : { autonumberFormat: format }) },
    { name: 'customer', type: 'relation' },
  ] }],
});

test('字符串模板被拒，并点名是哪一个字段', () => {
  const found = autonumberFormatShapes(payload('ETA-{YYYYMM}-{0000}'));
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'error');
  assert.equal(found[0].code, 'NOCODE_AUTONUMBER_FORMAT_NOT_AN_OBJECT');
  assert.match(found[0].problems[0], /Quote\.quoteNo/u);
  // 改法要写出来 —— 模板到键的对应关系，正是作者手上缺的那一步。
  assert.match(found[0].fix, /"prefix": "ETA"/u);
  assert.match(found[0].fix, /"date": "YYYYMM"/u);
});

test('对象形状通过', () => {
  assert.deepEqual(autonumberFormatShapes(payload({ prefix: 'ETA', date: 'YYYYMM', padding: 4, separator: '-' })), []);
});

test('没声明这个键的字段不受影响', () => {
  assert.deepEqual(autonumberFormatShapes(payload(undefined)), []);
});

test('数组也不是对象', () => {
  assert.equal(autonumberFormatShapes(payload(['ETA', 'YYYYMM'])).length, 1);
});

test('app:{} 包一层也读得到', () => {
  assert.equal(autonumberFormatShapes({ app: payload('SZ-{YYYY}-{000}') }).length, 1);
});
