# 企业内部会计管理系统 — 交付说明

> 科目表、日记账分录与审批、试算平衡表

## 打开它

本次运行的地址：http://127.0.0.1:4333（`nocode preview <root>` 起的开发服务器；端口不是常量，服务端在第一行输出里announce它实际占到的那个）

```bash
corepack enable                  # 每台机器一次
pnpm install --frozen-lockfile   # 或：npm ci（两份锁文件装出同样的直接依赖）
pnpm dev                         # 或：npm run dev
```

数据库迁移在启动时自动执行，演示数据由 `nocode fixtures <root> --apply` 写入，`preview` 起服务时会再核对一遍。

## 运行环境与依赖

- Node >=22.13
- 包管理器 pnpm@10.4.1（`corepack enable` 之后就是它）
- 直接依赖 66 个，开发依赖 23 个；两份锁文件都在仓库里，装出同一套直接依赖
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
| 评测用户（财务主管）（`admin`） | `eval.role1@example.test` | `EvalOnly!2026` |
| 会计人员（`accountant`） | `accountant@example.test` | `EvalOnly!2026` |
| 审批人员（`approver`） | `approver@example.test` | `EvalOnly!2026` |

**没登录的访客不持有任何权限**，所以不把这张表交出去，产品读起来就是空的。
口令由服务端校验并自己签发会话 —— 写进浏览器存储的角色绑不了任何东西。
它回答的是「不是谁都能进」，不是「你是谁」：真实身份仍然是 OAuth。

## 角色能做什么

- `accountant`「会计人员」— Account:rcu ApprovalNotification:r Approver:r JournalEntry:rcud JournalLine:rcud
- `admin`「评测用户（财务主管）」— 全部实体:全部
- `approver`「审批人员」— Account:r ApprovalNotification:ru Approver:r JournalEntry:ru JournalLine:r

## 哪些是真跑的，哪些只是记录

- 没有出现在上面两项里的外部行为 —— 第三方 API 出站调用、定时任务、速率限制、邮件/短信投递 —— 这份交付**没有实现**：相关实体是可增删改查的业务记录，不是那件事发生过的证据。

## 关键操作的录屏

- `.manus/smoke-video/create-chart-of-account-admin.webm`
- `.manus/smoke-video/update-journal-entries-admin.webm`
- `.manus/smoke-video/delete-journal-lines-admin.webm`
- `.manus/smoke-video/create-approvers-admin.webm`
- `.manus/smoke-video/create-chart-of-account-approver.webm`

每个文件是一条被真的点过的流程（动词-页面-角色）。`nocode smoke <root> --no-video` 可以关掉录制。

## 交付时这些门的结果

- `verify`：ok（typecheck、build、契约、路由、种子、导航授权等静态门）（2026-09-06 03:49 UTC）
- `smoke`：ok · 5 of 22 contract-declared flows · 10 项检查（真浏览器点击，每一步都断言「确实改变了什么」）（2026-09-06 03:52 UTC）
- `judge --business`：75/100 · disqualified（9 request-owned requirement(s) still need semantic repair）（2026-09-06 03:53 UTC）
- `judge --url`：100/100（最差视口）· 均值 100 · 对比度低于 AA 的文本 0 处 · 200% 缩放无横向滚动（2026-09-06 03:53 UTC）
- 这些是结构门与抽样检查，**不是**完整的 PRD 验收，也不是任何官方评分。

需求逐条追溯：`generated-app/.manus/requirement-trace.json`（23/37 条已映射到契约键）

## 交付自带的测试

- 这份交付没有需求自有的验收测试。模板自带的套件用 `pnpm test` 运行。

## 演示数据

5 个实体带预置演示数据：科目、日记账分录、分录行、审批人、审批通知。
全部为验收用途生成，不含真实个人或生产数据；`nocode fixtures <root> --review` 可以逐条看到它们。

