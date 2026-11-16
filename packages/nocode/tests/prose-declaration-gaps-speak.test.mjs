// 声明端的两处沉默：请求点名了一个开关控件、点名了一个 transport，而契约里各自一个都没有。
//
// 两处都是**逐层量出来的**，而且逐层的结论正好相反于「渲染器不够聪明」那个常见误判：
// 消费端全都就绪，断口在声明端。
//
// ## 复选框（R16 D1.3 / D1.4 / D4.1，各 0.0）
//
// frappe-light-c-only-02 的 §5 写着「账单勾选：在账单页面每个账单名称前方添加复选框，
// 勾选后在该账单下方以亮绿色显示时间戳」，而 §3 那一句
// 「计划账单（名称、类别、预期金额、到期日或重复到期日、频率、提醒天数、关联账户/负债）」
// 里没有这一列。逐层实测：
//
//   ② `prd-payload --draft` 字段类型直方图 `{text:14,currency:1,date:3,select:1,number:1,
//      relation:6,status:1}` —— **boolean 0 个**
//   ③④ 于是 plan 与 `contract.ts` 上也是 0
//   ⑤ 渲染器**有**这个分支：`entity-form.tsx` 的 `type === 'boolean' ? <Checkbox …>`
//
// 把同一件事补进 §3（「…、是否已支付」）再量一次：直方图多出 `boolean:1`、
// `Entity1.field9:boolean`。也就是说这条路一直通着，只是没人在 §3 说过那句话。
//
// ## integrations（R16 D6.2，0.3；`integrations: []` + outbox 0 行）
//
// 这一处 PRD **说清楚了**，而且说了三遍：§5「设置页面：包含SMTP配置（主机、端口、邮箱、
// 应用密码、测试按钮）」、§5「到期提醒：…生成包含账单名称和到期日的邮件」、
// §8「外部依赖：SMTP服务器（默认smtp.gmail.com）」。逐层实测：
//
//   ① 声明了
//   ② payload 里 `integrations` 键**根本不存在**（不是空数组，是没有这个键）
//   ③④ `plan.ts` 是 `"integrations": []`，`manus_outbox` 0 行
//   ⑤ 消费端全在：`compileIntegrations` 的 `INTEGRATION_CONFIG_KEYS` 一个键都没漏、
//      `integrations.ts` 有完整 smtp 适配器、`nodemailer` 真的被装上了
//
// 断口在②：`prd-draft.mjs` / `prd-payload.mjs` 里 `integrations` 出现 **0 次**，从来没有
// producer。这**不是** R16 抓到的 `lookupField` 那个形状 —— 那是白名单逐键抄漏了一个键，
// 而这里是整个键从来没被人写出来过。
//
// 而同一个诉求已经让 `capabilityPlan` 从散文里读出 `integration.smtp` 并把 `nodemailer`
// 装进产物了。于是同一个语义有两个各自作答的权威，两边都不喊 —— 这个仓库已经翻过四次的
// 那个形状。所以判据复用 `requestedCapabilities` 那张唯一的表，不新增第二份词表。
import assert from 'node:assert/strict';
import test from 'node:test';
import { prdDraft } from '../scripts/prd-draft.mjs';
import { undeclaredIntegrations } from '../scripts/lib/capability-plan.mjs';
import { unstatedBooleanControls } from '../scripts/lib/prose-domain.mjs';

// 题面原文里那三句话，逐字。改动它们等于换了被测对象。
const CHECKBOX_LINE = '- 账单勾选：在账单页面每个账单名称前方添加复选框，勾选后在该账单下方以亮绿色显示时间戳，所有复选框和时间戳在每月第一天自动重置。';
const SMTP_LINES = [
  '- 设置页面：包含SMTP配置（主机、端口、邮箱、应用密码、测试按钮）、警报配置（接收邮箱、默认提醒天数、超支阈值模式和值）、应用设置（时区），并提供保存按钮。',
  '- 到期提醒：检查设置窗口内到期的计划账单，生成包含账单名称和到期日的邮件，记录到警报表（状态为已发送/失败），并防止同一账单/日期组合重复发送。',
];

const request = (objectLine, extra = []) => [
  '# 预算应用产品需求文档',
  '',
  '## 3. 核心对象与关系',
  objectLine,
  '',
  '## 5. 功能模块',
  CHECKBOX_LINE,
  ...extra,
  '',
].join('\n');

