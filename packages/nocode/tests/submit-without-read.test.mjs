// 可提交、不可读 —— 公开面最常见的形状，而这条路以前走不通。
//
// 一个陌生人应当能交一份预约、一张报名表、一条工单，而**不应当**读到别人的姓名和电话。
// 按 `visitor: {Appointment: {create: true}}`（不给 read）声明之后，服务端行为完全正确
// （匿名读 Service/Barber 通、读 Appointment 403、建预约成功），而页面是空的。
//
// 两处都要修，少任何一处这个形状仍然不可用：
//
//   1. **渲染器**：`CreateFormView` 从 `readableEntityFields` 取字段，读被拒 → 零字段 → 空表单。
//   2. **判据**：`runRefusalFlow` 只认「画了记录」或「画了拒绝」两种收场，一张正常的创建
//      表单两样都没有，于是被报成 `denied-renders-empty`——它自己的结果里就带着
//      `component: 'Form'`，只是没有用。
//
// 行级范围答不了这道题：匿名没有身份，`read: 'own'` 解析出来是空集，仍然是空页。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFile(path.join(root, file), 'utf8');

test('创建表单在读被拒时用声明字段，而不是可读字段', async () => {
  const source = await read('template-fragment/structures/entity-view-adapters.tsx');
  const body = source.slice(source.indexOf('function CreateFormView'));
  // 两种写法都认：046b6f0a 的窄回落（一个可读字段都没有时才用声明字段），和 justice-r15 合并后的
  // 宽回落（能建就按声明字段画 —— 一张创建表单写的是字段，不是读的字段）。钉的是：不能建的角色
  // 仍然只拿到可读字段，`readFields` 的收窄在那一侧照旧生效。
  assert.match(body.slice(0, 2600),
    /const fields = (?:readable\.length === 0 && )?permissions\.canCreate\s*\n?\s*\? entityFields\(entity\)\s*\n?\s*: readable;/u,
    '创建表单没有在读被拒时回落到声明字段');
  // `entityFields` 必须真的导入，否则这条分支编译不过。
  assert.match(source, /^\s*entityFields,$/mu, 'entityFields 没有被导入');
});

test('判据认得 Form 面：一张能提交的表单不是空页', async () => {
  const source = await read('scripts/smoke.mjs');
  assert.match(source, /submittableFields: document\.querySelectorAll\('form \[data-qa-field\]'\)\.length/u,
    'snapshot 没有采集「这页有没有能填的表单字段」');
  assert.match(source, /if \(flow\.component === 'Form' && state\.submittableFields > 0\)/u,
    '拒绝判据没有为 Form 面开分支');
});

test('零字段的 Form 仍然算空页 —— 渲染器修好之前正是那个样子', async () => {
  // 这一条钉的是判据没有被放宽成「凡是 Form 就放行」。若放宽，渲染器回归时这道门会沉默。
  const source = await read('scripts/smoke.mjs');
  const branch = source.slice(source.indexOf("flow.component === 'Form'"));
  assert.match(branch.slice(0, 400), /state\.submittableFields > 0/u,
    '必须要求真的画出了可填字段，而不是只看这一面是不是 Form');
  // 读泄露那条分支要排在前面：一个既画了记录又画了表单的页面是泄露，不是通过。
  const leakAt = source.indexOf("finding: 'read-leak'");
  const formAt = source.indexOf("flow.component === 'Form'");
  assert.ok(leakAt > 0 && leakAt < formAt, '读泄露必须排在 Form 放行之前');
});
