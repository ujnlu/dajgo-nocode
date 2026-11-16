# 一次会话里的四道题：分数、根因、以及为此改掉的源码

同伴的 round-2/3/4 文档各记一道题。这份记的是另一条车道上连着跑的四道，重点在**四道题
共同指向的三处源码缺陷**，以及一条「分数怎么被我自己的取证方式压低」的更正。

评分口径是冻结 rubric 的 `final = D1 × Quality × D0`，方法论按
`verdent-evaluation-inspector` 的 `references/scoring-and-diagnosis.md`：判据分只取
`1.0/0.85/0.7/0.6/0.3/0` 六档，缺 `evidence_required` 点名的证据要标 unverified 并从
分子分母同时剔除再归一。**全部为自评，不是官方成绩。**

## 四道题

| 题 | 形态 | 自评 | 卡在哪 |
|---|---|---:|---|
| `light-web-hard-b-only-04` IT 网络工单 | ToB CRUD + 签字关闭 | ~7.7 | 多选、签字板、编号格式三处渲染器缺口 |
| `frappe-light-b-only-07` Settori 管理后台 | ToB 单实体 CRUD + 软删除 | **8.8** | D1.1 按 id 定位而非按旧名称 |
| `frappe-light-b-only-04` Zé Bebidas 购物清单 | 请求指定纯前端 | 7.2 | **交付模式冲突**，见下 |
| `frappe-light-b-plus-c-02` Barbearia 预约 | 公开面 + 密码后台 | 进行中 | — |

## 三处已修的源码缺陷

### 1. 声明了极性的列不上色（`status-tone.tsx`）

`chipColumnStates` 只认三样：生命周期字段、视图声明的 `colorField`、以及列名匹配
`/状态|status|state/` 的**正则**。购物清单声明了 `priority: 紧急(negative)/普通(neutral)`，
请求逐字要求「紧急商品以红色或橙色高亮」，而「优先级」不含「状态」——整列渲染成纯文本，
D1.7 与 D6.2 两条判据同时落空。`optionCategories` 一直在浏览器里，只是没人读。

改为：**契约声明了极性的列，按那份声明上色**。

标定后再改（71 份真实产物、1143 个闭集列）：新增上色 **8 列（1%）**，单实体最多 2 列。
不会把表变成彩色——出厂包多把 options 写成裸字符串，压根没有极性可读。

### 2. 交付说明缺依赖清单与配置示例（`handover.mjs`）

D3.1 逐字要三样：**启动说明、依赖清单、配置示例**。这份文件只答了第一样。补上两节，
键从 app 自己的 `package.json` 与源码 `grep process.env.X` 读，不维护写死的表。

写第一版时踩了个坑：用 `key.endsWith('SECRET')` 一律标成「自己生成一串随机值」——
**飞书应用密钥是飞书签发的**，照做的人会得到一个永远登不上的登录。已按「自己生成 /
别处签发」分开，并把 `VITEST`、`NODE_ENV`、`PORT` 这类框架内部键移出主块。

同轮把 smoke 的关键操作录成 webm（判据要「截图**与关键操作录屏**」，而 `judge` 从不点击），
交付说明加一节指向它们。同机 A/B：带录屏 29.4s，`--no-video` 19.7s。

### 3. receipt 探针的两个真缺陷（`receipt-prober.mjs` / `smoke.mjs`）

第一次把探针接到活着的产品上才暴露：

- 用 `personaValue(role)` 拼身份串。声明了评测账号的构建服务端不认——改走 `evalSignIn` 换票。
- `manusDomain.list` 是 tRPC **query**，代码在 POST。服务端答 405，而 `!response.ok` 被读成
  `denied`——**一步之遥就会把「探针没问出问题」记成「门守住了」**。改 GET，并把 `denied`
  收紧到只认 401/403。

单测原本 8 条全绿，因为测试替身也在 POST：**双方错得一模一样**。替身已改成镜像真实协议。

## 一条更正：5.7 → 7.7 里没有一分是改产品换来的

Settori 那题我先给了 7.8，用的不是方法论。按 `unverified_rule` 严算是 **5.7**——我给了
好几条「按合理推断」的分，而它们点名的证据（截图、干净环境安装、UI 失败反馈、存储扫描）
我一条都没取。

补齐取证后回到 **7.7**，再修掉 D3 的两节到 **8.8**。过程中推翻了自己两个判断：

- 「生成的 app 不带测试套件」是错的——`vitest run` 8 条全绿，含契约一致性与领域行为。
- D1.3/D1.4 我扣错了：它们的 `evidence_required` 并不要求「WHERE 用旧名称」。

**教训：缺证据不等于产品缺陷，但也不能当成产品达标。**

## 两条不该改的

- **D1.1「通过旧名称定位记录」**：产品按 id 定位。改成按名字更新会让每个产品都变差，
  只为满足一条 rubric 文案。这是过拟合。
