// 飞书（Lark）授权登录。
//
// 三个端点，逐一对着开放平台文档：
//   授权  GET  https://accounts.feishu.cn/open-apis/authen/v1/authorize
//   换票  POST https://open.feishu.cn/open-apis/authen/v2/oauth/token
//   取人  GET  https://open.feishu.cn/open-apis/authen/v1/user_info
//
// 这里只走到「拿到 open_id 和姓名」为止。之后的一切 —— 建/更新 users 那一行、自签会话
// JWT、写 cookie —— 与 Manus OAuth 回调走同一段代码（`oauth.ts`），因为第 2 步之后的
// 会话本来就是这个应用自己的，与哪个 IdP 签发无关。
//
// 不要 scope：免权限就能拿到 open_id / name / avatar / tenant_key，够登录用了。
// email 要 `contact:user.email:readonly`、手机号要 `contact:user.phone:readonly`，
// 都得先在开发者后台申请，申请不到就是 20027；而且文档明说这两个字段是管理员导入的、
// 未经用户本人校验，不宜直接当登录凭证。参考实现（verdent）同样一个 scope 都没带。
import { AXIOS_TIMEOUT_MS } from "@shared/const";
import axios from "axios";
import { createHmac, timingSafeEqual } from "node:crypto";
import { ENV, sessionSigningSecret } from "./env";

const AUTHORIZE_URL = "https://accounts.feishu.cn/open-apis/authen/v1/authorize";
// v2。文档把它标为历史版本、指向 v3，但 v3 的字段级规格没有可核的公开文档，而 v2 的
// 请求/响应字段是逐条核过的。迁移时只需要改这一个常量和 `TokenResponse` 的读法。
const TOKEN_URL = "https://open.feishu.cn/open-apis/authen/v2/oauth/token";
const USER_INFO_URL = "https://open.feishu.cn/open-apis/authen/v1/user_info";

/** 回调路径。前端拼 `redirect_uri` 和后端换票时读的是同一个常量 —— 两处只要差一个字符，飞书回 20071。 */
export const FEISHU_CALLBACK_PATH = "/api/auth/feishu/callback";

/** `open_id` 在 `users.openId` 里的前缀。同一张表要装下多个 IdP 的身份，就不能让它们共用命名空间。 */
export const FEISHU_OPEN_ID_PREFIX = "feishu:";

/** 授权码 5 分钟有效，state 没有理由活得更久。 */
const STATE_TTL_MS = 5 * 60 * 1000;

export function feishuConfigured(): boolean {
  return Boolean(ENV.feishuAppId && ENV.feishuAppSecret);
}

export type FeishuState = {
  /** 前端自己报的 origin。`redirect_uri` 和登录成功后的落点都从它算，见 `references/manus-oauth.md`。 */
  origin: string;
  returnPath: string;
  iat: number;
};

const base64url = (input: Buffer | string) =>
  Buffer.from(input).toString("base64url");

function stateSignature(body: string): string {
  // 会话 JWT 用的同一把密钥。多签一个用途前缀，免得两种载荷在同一把密钥下可以互换。
  return createHmac("sha256", sessionSigningSecret()).update(`feishu-state.${body}`).digest("base64url");
}

/**
 * 自签的 state，而不是参考实现那样的「服务端随机票据 + 存储后比对」。
 *
 * 两个理由：生成的应用没有共享存储，多实例部署下一张存在某个进程内存里的票据在回调
 * 落到另一个实例时就是伪造；而回调必须知道真实 origin —— 每个生成的应用一个域名，
 * 后端猜不出前端在哪（`references/manus-oauth.md` 把这条写成硬规矩）。签名同时办到
 * 防 CSRF 与带回 origin，且不需要任何存储。
 */
export function signState(state: Omit<FeishuState, "iat">): string {
  const body = base64url(JSON.stringify({ ...state, iat: Date.now() }));
  return `${body}.${stateSignature(body)}`;
}

export function verifyState(raw: string | undefined): FeishuState | null {
  if (!raw) return null;
  const [body, signature] = raw.split(".");
  if (!body || !signature) return null;

  const expected = Buffer.from(stateSignature(body));
  const actual = Buffer.from(signature);
  // 先比长度：`timingSafeEqual` 长度不等会抛，而不是返回 false。
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as FeishuState;
    if (typeof parsed.iat !== "number" || Date.now() - parsed.iat > STATE_TTL_MS) return null;
    if (typeof parsed.origin !== "string" || !parsed.origin) return null;
    return { origin: parsed.origin, returnPath: parsed.returnPath || "/", iat: parsed.iat };
  } catch {
    return null;
  }
}

export function authorizeUrl(redirectUri: string, state: string): string {
  const url = new URL(AUTHORIZE_URL);
  // 文档要求的是 `client_id` + `response_type=code`。参考实现传的是旧参数名 `app_id`
  // 且不带 `response_type` —— 端点确实兼容，但这里按文档写，兼容形态没有理由被复制。
  url.searchParams.set("client_id", ENV.feishuAppId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  return url.toString();
}

type TokenResponse = {
  code?: number;
  access_token?: string;
  error?: string;
  error_description?: string;
};

type UserInfoResponse = {
  code?: number;
  msg?: string;
  data?: {
    open_id?: string;
    union_id?: string;
    name?: string;
    en_name?: string;
    email?: string;
    tenant_key?: string;
  };
};

export type FeishuUser = {
  openId: string;
  name: string;
  email: string | null;
  tenantKey: string | null;
};

/**
 * 飞书两个接口都是 HTTP 200 里带业务 `code` —— 失败不会体现为 HTTP 状态码。只看
 * `res.status` 的写法会把 20003（授权码不存在）、20065（已被用过）、20071（redirect_uri
 * 与授权时不一致）全部读成成功，然后在下一步拿着 undefined 的 token 去取用户信息。
 */
function assertOk(code: number | undefined, detail: string, where: string): void {
  if (code === 0 || code === undefined) return;
  throw new Error(`[Feishu] ${where} failed: code=${code} ${detail}`);
}

export async function exchangeCode(code: string, redirectUri: string): Promise<string> {
  const { data } = await axios.post<TokenResponse>(
    TOKEN_URL,
    {
      grant_type: "authorization_code",
      client_id: ENV.feishuAppId,
      client_secret: ENV.feishuAppSecret,
      code,
      // 必须与授权时逐字一致，否则 20071。
      redirect_uri: redirectUri,
    },
    { timeout: AXIOS_TIMEOUT_MS, headers: { "Content-Type": "application/json; charset=utf-8" } }
  );
  assertOk(data.code, `${data.error ?? ""} ${data.error_description ?? ""}`.trim(), "token exchange");
  if (!data.access_token) throw new Error("[Feishu] token exchange returned no access_token");
  return data.access_token;
}

export async function fetchUser(accessToken: string): Promise<FeishuUser> {
  const { data } = await axios.get<UserInfoResponse>(USER_INFO_URL, {
    timeout: AXIOS_TIMEOUT_MS,
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  assertOk(data.code, data.msg ?? "", "user_info");

  const openId = data.data?.open_id;
  if (!openId) throw new Error("[Feishu] user_info returned no open_id");

  return {
    openId: `${FEISHU_OPEN_ID_PREFIX}${openId}`,
    name: data.data?.name || data.data?.en_name || "",
    // 没申请 `contact:user.email:readonly` 就不会有这个字段，那是正常的，不是失败。
    email: data.data?.email || null,
    tenantKey: data.data?.tenant_key || null,
  };
}
