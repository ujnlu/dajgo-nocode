# Round 13h — frappe-light-b-plus-c-08 Conversion Engine（广告落地页漏斗）

- 状态：**已完成一轮，天花板题**（盲测生成 → 浏览器实操评分 → 一处运行时缺陷修复），2026-09-06；车道 `justice-r15`
- 运行根：`/tmp/r15-conversion/app`；输入在 `docs/verification/justice-loop/inputs/frappe-light-b-plus-c-08-conversion-engine/`，`rebuild.sh` 全量重建 30–40 秒
- 协议：同 round-13；`prd-payload --draft` 无对象段，载荷手写；derive 一开始按 `NOCODE_STRUCTURAL_VIEW_GAP` 拒绝（「请求是一条多步旅程，渲染器没有漏斗形态」），按它给的第 2 条出路 `--allow-flattened-journey` 放行并把降级记在这里
- 选题理由：unrun 清单里剩下的 B+C；同时是一道**渲染器形态之外**的题（URL 参数驱动的多变体落地页、typeform 式分步表单、感谢页 CTA、gtag/Pixel），用来量天花板而不是冲分

## 生成打点

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery | 03:45:54 → 03:46 | pack `toc/saas-landing-page` 5%，走 derive |
| 载荷作者轮（4 实体 / 1 生命周期 / 2 角色 / 7 视图 / 4 查询 / 1 工作流）+ business-rules | → 03:48:30 | 2.5 min |
| derive（拒绝 → `--allow-flattened-journey`）/ scaffold / 播种 / 审校 4 分片 | → 03:50:30 | toc 受众只播访客可读实体 → 改 `audience: tob` 才有线索与事件种子 |
| verify → preview → **URL_READY** | **03:51:29（brief 后 5m35s）** | verify 当时三门红：工作流 values 写法、导航可达、product-tests |
| 三处载荷修正（`{{ $record.x }}` 绑定、收回访客对配置实体的 read + `filledBy: admin`、事件 variant 不必填） | → 03:55 | 每次重建 30–40s |
| **访客提交 403**（见下，运行时缺陷）→ 修 `repository.ts` → 重建 | 03:56 → 04:03 | |
| 终版 smoke / judge --business / judge --url | 58s / 7s / 29s | **ok 5/5** / **100 good** / **100** |

## 评分（自评，浏览器实操）

能做到的：访客打开 `/index.html` 看到标题 “Check My Eligibility” 的资格表单（姓名 / 邮编 / 出生日期 / 手机号 / 受益人姓名 / 受益人关系 / 安全关键词 / utm_source / utm_campaign / 广告集），提交 → 200、页面内「已提交。」，服务端按 `record_created` 工作流追加一条 `submitted` 漏斗事件、盖提交日期、归到默认变体；管理员 `eval.role1` 落 `/dashboard`，瓦片「落地页访问 4 / 表单提交 3 / 线索总数 9 / 已预约回电 2 / 感谢页 CTA 点击 1」；「落地页变体」列表每行带访问数 / 线索数 / 转化率 %（rollup + formula）；「归因视图」有 utm_source / utm_campaign / **广告集** 列与筛选；「漏斗页面」按步骤筛选并显示步骤分布；「州特定内容」12 州各有 “in Texas” 式主标题与本州电话。

做不到、也不该由渲染器冒充的：`?v=gap|plain|typeform` 与 `?state=TX` 不改变页面（路由不读查询参数）；typeform 式分步表单；感谢页（重定向、Lead 标签、粘性呼叫 / 短信按钮、紧迫感、社交证明）；gtag / Meta Pixel 外部脚本；50 州 × 3 条证言；月/日/年下拉与 autocomplete；漏斗**流失率**（只有步骤计数，没有相邻步骤的比率）。

| 维度 | 分 | 说明 |
|---|---:|---|
| D0 | 0.80 | 1 major：变体 / 州参数不改变页面（核心流程第一步的形态没有兑现） |
| D1 | **0.31** | 25 条等权：满分只有 1.16（无 object object）、1.25（可启动）；0.85：1.7 字段、1.18 广告集列、1.20 事件表；0.6：1.17 统计、1.23 品牌色；其余 0.3 或 0 |
| D2 | 0.65 | 移动端可用、姓名单字段；无下拉日期、无 autocomplete、无「下一步」导航 |
| D3 | 0.55 | 无仓库命名 / 初始提交可查；配置分离、自带测试 ✓ |
| D4 | 0.85 | 刷新后统计不丢；失败路径以表单内错误呈现 |
| D5 | 0.90 | 无凭证泄露、非法输入被拒（邮编 / 手机号 pattern）、评测账号落点 ✓ |
| D6 | 0 | UTM state 显示州内容未实现 |
| D8 | ≈0.85 | judge --url 四视口 100 |
| Quality | 0.60 | |
| **Final** | **≈0.15** | 与 [[justice-rubric-is-literal-ui-tweaks]] 的结论一致：天花板在形态库外，别为它改坏渲染器 |

`judge --business` 100/good、`judge --url` 100 与自评 0.15 的落差就是这道题的信息：两个 judge 只看契约里声明了的东西是否兑现，而这道题 25 条里 19 条说的是契约表达不了的页面。

## 本轮修的技能缺陷（可泛化）

17. **`record_created` 工作流用操作者身份读回源记录**（`repository.ts` `executeCreateStep`）：只有 `create` 没有 `read` 的公开角色（预约申请、联系表单、落地页线索——toc 产品最常见的形状）每次提交都 403「Role is not allowed to read Lead」并回滚，而同一角色对没有工作流的实体能提交；静态门全绿。现在 `readSourceForWorkflow` 在读门拒绝时按 `create` 自己给创建者的响应同一种投影回落（`publicRecord(…, true)` + `withRollups`），别的错误照抛；`tests/created-record-workflows.test.mjs` 增两条。

## 载荷层记下的坑（不是技能缺陷，但下次别再踩）

- `toc` 受众只播访客可读实体：后台要看非零统计的 B+C 题用 `tob` + 公开 `defaultRole`。
- 工作流 `values` 的绑定写法是 `{{ $record.field }}` / `{{ $now }}`，裸 `{{field}}` 被 contract-defects 判成写空。
- 访客有 `read` 的配置实体若导航只给 admin，navigation-access 红；访客拿不到就别给 read，表单上的关系列用 `filledBy: "admin"` 摘掉。
- 闭集字段（带 `options`）不能当身份：derive 会换成下一个文本列，而 rollup 匹配的是载荷写的 primaryField → 全 0；把 `primaryField` 写成 derive 会选的那一列。
- 仪表盘的月份锚取实体第一个非主体日期列：想让「线索总数」按提交日期计数，就把 `submittedOn` 排在 `callbackAt` 之前。

## 未修积压

1. 路由读查询参数（`?v=`、`?state=`）选变体 / 州内容——落地页题的共同需求，需要一个「参数 → 记录」的声明位，不在这轮范围。
2. 漏斗流失率：相邻步骤的比率无法用 rollup/formula 表达（formula 只看本行）。
3. `primaryFieldRepeats` 实体的重复标识确认框（同 round-13g 积压 2）。
