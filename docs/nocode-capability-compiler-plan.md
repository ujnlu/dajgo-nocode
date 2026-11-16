# dajgo-nocode 能力编译与 AI 缺口补齐计划

## 结论摘要

当前 nocode skill 对后台 CRUD、Dashboard、Kanban 类产品支持较好，但对 XITT 这类旅行预订漏斗产品存在结构性缺口。目标不是给 XITT 写一次性页面补丁，而是同时建设：

1. **通用能力编译层**：把可复用的产品能力做进 `dajgo-nocode` skill。
2. **AI 定向补缺层**：只把编译层仍未覆盖的 PRD requirement 交给 Claude 做受约束的 contract patch、流程编排和验收用例。

当前 tmux 评测/修复轮次结束后，再启动 Claude 实施；不得与正在运行的评测轮次并行修改同一工作区。

## XITT 当前问题

XITT 最终得分为 `0.81/10`。评分报告确认，问题不是某个小 bug，而是核心产品能力没有生成：

- 没有 `search → results → room → flight → extras → customer → payment → confirmation` 多步骤预订流程。
- `BookingOrder` 只是一个扁平 CRUD 表单，金额可手填，没有动态套餐价格。
- 没有真正的 B2C/B2B REST API；请求返回 SPA HTML 不能算 JSON API。
- 没有德/英/荷/法/乌/俄多语言；`translations=[]` 导致语言切换器直接消失。
- 没有发票及 `§25 UStG` 税务说明。
- 没有 DOEL 供应商集成。
- 没有 Klarna 支付集成；只有一个 `Klarna` 枚举值。
- 没有 Provider Credential 安全录入界面。

现有技术质量并非主要问题：登录、后台导航、实体 CRUD、响应式和 Smoke `9/9` 均通过。根因是 renderer 和 capability contract 无法表达漏斗型产品。

## 总体架构

```text
PRD
 └─ capability detection
     ├─ renderer-native：CRUD / Dashboard / Kanban
     ├─ compiled capability：Wizard / Pricing / REST / i18n / Integration
     ├─ AI contract repair：流程编排、字段映射、规则、领域文案
     └─ unsupported：明确阻断或披露，禁止静默降级成 CRUD
```

原则：

- 普通 CRUD 产品不命中能力时，不增加运行依赖，不明显增加耗时。
- 能力命中后，由确定性模板/编译器提供 runtime、路由、验证和安全边界。
- AI 不自由手写生成页面；AI 只能输出受 schema 约束的 contract patch、journey 编排、映射、文案/翻译和验收 case。
- 真实外部联调、TLS、支付密钥等无法在本地完成时，必须输出 capability gap，不得用状态字段、布尔值、枚举或成功 toast 冒充。

## 第一层：通用能力编译进 skill

### 1. Wizard / Funnel journey

新增通用 `Wizard` / `Funnel` view kind 和 renderer，支持：

- 独立步骤与可达路由
- 上一步/下一步
- 当前步骤校验
- 保存草稿和恢复
- 步骤间数据传递
- 最终确认页
- 桌面端、移动端响应式布局

首个验收旅程：

```text
search → results → room → flight → extras → customer → payment → confirmation
```

### 2. Dynamic pricing

增加声明式价格/报价规则：

- 房型、航班、套餐、Extras 参与计算
- 税费和折扣可声明
- 金额由规则计算，禁止以手填 `totalAmount` 代替
- 规则有成功和拒绝测试
- 页面显示计算过程或至少显示可追溯的金额明细

### 3. i18n

增加多语言 contract 和 gate：

- PRD 点名多个 locale 时自动要求 translation keys
- `translations=[]` 不得静默通过
- 语言切换器只在有多个可用 locale 时出现
- 每个核心页面检查关键文案覆盖率
- 缺少翻译时明确报告，不伪装成已完成

### 4. REST API

增加按 contract 生成的 REST surface：

- 路由、JSON schema、认证和角色授权
- 正确的 `Content-Type: application/json`
- 不允许 Vite SPA HTML `200` 被算作 API 成功
- B2C/B2B endpoint 有真实 smoke 请求
- 未实现的 endpoint 在 verify/judge 中报告 capability gap

### 5. 外部集成 adapter 与凭据边界

建立可扩展 adapter 接口：

- Klarna、DOEL 等使用 adapter/plugin 结构
- 枚举字符串和 metadata 不算集成
- 真实 SDK/HTTP 调用、sandbox 或 mock contract 要有明确证据
- Provider Credential 使用受权限保护的 surface
- 凭据不能进入前端 bundle、日志或普通实体列表
- 未提供真实密钥/联调环境时，必须标为未完成

### 6. 发票/领域合规文案

允许 contract 声明发票和税务说明位置；通用 runtime 负责展示和验收，AI 负责从 PRD 提取具体领域文案，例如 `§25 UStG` 说明。

## 第二层：AI 定向缺口优化

