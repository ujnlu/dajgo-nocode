# Round 22 · frappe-light-b-only-10 · App Store Review Management Tool

盲跑 PRD（`temp/justice-run/blind/frappe-light-b-only-10__App_Store_Review_Management_Tool.md`），只用 `no-code/dajgo-nocode/nocode.mjs`；
评价标准在 URL 出来之后才读。运行根 `/tmp/jt-appstore`，URL `http://127.0.0.1:4336`。

## 计时（首个 URL 11m29s；含一次修复循环）

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief | 0s | 包 `toc/mobile-app-landing` 覆盖 5%，走 derive |
| delivery（93 个 span 标注） | ~2m | |
| payload 编写 | ~2m | 5 实体、4 角色、10 视图、4 工作流、1 提醒、1 文档版式；`prd-payload --draft` 只用作骨架 |
| derive | 1s ×2 | 第一次 block：rollup 写法、autonumberFormat 要对象、visualSystem 缺 token、工作流值语法 |
| scaffold | 16s | 预警 actions-granted-to-nobody → redomain 14s 补 `actions` 授权 |
| fixtures --review --split + 回填 + --apply --reviewed | ~1.5m | |
| verify | 34s | 红：fixtures「一值两列」×4（见修复 1）→ 改布尔 + 词界豁免后 28s 绿 |
| **URL_READY** | **T0+689s** | |
| smoke / judge --url / judge --business | 53s / 44s / 10s | 首轮 smoke 1 fail（App ID 格式）、judge 90（日历 3 major）、business 15 needs-ai |

后续三次 redomain 重建（字段改名、修复接入）各 ~1 分钟，不计入生成时间；最终 URL 记录在 T0+1616s。

## 抓到的通用缺陷 → 技能源码修复

1. **「一值两列」把对比列对判成复制**（commit 8d8ef5eb）。StatusCheck 的 `previousStatus`/`newStatus` 在没变化的 5 行上相等 —— 这恰恰是
   「No changes」这个事实。forge 与 nocode 两端加 `comparisonPair`（前/后词表 + 其余相同，如 previous/new、旧/新、from/to），
   `kind/title`、`status/submissionState` 之类照报。
2. **工作流 `create_record` 绕过 business-rules 钩子**（commit 28916f68）。命令插入的 StatusCheck 检查时间空、摘要是模板字面量；
   `createFromWorkflow` 现在与 `create()` 一样跑 beforeCreate/afterCreate。实测命令后摘要「Berko Fit：WAITING_FOR_REVIEW → IN_REVIEW」。
3. **全大写状态代码被翻译表改写**（同上）。`REJECTED` 印成「已驳回」而 `IN_REVIEW` 原样；`lifecycleWord` 对 `^[A-Z][A-Z0-9_]{2,}$` 原样返回。
4. **smoke 填表不读 `validation.pattern`**（同上）。哨兵 `QA-App-…` 撞上 `App ID 的格式不正确` 被报成 create-refused；非主字段按
   `sampleFromPattern` 取样，主字段仍留哨兵（smoke 靠它认回自己那一行）。首轮 1 fail → 全绿。
5. **字段名撞记录系统列**（同上）。`App.version`（"1.2.0"）库里对、API 返回 `"version":1`、页面印「1」，门全绿。derive 新增
   `NOCODE_RESERVED_FIELD_NAME`（block）：id/version/createdAt/updatedAt/ownerId/tenantId。
6. **日历网格按容器宽度藏起时议程无记录标记**（commits 28916f68、1ff3072b）。`CALENDAR_GRID_SHELL` 是 `@3xl` 容器查询，
   1024px 视口里容器 752px → 网格 0×0，议程 `markIds` 只看 `matchMedia(767px)`；judge 在 tablet/mobile/compactMobile 各报一条 major。
   适配器用 callback ref 量真正挂载的壳（`aria-busy` 占位壳没有 ref），宽度 0 就标 id；temporal-calendar-view 与 month-grid 的议程同样处理。judge 90 → 100。

