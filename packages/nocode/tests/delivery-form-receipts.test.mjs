// 交付形态那一族：给证据，不是给豁免。反验就是「量出来不成立时一条都不写」。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bankableDeliveryFormProbes, deliveryFormClaim, deliveryFormProbePlan, runDeliveryFormProbes,
} from '../scripts/lib/receipt-prober.mjs';
import { statesNoRequirement } from '../scripts/lib/semantic-proof.mjs';

test('认得出三种主张，认不出的不探', () => {
  assert.equal(deliveryFormClaim('交付形态为响应式 Web 应用'), 'responsive');
  assert.equal(deliveryFormClaim('移动优先的简单布局'), 'responsive');
  assert.equal(deliveryFormClaim('所有页面文本默认为阿拉伯语，阿拉伯语界面使用 RTL 布局'), 'language');
  assert.equal(deliveryFormClaim('使用 shadcn/ui 的 Card 组件'), 'components');
  assert.equal(deliveryFormClaim('管理员可以创建、编辑和删除事件类型'), null);
});

const ledger = { requirements: [
  { id: 'r1', state: 'needs-ai', contractKeys: [], text: '交付形态为响应式 Web 应用' },
  { id: 'r2', state: 'needs-ai', contractKeys: [], text: '在平板宽度及以下，表格可水平滚动，响应式布局' },
  { id: 'r3', state: 'needs-ai', contractKeys: [], text: '使用 shadcn/ui 组件' },
  { id: 'r4', state: 'needs-ai', contractKeys: ['entity:Order'], text: '响应式的订单页' },
  { id: 'r5', state: 'proved', contractKeys: [], text: '响应式 Web 应用' },
] };

test('只挑 needs-ai 且没有契约键的行，一种主张一次', () => {
  const plan = deliveryFormProbePlan(ledger);
  assert.deepEqual(plan.map(row => row.claim).sort(), ['components', 'responsive']);
  assert.deepEqual(plan.find(row => row.claim === 'responsive').requirementIds, ['r1', 'r2']);
});

test('四个视口都不溢出才算响应式', () => {
  const plan = deliveryFormProbePlan(ledger);
  const good = runDeliveryFormProbes(plan, {
    overflowByWidth: { 320: 0, 768: 0, 1440: 0 }, primitives: 17, locale: 'zh-CN',
  });
  assert.deepEqual(bankableDeliveryFormProbes(good).map(row => row.requirementId).sort(),
    ['r1', 'r2', 'r3']);
});

test('反验一：320px 溢出 17px 的产品拿不到响应式的证明', () => {
  const plan = deliveryFormProbePlan(ledger).filter(row => row.claim === 'responsive');
  const rows = runDeliveryFormProbes(plan, { overflowByWidth: { 320: 17, 768: 0, 1440: 0 } });
  assert.deepEqual(rows[0].receipts, []);
  assert.match(rows[0].why, /320px 超出 17px/u);
  assert.deepEqual(bankableDeliveryFormProbes(rows), []);
});

test('反验二：一个原语都没装的产品拿不到组件库的证明', () => {
  const plan = deliveryFormProbePlan(ledger).filter(row => row.claim === 'components');
  assert.deepEqual(bankableDeliveryFormProbes(runDeliveryFormProbes(plan, { primitives: 0 })), []);
});

test('反验三：契约说 ar-SA 而页面 dir=ltr 时不算', () => {
  const plan = [{ claim: 'language', requirementIds: ['x'] }];
  const wrong = runDeliveryFormProbes(plan, { locale: 'ar-SA', language: { lang: 'ar-SA', dir: 'ltr' } });
  assert.deepEqual(wrong[0].receipts, []);
  const right = runDeliveryFormProbes(plan, { locale: 'ar-SA', language: { lang: 'ar-SA', dir: 'rtl' } });
  assert.deepEqual(right[0].receipts, ['projected']);
  const other = runDeliveryFormProbes(plan, { locale: 'ko-KR', language: { lang: 'en-US', dir: 'ltr' } });
  assert.deepEqual(other[0].receipts, [], '页面说的语言和契约声明的不是一种');
});

test('反验四：什么都没量到时一条都不写', () => {
  const plan = deliveryFormProbePlan(ledger).filter(row => row.claim === 'responsive');
  const rows = runDeliveryFormProbes(plan, {});
  assert.deepEqual(rows[0].receipts, []);
  assert.match(rows[0].why, /没有量到任何视口/u);
});

test('「这一维没有要求」是一句陈述，不是一条待证明的需求', () => {
  assert.equal(statesNoRequirement('权限：未明确要求，由 Builder 自主设计'), true);
  assert.equal(statesNoRequirement('用户未明确其他权限或异常规则'), true);
  assert.equal(statesNoRequirement('权限：无特殊权限要求，所有用户功能相同'), true);
  assert.equal(statesNoRequirement('仅管理员可执行结账操作'), false);
  assert.equal(statesNoRequirement('未授权用户不能查看他人记录'), false);
  assert.equal(statesNoRequirement('邮件链接token有效7天，应用/PC登录无限制'), false);
  assert.equal(statesNoRequirement('中部区域：数字输入区（具体输入控件由 Builder 自主设计），以及“+ Incluir”按钮'), false);
});

test('溢出的报告点名是哪条路由撑破的 —— 「响应式」不是只量落地页', () => {
  const plan = [{ claim: 'responsive', requirementIds: ['r'] }];
  const rows = runDeliveryFormProbes(plan, {
    overflowByWidth: { 320: 17, 768: 0, 1440: 0 },
    worstAt: { 320: '/sektorler' },
    measuredPaths: ['/', '/sektorler', '/kaldirilanlar'],
  });
  assert.deepEqual(rows[0].receipts, []);
  assert.match(rows[0].why, /\/sektorler/u, '读的人要知道去哪一页看');
});

test('通过时记下量过哪几条路由，而不是只说「通过」', () => {
  const plan = [{ claim: 'responsive', requirementIds: ['r'] }];
  const rows = runDeliveryFormProbes(plan, {
    overflowByWidth: { 320: 0, 768: 0, 1440: 0 }, measuredPaths: ['/', '/a', '/b'],
  });
  assert.deepEqual(rows[0].observed.paths, ['/', '/a', '/b']);
});
