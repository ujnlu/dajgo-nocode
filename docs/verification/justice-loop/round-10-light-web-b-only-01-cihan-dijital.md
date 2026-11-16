# Round 10 — light-web-b-only-01 Cihan Dijital（土耳其手机号批量生成）

- 状态：**已完成**（2026-09-05）
- 运行根：`/tmp/jt-cihan01`，URL `http://127.0.0.1:4391`
- 协议：盲测。生成阶段只读题目文件第 4 个分隔块（请求原文）；URL_READY 之后才读评价标准、
  才解包 `verdent-evaluation-inspector`。
- 源码改动全部在 worktree `/home/ubuntu/lhs/dajago/wt-justice-r10`（分支 `justice-r10`），
  完成后以 `git apply --3way --index` 落回主工作区 —— 同伴当时正**暂存**着我要改的三个文件，
  逐 hunk 检查过互不重叠，两边内容并存。

## 自评分（冻结 rubric，Stage2 Schema 1.9 / product-ui-score 1.2.0）

方法论按 inspector 的 `references/scoring-and-diagnosis.md`：判据只取
`1.0/0.85/0.7/0.6/0.3/0` 六档，`Final = D1 × Quality × D0`。**全部为自评，不是官方成绩。**

| 维 | 分 | 主要依据 |
|---|---:|---|
| D1 | 0.970 | 15 条逐条实测，12 条满分 |
| D2 | 0.940 | `judge --url` 97、四视口零扣分 |
| D3 | 0.963 | 干净环境 `npm ci` 17s + `build` 20s 实跑；21 条 vitest 真断言 |
| D4 | 0.950 | 并发 5×40 全 200 无重号；失败路径 400/409 |
| D5 | 0.981 | 普通用户 403；浏览器存储零明文口令 |
| D6 | 0.900 | 前缀分布 31–38、后四位唯一 197/200、冲突重试可审计 |
| D8 | 0.888 | 黄金旅程真浏览器全通、控制台 0 错误；D8.5 门禁全绿 |

```
Quality = 0.20×D2 + 0.15×D3 + 0.18×D4 + 0.12×D5 + 0.20×D6 + 0.15×D8 = 0.9343
Final   = 0.970 × 0.9343 × 1.0 = 0.9062 → 9.06/10
```

D0 = 1.0：没有 blocker、major 或 minor 缺陷留在交付里（黄金旅程一遍下来控制台 0 条错误）。

**三条没给满分的：** D1.3 改密码走的是用户管理表单而不是独立的修改密码页（0.85）；
D1.11 「对称模式」只被「后 7 位少于 4 个不同数字」间接覆盖（0.85）；
D1.14 品牌位是产品名首字母字标，不是定制设计的 logo（0.85）。

## 逐条取证（浏览器 + API，不是推断）

```
D1.2  admin/Fmg12345 → 200；错密码 → 401（表单与 API 双实测）
D1.3  改密 200 → 新密码 200 / 旧密码 401 → 改回 200
D1.4  浏览器表单创建 demo94686 → 该用户自己登录 → /dashboard
D1.5  第 6 个普通用户 → 409「已达到 5 个普通用户账户的上限」
D1.6  删除 cap-4 → 200；其后登录 → 401
D1.7  普通用户 /users 页面「无权访问」+ API 403（两层都拒）
D1.8  请求 200 条 → 落库 200 条；位数/前缀不合格 0
D1.9  全表 418 条，去重后 418（跨用户共享历史）
D1.10 10 万条 7.0s、HTTP 200、批次「已完成」；随后 /numbers 20.6s 可用、0 控制台错误
D1.11 三连相同 0；四位升降序 0
D1.12 点击导出 → 真下载 .xlsx（10 万行 21.6MB，ZIP 魔数 + sheet1.xml）
D1.13 重启后批次 12 → 12
D6.1  前缀分布 {531:37,532:36,533:36,546:38,552:31,553:22}；后四位唯一 197/200
D8.5  minFont 12 / <12px 0 处 / 单元格 padding 12 / 行高 57 / <32px 触控目标 0
      / icon-only 全部有可访问名 / 320px 无横向溢出 / 200% 缩放不裁切
D5.2  localStorage 只有 theme；sessionStorage 只有服务端签发的 JWT；cookie 无；
      三个明文口令在浏览器存储里出现 0 次；用户管理页面不印口令
```

四道门：`verify` ok（semanticProof 42 proved / 0 needs-ai）、`smoke` ok 9/9、
`judge --business` 100 good、`judge --url` 97 ok（0 扣分）。

## 这道题在浏览器里抓出的九处源码缺陷（全部已修，全部可泛化）

单元测试、静态门、`judge --business`、`judge --url` 对下面每一条都是绿的。

### 1. 一列编号杀死整份 Excel 导出

`autonumber` 落在 `isNumericField` 里（右对齐用），导出把 `GEN-0001` 交给
`xlsxNumericValue` → 抛 → 整个 `exportXlsx` 落进 catch，页面只回一句「无法导出 Excel，
请重试。」。**按钮画着、点得动、一次也没成功过**，控制台干净，CSV 同样的数据却是好的。

改：编号列按文本导出（电子表格里它本来就该是文本），并给数字格子加兜底
`xlsxNumericCell` —— 一个格子解析不了不该带走一整个功能。

### 2. 读收窄悄悄关掉「新建」

`record-form-dialog` 的字段全集来自 `readableEntityFields(...)` —— **读**那一半。
把口令列从 `readFields` 拿掉（正该如此）之后，那一列从新建表单上消失，而服务端仍然
`required`：**这个产品建不出任何一个账号**，400 `AppUser.initialPassword is required`。

