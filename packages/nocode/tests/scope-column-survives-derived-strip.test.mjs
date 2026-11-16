// 盖完章又被摘掉 —— 种子的租户码从来没到过数据库,八个角色每一页全空。
//
// 实测来源:38 实体的宴秘书酒店台(PRD 与转录逐字节同一份)。链路是闭合的,每一段单独看都对:
//   1. 契约把 `tenant` 声明成 `derived: true`(产品在 create 时自己盖,表单不问它)。
//   2. 8 个角色 119 条读授权条条 `scope: "tenant"` —— PRD 那句「RLS 以 tenantId」编译成的。
//   3. `planFixtures` 的盖章段认出这一点,把 `T-1042`/`T-2075` 写进 32 个实体的 `tenant`,
//      并在 stderr 打印 32 行「stamped the tenant forge left blank on N record(s)」。
//   4. 写盘前的那一遍 `stripSeedDerivedValues` 把**读时计算的列**整片摘掉。`tenant` 正是
//      读时计算的列,而 `keep` 只有主字段和状态列。
// 于是盖上去的那一列在同一个函数里被删干净:计划落盘 433 条记录、0 条带 tenant,
// 库里 433 行 `tenant_id` 全 NULL,`personaTenantPlan` 返回空表,`actor.tenantId` 恒 null,
// 每一条 `scope: "tenant"` 对每一行都是假。
//
// A/B 实测(同一份 PRD、同一次 scaffold,只改这一条保留名单):
//   A 臂:8 个角色 × 38 实体,**有行的实体 0 个**,库里 tenant_id 全 NULL。
//   B 臂:hotel-admin 30/38 有行,其余角色在被授权的实体上 6–12 个有行。
// 静态门全绿、`fixtures --apply` 报 ok、`smoke` 报 ok —— 没有一道门看得见这件事,
// 因为每一道门量的都是「计划里有没有记录」,而记录一直都在。
//
// 第二段在 `scopeDimensionField`:词表是子串匹配,`find` 取声明顺序里第一个命中的。
// 那 8 个仍为 0 行的实体上,「桌台区域名称」「区域」「门店签约人」「菜品区域背景设置」
// 排在 `tenant` 前面,于是盖章盖的是它们 —— 原本有值的盖不上(`tenant` 永远空),
// 原本是空的就把 `T-1042` 印成了「门店签约人」。两处都修后 38/38 有行,业务列零污染。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scopeDimensionField } from '../scripts/row-visibility.mjs';
import { stripSeedDerivedValues } from '../scripts/lib/derived-columns.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

test('读时计算的列被摘掉时,作用域维度列留下来', () => {
  const entries = [{
    entity: 'BanquetOrder',
    identityField: 'title',
    stateField: 'status',
    records: [
      { title: '谢师宴', status: 'draft', tenant: 'T-1042', spent: 120 },
      { title: '婚宴', status: 'signed', tenant: 'T-2075', spent: 240 },
    ],
  }];
  // 契约说这三列都是读时算的 —— `tenant` 在里面,这正是出事的那一份的形状。
  const skipped = new Map([['BanquetOrder', new Set(['tenant', 'spent'])]]);
  const scope = scopeDimensionField([
    { name: 'title', label: '宴会标题', type: 'text' },
    { name: 'tenant', label: '租户', type: 'text', derived: true },
  ]);
  const stripped = stripSeedDerivedValues(entries, skipped,
    entry => [entry.identityField, entry.stateField, scope?.name]);

  assert.deepEqual(stripped, ['BanquetOrder.spent'], '摘掉的只该是 rollup 那一类');
  assert.equal(entries[0].records[0].tenant, 'T-1042', '作用域列被摘掉 = 这一行谁都读不到');
  assert.equal(entries[0].records[1].tenant, 'T-2075');
  assert.ok(!('spent' in entries[0].records[0]), '真正读时计算的列照旧留给运行时');
});

test('两个 stripSeedDerivedValues 调用点都把作用域维度列写进 keep', async () => {
  // 判据在上一条;这一条量的是接线。`planFixtures`(`--apply`)与审校路径
  // (`--apply --reviewed`)各是一条真实入口,少接一处就少一条路径上的租户码 ——
  // 出事的那次运行两条都走过。函数太大不便直接跑,按源文本钉那两句调用,
  // 与 `authority-callsites` 钉 `repository.update` 同一个理由。
  const source = await readFile(path.join(HERE, '../scripts/fixtures.mjs'), 'utf8');
  // 括号配平地取出每个调用的实参 —— 两个调用点的收尾字符不同(`]))` 与 `]);`),
  // 一条正则钉住其中一种写法,另一种改动就会静默漏检。
  const calls = [];
  for (const marker of ['stripSeedDerivedValues(']) {
    let at = source.indexOf(marker);
    while (at !== -1) {
      const isImport = source.slice(0, at).split('\n').pop().trim().startsWith('//')
        || /\bimport\b[^;]*$/u.test(source.slice(Math.max(0, at - 400), at));
      let depth = 0;
      let end = at + marker.length - 1;
      for (; end < source.length; end += 1) {
        if (source[end] === '(') depth += 1;
        else if (source[end] === ')') { depth -= 1; if (depth === 0) break; }
      }
      if (!isImport) calls.push(source.slice(at, end + 1));
      at = source.indexOf(marker, end + 1);
    }
  }
  assert.equal(calls.length, 2, `期望两个调用点,实际 ${calls.length} 个 —— 新增的那个也要接`);
  for (const call of calls) {
    assert.match(call, /scopeDimensionField\(/u,
      '这个调用点没把作用域维度列写进 keep,它写盘的每一行都不带租户码');
  }
});

test('实体同时声明了作用域列和几个用了同样词的业务列时,取前者', () => {
  // 出事的那 8 个实体的形状:业务列排在 `tenant` 前面,而两者都命中同一份词表。
  const picked = scopeDimensionField([
    { name: 'field2', label: '桌台区域名称', type: 'text' },
    { name: 'field13', label: '门店签约人', type: 'text' },
    { name: 'tenant', label: '租户', type: 'text', derived: true },
  ]);
  assert.equal(picked?.name, 'tenant', '盖章盖到业务列上,租户码会被印成一个签约人的名字');
});

test('没有精确作用域列时,逐字符退回原来的首个命中', () => {
  // `authority-scope-dimension` 钉住的那一份:这一维叫 `branch`,契约里没有任何 `tenant` 列。
  const picked = scopeDimensionField([
    { name: 'code', label: '销售单号', type: 'text' },
    { name: 'branch', label: '所属门店', type: 'text', derived: true },
  ]);
  assert.equal(picked?.name, 'branch');
});
