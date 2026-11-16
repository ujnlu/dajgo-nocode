# Round-5 · 两道盲测：五金店 POS（es-MX）与教练每周计划（tr-TR）

接着 round-4 的闭环再跑两道，都是 `temp/justice-run/results` 里 `failed` 的题。
选这两道的理由是它们各自把一族缺陷推到台面上：POS 有可打印单据与派生税额，
教练计划是三层父子结构，两者的界面语言都在 zh/en 之外。

## 结果

| | frappe-light-b-only-02 五金店 POS | frappe-light-b-only-03 教练每周计划 |
|---|---|---|
| URL | `http://127.0.0.1:4317` | `http://127.0.0.1:4314` |
| 语言 / 货币 | es-MX / MXN | tr-TR |
| `verify` | ok | ok |
| `smoke` | ok（9 checks） | ok |
| `judge --business` | **100 / good** | 75 / disqualified（4 条 completeness） |
| `judge --url` | 90 | 83 |
| semanticProof | **needsAi 0，proved 37** | needsAi 4，proved 35 |

POS 是这个仓库里**第一份 `judge --business` 判 good 的产物** —— 此前每一次调用都
disqualified，共同原因都是 `requestSemanticRepairNeeded`。

## 修了什么

### 1. capability 一族的回执：可打印单据探针（POS 从 75 → 100）

`semantic-proof` 的 capability 一族收**任何**一张回执，而管线一张都不产出。于是一个把
`documents` 编译进去、按钮画出来、服务端过程也在的产品，「导出结账详情为 PDF」这条需求
逐条 needs-ai —— POS 的 5 条 needs-ai 全是它。

新增单据探针：拿产品自己的**第一条真记录**调 `manusDomain.document`，渲染得出内容才记
`projected`。答 500 或空的记成 finding 而不是证据 —— 一份 `summary` 写错形状的布局正是
这么答 500 的，而静态门全绿（本轮实测到过一次，`contract-defects` 抓住了它）。

### 2. 生成的行为探针不填转移的 `requireFields`

POS 把「关闭现金抽屉」声明成需要点钞金额与预期金额。服务端照约定答
`Transition required field is missing: montoCierre`，而 scaffold 生成的
`domain.behaviour.test.ts` 不给这些字段 —— 于是 `verify` 的最后一道门把**产品对的时候**
记成缺陷。改为按边取值，用的还是同一支 `sampleValue`。

### 3. 过去这一档的日期贴住今天 —— **已撤回**

原式最近的一条也在 15 天前，于是 9 月交付的产品所有记录落在 8 月，而 `CalendarView`
默认打开本月：整个日历面空的。改完之后 `tests/nocode.test.mjs` 立刻红了，而它是对的：
这一档不是「随便散在过去」，它是**按槽位向前走** —— slot 0 在 15 天前，每多一个同类
日期列往后挪 3 天，最后一个槽位正好落在今天。契约声明的先后顺序（收款时间 < 就餐时间
< 核销时间）靠这个走法保住，而我的写法把 slot 1 推到了三天后。

**观察仍然成立，修法不在这里**：要么按 index 在窗口内散开，要么让日历打开在有记录的
那个月 —— 后者在渲染器里，那个文件此刻在同伴车道。

### 4. 填表要认字段声明的数字上下界

教练计划的 `sureDakika` 声明 `min: 15`，填表器对每个数字列都答 `2`，浏览器在提交前就
答「Value must be greater than or equal to 15」。`smoke` 报 `create-not-submitted` ——
又一次记的是一个正在执行自己声明的产品。

## 两道题各自暴露、尚未修的

1. **capability 包声明了却没装。** 教练计划第一次 scaffold 之后 `pdf-lib` 与
   `@pdf-lib/fontkit` 写进了 `package.json` 和 `.manus/capability-plan.json`，
   而 `node_modules` 里没有 —— typecheck 与 build 双双失败，报的是
   `Cannot find module 'pdf-lib'`，读起来像模板坏了。手跑一次 `pnpm install` 就好。
   POS 装上了，差别是它中间过了一次 `redomain`；也就是说这条是**不确定**的，
   而不确定比总是坏更难查。
