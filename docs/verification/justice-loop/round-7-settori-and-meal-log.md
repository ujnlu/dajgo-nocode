# Round-7 · Settori 管理后台（tr-TR）与 餐饮记录（ko-KR）

两道都是小题，选它们是为了问两个不同的问题：**最小的请求这条流水线交付得怎么样**，
以及**日历作为落地页的产品会怎么样**。两个问题各抓到一条真缺陷。

| | frappe-light-b-only-07 Settori | frappe-light-c-only-07 餐饮记录 |
|---|---|---|
| URL | `http://127.0.0.1:4330` | `http://127.0.0.1:4316` |
| 形状 | 单实体、软删除、5 个视图 | 2 实体、日历落地、行级归属 |
| `verify` / `smoke` | ok / ok | ok / ok |
| `judge --business` | 75 / disqualified（2 条） | 75 / disqualified（**1 条**） |
| `judge --url` | **90，只有 1 个 finding** | 90 |
| semanticProof needsAi | 3 → 2 | **1**（七道题里最少） |

## Settori 抓到的：故意写成空的探针文件被读成「测挂了」

生成器在「这份契约里没有可以走完一条关键路径的形状」时**故意**只写注释和 `export {}`
——它自己的头两行就说了理由：「一条恒真的断言比没有断言更坏」。而 vitest 默认把
「文件里没有 suite」当失败。

一份单实体、单角色（read/create/update，没有 delete、没有 `access: "*"`）的后台因此被
`verify` 拦死，报的是 `No test suite found in file …` —— 一句读起来像生成器坏了的话。
更贵的是连带：同一个产品的 `contract.conformance.test.ts` 里有 **7 条真断言**，
它们也跟着一起没跑成。改为 `--passWithNoTests`，并把「数不出条数」和「N 条全过」分开说：
空探针不是失败，但也不是证据。

真正该修的是上游那三段探针的入选条件太窄（`unrestricted` 只认 `access: "*"`），
那是另一件事，没做。

### 还学到一条：请求点名了字段名，就用它自己的词

`列表只显示 active=true 的记录` 这条需求判不过，是因为我把字段起名 `durum`（土耳其语
「状态」），而请求 §3 逐字给了 `name` 和 `active`。改回请求自己的名字之后那条直接
proved。这不是为过门改产品——请求本来就写了。

## 餐饮记录抓到的：日历拿到了它画不出来的行动词

`MANAGED_COLLECTION` 回答的是「这是一批由人维护的记录吗」，而补齐动作把它当成了
「这个面画得出全部四个动词吗」——两个问题一个答案。日历按天画格子，格子里是条目不是行，
渲染器没给条目挂编辑和删除；补齐却把 `update`/`delete` 填了上去，`smoke` 逐条报
`control-absent`：「契约授予 diner update 而 history 声明了它，页面上却没有这个控件」。

**这正是那个文件自己注释里说要避免的「凭空多出来的按钮」**（原话：`A missing button
costs a repair round; an invented one ships`），只不过这一次是它自己造的。日历是这道题的
落地页，两条 finding 把整趟 smoke 判成 blocked；摘掉行动词之后 smoke ok，
日历照旧收到 `create`（在某一天上新增一条是日历讲得通的动作）。

只摘量过的那一个：`BookingView` / `BookingGridView` 是同族日期网格，很可能一样，
但没量过——写在注释里而不是顺手加进去。

## 这两道题上踩到、按流程解决的三件事

1. **请求自己列的两个字段在这个渲染器里是重复的。** `restaurantId` + `restaurantName`
   是请求的设计（它那套栈没有 join），而这里关系芯片本来就印目标名字，两列并排会在每张卡
   上把同一个名字印两遍 —— `fixtures` 判据读出来就是「一个值抄进两列」。留关系、去副本，
   交付说明写清。
2. **`redomain` 换了主字段之后必须 `--apply --replan`。** 否则关系链接还指着旧标识，
   报 `FIXTURE_PLAN_INVALID: unknown source record`，而且它会一路数到「第 4 次」才提示换招。
3. **一次 smoke 全红是 dev server 死了，不是产品坏了。** 机器上当时 17 个 tsx/vite、
   内存只剩 4G；清掉四个跑完的 run root 立刻恢复。`persona-unbound` 在服务器已死时读起来
   和「门坏了」一模一样 —— 和之前那条 429 是同一族的误导，而这一族至今只修了 429 那半。

## 日历默认打开本月，而默认种子在上个月

餐饮记录的日历是核心页，这一条因此第一次变成产品级问题（POS 上它只是 `judge --url`
的三条 `emptyState`）。这一轮在**产品侧**解决：评审分片里把 `eatenAt` 移到本月。
生成器侧的修法此前试过一次并撤回了——那一档的走法是刻意的，见
[round-5](round-5-pos-and-coach.md) 的第 3 条。

---

## 七个产物现在在哪、怎么起

`/tmp` 不是安全存放处（这个仓库自己的记忆里就有一条「同伴测试清理会扫掉 /tmp scratch」，
而本轮结束时八个预览端口确实全部变成 000）。所以 run root 已经搬到
`/home/ubuntu/lhs/dajago/justice-apps/`，并在 `/tmp` 留同名符号链接。

**为什么要留那个链接**：直接把 run root 搬走会让它起不来 —— 实测搬过去之后
`preview` 打印 `Server running on http://localhost:4311/`，进程随即消失，端口不答。
产物里缓存着 `/tmp/...` 的绝对路径（`selection.json`、`brief.json`、vite 的依赖缓存），
搬家之后那些路径指空。符号链接让数据待在 /tmp 之外，而每一条缓存下来的绝对路径照旧解析得到。
`rm -rf /tmp/jr-*` 删掉的是链接，不是数据。

| run root | URL | 登录标识 | 口令 |
|---|---|---|---|
| `jr-pos` 五金店 POS | <http://127.0.0.1:4311> | `eval.role1@example.test` | `EvalOnly!2026` |
| `jr-inc01` 事件管理 | <http://127.0.0.1:4312> | `eval.admin@incident.example.test`（另有 security / assignee / reporter 三个） | `EvalOnly!2026` |
| `jr-coach` 训练计划 | <http://127.0.0.1:4313> | `eval.role1@example.test` | `EvalOnly!2026` |
| `jr-budget` 预算应用 | <http://127.0.0.1:4314> | `eval.owner@budget.example.test` | `EvalOnly!2026` |
| `jr-idea` 想法池 | <http://127.0.0.1:4315> | `eval.role1@example.test` | `EvalOnly!2026` |
| `jr-sect` Settori | <http://127.0.0.1:4316> | `eval.role1@example.test` | `EvalOnly!2026` |
| `jr-meal` 餐饮记录 | <http://127.0.0.1:4317> | `eval.role1@example.test` | `EvalOnly!2026` |

七个都实测过：`/login` 200、`evalSignIn` 换得到票、按票读得到行（POS 的
`subtotal 1200 → iva 192` 也一并复核了）。端口是 `preview` 自己挑的，重启后可能变；
每个 run root 里的 `HANDOVER.md` 是交给评审的那一份。
