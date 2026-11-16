# Round 30 · RoseSMS V2（土耳其语）—— 与 round-24 / round-27 重复的一次盲测

这一题在我起 brief（03:19）时上游还没有它的文档；同一小时内两个同伴分别交付了 round-24 与
round-27，并在 `temp/justice-run/claims/` 认领。本轮保留是因为它逼出的两处技能改动
**与 round-27 的同伴撞车**，值得把合并决定记下来。

## 打点

| 阶段 | 时刻 / 耗时 |
|---|---|
| brief | 03:19 |
| delivery（交付形态 span 标 server）/ 载荷 / derive | 03:19 → 03:31 |
| scaffold ×2（第一次误删 app 目录后 `--restart`）、redomain（`url` 必填列无种子来源） | 03:33 → 03:40 |
| 审校 / --apply --reviewed / 规则 / tsc | → 03:52 |
| **URL_READY** | **03:52:51（brief 起 33 分钟，其中约 20 分钟是技能改动）** |
| smoke | 60s，5/5 |
| judge --url | **100**，零 finding |
| judge --business | 50 → 75（16 条 `integration.sms` 阻塞 → 声明集成后可执行；15 条 capability 收据绑定） |
| 剩余 | 1 条 needs-ai：「整体布局：基于现有 Python 项目…响应式」—— 无契约键可映射，结构性不可证 |

## 产品

Customer（信用限额 / 余额 / 激活-停用状态机）、Sms（`len(icerik)` → 分段 → 信用三条 formula 列，
`2 kredi ve üzeri` 确认勾选）、ApiProvider（凭证记录）、`integrations: sms` + `record_created → notify`
（未配置环境变量时 mock 适配器入 outbox，可演示）。API 探针：超额度拒绝、短信 1/2 信用扣减、
未确认拒绝（Bu mesaj 200 karakter, 2 segment: 2 kredi düşecek…）、停用用户拒绝、用户只见自己。

浏览器探针（Playwright）证实撰写页**实时**预览：`Merhaba` → 7/1/1，200 字 → 200/2/2，320 字 → 320/3/3。

## 撞车与合并决定

本分支为「消息编写区实时显示字符数、分段数、信用」做了：`shared/formula.ts`（求值器搬到两端共享，
加 `len/ceil/floor/round/abs/min/max/if`）、`FormulaPreview` 结构件接进 4 处表单、客户端契约投影带
`formula`。同伴的 round-27 在同一小时做了同一件事：函数进 `formula-fields.ts`、客户端求值器
`client/.../formula-preview.ts` 内联到 `entity-form.tsx`，外加 `requiredWhen`（「未确认前不得发送」
成了契约键）。合并时**整体采用上游实现**，撤回我方 2 个新文件、4 处接线和 5 条测试的暂存导入；
四个冲突文件全取上游。理由：上游多一个 `requiredWhen` 且已被同伴的产品实测，两份求值器只能留一份。

## 本轮真正留下的技能改动

- 通知探针的 spy 跨 reload 保留 asked/permission（见 round-17）。
- 按行授权表达式与 `scopeConflict` 的身份归一（见 round-16）。
- `fixtures`：一个 `required` 的 `url` 列会以「relation to an entity with no seeded records」的**错误诊断**阻塞播种
  —— 本轮以 redomain 绕开，诊断文案未修（候选）。
- `extend` 接受 `workflows` 却不接受 `integrations`，而 `notify` 步骤离不开集成 —— 本轮以 redomain 绕开（候选）。

## 自评

D0 = 1.0；D1 ≈ 0.85（信用/分段/确认/停用/报告全部兑现，真实 API 发送为 mock outbox）；
Quality ≈ 0.85；**Final ≈ 0.72**。同伴 round-27 的自评 0.768，量级一致。
