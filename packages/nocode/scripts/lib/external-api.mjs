// 请求要一个别人能调的 HTTP 接口,而这个产品只有一个 tRPC 入口。
//
// 实测:一份点名要 `/api/inspirations`、`/api/b2c/destinations` 的旅游平台,交付出去后
// 请求这些路径返回的是 Vite SPA 的 HTML 外壳 —— HTTP 200,`content-type: text/html`,
// 没有任何一层报错。评审按「无法达成」计分,而这一项的上限是 15 分里的 2 分。
//
// 这不是漏了几个路由,是**这个渲染器只有 tRPC 一个入口**:客户端与服务端共用一份
// 类型化调用,没有为第三方准备的 REST 表面,也没有地方声明它。和漏斗那道门同理,
// 这道门不实现 REST,它只是不再让「200 + HTML」冒充「接口已就绪」。
//
// 标定(20 份 PRD 盲测段):命中 2/20 —— `09`(.NET REST API 与 Swagger 文档)、
// `19`(`POST /api/users`)。
//
// 词边界是这条判据的全部难度:初版写 `/REST/i`,命中 4/20,多出来的两条是
// `WeeklyCa[reSt]ep` 和 `Fi[rest]ore` —— 子串跨了词边界。这与语料里
// 「Excel 被 `price` 里的 `ce` 判成已覆盖」是同一个坑,所以每一个拉丁词都带 `\b`。
const EXTERNAL_API = /(\bREST(ful)?\b|\/api\/|\bOpenAPI\b|\bSwagger\b|\b(GET|POST|PUT|DELETE) \/|对外(接口|API)|开放(接口|API)|接口文档|\bendpoints?\b)/i;

/** 请求里那些点名要对外 HTTP 接口的句子。 */
export function externalApiSentences(request) {
  return String(request || '')
    .split(/[\n。；;]/)
    .map(sentence => sentence.trim())
    .filter(sentence => EXTERNAL_API.test(sentence));
}

/**
 * 契约有没有声明一个 REST 表面。今天没有任何一处可以声明它,所以这个函数恒为 false;
 * 它写在这里是为了在 REST 生成器被建出来的那天自动让路 —— 与 `funnel-journey.mjs`
 * 的 `flat` 判断同一个理由。
 */
export function declaresRestSurface(payload) {
  const app = payload?.app ?? payload ?? {};
  const routes = app.restRoutes ?? app.api ?? app.endpoints;
  return Array.isArray(routes) ? routes.length > 0 : routes != null && typeof routes === 'object';
}

export const EXTERNAL_API_CODE = 'NOCODE_EXTERNAL_API_UNSUPPORTED';
export const EXTERNAL_API_ESCAPE_FLAG = '--allow-trpc-only-api';

export function externalApiFinding(request, payload, { allowTrpcOnlyApi = false } = {}) {
  const sentences = externalApiSentences(request);
  if (!sentences.length || allowTrpcOnlyApi) return null;
  if (declaresRestSurface(payload)) return null;
  return {
    severity: 'block',
    code: EXTERNAL_API_CODE,
    detail: `请求有 ${sentences.length} 句点名要对外 HTTP 接口,而这个产品只有一个 tRPC 入口,`
      + '契约里也没有声明 REST 路由的位置。',
    why: '未声明的路径不会 404 —— 它落到 SPA 的 catch-all 上,返回 200 和一份 HTML 外壳。'
      + '一个调用方拿到的是「请求成功」加一段网页,而不是 JSON。一份点名要 '
      + '`/api/inspirations`、`/api/b2c/destinations` 的产品就是这样交付的,评审按'
      + '「无法达成」计分。没有任何一道现有的门会看这件事:tRPC 那一侧全绿。',
    fix: '两条出路:(1) 这个产品的对外接口交给 dajgo-forge 做,nocode 只保留后台管理面与'
      + '后端 contract;(2) 与需求方确认「只有 tRPC、没有对外 REST」可接受,'
      + `用 \`${EXTERNAL_API_ESCAPE_FLAG}\` 重跑,并在交付说明里写明这一条未实现。`
      + '不要用一个返回 HTML 的路径充数 —— 那比缺席更糟,它让调用方以为接通了。',
    requestedEndpoints: sentences.slice(0, 4).map(sentence => sentence.slice(0, 80)),
  };
}
