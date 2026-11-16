# Round 13 — 配送交付平台（frappe-light-b-plus-c-04），toc + 自助注册 + 审批 + 一键呼叫

盲跑：URL 产生前没读评价标准。选它是因为它走上一轮没碰的路径：`audience: toc` 的公开地板（访客只能
注册）、三个「角色就是某实体的一行」的 subject 角色（店铺/配送员/管理员）、`activeWhen` 的登录资格、
迁移侧效把接单人写进呼叫单。产物 `/tmp/jt-delivery/app`，URL `http://127.0.0.1:4328`
（`admin` / `store` / `courier` / `eval.role1@example.test`，口令 `EvalOnly!2026`，`/login`）。

## 打点

| 环节 | 耗时 | 备注 |
|---|---|---|
| brief / delivery / payload 手写 | 0s / 1s / ~7m | 载荷 190 行，含 subject、activeWhen、迁移侧效、评测账号绑定 |
| derive / scaffold | 1s / 10s | |
| 种子（三次误拒→两处源码修复→手写 6/7/10 行） | ~7m | 见修复 1、2 |
| verify（四次，两次红在检查器身份、一次红在播种器） | 20s–67s | 见修复 3、4 |
| preview | 4s | |
| **brief → URL** | **24m22s** | 命令合计 <3m，其余是三条源码缺陷的现场修复 |
| 首版四门 | smoke 105s · judge --url 156s · judge --business 46s | 32m 时首版四门跑完 |
| 二~四圈（落点、可达性、一键、探针） | ~70m | 全部是技能源码修复，产物只 redomain 了四次 |

超过 20 分钟的原因全在「生成器本身的缺陷被现场修掉」：如果这些修复已在库里，同一条载荷 brief→URL
是 12 分钟量级（命令 <3 分钟 + 载荷手写 7 分钟）。

## 按冻结 rubric 逐条打分（`/tmp/jt-delivery/probe/probe.mjs` 真浏览器探针 20/20 + 闸门）

`Final = D1 × Quality × D0`。D0 1.0（零 pageerror，唯一 console error 是待审批配送员登录被拒的 401；smoke 5/5）；
D1 0.979（D1.3 店铺侧批准未单独实测）；D2 1.0（judge --url 97/100，4 视口无溢出，contrast AA 0 违例）；
D3 0.85；D4 0.925；D5 0.95；**D6 0.65**（一键呼叫 1.0：什么都不填直接保存即成单、地址电话从店铺回填；
实时同步 0.3：无轮询）；D8 0.76 → Quality 0.852 → **Final 0.834（8.34/10）**。自评，D8 主观。

探针覆盖的黄金流程：匿名注册 → 待审批者登录被拒 → 管理员在详情对话框批准 → 该配送员用注册时的
邮箱/密码登录并落在待接单页 → 店铺登录落 /dashboard、一键呼叫 → 配送员接单（接单人与时间写入）→
店铺看到「已接单 张伟」。

## 修掉的源码缺陷（全部带测试，`justice-r13`）

1. **账号表在 toc 里被钉成 empty-state**（计划侧 `generation-governance.mjs` + 运行时 `demo-fixtures.ts`）：
   `Shop · 店铺客户` 按私有名、`Courier` 按「访客读不到」双双不播种，评测账号绑的 `initial-shop-1` 不存在。
   新增 `accountSubjectEntityNames`：某角色 `subject.entity` 的实体必 initial-data，两端一致；`activeFirstStates`
   让第一条种子拿 `activeWhen` 的状态。`access: '*'` **刻意不算后台角色**（既有测试钉着），没有动。
   运行时 `isOperatorManagedEntity` 也认按行作用域的 read（subject 绑定把裸 true 改写成表达式后原先算「没读」）。
2. **`--apply --reviewed` 与运行时之间两条规则顶牛**的修复顺带记进 fixtures.mjs 注释；`seed-app.mjs`
   与三份测试的临时应用抄文件清单补 `account-sign-in.ts`（播种器新依赖）。
