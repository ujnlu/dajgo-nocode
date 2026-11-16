# Round 16 · Cotações ECar — 汽车零件报价系统（葡语，complex-saas-10）

盲测：只读 `temp/justice-run/blind/` 的题面，评分标准在 URL 出来之前没有读过。

## 打点

| 阶段 | 时刻 / 耗时 |
|---|---|
| brief | 02:54:50 |
| 载荷作者回合 + derive ×2 | 02:57:15 → 03:01:55 |
| scaffold | 8s |
| fixtures --apply / --review / 审校 / redomain ×2（primaryFieldRepeats、codigo 主字段） | 03:02:03 → 03:07:28 |
| verify #1 | 21s |
| preview 就绪 | 4s |
| **URL_READY** | **03:07:53（brief 起 13 分 03 秒）** |
| smoke | 73s，5/5 pass |
| judge --url | 31s，**100** |
| judge --business | 75 / disqualified（2 条 needs-ai） |
| 证据测试 + evidence + smoke 复跑 + verify | 约 4 分钟 |
| judge --business #3 | **100 / good，39/39 proved** |

## 产品

六张表：Cidade、Fornecedor、Cotacao（每城独立编号 `MAC-COT-0001` / `PIR-COT-0001`）、ItemCotacao、
CalculoMargem（`margemEcar` 是 formula 列，只读；`valorAprovado` 可编辑）、Usuario（TI 管理，
首登改密）。四个角色：gerente、vendedor（按城市 tenant，`subject: { entity: Usuario, tenantField: cidade }`）、
ti、admin。规则：轮胎目标毛利 20% 其余 30%、行项供应商必须与报价同城、业务员只能在自己城市建报价。

API 探针（真实 tRPC）：新建 PIR 报价 → `PIR-COT-0008`；业务员只看到本城；跨城供应商被拒；
毛利算式与批量动作与计算器全部对上。探针造的行已按「先删引用行再删被引用行」清理，PIR 编号回到 0001–0007。

## 这一题改掉的技能缺陷

1. **`autonumberFormat.scope` 是共享计数器，不是按值分组**。新增 `scopeBy: "<field>"`：每个字段值一条
   序列，关系值按目标行归一（种子写名字、表单写 id，两种拼法同一个分区）。之前同一城市第二条报价拿到的
   是全局序号；更早一版还因为拼法不同产出了重复的 `PIR-COT-0001`。
2. **按行授权表达式比的是原始字串**。`record.cidade == user.tenantId`：经理从表单建的报价把城市存成 id，
   业务员的租户从种子账号读出来是城市**名**，同一城市的两条记录一条看得见一条看不见，页面上没有任何
   东西会说出这件事。`allowed()` 在原始比较不成立时把行与身份两侧都换成目标行的身份再比一次；
   `scopeConflict`（create 路径直接问的那条）身份侧同样归一。ECar 的证据测试从「业务员列表为空、
   本城建报价被拒」变为全绿；范围/租户回归 52/52。
3. **通知探针跨 reload 丢状态**（见 round-17）：本产品是 A/B 的对照臂 —— 修前 asked=false，修后三项全真。
4. **观察封印会作废 smoke 入账的收据**：换掉 app 里的 `repository.ts` 之后，四条 authorization 需求从
   proved 回落到 needs-ai（门探针的 allowed/denied 收据随封印失效）。这是设计如此，不是缺陷 ——
   改了 app 输入就要重跑 smoke；本轮照做，收据回来，39/39。

## judge --business 从 75 到 100

两条 needs-ai：「业务员按城市权限操作」（authorization，要 allowed/denied 收据）和「Margem Ecar 只读、
批准价值可编辑」（invariant，要 counterexample-refused + success-persisted）。一支
`city-and-margin.acceptance.test.ts`（SAVEPOINT 隔离，4 条用例）绑定两条；smoke 复跑把门探针收据入账。

## 自评（Stage2 Schema 1.9）

D0 = 1.0。D1：多城隔离、每城编号、目标毛利、同城供应商、批量标记已购、计算器、TI 用户管理与首登改密
全部兑现；「Marina 跨城授权」以 `cidadesExtras` 多选表达，但读范围只认主城（跨城需要授权表达式支持
多值，本轮未做）。D1 ≈ 0.80。Quality：D2 0.9 · D3 0.85 · D4 0.8 · D5 0.9 · D6 0.85 · D8 0.8 → ≈ 0.85。
**Final ≈ 0.68**。
