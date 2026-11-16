# Crockpay 支付与债务催收平台 — 交付说明

> 付款请求、智能钱包按优先级自动支付、收据与通知、账户关闭

## 打开它

本次运行的地址：http://127.0.0.1:4343（`nocode preview <root>` 起的开发服务器；端口不是常量，服务端在第一行输出里announce它实际占到的那个）

```bash
corepack enable                  # 每台机器一次
pnpm install --frozen-lockfile   # 或：npm ci（两份锁文件装出同样的直接依赖）
pnpm dev                         # 或：npm run dev
```

数据库迁移在启动时自动执行，演示数据由 `nocode fixtures <root> --apply` 写入，`preview` 起服务时会再核对一遍。

## 运行环境与依赖

- Node >=22.13
- 包管理器 pnpm@10.4.1（`corepack enable` 之后就是它）
- 直接依赖 69 个，开发依赖 23 个；两份锁文件都在仓库里，装出同一套直接依赖
- 主要构成：react@^19.2.1、vite@^7.1.7、express@^4.21.2、@trpc/server@^11.6.0、drizzle-orm@^0.44.5、typescript@5.9.3
- 数据库是随 app 落地的本地 SQLite 文件，不需要外部数据库服务

## 配置

一个都不填也能起（本地开发全部有默认值）。要部署到别处时，这些是要填的：

```bash
APP_DATA_DIR=                      # 数据目录（SQLite 文件与上传件落在这里）
APP_PUBLIC_URL=https://your-host.example # 对外地址；二维码与分享链接按它拼，前后端分部署时两端填同一个
DATABASE_URL=                      # 留空即用随 app 的本地 SQLite
FEISHU_APP_ID=<飞书开放平台的应用 ID>       # 飞书登录；不用飞书就整段不填
FEISHU_APP_SECRET=<飞书开放平台签发的应用密钥>  # 由飞书签发，不是自己编的
JWT_SECRET=<自己生成一串随机值>             # 会话签名密钥 —— 自己生成，不要用任何文档里的值
MANUS_INITIAL_DATA=1               # 置 1 时启动自动写入演示数据
MANUS_OUTBOX_SWEEP=                # 外发消息重试扫描开关
MANUS_SCHEDULED_JOBS=              # 定时任务开关；不开则调度类能力不运行
MANUS_SESSION_SECRET=<自己生成一串随机值>   # 同上，会话加密用
```

**密钥类的值这份文件不给真值** —— 印在交付说明里的密钥等于没有密钥。

其余 11 个键由框架自己读（构建模式、端口、测试开关这一类），部署时不用管：`BUILT_IN_FORGE_API_KEY` `BUILT_IN_FORGE_API_URL` `MANUS_PORT_MAY_SHIFT` `MANUS_SCHEDULER_PYTHON` `MANUS_TEST_PERSONAS` `NODE_ENV` `OAUTH_SERVER_URL` `OWNER_OPEN_ID` `PORT` `VITEST` `VITE_APP_ID`。

## 怎么登录

登录入口：`/sign-in`（`/sign-in` `/signin` `/login` `/log-in` 都到同一扇门）

| 角色 | 登录标识 | 口令 |
|---|---|---|
| 付款人（`payer`） | `eval.role1@example.test` | `EvalOnly!2026` |
| 经销商/租户（`tenant`） | `eval.role2@example.test` | `EvalOnly!2026` |
| 系统管理员（`admin`） | `eval.role3@example.test` | `EvalOnly!2026` |

**没登录的访客不持有任何权限**，所以不把这张表交出去，产品读起来就是空的。
口令由服务端校验并自己签发会话 —— 写进浏览器存储的角色绑不了任何东西。
它回答的是「不是谁都能进」，不是「你是谁」：真实身份仍然是 OAuth。

## 角色能做什么

- `admin`「系统管理员」— 全部实体:全部
- `payer`「付款人」— NotificationLog:r Payer:ru PaymentRecord:r PaymentRequest:ru PaymentSource:rcud Tenant:r
- `tenant`「经销商/租户」— CommunicationTemplate:rcud NotificationLog:r Payer:rcu PaymentRecord:r PaymentRequest:rcud PlatformFee:r Tenant:ru

## 哪些是真跑的，哪些只是记录

- 集成 `mail`「邮件通知（SMTP，凭据走环境变量 SMTP_URL；缺席时发件箱待投递）」：没有声明任何凭据环境变量，因此**始终**是 mock：消息进发件箱，不出网。
- 集成 `paypal`「PayPal（mock 模式，凭据走环境变量 PAYPAL_CLIENT_SECRET）」：没有声明任何凭据环境变量，因此**始终**是 mock：消息进发件箱，不出网。
- 集成 `sms`「短信通知（短信网关，凭据走环境变量 SMS_API_KEY；缺席时发件箱待投递）」：没有声明任何凭据环境变量，因此**始终**是 mock：消息进发件箱，不出网。
- 集成 `stripe`「Stripe 支付（mock 模式：无凭据时模拟扣款，凭据走环境变量 STRIPE_SECRET_KEY）」：没有声明任何凭据环境变量，因此**始终**是 mock：消息进发件箱，不出网。
- 已编译进产品的能力：`export.xlsx`、`integration.sms`、`integration.smtp`。
- 没有出现在上面两项里的外部行为 —— 第三方 API 出站调用、定时任务、速率限制、邮件/短信投递 —— 这份交付**没有实现**：相关实体是可增删改查的业务记录，不是那件事发生过的证据。

## 交付时这些门的结果

- `verify`：ok（typecheck、build、契约、路由、种子、导航授权等静态门）（2026-09-06 05:08 UTC）
- `smoke`：未运行
- `judge --business`：未运行
- `judge --url`：未运行
- 这些是结构门与抽样检查，**不是**完整的 PRD 验收，也不是任何官方评分。

## 交付自带的测试

- 这份交付没有需求自有的验收测试。模板自带的套件用 `pnpm test` 运行。

## 演示数据

8 个实体带预置演示数据：经销商、付款人、支付来源、付款请求、支付记录、通信模板、通知日志、平台费用。
全部为验收用途生成，不含真实个人或生产数据；`nocode fixtures <root> --review` 可以逐条看到它们。

