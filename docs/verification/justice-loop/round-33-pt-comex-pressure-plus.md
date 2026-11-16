# Round 33 — PT COMEX 巴西进口清关业务管理系统（pressure-plus）

**Final 0.8384** ｜ D1 0.9095 × Quality 0.9219 × D0 1.0
`judge --url` 100（零 finding）｜ `verify` ok ｜ `smoke` ok ｜ `judge --business` 25 / disqualified（655/846 proved）

语料里**最大的一份**：70k 字 PRD、46 条验收标准、8 个角色 8 条落点、17 个状态域、
一整章字段字典。之前和 NightPOS 一起被判「超预算」。

结果是三份压力题里分最高的一份——**PRD 越详细，载荷越好写**：§11 的字段字典、§7 的状态模型、
§14.1 的导航域、§16.1 的 46 条验收标准，四样加起来几乎就是一份可以照抄的规格。

## 一次过

18 实体、19 视图、8 角色，**derive 与 scaffold 各一次过**，scaffold 14.6 秒。
前四轮攒下的形状（`roles` 包装形、`relationEntity`、`transitions` 属于 status 字段、
`colorTokens` 用 `token`、`highlightWhen`、协议落点路由）这一轮全部一次写对。

两个新遇到的 derive 闸门：
- **`NOCODE_EXTERNAL_API_UNSUPPORTED`** —— PRD 点名要对外 HTTP 接口，而这个产品只有 tRPC 一个
  入口。用 `--allow-trpc-only-api` 重跑并在交付说明里写明未实现，这是闸门自己给的两条出路之一。
- **`NOCODE_OWNERSHIP_SCOPE_MISSING`** —— 「销售默认仅查看本人负责的客户」。闸门的 `doNot` 写得
  很清楚：**不要**给共享目录加 `scope: "own"`，种子行的 `_ownerId` 是 `system-initial-data`，
  那样交付的是一张空列表加一片绿灯。这一条如实记为缺口，没有为了消音而改坏产品。

## 走错的一步：run root 是同伴的

`jt-comex` 里已经有 25 个手写页（含 `case.tsx`），是同伴早先跑这题留下的。
`derive` 报 `RUN_IN_PROGRESS` 才发现。换到 `jt-comex2` 重跑，没有覆盖同伴的工作。
**教训**：`justice-apps/` 下的 run root 不是空地，动之前先 `ls`。

## 服务端十条规则（17 条测试）

| 验收 | 规则 |
|---|---|
| AC-03 | 已生效清单改数量/金额/类型被拒，只能置为「已被新版本替代」 |
| AC-05 | 清单里任一行处于待补资料/待核实/无法确定/认证缺失/高风险阻断时**建报价被拒**并列出行号；业务单的风险阻断标记同样拦 |
| AC-09 | 报价必须绑清单版本、码头方案与汇率快照，缺汇率直接拒 |
| AC-11 / 15 / 43 | 已批准/已发送/已接受的报价改价格相关列被拒，提示生成新版本；只改内部备注不拦 |
| AC-12 / 13 | 建正式订单时校验报价必须「已接受」**且**带确认人与证据 |
| AC-22 | 存在阻断记录时回录提柜被拒 |
| AC-23 | 订单归档时回溯柜→清关→配送，仍有未签收则拒 |
| AC-24 | 第三方代付自动打风险标记，同名付款**显式写 `false`** |
| — | 报价/业务单/清单/订单四条状态路径逐条校验，跳步被拒 |

AC-24 那条踩了个小坑：第一版用 `mismatch === (input.payerMismatch === true)` 做「没变化就不写」，
同名付款时字段留空（`undefined`），而「没标风险」和「没算过」在界面上长得一样。改成严格比较，
两种情况都显式落库。

## 八个账号八条落点

协议表给了八行，每行一个落点：`/admin`、`/workbench/approvals`、`/business`、
`/communications`、`/products`、`/quotes`、`/logistics`、`/finance`。
逐字兑现后**实测八次登录全中**，导航按角色从 19 条收窄到 5 条。

## 打点

| 阶段 | 耗时 |
|---|---|
| 命令内累计 | 约 5 分钟 |
| `scaffold`（18 实体 19 视图） | 14.6s |
| `judge --url` | 约 1m50s |
| 18 个实体的 `fixtures --apply` | <1s |

## 主要缺口

| 判据 | 分 | 理由 |
|---|---|---|
| AC-04 商品库复用与 AI 候选 | 0.6 | NCM 库有版本与有效标记、商品行记来源四态；真实 AI 调用与官方 Classif 校验不在这条链路的范围内 |
| AC-02 清单 Excel 映射 | 0.7 | 出厂导入控件收 csv/xlsx，映射预览与批量改错未逐步实测 |
| AC-07 官方数据源与可解释排名 | 0.7 | 码头方案带来源版本、报价 ID、时间与有效期；Comex Stat 与四家船司当日报价未接 |
| D4.5 外部源降级 | 0.7 | ETA 来源含「人工回录」、延误原因必填；接口失败的显式降级流程未实现 |
| D5.1 行级作用域 | 0.85 | 八个角色的实体授权与导航收窄实测有效；「销售只看本人客户」按闸门的 `doNot` 未强行加 scope |

`judge --business` **655/846 proved（77%）、191 needs-ai**，仍是 disqualified——
这个数在 70k PRD 上没有可比性，且按既有标定，绑再多收据也搬不动 workflow 家族里那些
`contractKeys` 缺 `action:` 的行。测一次、记下来，不追。

产物：`docs/verification/justice-loop/runs/pt-comex-pressure-plus/`