2. **窄视口下整页横向滚动，根因是按钮文案长度。** 两道题的 `judge --url` 各报 10 条
   `overflow`：320px 视口里文档 `scrollWidth` 337。逐节点量出来是同一个按钮 ——
   「Geçerli sonuçları PDF olarak dışa aktar」/「Exportar resultados actuales a PDF」，
   `whitespace-nowrap shrink-0` 且宽 321px。中文和英文的同一句短，所以语料上从来没见过：
   **这是一条只在长文案语言下出现的布局缺陷。** 修法在
   `template-fragment/structures/entity-list-view.tsx`，而那个文件此刻在同伴车道里，
   本轮只留证据不动手。
3. **`completeness` 里 `contractKeys` 为空的行永远证不出来。** 教练计划剩下的 4 条是
   「界面使用土耳其语文案」「使用 shadcn/ui 的 Card 组件」「移动优先」「响应式 Web」——
   四条对这个产品**都成立**，但它们描述的是交付形态而不是产品持有什么，契约里没有键
   可以指向。判据把它们路由进 needs-ai，`judge --business` 因此 disqualified。
   这一族要么该有自己的证据来源（组件清单、locale、视口），要么不该进这个分母。
4. **一个契约两个角色、评测协议只给一个账号**：另一个角色能被选中却读不到任何东西，
   页面全空。教练计划第一版就是这样（我自己加了一个请求里没有的 `admin`）。
   产品侧的修法是删掉请求没有的那个角色；判据侧应该在 `derive` 就问一句
   「每个角色都有账号吗」。

## 时间

POS：brief→judge 全程命令约 6 分钟，其中 `judge --url` 124s、`smoke` 43s、`verify` 62s。
教练计划：约 7 分钟，多出来的是一次 `redomain`（15s）和一次 `pnpm install`。
两道都远在 20 分钟目标以内；墙钟的大头仍然是载荷创作和修源码重跑。

---

# 追加 · frappe-light-c-only-02 预算应用（en-US）

同一轮里的第三道，选它是因为它把**能力缺口**推到台面上：请求要 SMTP 发信、APScheduler
定时、独立告警脚本、Windows 任务计划程序和 README —— 这条流水线一样都不建，它建的是
这些东西的**记录**（`AlertRecord` 加发件箱）。

| | |
|---|---|
| URL | `http://127.0.0.1:4318` |
| `verify` / `smoke` | ok / ok（5 flows，回执 banked 7） |
| `judge --business` | 50 / disqualified |
| `judge --url` | 90 |
| semanticProof | needsAi 15 → **8**（7 completeness + 1 workflow） |

两个 blocker 各自的性质不同，值得分开说：

- `requestSemanticRepairNeeded 8`：探针把 15 条降到 8，剩下的 7 条 completeness
  `contractKeys` 为空（「响应式设计」「UI一致性」「错误处理」这类交付形态描述），
  和教练计划那 4 条同族 —— **这一族证不出来是判据的形状问题，不是产品的问题**。
- `requestOutcomeMissing 6`：请求点名的六个运行时能力这条流水线确实不建。
  这一条 disqualify 是**对的**，交付说明里必须逐条写清「只有记录，没有发信」。

也就是说这道题的天花板不在渲染器也不在判据，在能力本身。`brief` 的
`REQUEST_STACK.capabilityGap` 在第一分钟就说了这件事；把它当验收清单用，而不是当路由信号。

## 这道题修的一条

**能力包声明了却没落到 `node_modules`**（第三次遇到才确认它是系统性的）。
`applyCapabilityPlan` 跑完 `pnpm add` 答 ok，而返回时包在 `package.json` 里、不在
`node_modules` 里，typecheck 与 build 报 `Cannot find module 'pdf-lib'`。
POS 之所以是好的，只因为它中间多过了一次 `redomain` —— 间歇失败比总是失败更贵。
现在 scaffold 读盘逐个核对，缺的走同一条 forge 命令补装，并把补装报在
`installed.capabilityPackagesRepaired` 里。

## 后记：POS 的 16% 税额此前是错的

写这份文档时 POS 的 `judge --business` 已经是 100，而它的 `iva` 列印的是一个造出来的数
（`subtotal` 1200 → IVA **2830**）。根因是 `derived: {…}` 对象编译器不读，
详见 [round-6](round-6-budget-and-ideentopf.md) 的第一条。改成字段自己的 `formula` 键、
重跑之后实测：

```
subtotal 1200 → iva 192    total 1392
subtotal 2830 → iva 452.8  total 3282.8
subtotal 4470 → iva 715.2  total 5185.2
```

`judge --business` 仍然 100 / good，`verify`、`smoke` 全绿。
**这条提醒的是：一个 100 分的产物也可能在评分看不见的地方印错数字。**
