// 省市联动在契约里就断了 —— 判据的边界，以及那条排除项为什么不是修饰。
//
// 缺陷形状：声明为「省市联动」的一对输入，交付出来是两个互不相干的文本框。这一条判的不是
// 渲染器缺一个级联控件，而是**契约本身已经说不出那个依赖了** —— `fields[]` 上没有任何键能
// 表达「B 的取值集合由 A 决定」，所以粗的一级写成闭集、细的一级写成开放文本之后，两级之间
// 就只剩「同一张表上相邻」这一个巧合。
//
// 语料标定（72 份 derive 载荷 605 个实体 + 417 个出厂 pack 1470 个实体 = 2075 个实体）：
// 同表同时有粗细两级的实体 1 个，命中 1 个（complex-saas-23-auroque 的 `Produtor`：
// `state`「UF」是 MS/MT/GO 等六选一的 `status`，`city`「Município」是空 `text`）；
// 出厂 pack 命中 0 个。
//
// 下面把量出来的每一种「不该响」都钉住，其中最要紧的是 `transitions` 那一条：这个语料里
// `Estado` / `status` 绝大多数是**生命周期**而不是联邦州。不排它的话同一批语料上是 3 个命中
// 2 个误报（j30-inspecao 的 `Feature.status` 与 `Chave.status`，取值 NA / NF / Desconhecido），
// 误报率 67% —— 这道门就不能要。所以那是判据的一部分，不是一个修饰。

import test from 'node:test';
import assert from 'node:assert/strict';
import { administrativeCascadeLost } from '../scripts/derive-precheck.mjs';

const app = entities => ({ name: 'T', entities });
const codes = payload => administrativeCascadeLost(payload).map(f => f.code);
const problems = payload => administrativeCascadeLost(payload).flatMap(f => f.problems ?? []);

/** 命中的那一份的逐字形状。 */
const produtor = () => app([{
  name: 'Produtor',
  fields: [
    { name: 'name', label: 'Fazenda / produtor', type: 'text', required: true },
    { name: 'city', label: 'Município', type: 'text', required: true },
    {
      name: 'state',
      label: 'UF',
      type: 'status',
      required: true,
      options: [
        { value: 'MS', category: 'info' }, { value: 'MT', category: 'info' },
        { value: 'GO', category: 'info' }, { value: 'SP', category: 'info' },
        { value: 'PR', category: 'info' }, { value: 'BA', category: 'info' },
      ],
    },
  ],
}]);

test('粗一级是闭集、细一级是自由文本:响', () => {
  assert.deepEqual(codes(produtor()), ['NOCODE_ADMINISTRATIVE_CASCADE_LOST']);
  const [finding] = administrativeCascadeLost(produtor());
  assert.equal(finding.severity, 'warn');
  // 报文要把两边的形状都点出来，否则读者不知道该动哪一格。
  assert.match(finding.problems[0], /Produtor\.state（UF，status，6 个取值）/u);
  assert.match(finding.problems[0], /Produtor\.city（Município，text，无取值）/u);
  // 报文要写清「去哪答这道题」。
  assert.match(finding.fix, /options/u);
  assert.match(finding.fix, /relation/u);
});

test('带 transitions 的那一列是生命周期,不是行政区划 —— 不排它误报率 67%', () => {
  // 判据的粗一级词表里 `州` 在、`Estado` 不在（下一条用例说明为什么），所以这一条要用一个
  // **词表真的认**的标签来钉排除项，否则它是被词表放过的、而不是被 `transitions` 排掉的。
  // 一份把生命周期那一列叫「州」的载荷（`州` = 审理状态）：带状态机，所以不是行政区划。
  assert.deepEqual(codes(app([{
    name: 'Case',
    fields: [
      { name: 'city', label: '城市', type: 'text' },
      {
        name: 'state',
        label: '州',
        type: 'status',
        options: [{ value: '受理中' }, { value: '已结案' }],
        transitions: [{ from: '受理中', to: '已结案', label: '结案' }],
      },
    ],
  }])), []);
  // 同一张表，把 `transitions` 去掉就是一对真的行政区划 —— 排除项确实是它在起作用。
  assert.deepEqual(codes(app([{
    name: 'Case',
    fields: [
      { name: 'city', label: '城市', type: 'text' },
      { name: 'state', label: '州', type: 'status', options: [{ value: 'SP' }, { value: 'RJ' }] },
    ],
  }])), ['NOCODE_ADMINISTRATIVE_CASCADE_LOST']);
  // 空数组也算声明了状态机 —— 判据看的是这个键在不在。
  assert.deepEqual(codes(app([{
    name: 'F',
    fields: [
      { name: 'city', label: '城市', type: 'text' },
      { name: 'state', label: '州', type: 'status', options: ['MS'], transitions: [] },
    ],
  }])), []);
});

