// 「类似 Linear、Notion、Stripe Dashboard 和 Arc Browser 的高级 SaaS 产品感」里的 Stripe 是设计参照，
// 不是收款需求；实测一份家庭开支追踪的请求因它被 `NOCODE_PAYMENT_GATEWAY_UNWIRED` 拦在 derive。
import assert from 'node:assert/strict';
import test from 'node:test';
import { namedGateways, paymentGatewayFinding } from '../scripts/lib/payment-gateway.mjs';

test('a gateway named as a design reference is not a payment requirement', () => {
  const text = '应用应具有类似 Linear、Notion、Stripe Dashboard 和 Arc Browser 的高级 SaaS 产品感，干净、优雅。';
  assert.deepEqual(namedGateways(text).gateways, []);
  assert.equal(paymentGatewayFinding(text, { app: {} }), null);
  assert.deepEqual(namedGateways('界面风格参考 Stripe 的后台，简洁。').gateways, []);
});

test('a gateway named for taking money is still a payment requirement', () => {
  assert.deepEqual(namedGateways('客户在线通过 Stripe 支付月费后解锁访问。').gateways, ['stripe']);
  assert.deepEqual(namedGateways('支付集成从 PagBank 切换为 PayPal，保持注册→支付→开通流程。').gateways, ['paypal']);
  assert.equal(paymentGatewayFinding('客户在线通过 Stripe 支付月费。', { app: {} })?.code, 'NOCODE_PAYMENT_GATEWAY_UNWIRED');
});