- **D5.1 明文评测口令**：`hashAccountPasscode` 重算不难，但 `evalCredentialsFor` 读的是
  明文——smoke 登录、judge 绑角色、handover 公布账号三处都会断。而这本就是请求自己公布、
  交付说明必须印出的测试口令，不是「真实敏感凭证」。

## 三条未修的、值得单独立项的

### A. `delivery` 门认不出技术栈类的服务端排除

Zé Bebidas 的 §8 逐字写着「HTML + CSS + 纯JavaScript，单页，一个index.html文件」，§5 写
localStorage，§6 写无登录。门答：

```
signals: {"explicitServerExclusions": [], "localStorage": ["localStorage"]}
```

**空的**。我据此走服务端路径，而 rubric 把这两条编成了带权判据（D3.1 占 D3 的 1/4，
D5.3 占 D5 的 1/6），实测各扣到 0 和 0.3。

同时纯前端那条路也走不通：`frontend-delivery.md` 写着「a finite financial-record workspace
renderer… not arbitrary industries」——购物清单不是共享财务账本。**这道题两条路都不通，
而门只在其中一条上给了错误的绿灯。**

### B. `PUBLIC_SURFACE_GAP` 的处置建议不完整

Barbearia 那题 `brief` 正确报出了公开面缺口，并给了处置：加一个 `visitor` 角色、给它能到的
View 标 `roles: ["visitor"]`。照做之后**公开面仍然全被拦**：匿名读任何实体都是 UNAUTHORIZED。

根因在 `domain-plan.mjs:1411`：`hasPublicReader` 第一行就是 `if (audience !== 'toc') return false`。
门的等级由契约形状推导（`scope: elevated`），而推导的前提是 `audience === 'toc'`——
一个 `tob` 受众加一个 visitor 角色，推出来仍然是 `scope: 'all'`，公开半边整个消失。

`decidePublicSurface` 那段建议**没有提 audience**。改成 `toc` 之后 `scope` 立刻变
`elevated`，匿名可读服务与理发师、可提交预约。

### C. `preview` 会把别人的 app 当成你的交回来

Zé Bebidas 那轮第一次 `judge --url` 打了 **55 分**、8 条 emptyState。查下来那个端口上跑的是
`/tmp/nocode-eval-run/`——一个同伴的产品。我的 preview 进程起来后死了，端口被占，而
`preview.json` 里 `shifted: false`、URL 照旧写着那个端口。换端口重启并核对身份后，真实分数
是 **100**。

**已修**：`preview` 交出地址前核对端口上的监听进程。

判据用的是这个文件里**已有**的 `listeningHolders`（lsof 映射 端口→pid→cwd）——它本来是给
端口耗尽的提示用的，而同一份注释里早就记着这类失败：一个 dev server 的 cwd 指向被挪走的
`generated-app.interrupted-3`，那次运行花了十几分钟才用 `lsof` 看见。

三种结论，缺一不可：

- `own` —— 监听 pid 就是刚起的那个，**或者**它的 cwd 就是这个 appRoot。
  两条是「或」不是「与」：实测 `startPreview` 交还 pid 4107638，端口上监听的是 4107654
  （npm → node → vite 会 fork）。只比 pid 会把自己的服务判成别人的，然后每次 preview 都硬失败。
- `foreign` —— **硬失败**，报错里印出对方的 pid 与 cwd。一个错的地址比没有地址更坏，
  因为它会一路绿着走完剩下的门。
- `unverified` —— 没有 `lsof`、端口上没人、或地址畸形。**不说「核实过了」**，也不拦运行。

结论同时写进返回体与 `forge/preview.json`，所以事后能查这次交出去的地址核实过没有。

判据：`tests/preview-url-is-this-app.test.mjs` 5 条，用可注入的查询覆盖四种分支。
写这几条时抓到我自己的一个 bug：畸形地址会让 `new URL` 抛出，把「核实不了」变成崩溃——
这条判据本身不该成为 preview 的新失败点。

## 顺带记的操作坑

- `pkill -f "tsx watch server/_core/index.ts"` 会同时命中**所有**产品的 preview，并且命中
  自身 shell 后 exit 144、后续命令一条不跑。按端口 `kill` 才对。
- 不要把 `verify` 和 `judge --url` 并发跑在同一个 preview 上——build 会把服务弄死，
  judge 于是对着一个死服务打分。

### D. 渲染器表达不了「匿名可提交、不可读」

Barbearia 的公开预约页是这个形状：陌生人填表提交预约，但**不该读到别人的姓名和电话**。
按 `visitor: {Appointment: {create: true}}`（不给 read）声明之后，服务端行为完全正确：