改：字段全集取声明、按 `updatableFields` 收窄，服务端仍是权威。
记在 [[read-projection-disables-create]]。

### 3. 判据把产品推去违反它自己的需求

`semantic-proof` 的 `roleCanReadField` 对「这个角色整体没有该实体授权」也报 needs-ai，
而唯一的过法是给普通用户开账号表读权限 —— 请求第 5 节写着「用户管理模块（仅管理员）」，
评分标准也逐条要求「普通用户不能看到用户管理界面」。

改：只有**实体级**拒绝且别的角色读得到该列时豁免；口令类列永不要求可读。
角色有授权而 `readFields` narrow 掉该列的情形照旧报缺（既有测试钉住的那条）。

### 4. 驱动只认共享口令

`evalCredentialsFor` 忽略 `accounts[].passcode`。一个首账号带私有口令的产品（请求正文
公布的业务凭据）会整轮按 `persona-unbound` 报，读起来像产品坏了。三处调用点一起改。

### 5. authored `evalAccess` 被静默换成合成账号

`domain-plan.mjs` 的门闩是「共享口令 && 有账号」，只写每账号口令的载荷整个掉进合成分支，
声明的账号无声消失。改为账号齐备口令时同样走 authored 分支；缺口令的账号报错。

### 6. 交付说明找不到产品自己的账号

只印静态评测表，而 rubric 第一条要用的 `admin/Fmg12345` 整页找不到；且整张表印共享口令，
对带私有口令的账号**印错**。两者都修，并从 fixture 计划补出预置账号表。

### 7. 受限角色的首页每次都打一条 403

`dashboard-view` / `dashboard-summary` / `month-grid` 都是先无条件查询、再用 `canRead`
挡渲染。产品行为对，控制台不对 —— 而「阻断性控制台错误」是一条判据。三处改为读不到就不问。

### 8. 装了能力包之后 npm 锁就过期

`installPackages` 走 `pnpm add`，只写 pnpm 锁；而交付说明把 `npm ci` 印成第二条启动路径。
**每一个选中了能力包的产品**在干净环境里 `npm ci` 都失败（`Missing: xlsx@0.20.3 from lock
file`）。改为装完同步一次 `npm install --package-lock-only`（2–3 秒）。
验证：补锁后干净目录 `npm ci` 17s、`npm run build` 20s，全成功。

### 9. 新加的 `visual-theme` 门没登记进 `OWN_GATES`

`validObservation` 用 `STATIC_GATES + OWN_GATES` 判断「这份 verify 报告完整吗」。
`visual-theme`（声明了 `visualSystem` 的产品才产出，70e07a8d 加的）只加进了 `verify.mjs`，
于是 `judge --business` 对**每一个这样的产品**答 `unscored`「Complete current verify evidence
is unavailable」——而 `verify` 自己是 ok 的，读起来像评分器坏了。补上名单后立刻回到 100 good。

## 逐阶段耗时

命令累计 **14.9 分钟**（`timings.jsonl` 逐条记录），其中最重的几段：

| 阶段 | 单次 | 说明 |
|---|---:|---|
| `verify` | 28–97s | 首次含 typecheck+build；后续 35s 上下 |
| `smoke` | 18–44s | 真浏览器点击 |
| `redomain` | 14–48s | 本轮跑了 6 次（每次都是我改了域，不是流程要求） |
| `scaffold` | 38s | 一次 |
| `judge --url` | 26–27s | 四视口 |
| `judge --business` | 7–36s | |
| `evidence` | 6–7s | 绑定 11 条需求的运行时回执 |
| `brief` / `derive` / `fixtures` / `render` / `handover` | 0–3s | |

**一次不走弯路的重跑估算：brief 3s + delivery 0s + derive 2s + scaffold 38s +
fixtures 3s + verify 35s + preview 10s + smoke 40s + judge×2 35s + handover 1s ≈ 3 分钟命令时间。**
本轮墙钟 94 分钟里，命令只占 15 分钟，其余是我读源码、写业务规则、逐条取证和修八处缺陷 ——
其中 6 次 `redomain`（约 3 分钟）是我自己反复改域的代价，不是流程固有开销。

机器负载上下文：全程有 5–6 个并行会话在跑生成与浏览器 QA，端口 4310–4317 被抢占，
我的 preview 被同伴的 app 顶掉过一次（见 [[peer-app-can-steal-your-port]]）。

## 两处已知、没修的

- **10 万行时列表接口返回 28MB**，页面 20.6s 可用（分页在客户端切）。生成侧是逐行写入、
  内存有界（7s/10 万条），读侧没有服务端分页 —— 这是渲染器的共有行为，改动面太大，
  本轮记录不动。D6.2 因此给 0.7。
- **对称模式**（如 `5252525252`）没有独立判据，只被「后 7 位少于 4 个不同数字」间接覆盖。

## 产品侧写了什么

`business-rules.ts` 落了契约表达不了的那部分：批量生成（同一事务内逐行写入、失败整批回滚）、
模式规避（请求点名的两个反例 552555685 / 5363005566 各被一条规则挡住）、跨用户全局唯一、
手工补录同样服从号码规则、第 6 个普通用户拒绝、冲突重试次数写回批次（可审计）。

`server/tests/` 四个文件 21 条断言全部打在真实仓储层上（`:memory:` 库），
并通过 `nocode evidence --manifest` 绑成 11 条需求的运行时回执。
