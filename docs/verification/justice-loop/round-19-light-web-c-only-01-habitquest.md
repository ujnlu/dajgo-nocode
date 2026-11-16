# 第 19 轮 · light-web-c-only-01 HabitQuest（多语言习惯追踪游戏化应用）

- 盲跑：只读 PRD（第 4–5 个 `====` 之间），URL 就绪后才读标准
- 选题理由：未跑过、未被占用；四语切换 + RTL、XP/等级/解锁、图表、前 10 排行 —— 正好压在渲染器的语言层、图表层和 business-rules 钩子上
- 运行输入：`runs/j19-habitquest/{prd.md,decision.json,payload.mjs,payload.json,plan.mjs,business-rules.ts,business-rules.test.ts}`

## 生成打点（brief 03:19:52 → preview 03:34:51，15 min，含 4 轮 derive 与手写计划）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery | 03:19:52 → 03:23:10 | 包 `toc/app-promo-portal` 只盖 5/130 个名词 → 走 derive；delivery 第一次被拒（`other` 用途不能带模式），改成只有 delivery/authority 用途带 `server` |
| 载荷作者轮 | → 03:25:55 | 5 实体（Habit / Completion / Player / Reward / HealthEntry）、2 张 Chart 视图、3 张 Dashboard、`translations` 三套（ar/fr/es）、`languages` 四门、粉紫暗色 visualSystem |
| derive ×4 | 03:25:56 → 03:30:07 | #1 `defaultRole` 要写进 `roles` 包装 + `languages` 缺席；#2 字体栈要带回落、工作流建的 Completion 缺 required 日期、`charts` 只有 `Chart` 视图会画、11 条模块无承接；#3 **RTL 门拒绝**「请求点名阿拉伯语而 locale 是 en-US」——`translations` 里明明带着 ar-SA 全套标签 → 技能修复 1；#4 ok |
| scaffold / fixtures | 03:30:29 → 03:30:38 / 03:30:38 | fixtures 被挡：Player 3 条只有 name 一列相同 → 手写计划 |
| redomain（Habit/Completion 加 player 关系、`me` 查询）→ 手写计划 → 播种 | 03:31:55 → 03:32:55 | 8 习惯 / 104 打卡（30 天）/ 2 玩家 / 6 指南 / 30 天健康日志；Alex 436 XP = 3 级 91% |
| business-rules.ts | — | 打卡盖日期/XP/玩家；每次打卡重算习惯次数、玩家 XP/等级/进度并解锁等级已到的指南（150 XP 一级）；暂停的习惯拒绝打卡 |
| verify / preview | 03:34:33 / 03:34:51 | 一次过 |

## 技能修复（worktree `justice-r14`）

1. **RTL 门认 `translations` 里的 RTL 标签集**（`derive-domain.mjs`）：`main.tsx` 按选中的语言设 `dir`、`localized-contract.ts` 换整套标签，四语请求默认 en-US 并不丢方向；空表仍算丢。
2. **模块门认视图级 `requestTerm`；声明了 `translations` 的产品「多语言切换」算出厂**（`module-coverage.mjs`）：英文界面、中文请求，「进度分析」永远包含不进「Progress analytics」。11 条无承接 → 0。
3. **图表日期轴按跨度分桶**（`chart-series.ts`）：30 天的「每日完成数量」原来是两根月柱、「月度情绪趋势」两个点；≤62 天按天、≤400 天按周、再长按月。
4. **日期轴保留最新 62 桶、饼/环图图例带百分比**（`chart-view.tsx`）：`slice(0,12)` 在升序序列上留的是最旧 12 天，删掉的是本周；「环形图显示百分比」原来要读者自己做除法。
5. **8 个模板组件改读本地化契约**（forge `templates/web-db-user`）：`own-password-security` / `sensitive-operation-security` / `schedule-calendar` / `actor` / `entity-form` / `record-fields` / `lifecycle-stepper` / `transition-input` 从 `@/contract` 读 `locale`，切到阿拉伯语后「Change my password」「+1 more」仍是英文；实测切换后残留拉丁文只剩种子数据。
6. **smoke 删除判据认「被按下的记录离开页面」**（`smoke.mjs`）：30 条记录一页 20 行，删一条后仍 20 行，服务端 200 且真删了，原判成「点了没反应」。

测试：`interface-direction`(+1)、`module-coverage`(+2)、`chart-series`(+1)、`smoke-flows`(+1)；读那 8 个模板文件的 forge 测试族 304/305（那 1 条 `lifecycle-vocabulary-coverage` 在本次改动前就红：状态词表缺 ru/pl，与本次无关）。

## 门链（最终）