test('两级都是闭集不响 —— 每一格都拦得住非法值,欠的是渲染器不是契约', () => {
  assert.deepEqual(codes(app([{
    name: 'P',
    fields: [
      { name: 'province', label: '省份', type: 'select', options: ['广东省', '江苏省'] },
      { name: 'city', label: '城市', type: 'select', options: ['广东省 / 深圳市', '江苏省 / 南京市'] },
    ],
  }])), []);
  // 细的一级提成实体、relation 指过去，也是闭的。
  assert.deepEqual(codes(app([{
    name: 'P',
    fields: [
      { name: 'province', label: '省份', type: 'select', options: ['广东省'] },
      { name: 'city', label: '城市', type: 'relation', relationEntity: 'City' },
    ],
  }])), []);
});

test('两级都是自由文本不响 —— 缺的是闭集本身,别处在问', () => {
  assert.deepEqual(codes(app([{
    name: 'P',
    fields: [
      { name: 'province', label: '省份', type: 'text' },
      { name: 'city', label: '城市', type: 'text' },
    ],
  }])), []);
});

test('反过来（细的闭、粗的松）不响 —— 这道门只判「看起来联动」那一种形状', () => {
  assert.deepEqual(codes(app([{
    name: 'P',
    fields: [
      { name: 'province', label: '省份', type: 'text' },
      { name: 'city', label: '城市', type: 'select', options: ['深圳市', '南京市'] },
    ],
  }])), []);
});

test('中英葡三种写法的粗细两级都认', () => {
  for (const [coarse, fine] of [
    ['省', '市'], ['省份', '城市'], ['所在省', '所在市'],
    ['UF', 'Município'], ['Province', 'City'], ['州', '地市'],
  ]) {
    assert.deepEqual(
      codes(app([{
        name: 'P',
        fields: [
          { name: 'a', label: coarse, type: 'select', options: ['x', 'y'] },
          { name: 'b', label: fine, type: 'text' },
        ],
      }])),
      ['NOCODE_ADMINISTRATIVE_CASCADE_LOST'],
      `${coarse} → ${fine} 该被认成一对`,
    );
  }
});

test('`Estado` / `State` 不进粗一级词表 —— 语料里 29 个,一个行政区划都没有', () => {
  // 逐个数过：这两个词在 72 份载荷 + 417 个 pack 里出现 29 次，全部是**生命周期**
  // （State: New/In review/Quoted、Estado: online/offline/em manutenção、NA/NF/Desconhecido…）。
  // 真的是联邦州的那三列，作者写的标签是 `UF` / `州（UF）` / `州`，一个都没写 Estado。
  // 所以把这个词收进词表只会引入误报而换不来任何命中 —— 判据认的是 UF 与 州，不是 Estado。
  assert.deepEqual(codes(app([{
    name: 'P',
    fields: [
      { name: 'state', label: 'Estado', type: 'select', options: ['MS', 'MT'] },
      { name: 'city', label: 'Cidade', type: 'text' },
    ],
  }])), []);
  // 而作者写 UF 的那一份照旧响 —— 同一份产品里两种标签都有，判据分得开。
  assert.deepEqual(codes(app([{
    name: 'P',
    fields: [
      { name: 'state', label: 'UF', type: 'select', options: ['MS', 'MT'] },
      { name: 'city', label: 'Cidade', type: 'text' },
    ],
  }])), ['NOCODE_ADMINISTRATIVE_CASCADE_LOST']);
});

test('只有一级的表不响', () => {
  for (const label of ['省份', '城市', 'UF', 'Município']) {
    assert.deepEqual(codes(app([{
      name: 'P',
      fields: [{ name: 'a', label, type: 'select', options: ['x'] }],
    }])), [], `只有 ${label} 一级不该响`);
  }
});

test('同一格不与自己配对', () => {
  // 「区域」这类词过去会被松规则同时判成粗和细，于是一列自己跟自己成一对。
  assert.deepEqual(codes(app([{
    name: 'Store',
    fields: [{ name: 'region', label: '区域', type: 'select', options: ['华南', '华东'] }],
  }])), []);
});

test('区域 / 片区 不是行政区划的两级 —— 松规则会把它们当成一对', () => {
  for (const label of ['区域', '片区', '覆盖区域', '库区名称']) {
    assert.deepEqual(codes(app([{
      name: 'P',
      fields: [
        { name: 'a', label, type: 'select', options: ['x', 'y'] },
        { name: 'b', label: '备注', type: 'text' },
      ],
    }])), [], `${label} 不该被当成粗一级`);
  }
});

test('多对时逐对点名,超过八对只报前八加计数', () => {
  const entities = Array.from({ length: 11 }, (_, i) => ({
    name: `P${i}`,
    fields: [
      { name: 'province', label: '省份', type: 'select', options: ['x', 'y'] },
      { name: 'city', label: '城市', type: 'text' },
    ],
  }));
  const [finding] = administrativeCascadeLost(app(entities));
  assert.equal(finding.problems.length, 8);
  assert.equal(finding.andMore, 3);
  assert.match(finding.detail, /11 对/u);
});

test('空载荷与畸形载荷不炸', () => {
  for (const payload of [{}, { entities: [] }, { entities: [{}] }, { entities: [{ fields: null }] },
    { app: { entities: [{ name: 'P', fields: [{}] }] } }, null, undefined]) {
    assert.deepEqual(codes(payload), []);
  }
  assert.deepEqual(problems({ entities: [{ name: 'P', fields: [{ label: '省份' }, { label: '城市' }] }] }), []);
});
