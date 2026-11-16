# Fluxo TaskerPage 产品需求文档

## 1. 产品目标与范围
本产品旨在为任务页面（TaskerPage）提供清晰的用户指引和连接验证流程，确保用户能够正确完成IP更换操作，从而顺利执行任务循环。范围包括：添加帮助模态框、重构连接验证流程（idle、airplane_mode、verify_ip、ready、running/complete阶段）、Wi-Fi检测与阻塞、以及相关界面和交互优化。

## 2. 用户、场景与交付形态
主要用户为使用任务页面的操作人员，场景包括首次使用（无历史记录）和已有历史记录的情况。交付形态为响应式Web页面，用户通过浏览器访问，需支持桌面和移动设备。

## 3. 核心对象与关系
- **任务页面（TaskerPage）**：包含帮助模态框、历史连接面板、状态控制按钮（如"Ativar Modo Aviao"、"Verificar IP"、"Iniciar Ciclo"）和定时器。
- **帮助模态框**：由页面顶部的"?"或"Como funciona?"按钮触发，包含操作步骤和故障排除信息。
- **历史连接面板**：显示连接历史，始终可见于页面下方。
- **IP验证**：通过调用/tasks/my-ip获取当前IP，与上次IP（lastIp/ipA）比较，决定是否启用"Iniciar Ciclo"。
- **Wi-Fi检测**：使用Network Information API检测连接类型，影响按钮可用性。

## 4. 端到端核心流程
1. 用户进入任务页面，初始状态为idle，仅显示"Ativar Modo Aviao"按钮（黄色，大），"Verificar IP"和"Iniciar Ciclo"按钮禁用。
2. 用户点击"Ativar Modo Aviao"，进入airplane_mode阶段，显示指导文本和倒计时定时器（10秒），页面锁定，其他按钮不可点击。
3. 定时器归零后，显示"Feito! Ja desativei o Modo Aviao"按钮，用户点击后进入verify_ip阶段。
4. 在verify_ip阶段，"Verificar IP"按钮激活（黄色），"Iniciar Ciclo"仍禁用。用户点击"Verificar IP"，系统调用/tasks/my-ip获取当前IP。
5. 若IP与上次不同，显示绿色消息"IP alterado com sucesso!"，并启用"Iniciar Ciclo"按钮，进入ready阶段。若IP未变，显示"IP ainda não mudou. Tente ativar o modo avião novamente."并提供返回airplane_mode的按钮。
6. 在ready阶段，用户点击"Iniciar Ciclo"（黄色），启动任务循环，进入running/complete阶段，执行原有循环逻辑（完成50个诊断步骤）。
7. 整个过程中，若检测到Wi-Fi连接，显示警告并禁用"Iniciar Ciclo"和"Verificar IP"按钮，直到用户断开Wi-Fi。

## 5. 功能模块
- **帮助模态框**：包含标题"Como Completar uma Tarefa"，正文使用图标/数字格式，步骤1-6（检查历史、激活飞行模式15秒、关闭、验证IP、启动循环、等待50诊断）和故障排除部分。设计采用暗色风格，右上角关闭按钮（X），半透明背景覆盖层，打开按钮使用HelpCircle图标，文本为无重音葡萄牙语。
- **状态控制**：管理idle、airplane_mode、verify_ip、ready、running/complete各阶段的按钮状态和显示。
- **定时器**：倒计时从10秒到0，大字体（text-3xl或更大），最后10秒黄色/橙色脉冲，归零时显示"Tempo esgotado! Desative o modo avião e clique Feito"。
- **IP验证**：调用/tasks/my-ip获取IP，与上次IP比较，显示结果消息。
- **Wi-Fi检测**：使用Network Information API检测Wi-Fi，显示警告消息"Voce esta conectado via Wi-Fi. Desconecte o Wi-Fi e use dados moveis para continuar."，禁用相关按钮，并监听change事件自动更新。

## 6. 状态、规则、权限与异常
- **状态**：idle、airplane_mode、verify_ip、ready、running/complete。
- **规则**：
  - idle阶段：仅显示"Ativar Modo Aviao"按钮，其他按钮禁用。
  - airplane_mode阶段：显示指导文本和定时器，页面锁定，定时器归零后显示"Feito"按钮。
  - verify_ip阶段："Verificar IP"激活，"Iniciar Ciclo"禁用，点击后调用/tasks/my-ip。
  - ready阶段："Iniciar Ciclo"激活，点击后启动循环。
  - running/complete阶段：保持原有循环执行逻辑。
- **权限**：无特殊权限要求。
- **异常**：
  - 若IP未改变，显示提示并提供返回airplane_mode的按钮。
  - 若检测到Wi-Fi，显示警告并禁用按钮，直到断开Wi-Fi。
  - 若Network Information API不可用（如Safari），不阻塞操作，正常执行。
  - 故障排除："Mesma conexão detectada"提示尝试更长时间飞行模式或切换网络；技术错误（如500）提示点击"Recarregar Conexão"重试。

## 7. 页面与信息架构
- **页面顶部**：帮助按钮（"?"或"Como funciona?"），点击打开帮助模态框。
- **页面主体**：根据当前状态显示相应按钮和定时器。
- **页面下方**：历史连接面板始终可见。
- **帮助模态框**：覆盖层半透明，右上角关闭按钮（X），内容包含标题、步骤和故障排除。
- **整体风格**：暗色主题，使用bg-card、text-text、borders等样式。

## 8. 非功能、体验与外部依赖
- **外部依赖**：依赖/tasks/my-ip接口获取IP，依赖Network Information API检测Wi-Fi（若可用）。
- **体验**：界面使用暗色风格，文本为无重音葡萄牙语，按钮状态清晰，定时器视觉突出。
- **兼容性**：需考虑Network Information API不支持的情况，优雅降级。

## 9. 验收场景与评测入口
- **验收场景**：
  1. 帮助按钮可见，点击打开模态框，包含完整指令，可通过X或点击外部关闭。
  2. idle阶段仅显示"Ativar Modo Aviao"按钮，其他按钮禁用。
  3. airplane_mode阶段显示指导文本和10秒定时器，定时器归零后显示"Feito"按钮。
  4. verify_ip阶段点击"Verificar IP"后，若IP改变显示绿色成功消息并启用"Iniciar Ciclo"，若未改变显示提示并提供返回按钮。
  5. ready阶段"Iniciar Ciclo"激活，点击后启动循环。
  6. 检测到Wi-Fi时显示警告并禁用按钮，断开后自动恢复。
- **评测入口**：通过Web界面手动操作，或使用自动化测试模拟点击和状态变化。

## 评测转译说明
以下转译仅用于评测交付，不属于用户新增业务诉求：

## 评测交付协议（非业务需求）
以下账号仅用于确定性评测，不属于用户新增业务诉求。交付时必须预置账号与对应 mock 数据。

登录入口：`/login`

| 角色 | 登录标识 | 密码 | 预期落点 | 演示数据 |
|---|---|---|---|---|
| 评测用户 | `eval.role1@example.test` | `EvalOnly!2026` | `/dashboard` | 预置仅用于验收的 评测用户 mock 数据，覆盖本题核心流程；不含真实个人或生产数据 |
