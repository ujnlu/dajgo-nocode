// 请求点名了一个支付网关,而契约里它只是一个枚举字符串。
//
// 实测:一份支付产品的 `WalletSource.provider` 是 `stripe|apple_pay|google_pay|paypal|nfc`
// 的枚举列 —— 纯粹是个标签,没有任何一段代码读它,没有凭据存放处,没有回调入口,
// 也没有「缺凭据时降级」的提示。评审记的是「零真实支付网关集成」。
//
// 为什么单独拦支付,而不是拦所有具名第三方:这批语料里 10/20 点名过第三方,但通知类
// (WhatsApp / Telegram / SendGrid / FCM)现有 adapter 已经覆盖 —— `smtp` / `sms` /
// `webhook` / `in_app` / `mock` 加 outbox 与 retry/backoff,用它们表达是**对的**,
// 拦下来会删掉整类正确的产品(`audience-cue-hard-filter`)。支付不同:
//   - 它动的是钱,冒充的代价最大;
//   - 它需要凭据的安全存放与回调验签,这两样今天都没有;
//   - 一个「看起来能付款」的按钮比一个明说「未接入」的按钮更危险。
//
// 这道门同样不实现支付。它要的是:要么声明一个 adapter 与凭据边界,
// 要么把「未接入」写在明面上。
const GATEWAY = /\b(Stripe|Klarna|PayPal|Adyen|Braintree|Square|Checkout\.com|Mollie|Worldpay|支付宝|微信支付|银联)\b/gi;
const GATEWAY_WORD = /(支付网关|收银台|在线支付|信用卡支付|payment\s+gateway|checkout\s+session)/i;

/** 请求点名的支付网关。 */
// 「类似 Linear、Notion、Stripe Dashboard 和 Arc Browser 的高级 SaaS 产品感」—— 这句里的 Stripe
// 是一个设计参照，不是一条收款需求。实测一份家庭开支追踪的请求就因它被拦在 derive，
// 而全文没有一处要收钱。只放过两种形状：网关名紧跟着 Dashboard / UI / 风格 / 式 / 样式 /
// 设计 一类的词（说的是它的界面），或前面 16 字内有 类似 / 像 / 如 / 参照 / 参考 / 风格 /
// like / similar / inspired（说的是「像它那样」）。「用 Stripe 收款」两种都不命中，照旧拦。
const DESIGN_REFERENCE_AFTER = /^\s*(?:Dashboard|UI|App|风格|式|样式|设计|界面|那样|一样)/iu;
const DESIGN_REFERENCE_BEFORE = /(?:类似|像|如同|参照|参考|风格|借鉴|look\s+like|like|similar\s+to|inspired\s+by|in\s+the\s+style\s+of)[^。.;\n]{0,16}$/iu;
export function isDesignReference(text, index, length) {
  const before = text.slice(Math.max(0, index - 40), index);
  const after = text.slice(index + length, index + length + 12);
  return DESIGN_REFERENCE_AFTER.test(after) || DESIGN_REFERENCE_BEFORE.test(before);
}
export function namedGateways(request) {
  const text = String(request || '');
  const named = new Set();
  for (const match of text.matchAll(GATEWAY)) {
    if (isDesignReference(text, match.index ?? 0, match[0].length)) continue;
    named.add(match[0].toLowerCase());
  }
  return { gateways: [...named], mentionsGatewayConcept: GATEWAY_WORD.test(text) };
}

/**
 * 契约有没有为这些网关声明一条集成。`integrations[].kind` 是运行时挑投递器的依据
 * (`kind` 与实际依赖打架过一次:装了 nodemailer 而 `kind` 写成 `webhook`,一封邮件都发不出),
 * 所以这里认的是**声明本身存在**,由既有的声明门去管 `kind` 对不对。
 */
export function declaresPaymentIntegration(payload) {
  const app = payload?.app ?? payload ?? {};
  const integrations = Array.isArray(app.integrations) ? app.integrations : [];
  return integrations.some(integration => {
    // `id` 与 `label` 也算:载荷帮助给 integrations 的形状是 `{ id, kind, label, config }`,
    // 作者照着写 `{ id: "stripe", kind: "webhook", label: "بوابة Stripe" }` 时,`name`/`provider`
    // 两个键根本不存在,这条门就读成「没声明」并 block —— 实测一份 ar-SA 旅行社台,两轮 derive 白跑。
    const blob = `${integration?.kind ?? ''} ${integration?.name ?? ''} ${integration?.provider ?? ''} ${integration?.id ?? ''} ${integration?.label ?? ''}`.toLowerCase();
    return /payment|gateway|stripe|klarna|paypal|adyen|checkout/.test(blob);
  });
}

export const PAYMENT_GATEWAY_CODE = 'NOCODE_PAYMENT_GATEWAY_UNWIRED';
export const PAYMENT_GATEWAY_ESCAPE_FLAG = '--allow-unwired-payment';

export function paymentGatewayFinding(request, payload, { allowUnwiredPayment = false } = {}) {
  const { gateways, mentionsGatewayConcept } = namedGateways(request);
  if (!gateways.length || allowUnwiredPayment) return null;
  if (declaresPaymentIntegration(payload)) return null;
  return {
    severity: 'block',
    code: PAYMENT_GATEWAY_CODE,
    detail: `请求点名了支付网关 ${gateways.join('/')}`
      + `${mentionsGatewayConcept ? '(并明确要求在线支付)' : ''},`
      + '而这份 payload 的 `integrations` 里没有任何一条对应的声明。',
    why: '没有声明的网关在产品里只会是一个枚举字符串:一列写着 `stripe|paypal` 的下拉,'
      + '没有代码读它,没有凭据存放处,没有回调入口,也没有缺凭据时的降级提示。'
      + '一次实测里这被记成「零真实支付网关集成」。一个看起来能付款而实际什么都不做的按钮,'
      + '比一个明说「未接入」的按钮危险得多 —— 它动的是钱。',
    fix: '三条出路:(1) 在 `integrations` 里声明这条支付集成(带 `kind`),凭据走环境变量而不是'
      + '数据列,并提供 mock 模式与缺凭据时的降级提示;(2) 真实联调交给 dajgo-forge;'
      + `(3) 与需求方确认本轮不接支付,用 \`${PAYMENT_GATEWAY_ESCAPE_FLAG}\` 重跑,`
      + '并在交付说明里写明。**不要把凭据做成一个可编辑的数据列** —— 那是把密钥交给'
      + '任何一个能打开那张表的人。也不要留一个不做事的付款按钮充数。',
    namedGateways: gateways,
  };
}
