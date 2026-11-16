// 一份文档号是请求逐字写下来的要求（「报价编号 ETA-YYYYMM-NNNN，合同编号 SZ-YYYY-X」），
// 而它此前有两个互不相识的写者：服务端按声明分配 `ETA-202609-0001`，种子按实体名缩写回落
// `QUO-0001`。同一张表里两种单号，静态门全绿。
//
// 根因有两层，缺一层都还是错的：
//   1. `codeIdentity` 从实体名的大写字母造前缀，压根没读过 `autonumberFormat`；
//   2. 就算它读，也读不到 —— `projectContract` 是白名单，`autonumberFormat` 不在名单上，
//      而这个文件读的是投影出来的 `client/src/contract.ts`。
import test from 'node:test';
import assert from 'node:assert/strict';
import { autonumberIdentity, identityFor, withDroppedDeclarations } from '../scripts/fixtures.mjs';

const year = new Date().toISOString().slice(0, 4);
const month = new Date().toISOString().slice(0, 7).replace('-', '');

test('模板的每一部分都出现在种子里', () => {
  assert.equal(autonumberIdentity({ prefix: 'ETA', date: 'YYYYMM', padding: 4, separator: '-' }, 0),
    `ETA-${month}-0001`);
  assert.equal(autonumberIdentity({ prefix: 'SZ', date: 'YYYY', padding: 3, separator: '-' }, 11),
    `SZ-${year}-012`);
  assert.equal(autonumberIdentity({ prefix: 'TS', padding: 5 }, 0), 'TS00001');
});

test('读不懂的格式回落，不抛 —— 一列错编号比一次崩溃好查，而两者都不该发生在这里', () => {
  assert.equal(autonumberIdentity(undefined, 0), null);
  assert.equal(autonumberIdentity('ETA-{YYYYMM}-{0000}', 0), null, '字符串模板会安静地退化成一个光序号');
  assert.equal(autonumberIdentity({ padding: 0 }, 0), null);
  assert.equal(autonumberIdentity({ padding: 13 }, 0), null);
  assert.equal(autonumberIdentity({ date: 'YY' }, 0), null);
});

test('既没有前缀也没有日期段时，跟着服务端给一个光的补零序号', () => {
  // 这一支是同伴那一版带来的：早一版在这种形状上返回 null，于是种子退回 `REC-0003`
  // 而运行时是 `0003` —— 同一列两种格式，只是换了个方向。
  assert.equal(autonumberIdentity({ padding: 4 }, 2), '0003');
});

test('标识列按声明取号，而不是按实体名缩写', () => {
  const field = { name: 'quoteNo', label: 'Teklif No', sourceType: 'autonumber',
    autonumberFormat: { prefix: 'ETA', date: 'YYYYMM', padding: 4, separator: '-' } };
  assert.equal(identityFor('Teklif', 0, false, 'tr', field, 'Quote'), `ETA-${month}-0001`);
});

test('没声明的标识列一如既往', () => {
  const field = { name: 'quoteNo', label: 'Teklif No' };
  assert.equal(identityFor('Teklif', 0, false, 'tr', field, 'Quote'), 'QUO-0001');
});

test('投影扔掉的声明被补回来 —— 否则上面那条在真产品上永远走不到', () => {
  const projected = new Map([['Quote', [{ name: 'quoteNo', sourceType: 'autonumber' }]]]);
  const definition = { app: { entities: [{ name: 'Quote', fields: [
    { name: 'quoteNo', autonumberFormat: { prefix: 'ETA', date: 'YYYYMM', padding: 4, separator: '-' } },
  ] }] } };
  const merged = withDroppedDeclarations(projected, definition);
  assert.deepEqual(merged.get('Quote')[0].autonumberFormat,
    { prefix: 'ETA', date: 'YYYYMM', padding: 4, separator: '-' });
  // 只补这一个键：多补一个就是在这里悄悄引入第二份契约。
  assert.deepEqual(Object.keys(merged.get('Quote')[0]).sort(), ['autonumberFormat', 'name', 'sourceType']);
});

test('定义读不到时原样返回', () => {
  const projected = new Map([['Quote', [{ name: 'quoteNo' }]]]);
  assert.equal(withDroppedDeclarations(projected, null), projected);
});