```
匿名读 Service     -> 3 条        （预约页要显示服务与价格）
匿名读 Barber      -> 4 条
匿名读 Appointment -> FORBIDDEN   （不泄露他人 PII）
匿名建预约         -> 成功，BI-00013
```

而 `smoke` 判 blocked：

```
denied-renders-empty | visitor cannot read Appointment, and book renders neither
records nor a refusal — an empty page, which a reviewer reads as a broken product
rather than as a permission boundary
```

`book` 是一张 `EntityForm`。**一个只写不读的角色，渲染器画不出那张表单**——它按「读被拒」
走了空页分支。

这不是这道题的特例：联系表单、报名、投稿、预约、工单提交——**公开面最常见的形状就是
「可提交、不可读」**，而现在只有两个选择：给 read（泄露所有人的记录），或者拿到一张空页。

行级范围也答不了：匿名没有身份，`read: 'own'` 解析出来是空集，仍然是空页。

**这一条比前三条都更值得做**：它挡住的是整类公开产品，而不是某一条判据的分数。

#### 已修（两处，缺任何一处这个形状仍不可用）

1. **渲染器** `entity-view-adapters.tsx` 的 `CreateFormView`：字段取自
   `readableEntityFields(entity, permissions.readableFields)`——读被拒 → 零字段 → 空表单。
   改为「一个可读字段都没有且可创建时，回落到该实体的声明字段」。**读得到时一个字节都不变**，
   所以既有产品的 `readFields` 收窄照旧生效；服务端仍是权威，它按同一份声明拒绝同一批字段。

2. **判据** `smoke.mjs` 的 `runRefusalFlow`：只认「画了记录」（读泄露）或「画了拒绝」
   （边界成立）两种收场。一张正常的创建表单两样都没有，于是被报成 `denied-renders-empty`
   ——而它自己的结果里就带着 `component: 'Form'`，只是没有用。`snapshot` 增采
   `submittableFields`（`form [data-qa-field]` 的个数），Form 面且真的画出了可填字段才放行。

   **没有放宽成「凡是 Form 就放行」**：零字段的 Form 仍然算空页——那正是渲染器修好之前的
   样子，这道门必须还能抓住它。读泄露那条分支排在前面：既画了记录又画了表单是泄露，不是通过。

实测（理发店预约系统，匿名访客）：

```
改前  /book -> 空页          smoke: denied-renders-empty (blocked)
改后  /book -> 6 个字段 + 提交键   smoke: pass —— "draws a 6-field form for a role
                                  that may submit but not read"
```

服务端边界不变：匿名读 Service/Barber 通、读 Appointment 403、建预约成功拿到 BI-00013。

判据：`tests/submit-without-read.test.mjs` 3 条，两端各钉一条，第三条钉「没有被放宽」。

### E. 视图声明的 `roles` 不收窄导航（未修，附标定）

配送呼叫平台里给三个管理页标了 `roles: ["admin"]`。服务端**正确执行**（访客读 Courier/Shop/
DispatchCall 全部 FORBIDDEN），而访客的导航里照样列着「平台概览 / 配送员审批 / 店铺审批」。
点进去看到的不是拒绝提示，是一张**配送员创建表单**——`ViewRenderer` 对「可创建、不可读」
的角色会替换成 `FormView`。导航承诺的页面和实际打开的页面不是同一个。

`judge --url` 那 8 条 `emptyState` 全落在这两页上，就是这么来的。

链条查清楚了：

1. 载荷在 view 上写 `roles: ["admin"]`；
2. 服务端按它执行；
3. **编译器不把它抄到导航条目上**——生成的 `contract.ts` 里每个 navigation 条目都是 `roles: []`；
4. `viewReachableBy` 读的是 `navigationRolesFor(viewId)`，拿到空数组，第 241 行的守卫跳过；
5. 落到能力判定：非 Form 面的能力集是 `['read','create','update','delete']`，访客对 Courier
   有 `create` → 判定可达；
6. 管理页进了访客的导航。

第 5 步是**刻意的**（注释写着其他结构「keep the wider capability set」，因为有 create-form
回落），而且 D 修好之后这个回落是真能用的——所以不该简单收窄能力集。

**标定（73 份真实产物）**：`create` 但无 `read` 的（角色, 实体）对 **50 个**，因此被导航
advertise 的记录面 **56 个**，约每份产物 0.77 个。**这不是一个罕见形状，改能力集会动到大多数
产物的导航。**

所以正解是第 3/4 步：让导航认 view 自己声明的 `roles`——那是作者说出口、服务端也在执行的
同一份声明。代价是 `view.roles` **不在 `projectContract` 的白名单里**（`contract.ts` 里没有
这个键），按那条投影规则「加键要改三处」。

未修的理由：这是一次投影层改动，落在同伴有暂存改动的文件上，而这一轮已经很长——一个没测透的
投影改动比这条缺陷更贵。上面的链条与标定就是接手的人需要的全部。
