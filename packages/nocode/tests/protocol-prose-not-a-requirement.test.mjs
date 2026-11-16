// 评测交付协议自己的话不是需求;「响应式」里的「应」不是「应当」;「包含：」是清单标签。
import test from 'node:test';
import assert from 'node:assert/strict';
import { statesNoRequirement } from '../scripts/lib/semantic-proof.mjs';

test('协议自述与 Builder 自主设计的清单行判为「没有提要求」', () => {
  for (const text of [
    '评测转译：上述交付形态为 Web 互动地图，将原始需求（可能基于 WordPress 插件）转换为独立的响应式网页应用，仅用于评测交付，不属于用户新增业务诉求',
    '验收场景与评测入口 验收场景： 评测入口：基于 EVAL-WEB-001 响应式网页提供评测入口',
    '包含： 具体布局、交互细节由 Builder 自主设计',
    '权限：未明确要求，由 Builder 自主设计',
    '权限：未明确指定，由 Builder 自主设计',
    '异常：未明确约束，由 Builder 自主设计',
    '**技术架构**：建议技术栈：Java 17+ Spring Boot、PostgreSQL、React+TypeScript前后端分离、JWT认证、S3兼容存储、邮件通知和WhatsApp集成（可调整）',
    '为便于评测，将原始需求Web化，提供响应式Web界面，不改变业务语义。',
    'demo_data: 仅包含用于验收的 mock 行政数据：月度费用与在职人数、员工资产与库存、部门预算、合同审批与版本记录；不含真实员工或合同数据',
    '预置仅用于验收的 报价员/销售员工 mock 数据，覆盖本题核心流程；不含真实个人或生产数据',
  ]) assert.equal(statesNoRequirement(text), true, text);
});

test('真要求照旧:「应」作「应当」、「包含 N 个部分」、带指定的免责句都不是「没有要求」', () => {
  for (const text of [
    '提交失败时应显示错误信息',
    '具体布局未指定，包含 4 个部分',
    '页面布局未由用户约束，但用户指定应用颜色为黑色和橙色',
    '包含：货币、家庭名称、主题、语言、通知偏好、AI偏好。',
    '响应式网页必须在 390px 视口可用',
    '技术栈必须使用 PostgreSQL，后端必须验证 CNPJ',
    '演示数据必须覆盖三种订单状态',
    '系统需要导出验收报告，含 mock 环境与生产环境两份',
  ]) assert.equal(statesNoRequirement(text), false, text);
});
