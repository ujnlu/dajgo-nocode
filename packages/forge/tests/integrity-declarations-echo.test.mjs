// 两个「不写就不生效」的键，写了之后回执一次 —— 连同它有没有真的落地。
//
// `requiresChildren`（一张单不带条目不许往前走）和 rollup 的 `where`（取消掉的行不进合计）
// 各自对应一条被判下来的缺陷，而两者都是声明式的：推不出来。语料标定过 —— 按「父有金额+
// 生命周期、子指回父且也带金额」去猜，命中 22/417，而命中的是 `Policy ← Claim`、
// `Campaign ← Outreach`，照它提示等于告诉作者「每份保单都必须先有理赔」。所以不猜。
//
// **这个文件守的是第二半：写了却没落地的那些。** 两个读取器都按「读得懂就带上，读不懂当作
// 没写」处理，于是一个拼错的 `via`、一个不存在于子实体上的 `where.field`，今天是静默丢弃：
// 作者写了，编译器扔了，没有任何一句话说过。一条声明了却从不生效的规则，比没有更坏。
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { deriveDomain } from '../scripts/derive-domain.mjs';

const root = () => mkdtemp(path.join(tmpdir(), 'forge-integrity-'));
async function withBrief(appRoot) {
  await mkdir(path.join(appRoot, 'forge'), { recursive: true });
  await writeFile(path.join(appRoot, 'forge/brief.json'),
    JSON.stringify({ domain: { generationLocale: { locale: 'zh-CN', languageSource: 'named' } } }));
}

const sale = extra => ({
  name: '经销商销售',
  locale: 'zh-CN',
  entities: [
    {
      name: 'Sale', label: '销售单',
      ...(extra.requiresChildren ? { requiresChildren: extra.requiresChildren } : {}),
      fields: [
        { name: 'code', label: '单号', type: 'text' },
        { name: 'state', label: '状态', type: 'status', options: [{ value: '待处理' }, { value: '已提交' }] },
        ...(extra.rollupWhere === undefined ? [] : [{
          name: 'total', label: '总额', type: 'currency', derived: true,
          rollup: { entity: 'SaleItem', via: 'sale', aggregate: 'sum', field: 'amount', ...(extra.rollupWhere ? { where: extra.rollupWhere } : {}) },
        }]),
      ],
    },
    {
      name: 'SaleItem', label: '销售条目',
      fields: [
        { name: 'label', label: '条目', type: 'text' },
        { name: 'sale', label: '销售单', type: 'relation', relationEntity: 'Sale' },
        { name: 'amount', label: '金额', type: 'currency' },
        { name: 'itemState', label: '条目状态', type: 'status', options: [{ value: '有效' }, { value: '已取消' }] },
      ],
    },
  ],
});

const echoOf = async extra => {
  const appRoot = await root();
  await withBrief(appRoot);
  const result = await deriveDomain(appRoot, sale(extra), { prompt: '经销商销售单与销售条目管理' });
  return JSON.stringify(result).includes('integrityByDeclaration')
    ? JSON.parse(JSON.stringify(result)) : result;
};
const pick = result => {
  const found = JSON.stringify(result).match(/"integrityByDeclaration":(\{.*?"decide":"[^"]*"\})/su);
  return found ? JSON.parse(found[1]) : null;
};

test('写对了的声明被回执出来', async () => {
  const echo = pick(await echoOf({
    requiresChildren: [{ entity: 'SaleItem', via: 'sale' }],
    rollupWhere: { field: 'itemState', notIn: ['已取消'] },
  }));
  assert.ok(echo, '两条都写对了，回执必须在 —— 看不到自己写的那一条就是它没进来');
  assert.equal(echo.dropped, undefined, '写对了不该有丢弃项');
  assert.ok(echo.landed.some(line => line.includes('Sale 需要 SaleItem(经 sale)')));
  assert.ok(echo.landed.some(line => line.includes('不在 [已取消]')));
});

test('via 拼错时说出来，而不是静默丢弃', async () => {
  const echo = pick(await echoOf({ requiresChildren: [{ entity: 'SaleItem', via: 'saleId' }] }));
  assert.ok(echo?.dropped?.some(line => line.includes('没有字段') && line.includes('saleId')),
    '一个拼错的 via 今天是静默丢弃：作者写了，编译器扔了，没人说过');
});

test('子实体不存在时说出来', async () => {
  const echo = pick(await echoOf({ requiresChildren: [{ entity: 'Payment', via: 'sale' }] }));
  assert.ok(echo?.dropped?.some(line => line.includes('Payment')));
});

test('where.field 不在子实体上时说出来', async () => {
  const echo = pick(await echoOf({ rollupWhere: { field: 'status', notIn: ['已取消'] } }));
  assert.ok(echo?.dropped?.some(line => line.includes('rollup.where') && line.includes('status')));
});

test('where 既没有 notIn 也没有 equals 时说出来', async () => {
  // 读出来是「不过滤」—— 一条写了等于没写的声明，正是这个回执要抓的东西。
  const echo = pick(await echoOf({ rollupWhere: { field: 'itemState' } }));
  assert.ok(echo?.dropped?.some(line => line.includes('不过滤')));
});

test('两个键都没写时，不多出一段', async () => {
  // 这是绝大多数 payload 的样子。回执只在写了的时候出现，否则它就是噪音。
  assert.equal(pick(await echoOf({})), null);
});