// 题面 §3 那一句，逐字：没有任何一列是布尔。
const WITHOUT_BOOLEAN = '核心对象包括：计划账单（名称、类别、预期金额、到期日或重复到期日、频率、提醒天数、关联账户/负债）。';
// 同一句话加上作者本该写的那一列。
const WITH_BOOLEAN = '核心对象包括：计划账单（名称、类别、预期金额、到期日或重复到期日、频率、提醒天数、关联账户/负债、是否已支付）。';

const draftOf = text => prdDraft(text);

test('请求点名了复选框而没有任何 boolean 字段时，草案必须点名到那句话', () => {
  const report = draftOf(request(WITHOUT_BOOLEAN)).report;
  const said = report.toAuthor.booleanControlsUnstated;
  assert.ok(Array.isArray(said), '`booleanControlsUnstated` 必须在 toAuthor 里');
  assert.ok(said.length > 0, [
    '请求写着「添加复选框」，而这份域里 boolean 0 个 —— 草案必须出声。',
    '沉默的后果 R16 量过：payload boolean 0、契约 boolean 0、DOM 里 checkbox/switch/aria-checked 各 0，',
    '三条 criterion（D1.3 / D1.4 / D4.1）一起钉在 0.0。',
  ].join('\n'));
  // 点名到**位置**，不是一句「有个复选框没接上」。作者要能从这句话找到 §3 该改哪一行。
  assert.ok(
    said.some(line => line.includes('账单勾选')),
    `报出来的位置里必须能读到请求自己的那个 token，实际是：${JSON.stringify(said)}`,
  );
});

test('作者把那一列补进 §3 之后，这条报告必须闭嘴 —— 一道拒绝不了的门比没有门更糟', () => {
  const report = draftOf(request(WITH_BOOLEAN)).report;
  assert.deepEqual(
    report.toAuthor.booleanControlsUnstated, [],
    '§3 已经声明了 `是否已支付`，声明既然在了，这条判据就无话可说',
  );
});

test('补上声明之后 boolean 必须真的一路走到 payload —— 否则报告点名的是一个假出路', () => {
  const before = draftOf(request(WITHOUT_BOOLEAN)).payload;
  const after = draftOf(request(WITH_BOOLEAN)).payload;
  const booleans = payload => (payload.entities ?? [])
    .flatMap(entity => (entity.fields ?? []).filter(field => field.type === 'boolean'));
  assert.equal(booleans(before).length, 0, '修前：请求里那句「复选框」在 payload 上一个 boolean 都换不到');
  assert.equal(
    booleans(after).length, 1,
    '修后：§3 声明的那一列必须编成 `boolean`，否则这条报告指的那条 fix 是执行不了的',
  );
});

test('请求点名了 SMTP 而 integrations 是空的时候，草案必须报出那个 kind 与可执行的 fix', () => {
  const report = draftOf(request(WITHOUT_BOOLEAN, SMTP_LINES)).report;
  const said = report.toAuthor.integrationsUndeclared;
  assert.ok(Array.isArray(said), '`integrationsUndeclared` 必须在 toAuthor 里');
  assert.ok(said.some(line => line.startsWith('smtp')), [
    '请求三处写着 SMTP，而 payload 里 `integrations` 键根本不存在 —— 草案必须出声。',
    `实际是：${JSON.stringify(said)}`,
  ].join('\n'));
  // 点名到字段之外还要给可执行的 fix：R17-PLAN 第 5 条。
  assert.ok(
    said.some(line => line.includes('kind') && line.includes('config')),
    `报告必须告诉作者写什么，而不只是说少了什么：${JSON.stringify(said)}`,
  );
});

test('已经声明了那条 transport 的契约上，这条判据必须沉默', () => {
  const text = request(WITHOUT_BOOLEAN, SMTP_LINES);
  assert.deepEqual(
    undeclaredIntegrations(text, [{ id: 'email', kind: 'smtp' }]), [],
    '声明在了就无话可说 —— 否则这道门永远拒绝，谁都放行不了',
  );
  // 声明了另一条不等于声明了这一条。
  assert.deepEqual(undeclaredIntegrations(text, [{ id: 'x', kind: 'sms' }]), ['smtp']);
});

test('判据不新增第二份词表：一段没提 transport 的请求上两条报告都必须沉默', () => {
  const quiet = request('核心对象包括：任务（标题、负责人）。').replace(CHECKBOX_LINE, '- 任务管理：新建、编辑、删除任务。');
  assert.deepEqual(undeclaredIntegrations(quiet, []), [], '没提 SMTP 就不该报 transport');
  assert.deepEqual(unstatedBooleanControls(quiet, [{ fields: [{ type: 'text' }] }]), [], '没提开关就不该报开关');
});
