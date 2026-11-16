// 支付网关的声明按 payload 帮助的形状（id/kind/label）也算数，不只认 name/provider。
import assert from 'node:assert/strict';
import test from 'node:test';
import { declaresPaymentIntegration } from '../scripts/lib/payment-gateway.mjs';

test('an integration whose id or label names the gateway counts as declared', () => {
  assert.equal(declaresPaymentIntegration({ integrations: [{ id: 'stripe', kind: 'webhook', label: 'بوابة Stripe للدفع', config: { urlEnv: 'STRIPE_WEBHOOK_URL' } }] }), true);
  assert.equal(declaresPaymentIntegration({ integrations: [{ id: 'ops', kind: 'webhook', label: 'Payment gateway (Bankak)' }] }), true);
  assert.equal(declaresPaymentIntegration({ integrations: [{ id: 'inapp', type: 'in_app', label: 'إشعارات' }] }), false);
});
