// 种子的单号要和服务端生成的是同一个形状 —— 否则同一列并排两种格式，而且序列会从 1 重来。
import test from 'node:test';
import assert from 'node:assert/strict';
import { autonumberIdentity, identityFor } from '../scripts/fixtures.mjs';

const NOW = new Date('2026-09-05T12:00:00Z');

test('逐字照 autonumber-format.ts 的拼法', () => {
  assert.equal(autonumberIdentity({ prefix: 'V', date: 'YYYYMM', padding: 4, separator: '-' }, 0, NOW),
    'V-202609-0001');
  assert.equal(autonumberIdentity({ prefix: 'INC', padding: 3 }, 6, NOW), 'INC007');
  assert.equal(autonumberIdentity({ prefix: 'MARJE', padding: 2, separator: '-' }, 0, NOW), 'MARJE-01');
  assert.equal(autonumberIdentity({ date: 'YYYY', padding: 4, separator: '/' }, 0, NOW), '2026/0001');
});

test('形状不合法或什么都没声明时不猜', () => {
  assert.equal(autonumberIdentity({ prefix: 'X', padding: 99 }, 0, NOW), null);
  assert.equal(autonumberIdentity({ prefix: 'X', date: 'DDMMYY' }, 0, NOW), null);
  // 既没有前缀也没有日期段是**合法**的：服务端给一个光的补零序号，这里跟着它。
  assert.equal(autonumberIdentity({}, 0, NOW), '0001');
  assert.equal(autonumberIdentity({ padding: 2 }, 0, NOW), '01');
});

test('没有声明格式的编号列，退回原来的实体首字母写法', () => {
  const field = { name: 'reference', label: '参考编号', type: 'text' };
  assert.equal(identityFor('销售', 0, true, 'zh', field, 'SalesOrder'), 'SO-0001');
});

test('声明了格式的编号列，种子走声明', () => {
  const field = { name: 'folioVenta', label: 'Folio de venta', type: 'autonumber',
    autonumberFormat: { prefix: 'V', date: 'YYYYMM', padding: 4, separator: '-' } };
  const seeded = identityFor('Ventas', 0, false, 'en', field, 'Venta');
  assert.match(seeded, /^V-\d{6}-0001$/u, `种子应当照声明生成，实际是 ${seeded}`);
});

test('前缀自带分隔符时，种子也不叠第二个（与服务端同形）', () => {
  assert.equal(autonumberIdentity({ prefix: 'REQ-', date: 'YYYYMM', padding: 4, separator: '-' }, 0, NOW), 'REQ-202609-0001');
  assert.equal(autonumberIdentity({ prefix: 'BX-', padding: 3, separator: '-' }, 4, NOW), 'BX-005');
});