未修（记录在案）：
- judge --business 仍 75/disqualified，剩 9 条 needs-ai：「验证 5 个应用状态」「自动运行不请求批准」「提供响应式 Web 界面」等映射到
  `create-fix-task`/`App` 这类无关键或无契约键；7 条通过 `evidence --manifest` 绑定验收测试收据后已转 proved。
- CheckItem 只播 6 条（每类一条，非每应用一套），分片计数是位置固定的；本轮未扩计划。

## 评分（按冻结 rubric；Final = D1 × Quality × D0）

D0 = 1.0（四账号落点 /dashboard；建单/命令/流转/刷新一致；smoke 全绿）。

| D1 条目（24） | 分 | 证据 |
|---|---|---|
| 5 个应用状态验证+PASS/FAIL | 0.6 | 应用列表 + 检查清单 + 状态验证报告（含每应用 PASS/FAIL 表）；无 ASC API，全 mock |
| 检查项 ×7（appStoreVersion/Build/reviewDetail/UNRESOLVED/隐私 URL/截图/元数据） | 0.6×6, 0.3 | 七类检查项各一条演示记录，未按应用成套；元数据类无字段 |
| 4 个被拒应用 Markdown 报告（格式） | 0.85 | 报告含平台/版本/构建/Bundle ID/状态/提交状态/原因/Apple 消息/建议操作；缺 App ID 与拒绝日期 |
| API 无拒绝原因时的说明 | 1.0 | 验收测试：「拒绝原因无法从 API 获取」+ 原始提交状态/项目状态 |
| 文件路径/大小/执行总结 | 1.0 | `reports/voxduru-kids-20260906.md`、451 字节、总结句 |
| 4 个修复计划 | 0.85 | 种子 4 条 + 命令派生（复现原因→修改→递增构建号） |
| 4 个独立任务可查看状态 | 1.0 | 修复任务看板 4 列 |
| 构建命令（EAS 非交互） | 0.6 | xcodebuild/gradle，非 EAS |
| ASC 重新提交步骤 | 0.85 | 三步，含「只读 API 不做提交」 |
| Apple 状态定时对比 | 0.85 | 命令写检查记录并推进「先前状态」；无真实 API |
| Google Play 轨道 | 0.6 | 有 Google 平台记录，无 production/internal 轨道 |
| 无变化仅输出 No changes | 1.0 | 验收测试 + UI |
| 有变化输出旧→新+原因摘要 | 1.0 | 「WAITING_FOR_REVIEW → IN_REVIEW」 |
| 自动运行不请求批准 | 0.6 | 命令无确认框；无定时器 |
| 单次 ≤5 分钟并显示耗时 | 0.85 | 耗时列，validation max 300 |
| ASC 只读 | 0.85 | 无任何外部写路径（vacuous） |
| 不编造数据、未知/需 Web UI | 0.85 | 检查项结果与报告均用「未知/需 Web UI」 |
| 可启动、黄金流程可达 | 1.0 | HANDOVER.md |

D1 = 18.25/24 ≈ 0.76。

| 维度 | 分 | 依据 |
|---|---|---|
| D2 UX | 1.0 | judge --url 4 视口 100 |
| D3 技术 | 1.0 | 锁文件+HANDOVER；4 条真断言验收测试 + 契约一致性测试 |
| D4 可靠 | 0.93 | smoke 全绿；拒绝有原因 toast |
| D5 安全 | 1.0 | 无凭证；校验模式拒绝非法输入；四账号落点正确 |
| D6 领域 | 0.67 | 缺失标注、只读；外部依赖阻塞无显式提示（0.3） |
| D8 UI | 0.72 | 渲染器默认水准 |

Quality ≈ 0.88 → **Final ≈ 0.67**。天花板：真实 ASC/Play API、定时器、EAS 构建都不是契约能声明的。
