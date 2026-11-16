// 声明了 `primaryField`，播种器却不用它 —— 这件事也要在 derive 这一轮说出来。
//
// 隔壁 `derive-identity-inferred` 管的是「没声明」。这一条管的是「声明了却被否决」：
// 字段带 `options` 时，`fixtureIdentityField` 拒绝它并另选一列，而 `inferredIdentityField`
// 照单全收 —— 于是合同说这条记录叫「菜品名称」，fixture 计划说它叫「定价」。
// 实测那次 30 分钟的餐饮运行：九个实体全都声明了 `primaryField`，所以「没声明」那道门
// 全程沉默，计划回来时键在 `price`、`capacity`、`seatTotal` 上，一张菜单的行标题是 `1200`。
// 只有 `--review` 打印 `identityField` 时才看得见，那已经是两轮 `redomain` 之后。
import assert from 'node:assert/strict';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import { derivePrecheck } from '../scripts/derive-precheck.mjs';
import { pathToFileURL } from 'node:url';
import { scratchDir, sharedFile } from './paths.mjs';
const { fixtureIdentityField } = await import(
  pathToFileURL(await sharedFile('scripts/generation-governance.mjs')).href);

// 那次运行里的真实形状：primaryField 指着一个带 options 的文本列。
const MENU_ITEM = {
  name: 'MenuItem',
  label: '菜品',
  primaryField: 'name',
  fields: [
    { name: 'name', label: '菜品名称', type: 'text', required: true, options: [{ value: '清炖蟹粉狮子头' }] },
    { name: 'price', label: '定价', type: 'currency', required: true },
    { name: 'supplyStatus', label: '供应状态', type: 'status', options: [{ value: '在售' }] },
  ],
};

async function rootWith(prompt = '顾客可以浏览菜单并提交订座。') {
  const root = await scratchDir('derive-identity-overridden-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), prompt);
  return root;
}

const findingsFor = (root, payload) => derivePrecheck(root, JSON.stringify(payload));

test('声明的 primaryField 会被播种器否决时被点名，连同它真正会用的那一列', async () => {
  const root = await rootWith();
  const findings = await findingsFor(root, { name: '蕉庭', entities: [MENU_ITEM] });
  const finding = findings.find(item => item.code === 'NOCODE_IDENTITY_FIELD_OVERRIDDEN');
  assert.ok(finding, `没有这条发现：${findings.map(item => item.code).join(', ')}`);
  assert.equal(finding.severity, 'warn');
  assert.deepEqual(finding.entities, [{
    entity: 'MenuItem',
    label: '菜品',
    declared: 'name',
    declaredLabel: '菜品名称',
    seededBy: 'price',
    seededByLabel: '定价',
  }]);
  await rm(root, { recursive: true, force: true });
});

// 变异检验：同一份 payload，只把 identity 那列的 `options` 去掉，这条发现必须消失。
test('去掉 identity 那一列的 options 之后不再报', async () => {
  const root = await rootWith();
  const fields = MENU_ITEM.fields.map(
    field => (field.name === MENU_ITEM.primaryField ? { ...field, options: undefined } : field));
  const findings = await findingsFor(root, {
    name: '蕉庭',
    entities: [{ ...MENU_ITEM, fields: fields.map(({ options, ...rest }) => (options ? { ...rest, options } : rest)) }],
  });
  assert.equal(findings.find(item => item.code === 'NOCODE_IDENTITY_FIELD_OVERRIDDEN'), undefined);
  await rm(root, { recursive: true, force: true });
});

test('报出来的那一列，就是播种器真的会用的那一列', async () => {
  // 断言的是 `fixtureIdentityField` —— 播种那条规则，不是合同那条。
  // 两份抄本只在这一个 case 上分歧，用宽松的那条永远查不出严格那条的否决。
  const root = await rootWith();
  const findings = await findingsFor(root, { name: '蕉庭', entities: [MENU_ITEM] });
  const finding = findings.find(item => item.code === 'NOCODE_IDENTITY_FIELD_OVERRIDDEN');
  assert.equal(finding.entities[0].seededBy, fixtureIdentityField(MENU_ITEM));
  assert.notEqual(fixtureIdentityField(MENU_ITEM), MENU_ITEM.primaryField);
  await rm(root, { recursive: true, force: true });
});

// 这一轮只读 payload，跟请求文本无关。它本来在「读不到 forge/user-prompt.md 就整体返回」
// 的早退之后，于是一份没有 brief 的 payload 会静默少掉它 —— 隔壁那道门当时也一样。
test('没有 brief 的根也照报', async () => {
  const root = await scratchDir('derive-identity-overridden-nobrief-');
  const findings = await findingsFor(root, { name: '蕉庭', entities: [MENU_ITEM] });
  assert.ok(findings.some(item => item.code === 'NOCODE_IDENTITY_FIELD_OVERRIDDEN'));
  assert.ok(findings.some(item => item.code === 'NOCODE_IDENTITY_FIELD_INFERRED') === false);
  await rm(root, { recursive: true, force: true });
});