3. **检查器身份被共享 node_modules 里的坏链接杀死**（`machine-evidence.mjs`）：主树
   `assets/manus-web-dev/node_modules/node_modules` 先是自指环、后是悬空链接（同伴 `ln -sf` 少了 `-n`），
   `contentIdentity` 抛错吞成 null，全机 verify/judge 都答「refresh verify before scoring」。现在 **只在
   `node_modules` 路径内**把环/悬空当事实哈希（根缺失仍 fail-closed，`score-evidence-integrity` 三条测试钉着），
   nocode 的 `checkerIdentityProblem` 在挡住时把路径印进 `why`。
4. **subject 角色读不了自己那一行**（`domain-plan.mjs` `scopeSubjectRoleReads`）：指向它的关系一取标签就 403。
   补 `read: 'record.id == user.subjectId'`。
5. **迁移侧效写本人被剥成半提交**（`repository.ts` + `actor-subject.ts`）：`courier: "$user.subjectId"` 被
   `stripActorSubjectRelations` 当客户端指定的归属剥掉——状态已提交、归属为空、写后回读 403。
   `actorOwnSubjectValues` 只放回等于本人 id/标识的值。
6. **toc 的 `/` 对提升角色也画公开首页**（`render-app.mjs`）：三个评测账号落点全错。`Home` 包装：非默认角色
   走 `HomeRedirect`。落地页区块只画访客能读/能建的实体（View 列出的实体原先绕过读检查），hero 与
   FormView 的取记录按可读性门控，重复标识门在无读权限时不问服务端 —— 匿名首页与注册页零 403。
7. **只会新建的角色被放进列表页**（`ViewNav.tsx` + `navigation-access.mjs`）：访客进了两张审批队列，
   smoke 把它在那里的注册判成「保存了没落库」，judge --url 记两条「无行无空态」major。规则：记录面要 read；
   「create-only 角色把列表当表单」的回退只在产品没为该实体声明 EntityForm 时保留。smoke 的动流程改由
   能读回结果的角色驱动。

## 没修、记在这里的

* `judge --business` 65/disqualified：12 条审批类 invariant 要运行时回执（已知闭环）；「按行作用域的读返回了
  归属他人的行」是它对调度队列（待接单对所有配送员可见）的误读。
* D6.2「实时同步」：列表无轮询。加一个 View 级 `refreshSeconds` 是下一轮的事（投影白名单 + 类型 + 帮助三处）。
* 「一键呼叫」做成真一键靠的是 business-rules 从店铺记录回填；通用的「创建时从 subject 记录回填同名列」
  值得做成契约键。

## 「没做的」做了（`justice-r13b`）

两条留给下一轮的，都做成了契约键，产品重做一遍后探针 21/21、judge --url 99/100、smoke 5/5：

1. **`refreshSeconds`**（View 键）：列表/看板/日历/时间线每隔几秒在前台自己重读（`useRecords` /
   `useDeclaredQuery` 的 `refetchInterval`），投影白名单放行、下限 3 秒。店铺停在「我的呼叫」不刷新，
   配送员在另一个浏览器上下文接单，店铺页面自行变成「已接单」——D6.2 从 0.3 到 1.0。
2. **`rules.assignment` 的 `default` 效果 + 值语言的 `$subject.<field>`**：只填提交时留空的列，读的是
   当前身份「就是」的那一行（`prepareCreateData` 自己取 subject 行，工作流的 `create_record` 路径同样受益）。
   一键呼叫的地址/电话/货品/紧急程度回填从产品的 business-rules 搬进契约。静态检查器认得 `$subject.`。

重算：D6 1.0 → Quality 0.922 → **Final 0.903（9.03/10）**。`judge --business` 仍是 65/disqualified，
原因不变（审批 invariant 要运行时回执；调度队列被误读成越权行）。
