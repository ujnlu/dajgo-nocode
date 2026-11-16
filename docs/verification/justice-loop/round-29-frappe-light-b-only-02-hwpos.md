# Round 29 · frappe-light-b-only-02 五金店 POS（自评 ≈0.90；无技能改动，两条契约层结论）

> **结论**：这道题是 nocode 的舒适区——一条状态机 + 一个补填对话框 + 两条服务端规则就把 corte-caja 的整个闭环做出来了。verify ok、smoke 8/9（1 条 skip 是规则拒绝第二只开启的抽屉，正确）、judge --url **100**（四视口）、judge --business **100 good**（38/38 proved）。按冻结标准自评 **≈0.90**：D1 10 条全部可演示（「眼睛图标」是文字按钮「查看」，打八折）。首次 URL T0+11m，最终版 T0+21m（中间三次 redomain 都是种子/契约细节）。

## 时间线（T0 = brief）

| 环节 | 时刻 | 结果 |
|---|---|---|
| brief → delivery 冻结 → 载荷 → derive → scaffold | T0+9m | scaffold 首次被 forge preflight 拦：`REQUIREMENT_INTERACTION_GAP`（「搜索模块」leaf 被当命令，载荷没有任何 action）；加了一个真实动作「一键补货采购」（Product → workflow create_record Purchase）后过 |
| 种子回填 → apply → verify | T0+11m | 首次 URL；两次返工：文档 `summary` 只能是行列表、Sale 缺「已取消」态 |
| rollup 排除已取消 → 分页 pageSize | T0+21m | 最终版 URL |
| smoke / judge --url / judge --business / handover | 53s / 54s / 8s / 0s | ok 8/9 / 100 / 100 good / 2 账号 2 披露 |

纯管线时间：brief 1s、derive 1s、scaffold 11s、fixtures 0s、verify 19–24s、preview 3s、smoke 53s、judge 54s ≈ 2.5 分钟。

## 探针实证（管理员）

- corte-caja 列表：顶部搜索框，输入编号后 12 → 1 行；列上有销售数量 / 销售合计 / 报价转换销售数量 / 报价转换合计 / 应有金额 / 实际金额 / 差异；「查看」打开结账详情弹窗（含流程历史）；「导出 PDF (12)」真下载 `结账（Corte de Caja）.pdf`。
- Cerrar Caja：点击 → 不可逆确认 → 「补充必填信息」对话框要求关闭时实际金额 → 填 3000 → 状态已关闭，应有 1,973.28（开启 1,500 + 销售 473.28），差异 **+1,026.72**，结账说明写「⚠ 结账不一致…请核对」。
- Abrir Caja：仍有开启抽屉时被规则拒绝（400 带原因）；关闭后新建 CAJA-…-13 开启金额 800。
- 新销售挂在 CAJA-13：3 × 189 → 小计 567，税额 90.72（16%），合计 657.72；库存扣减。
- 报价「转换为销售」：COT-002 → 自动生成 VTA-…-Q002，来源「报价转换」，挂在当前开启的 CAJA-13。
- 产品列表：不含税单价 / 税额（16% IVA）/ 含税价三列由 `formula` 派生（1,290 → 206.40 → 1,496.40）。
- 库存列表：pageSize 10 → 「1 / 2 · 12」分页控件；客户/采购/供应商同样。
- 新产品表单：独立页 /products/new，10 个字段，页面可滚动。

## 按标准自评

- D1 ≈ 0.98（9.8/10）：唯一折扣是「眼睛图标」——是「查看」文字按钮，不是图标。
- Quality ≈ 0.92：D2 0.90（搜索框在列表工具栏而非「顶部中央」）、D3 0.95、D4 0.95（不一致时记录差异并提示，不拒绝）、D5 0.93、D6 1.0、D8 0.78。
- Final ≈ 0.98 × 0.92 × 1 ≈ **0.90**。

## 契约层结论（进记忆，不改代码）

- **`requireFields` + 补填对话框就是「模态框输入金额」**：`transitions[].requireFields: ["closingAmount"]` 让「Cerrar Caja」先弹不可逆确认、再弹「补充必填信息」收金额，规则在 `afterTransition` 里读 `record.closingAmount` 算差异。上一轮修的「关系字段不能这样收」在这里反过来证明了标量字段这条路是通的。
- **`pageSize` 是可声明的视图键但帮助没写**：默认 20 行才分页，12 行种子永远看不见分页控件；`views[].pageSize: 10` 直接进契约（`entity-list-view.tsx` 读 `view.pageSize ?? 20`）。语料 4,970 个视图 0 个声明过。
- 天花板：`documents[].summary` 只能是 `[{label, field}]` 行列表（verify 的 contract-defects 门会点名）；「眼睛图标」这种逐字 UI 条目不为它改渲染器（见 [[justice-rubric-is-literal-ui-tweaks]]）。
