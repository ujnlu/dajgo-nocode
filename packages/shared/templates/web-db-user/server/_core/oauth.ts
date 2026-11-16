import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import type { Express, Request, Response } from "express";
import * as db from "../db";
import { getSessionCookieOptions } from "./cookies";
import {
  FEISHU_CALLBACK_PATH,
  authorizeUrl,
  exchangeCode,
  feishuConfigured,
  fetchUser,
  signState,
  verifyState,
} from "./feishu";
import { sdk } from "./sdk";

function getQueryParam(req: Request, key: string): string | undefined {
  const value = req.query[key];
  return typeof value === "string" ? value : undefined;
}

export function registerOAuthRoutes(app: Express) {
  app.get("/api/oauth/callback", async (req: Request, res: Response) => {
    const code = getQueryParam(req, "code");
    const state = getQueryParam(req, "state");

    if (!code || !state) {
      res.status(400).json({ error: "code and state are required" });
      return;
    }

    try {
      const tokenResponse = await sdk.exchangeCodeForToken(code, state);
      const userInfo = await sdk.getUserInfo(tokenResponse.accessToken);

      if (!userInfo.openId) {
        res.status(400).json({ error: "openId missing from user info" });
        return;
      }

      await db.upsertUser({
        openId: userInfo.openId,
        name: userInfo.name || null,
        email: userInfo.email ?? null,
        loginMethod: userInfo.loginMethod ?? userInfo.platform ?? null,
        lastSignedIn: new Date(),
      });

      const sessionToken = await sdk.createSessionToken(userInfo.openId, {
        name: userInfo.name || "",
        expiresInMs: ONE_YEAR_MS,
      });

      const cookieOptions = getSessionCookieOptions(req);
      res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });

      res.redirect(302, "/");
    } catch (error) {
      console.error("[OAuth] Callback failed", error);
      res.status(500).json({ error: "OAuth callback failed" });
    }
  });

  registerFeishuRoutes(app);
}

/**
 * 飞书授权登录，与上面那条 Manus 回调并存。
 *
 * 两条链路只在「拿到身份之后」汇合：都是 `db.upsertUser` 建/更新那一行，再
 * `sdk.createSessionToken` 自签一枚会话 JWT 写进同一个 cookie。第 2 步之后的会话本来
 * 就是这个应用自己的，所以 `authenticateRequest`、`actorFor`、权限投影一行都不用改。
 *
 * 没配飞书就一条路由都不注册：一个 302 到 `client_id=` 空串的授权链接，用户看到的是
 * 飞书的报错页，而不是「这个应用没开飞书登录」。
 */
function registerFeishuRoutes(app: Express) {
  if (!feishuConfigured()) {
    console.log("[Feishu] FEISHU_APP_ID/FEISHU_APP_SECRET not set; Feishu sign-in is off");
    return;
  }

  app.get("/api/auth/feishu/login", (req: Request, res: Response) => {
    // origin 由前端明说，后端不猜 —— 前后端可能分开部署，`references/manus-oauth.md`
    // 把这条写成硬规矩。但也不能照单全收：`origin` 决定登录成功后 302 去哪，收下任意
    // 值就是一个开放重定向。这个路由永远是前端同源打开的，所以要求它与 Host 一致。
    const origin = getQueryParam(req, "origin") ?? "";
    const returnPath = getQueryParam(req, "returnTo") ?? "/";
    let host: string;
    try {
      host = new URL(origin).host;
    } catch {
      res.status(400).json({ error: "origin must be an absolute URL" });
      return;
    }
    if (host !== req.headers.host) {
      res.status(400).json({ error: "origin does not match this host" });
      return;
    }
    // 相对路径才是落点。`//evil.com` 这种协议相对形式浏览器当绝对地址走，挡掉。
    const safeReturn = returnPath.startsWith("/") && !returnPath.startsWith("//") ? returnPath : "/";

    const redirectUri = `${origin}${FEISHU_CALLBACK_PATH}`;
    res.redirect(302, authorizeUrl(redirectUri, signState({ origin, returnPath: safeReturn })));
  });

  app.get(FEISHU_CALLBACK_PATH, async (req: Request, res: Response) => {
    // 用户点了拒绝：飞书带 `error=access_denied` 回来，没有 code。这不是故障，
    // 把人送回首页，而不是给一个 400 页面。
    if (getQueryParam(req, "error")) {
      res.redirect(302, "/");
      return;
    }

    const code = getQueryParam(req, "code");
    const state = verifyState(getQueryParam(req, "state"));
    if (!code || !state) {
      // state 验不过 = 伪造、过期（5 分钟，与授权码同寿）、或换过密钥。一律重来。
      res.status(400).json({ error: "invalid code or state" });
      return;
    }

    try {
      // 逐字用授权时那一个 redirect_uri，否则飞书回 20071。
      const accessToken = await exchangeCode(code, `${state.origin}${FEISHU_CALLBACK_PATH}`);
      const user = await fetchUser(accessToken);

      await db.upsertUser({
        openId: user.openId,
        name: user.name || null,
        email: user.email,
        loginMethod: "feishu",
        lastSignedIn: new Date(),
        // role 不送。这一行可能已经被分配过契约角色，而登录不是重新评定角色的时机 ——
        // 送 undefined，适配器就不碰这一列（`ProviderAdapters/local-sqlite/server/db.ts`）。
      });

      const sessionToken = await sdk.createSessionToken(user.openId, {
        // `verifySession` 要求 name 非空 —— 空字符串会让刚签出去的会话在下一个请求
        // 验不过，表现是「登录成功了，然后每个请求都 403」。姓名是免权限字段，正常总是
        // 有值；真没有的时候退到 openId，而不是退到一句写死的中文（那会无视 CONTRACT.locale）。
        name: user.name || user.openId,
        expiresInMs: ONE_YEAR_MS,
        // 会话记得自己是谁签的：`authenticateRequest` 在库里找不到这一行时会去问
        // Manus OAuth 服务器同步，而飞书签的会话在那里必然失败。
        provider: "feishu",
      });

      const cookieOptions = getSessionCookieOptions(req);
      res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });
      res.redirect(302, `${state.origin}${state.returnPath}`);
    } catch (error) {
      console.error("[Feishu] Callback failed", error);
      res.status(500).json({ error: "Feishu callback failed" });
    }
  });
}