AI 只处理静态编译后仍处于 `needs-ai` 的 requirement：

- 从 PRD 提取 journey 步骤和页面编排
- 生成实体/字段/接口之间的映射
- 生成动态价格规则声明
- 生成领域文案与翻译 key
- 生成 REST endpoint contract
- 生成成功/拒绝验收 case
- 对 Klarna/DOEL 等集成生成 adapter 配置，而不是伪造 SDK 已接通

约束：

- 使用现有 `semantic repair` / `ai-repair` 机制和 contract slice。
- 最多两轮 AI repair。
- 每轮必须减少未满足 requirement，否则阻断并披露原因。
- 禁止 authority-widening、无关实体修改和自由手写 generated page。
- AI 输出必须通过 schema 校验、静态 verify、browser smoke 和 judge。

## 计划修改的代码区域

优先复用现有结构，不另造平行系统：

- `no-code/dajgo-nocode/SKILL.md`
- `no-code/dajgo-nocode/scripts/lib/capability-plan.mjs`
- `no-code/dajgo-nocode/scripts/lib/ai-repair.mjs`
- `no-code/dajgo-nocode/scripts/render-app.mjs`
- `no-code/dajgo-nocode/template-fragment/structures/`
- `no-code/dajgo-nocode/scripts/verify.mjs`
- `no-code/dajgo-nocode/scripts/smoke*` / `judge*` 相关 gate
- contract、route、domain API 相关脚本
- 对应 `no-code/dajgo-nocode/tests/`

不得：

- 回滚或覆盖现有未提交改动
- 直接手写 XITT 专用 generated page 作为通用方案
- 把外部集成的文字、枚举或状态字段当作真实实现
- 删除用户文件、执行 `git reset --hard`、`git checkout --`、提交或推送

## 分阶段交付

### Phase 0：基线与保护

- 读取 `AGENTS.md`、skill、当前 diff 和 XITT 报告
- 记录现有测试基线
- 确认普通 CRUD 路径行为不变

### Phase 1：最小纵向切片

优先实现并验证：

1. Wizard/Funnel view kind
2. XITT 八步 journey
3. i18n 非空与完整性 gate
4. 动态价格规则的最小可执行版本

### Phase 2：接口与领域能力

1. REST JSON route generator 和认证测试
2. Provider Credential 安全 surface
3. adapter 接口及 Klarna/DOEL capability gap 识别
4. 发票/税务说明 contract 与展示

### Phase 3：AI repair 闭环

1. capability gap packet
2. 受约束 contract patch
3. 两轮收敛/阻断逻辑
4. 生成验收 cases

### Phase 4：验证与评测

- 相关 `node --test`
- `npm run build`
- `git diff --check`
- 普通 CRUD 回归
- XITT 全流程 smoke
- REST content-type/body/auth 检查
- i18n 空声明失败检查
- 伪 Klarna/DOEL 识别检查
- 最终重新运行 XITT judge

## 验收标准

### 通用回归

- 未命中新能力的产品不安装额外依赖。
- 现有 Dashboard/EntityList/Kanban 产品行为不退化。
- `verify`、`smoke`、`judge --business`、`judge --url` 均能运行。

### XITT

- 八步预订旅程均有独立、可达、可推进的 surface。
- 价格由房间/航班/Extras 等选择动态计算，不能直接手填总价。
- 所需语言被声明且有可验证 translation keys；空数组必须失败。
- PRD 声明的 REST endpoint 返回 JSON，SPA HTML `200` 必须失败。
- Klarna/DOEL 只有在有 adapter、调用证据和验收 case 时才算完成。
- Provider Credential 页面有角色保护，凭据不泄露到客户端或日志。
- 发票/税务说明在指定完成路径中真实出现。
- 无法真实完成的外部能力显式披露，不得伪造。

## 时间预估

- 首次通用能力开发：约 **4–6 个工作日**。
- XITT 单次生成额外耗时：约 **4–10 分钟**。
- 普通 CRUD 产品：能力未命中时预计只增加几秒检测时间。
- 只做 XITT 专用 AI 补丁：约 0.5–1.5 天，但不可复用且结果波动大。

## Claude 启动参数

当前 tmux 评测/修复轮次结束后再启动：

```bash
claude --model opus \
  --effort max \
  --autocompact 1M \
  --permission-mode acceptEdits \
  --name nocode-capability-compiler
```

启动提示词必须要求 Claude：

- 先读 `AGENTS.md`、skill、当前 diff、XITT 结果
- 保护所有既有未提交改动
- 优先做可运行纵向切片，不只写设计文档/TODO
- 补行为测试、构建和验证
- 不提交、不推送、不合并
- 最终报告已完成、未完成、测试结果和剩余 capability gap

## 当前决策点

暂不启动 Claude，等待当前 tmux 评测/修复轮次结束。轮次结束后再正式调用 Claude Opus、`1M` context、`max` effort。

