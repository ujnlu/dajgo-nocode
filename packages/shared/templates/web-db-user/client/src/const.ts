export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

// 登录入口。`main.tsx` 和 `useAuth` 只认 `getLoginUrl()` 这一个名字，所以换 IdP 是换
// 这里的一个分支，不是改每一个跳转点。
//
// 哪个 IdP 由构建期的 `VITE_AUTH_PROVIDER` 决定，而不是运行时探测：前端无从知道服务端
// 配了什么，探测就意味着先发一个请求、拿到 401、再问一次「该跳哪」—— 而 401 那一刻
// 页面已经在跳转了。服务端那边 `feishuConfigured()` 是独立的判据，两边都没配上就没有门。
const AUTH_PROVIDER = import.meta.env.VITE_AUTH_PROVIDER || "manus";

// Generate login URL at runtime so redirect URI reflects the current origin.
const getManusLoginUrl = () => {
  const oauthPortalUrl = import.meta.env.VITE_OAUTH_PORTAL_URL;
  const appId = import.meta.env.VITE_APP_ID;
  const redirectUri = `${window.location.origin}/api/oauth/callback`;
  const state = btoa(redirectUri);

  const url = new URL(`${oauthPortalUrl}/app-auth`);
  url.searchParams.set("appId", appId);
  url.searchParams.set("redirectUri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("type", "signIn");

  return url.toString();
};

/**
 * 飞书授权登录的入口 —— 本应用的一个路由，不是飞书的地址。
 *
 * 授权链接由服务端拼：`client_id` 和 `client_secret` 是一对，secret 永远不能进前端包，
 * 而拼错 `redirect_uri` 的代价是飞书回 20071。前端只负责说清自己是谁（origin）和登录完
 * 该回哪（returnTo）—— 后端猜不出前端的域名，见 `references/manus-oauth.md`。
 */
export const getFeishuLoginUrl = (returnPath?: string) => {
  const url = new URL("/api/auth/feishu/login", window.location.origin);
  url.searchParams.set("origin", window.location.origin);
  url.searchParams.set(
    "returnTo",
    returnPath ?? `${window.location.pathname}${window.location.search}`
  );
  return url.toString();
};

export const getLoginUrl = (returnPath?: string) =>
  AUTH_PROVIDER === "feishu" ? getFeishuLoginUrl(returnPath) : getManusLoginUrl();
