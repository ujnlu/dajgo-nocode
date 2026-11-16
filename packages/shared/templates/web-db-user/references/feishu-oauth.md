# 飞书授权登录

读这篇的时机：产品要求用飞书账号登录，或者交付环境不是 Manus 平台、但仍然需要真实身份。

## 它接在哪里

登录链路有两段。第一段是「谁在敲门」，由某个 IdP 回答；第二段是「这个应用自己的会话」，
从 `sdk.createSessionToken` 自签一枚 HS256 JWT、写进 `app_session_id` cookie 开始。
**飞书只替换第一段。** `authenticateRequest`、`actorFor`、权限投影、行可见性全部不变，
因为它们从来只读第二段。

    /api/auth/feishu/login  ->  accounts.feishu.cn 授权页  ->  /api/auth/feishu/callback
                                                                      |
                                          db.upsertUser + createSessionToken + cookie
                                                                      |
                                                          302 回 state 里带来的 origin

Manus OAuth 那条 `/api/oauth/callback` 原样保留，两条并存。前端跳哪一个由构建期的
`VITE_AUTH_PROVIDER` 决定（`client/src/const.ts`）。

## 配置

| 变量 | 从哪来 |
| --- | --- |
| `FEISHU_APP_ID` | 开发者后台「凭证与基础信息」，形如 `cli_a82735bdaa35901c` |
| `FEISHU_APP_SECRET` | 同上。**只在服务端读**，永远不要进前端包 |
| `VITE_AUTH_PROVIDER` | 设为 `feishu`，未登录时的跳转就走飞书；不设就还是 Manus |

**两个都没配的话一条路由都不注册。** 一个 `client_id=` 空串的 302 会把用户送到飞书的
报错页，看起来像飞书坏了，而事实是这个应用没开这个入口。

## 必须在开发者后台做的一件事

「安全设置 → 重定向 URL」里要**逐条登记**每一个会用到的回调地址：

    https://<你的域名>/api/auth/feishu/callback

不支持通配符。这对每个应用一个域名的生成方式是硬约束：**部署几个域名，就登记几条。**
换域名而忘了登记，症状是授权页直接报错，不会走到回调。

## 几个会咬人的地方

- **`redirect_uri` 必须逐字一致。** 授权时和换 token 时是两次独立传参，差一个斜杠飞书回
  `20071`。代码里两处都从 `FEISHU_CALLBACK_PATH` 和 state 里的 origin 拼，不要各写各的。
- **失败不体现在 HTTP 状态码上。** 两个接口都是 200 里带业务 `code`，只看 `res.status`
  会把「授权码已被使用」（20065）读成成功，然后拿着 undefined 的 token 往下走。
- **授权码 5 分钟、一次性。** state 的签名也按同样的 5 分钟过期。
- **不申请 scope。** 免权限就有 `open_id`/`name`/`avatar`/`tenant_key`。`email` 要
  `contact:user.email:readonly`、手机号要 `contact:user.phone:readonly`，而文档明说这两个
  是管理员导入、未经用户校验的联系方式，不宜直接当登录凭证。要 `refresh_token` 才需要
  `offline_access` —— 这里不需要，会话是应用自签的，与飞书的 token 生命周期无关。
- **`openId` 带 `feishu:` 前缀存。** 同一张 `users` 表要装下多个 IdP 的身份，不能共用命名空间。

## 角色

回调**不写 `role`**。这一行可能已经被分配过契约角色，而登录不是重新评定角色的时机 ——
送 `undefined`，适配器就不碰这一列。

`users.role` 可以直接存契约里声明的角色 id：`resolveActorRole` 命中声明表就原样直通，
于是「谁是店长」这件事可以由登录承载。但**目前没有任何代码路径去写这个值** —— 写入者
要么是一个管理界面，要么是一条从飞书部门/用户组映射过来的规则，两者都还没有。在它出现
之前，飞书登录进来的人是 `defaultRole`。

## 端点版本

换 token 用的是 v2（`open.feishu.cn/open-apis/authen/v2/oauth/token`）。文档把它标为历史
版本并指向 v3，但 v3 的字段级规格没有可核的公开文档，而 v2 的请求/响应字段是逐条核过的。
迁移时改 `feishu.ts` 顶部那一个常量和 `TokenResponse` 的读法即可。
