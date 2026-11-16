# Round 28 — 游戏开发术语与代码学习网站（frappe-light-c-only-03），toc 公开站 + AI 编写的真实内容

盲跑：URL 产生前没读评价标准。请求：按类别（Unity C# / Unreal C++ / 通用概念）浏览术语，点开看含义/使用时机/代码示例
（10 年开发者视角），符号解释，练习：输入答案、答错显示正确答案与解释；无登录。产物
`/home/ubuntu/lhs/dajago/justice-apps/jt-gamedev/app`，URL `http://127.0.0.1:4357`（首页无需登录；内容编辑 `editor@example.test` /
`EvalOnly!2026`）。全部输入入库在 `runs/frappe-light-c-only-03-gamedev-terms/`。

**形态偏差（如实记录）**：请求写「纯静态站点（HTML/CSS/JS），无外部依赖」。delivery 门的词法安全网没有把这句判成
「排除后端」（`explicitServerExclusions: []`），server 声明被接受；技能的 frontend-only 路径是共享记账本专用渲染器
（`references/frontend-delivery.md`：「not arbitrary industries」），表达不了术语站。所以交付的是 Node 服务的公开站，
功能对齐、技术形态不对齐，D3.1 按此扣分。

**内容（AI 走）**：播种器只会造「术语1号 / 待补充」占位符，而 rubric D6 要真实的游戏开发术语、代码与练习题。载荷给
editor 角色一个 `scope: elevated` 的评测账号（公开面仍不登录），`keep/load-content.mjs` 以 editor 登录、删占位行、写入
15 条术语（三类各 5，含 10 年视角的使用方式与可编译的代码示例）、6 个符号、6 道题。这是「机械做不了就走 AI」的那一半。

## 打点

| 环节 | 耗时 | 备注 |
|---|---|---|
| brief / delivery | 0.5s / 0.5s | 34 span，26 条 server |
| 载荷 + 判分规则 | ~4m | 4 实体 / 8 视图 / visitor+editor |
| derive / scaffold / fixtures | 1s / 11s / 0.2s | |
| verify ×2（生成的推边测试 vs 创建即判定 → result 改派生闭集） | 41s / 24s | |
| preview | 4s | |
| **brief → URL** | **3m19s** | |
| 内容装载 + 探针 ×4 + 两次 redomain（加 explanation 列、加 editor 账号） | ~15m | 探针 15/15 |
| 三道门 | smoke 50s (10/10) · judge --url 42s (**100**) · judge --business 7s (**100/good**) | |

## 按冻结 rubric 逐条打分（探针 15/15 + 三道门）

`Final = D1 × Quality × D0`，自评，D8 主观。**Final 0.846（8.46/10）**：D1 0.925、D2 1.0、D3 0.85、D4 0.925、D5 1.0、
D6 0.9、D8 0.803 → Quality 0.914。

- **D1**：分类筛选 1.0；点术语开详情（路由页，非模态）0.85；10 年视角内容 0.85；符号模块 1.0；练习（判错显示正确答案与解释，
  反馈在作答记录页）0.85；可启动 1.0。
- **D6**：三类各 5 条 1.0；定义与代码准确 0.85；题目相关且解释有用 0.85。

## 修掉的源码缺陷

本轮没有技能源码改动。两条留给技能的记录：(1) delivery 的词法安全网认不出「纯静态站点（HTML/CSS/JS），无外部依赖」；
(2) frontend-only 路径只覆盖记账本域，静态内容站/落地页没有交付路径——剩余未跑题里 8 道属于此类。

## 产品侧（不进技能）

- 规则：作答记录 `beforeCreate` 比对题库答案（大小写/标点/别名 `|` 不计），写判定、正确答案、解释与反馈。
  坑：开发态匿名访客会被映射成种子行的 owner 身份（id 以 `system` 开头），我沿用的「跳过播种器」守卫把真人挡掉了——
  播种器根本不跑钩子，那个守卫是多余的。
- `x-manus-test-persona: persona-editor:editor` 在这份产品上拿不到 editor 权限（门的规则决定谁能拿到哪个角色），
  内容装载改走 evalSignIn 的 Bearer。

## 未修 / 天花板

- 详情是路由页不是模态框；练习反馈不在原地。
- 纯静态交付形态不在能力内。