| 门 | 结果 |
|---|---|
| verify | ok ×5（每次补丁后重跑） |
| smoke | ok · 10 项 · 4 of 18 flows（匿名读、习惯增改、指南改、健康日志删、跨上下文读回；打卡创建 skip：哨兵撞上「暂停的习惯不能打卡」这条规则，是规则在工作） |
| judge --business | **100 / good** · proved 73 · needs-ai 0（`evidence` 把 `business-rules.test.ts` 绑成 success-persisted 收据；注意顺序：evidence 重跑会撤销 smoke 存的收据，先 evidence 再 smoke） |
| judge --url | **100**（desktop / tablet / mobile / compactMobile；320px 三页无横向溢出；去掉只有两行的 Player 列表页后 whitespace major 消失） |
| 规则测试 | vitest 3/3（打卡盖值与重算、150 XP 升 2 级解锁 L2 不解锁 L3、暂停拒绝与删除回落） |

## 评分（按 Stage2 Schema 1.9 / product-ui-score 1.2.0，浏览器实测）

**D1 = 10.7 / 13 = 0.823**

| 条目 | 分 | 依据 |
|---|---|---|
| 1.1 四语切换 | 1 | 侧栏下拉四项（English / العربية / Français / Español），标签、导航、指标、查询口径全翻 |
| 1.2 方向适配 | 1 | ar → `dir=rtl` + 阿拉伯数字月份，其余 ltr |
| 1.3 习惯列表与复选框 | 0.7 | 列表 + 每行「Check in today」命令，不是复选框；可重复打卡 |
| 1.4 打卡后 XP 增加 | 1 | 436 → 440，进度 91% → 93% |
| 1.5 XP 累积升级 | 0.85 | 规则测试证明；评审需再打卡 ~3 次到 4 级 |
| 1.6 解锁奖励 | 0.85 | L2/L3 已解锁（3 级），到 4 级解锁饮食计划；规则测试证明 |
| 1.7 顶部进度条与已解锁展示 | 0.6 | 仪表盘三张指标卡（等级 / XP / 进度 %）+「已解锁指南」列表，没有顶栏进度条 |
| 1.8 仪表盘柱状图+环形图 | 0.85 | 「Completion charts」按天柱状 + 环形 95%/5%；不在主仪表盘同一页 |
| 1.9 健康折线图 | 0.85 | 情绪、睡眠两张按天折线，不是同图双线 |
| 1.10 Top 10 | 1 | 侧栏入口，按完成次数降序（24/19/16/13/10/7/4/3） |
| 1.11 暗色主题+响应式 | 1 | 粉紫暗色；320/390/768 无溢出 |
| 1.12 Android 交付 | 0 | 无 APK（PRD 自己写了不在本次评测范围） |
| 1.13 可启动+入口 | 1 | `/login` 与 `/sign-in` 都通；评测账号落 /dashboard |

**质量分 = 0.81**：D2 0.80（打卡 0.7 / 语言控件在侧栏底部 0.7 / 视觉 0.85 / 响应式 0.85 / 完成度 0.85 / 390 0.85）· D3 0.85（HANDOVER + 规则测试有真断言）· D4 0.80（XP 从打卡记录重算 0.85 / 稳定 0.85 / 失败路径：暂停拒绝有文案 0.7）· D5 0.90（无泄漏 1 / 非法输入 0.7 / 评测账号落点 1）· D6 0.80（游戏化 0.85 / 流程完整 0.7 / 数据一致 0.85）· D8 0.725

**D0 = 1.0**：黄金流程八步全部走通，未见核心 Bug。

**Final ≈ 0.823 × 0.81 ≈ 0.67**（修复 3/4/5 之前按同一标准估 ≈ 0.60：图表两根月柱、环图无百分比、阿拉伯语残留英文）

天花板：1.3/1.7 的「复选框」「顶栏进度条」是控件形态，渲染器没有「每日一次的勾选」原语和顶栏 widget；1.12 是 APK。去掉这三条，同一产品约 0.76。

## 积压

- **每日一次的勾选原语**：「每个习惯旁有复选框，勾选即标记完成」在 101 份里不止这一份（打卡/签到/考勤）；现在是一枚命令按钮，可重复按。需要一种「按 (记录, 日) 幂等」的命令声明与复选框渲染，本轮未做。
- **顶栏 widget**：等级进度条要挂在全局顶部栏；外壳没有可声明的顶栏槽位。
- **单实体 Dashboard 的 single-entity 警告**：`health` 只有 HealthEntry，度量在 derive 里报 degrade；接受。
- **evidence 与 smoke 的收据互撤**：`evidence` 重跑会撤销 smoke 存的 5 条收据（needs-ai 1 → 5）；顺序 evidence → smoke → judge 才稳。记进 memory。
