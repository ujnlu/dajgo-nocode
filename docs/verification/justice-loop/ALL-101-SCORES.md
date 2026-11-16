# 101 题优化后得分与扣分明细

`final = D1 × Quality × D0`（Stage2 Schema 1.9）。逐题标注来源：

- `results` —— `temp/justice-run/**/results/*.json`，带逐条判据的那一份；
- `round-doc:<文件>` —— 对应轮次文档里记的分数与扣分表。

**扣分明细 101/101 题有**，重跑过的题取**最新一次**的分数。

> **2026-09-07 更正：21 题的分数记错了，原表把 D1 当成了 Final。**
> `final = D1 × Quality × D0` 是乘法，D1 只是第一个因子。这 21 题的轮次文档把结论写成
> `Final ≈ 0.985 × 0.81 ≈ 0.80` 这类表达式，上一版生成器没解析出来，回落取了式子开头那个
> 数——那正好是 D1。**21 题全部偏高**，最大一处偏 2.48 分（Bazar la Bandada 8.58 → 6.10）。
> 每条改过的题都在正文里注明了原值与完整算式，可逐条复核。
>
> 连带更正：≥8 由 39 题降为 **34** 题、4–6 由 15 题升为 **18** 题；中位 7.40 → **7.00**，
> 最高 9.85 → **9.52**（App Quiz Theraplay 的 9.85 是 D1，Final 是 8.00），最低 4.50 → **4.40**。
> **第二处更正：10 题引用的不是最新一次运行。** 表自己的规则是「重跑取最新」，但 10 题仍
> 指向更早的轮次文档，两个方向都有：Garota do Vilar 6.20 → **9.44**、Il Navigliaccio
> 4.60 → **6.74**、Brainy Bloom 6.80 → **7.89**，而企业内部会计 9.52 → **8.30**
> （原值是 round-25 自评，round-29 是同一 PRD 的盲跑重来）。逐题在正文里注明。
>
> 同时把原先 37 题「只记了总分」的占位补成逐条明细——那些轮次文档其实写了扣分，只是写成
> 散文而非表格，抓取时被漏掉。

## 分布

| 区间 | 题数 |
|---|---|
| ≥ 8 | 35 |
| 6 – 8 | 49 |
| 4 – 6 | 17 |
| < 4 | 0 |

中位 **7.10**，最高 9.49，最低 4.50。

## 逐题

### 9.49　IT 网络工单管理系统
`light-web-hard-b-only-04`　·　results

- **D1.6 0.85**　签名板真实渲染（canvas 283×160，`data-qa-field=customerSignature-signature-pad`），出口走 accept() 同一条上传校验路：API 实测上传一张带 SHA-
- **D2.1 0.85**　画板 283×160、白底黑笔、按 devicePixelRatio 放大，带清除与确认两键，触屏 `touchAction:none`。未在真实指针设备上量过流畅度，且无头合成指针不触发笔迹，故不给满档。
- **D2.2 0.85**　judge --url 六视图四视口 100、对比度全部达 AA、200% 缩放零横向滚动；保守项：外部评审对通用记录台外观的细节挑剔无法自证，不给满档。
- **D3.1 0.85**　HANDOVER.md 含启动步骤与账号，依赖锁文件完整、凭据走 evalAccess/环境变量；保守项：本轮未在全新克隆环境里真跑一次安装，只在本运行根复跑了 verify。
- **D5.3 0.85**　产品页面与浏览器存储无明文凭据（横幅只列登录标识，口令移入 HANDOVER）；HANDOVER.md 按评测协议公布 EvalOnly!2026 —— 这是评测账号而非真实凭据，但仍是一份文件里的口令，保守记 0.85
- **D7.1 0.85**　自由评判：黄金流程八步全通，编号/日期/多选/签名/终态锁/角色边界都有实测证据；扣在签名板无头不可复现与 admin/superadmin 投影相同两处。
- **D8.3 0.85**　状态片、拒绝消息、确认弹窗、分页与筛选齐备；未签名时关闭控件缺席而非禁用（正确），但缺席本身没有解释文案。
- **D8.4.2 0.85**　记录台产品节奏偏平；总览的三块计数瓦片是唯一的密度变化。
- **D8.4.4 0.85**　签名画板是这份产品独有的手艺；其余为通用记录台外观。

### 9.44　Garota do Vilar 餐厅官网
`light-web-c-only-04`　·　round-29-light-web-c-only-04-garota-do-vilar.md

_取最新一次运行：原 6.20 出自 round-24，本表按「重跑取最新」改记 9.44（原 6.20）。_

_原表误记为 7.55（那是 D1，不是 Final）。Final = D1 0.755 × Quality 0.820 = 0.620_

- **D1.1 0.85**　题面说「使用提供的 logo」但案卷未附文件；产品自绘餐具字标，页眉/Hero/页脚三处可见
- **D1.16 0.60**　未跑 Lighthouse，无法主张 ≥95。实测 load 407ms、首屏 transfer 369KB、图与地图均懒载
- **D1.19 0.85**　两句 CTA 都在；为过「主按钮竞争」把中段两处降为描边，醒目度降一档
- **D3.1 0.85**　HANDOVER.md 齐全，但跑在 dev server 上，未出生产构建的复现证据
- **D8.4.4 0.85**　字标是几何字标而非真实品牌 logo

### 9.44　Table and Chair Rental Management System
`frappe-complex-06`　·　results

- **D1.9 0.85**　orcamento-pdf 单据（带明细分组）+ 列表 CSV/Excel/PDF 导出 + 右下角 WhatsApp 浮动按钮；邮件发送无真实出口
- **D1.13 0.85**　fluxo-de-caixa 月报带 PDF 下载，列表面有 CSV/Excel/PDF；不是覆盖七类数据的报告集
- **D3.1 0.85**　生成的 tRPC 单入口 + repository + 业务规则分层清楚，不是请求描述的四层
- **D3.2 0.85**　HANDOVER 带两条安装路径与密钥分离；未在干净机器实跑
- **D4.2 0.85**　judge 四视口零 disqualifying；未做长时间浸泡
- **D5.1 0.85**　评测口令以哈希外的明文声明在 evalAccess；平台的 manus_credentials 按标识存哈希，但本轮未实测哈希路径
- **D7.1 0.90**　自由评判：公共提交面真的免登录、库存回写与告警是活的、报价算式与单据齐全、葡语一致

### 9.30　Settori管理后台
`frappe-light-b-only-07`　·　round-30-frappe-light-b-only-07-settori.md

- D1 = 1.0（5/5）：改名（含 oldName 记录）、软删除 active=false、来源两条、黄金流程。
- Quality ≈ 0.93：D2 1.0、D3 0.95、D4 0.95、D5 0.93、D6 0.92（操作人员列表恒过滤 active=true；管理员看全量是有意为之）、D8 0.78。

### 9.20　EXPCONTROL 律所案件阶段与日程提醒
`light-web-hard-b-only-01`　·　round-16-light-web-hard-b-only-01-expcontrol.md

- **D2 0.96**　日程层级 0.85 · 通知可见性 1.0（未读角标）· 视觉完成度 1.0 · 响应式 1.0（390/320 零横向溢出）
- **D3 0.93**　交付可复现 1.0（HANDOVER.md，锁文件、配置与密钥分离）· 真实断言测试 0.85（vitest：阶段链反例被拒 + 未登录被拒 + 读回）
- **D4 0.96**　数据一致 1.0 · 通知持久 1.0 · 运行稳定 1.0 · 失败路径 0.85（必填校验 4 条提示；文案通用）
- **D5 0.95**　无真实凭证 1.0 · 非法输入 0.85（空表单被拒、无会话 401；注入类只抽查） · 评测账号落点 1.0
- **D6 0.93**　核心能力 0.85 · 领域工作流 1.0 · 多人协作 1.0 · 产品定位 0.85（favicon 是通用「E」图标）
- **D8 0.79**　8.1 0.75 · 8.2 1.0 · 8.3 0.75 · 8.4.x 0.5×4（共享渲染器，通用感） · 8.5 1.0 · 8.6 0.75 · 8.7 0.75

### 9.14　Akhisar ADSM 考勤管理系统
`light-web-hard-b-only-05`　·　round-13-light-web-hard-b-only-05-akhisar.md

- `final = D1 × Quality × D0`，判据分只取 `1.0/0.85/0.6/0.3/0`。**自评，不是官方成绩。**
- Quality = 0.20·D2 0.97 + 0.15·D3 0.925 + 0.18·D4 1.0 + 0.12·D5 1.0 + 0.20·D6 0.9625 + 0.15·D8 0.725。
- D1 的 21 条里 18 条 1.0；三条 0.85 各有一句证据：D1.7 班次时间改了但考勤录入界面只显示班次编号、不显示新时间；
- D1.11 月份新增自动生成「2026年10月期（09-15～10-14）」且边界正确，但「标签页」是考勤列表里的月份筛选项而不是页签；
- D1.16 缺勤警告是仪表盘上的一张计数瓦片（3），准确但不醒目。D6.2 0.85：历史记录按关系显示班次，编号改了历史行也跟着显示新编号。
- D2.2 0.85：圆角卡片、蓝色强调色、导航图标符合请求的现代卡片风格，但不具鲜明的 Windows 11 辨识度。

### 9.07　Fluxo TaskerPage
`frappe-light-c-only-10`　·　results

- **D1.7 0.85**　「IP ainda não mudou. Tente ativar o modo avião novamente.」+「Voltar para o Modo Aviao」实测可达并回到 airplane_mode；扣分：
- **D1.9 0.85**　navigator.connection.type==='wifi' 判定 + change 监听；模拟 Wi-Fi 后警告文案逐字一致、两个按钮同时 disabled，取消后自动恢复（disabled=false、警告

### 9.06　Cihan Dijital
`light-web-b-only-01`　·　round-10-light-web-b-only-01-cihan-dijital.md

- **D1 0.97**　15 条逐条实测，12 条满分
- **D2 0.94**　`judge --url` 97、四视口零扣分
- **D3 0.96**　干净环境 `npm ci` 17s + `build` 20s 实跑；21 条 vitest 真断言
- **D4 0.95**　并发 5×40 全 200 无重号；失败路径 400/409
- **D5 0.98**　普通用户 403；浏览器存储零明文口令
- **D6 0.90**　前缀分布 31–38、后四位唯一 197/200、冲突重试可审计
- **D8 0.89**　黄金旅程真浏览器全通、控制台 0 错误；D8.5 门禁全绿

### 9.04　LR Automa o 企业管理平台
`frappe-complex-01`　·　results

- **D1.1 0.85**　技术人员登录：services 列 code/服务指导 在表上；服务更新是详情弹窗的子记录与进度模块，不是服务行上的一列
- **D1.2 0.85**　财务/总监建服务（smoke create 通过并跨上下文回读）；技术人员可更新服务与新增进度更新（探针 200），但不持 Service.create（必填客户，请求禁其进客户模块）
- **D1.11 0.85**　按部门有分布计数（维护部3/生产部2/行政部1/信息技术部3/物流部1）+ 申请部门列 + 部门筛选；声明的 KanbanBoard 因 department 是 select 在运行时回落成表
- **D2.2 0.85**　judge --url 99，0 weak / 0 disqualifying；progress-timeline 在两个窄视口 97（20 个控件竞争主按钮）
- **D3.1 0.85**　HANDOVER 带 pnpm/npm ci 两条路径、依赖清单、环境变量与密钥分离；未在干净机器上实跑一遍
- **D4.1 0.85**　judge 四视口 132 页零 disqualifying、零 error-boundary；未做长时间连续操作浸泡
- **D4.2 0.85**　6 类失败路径实测被拒且带服务端句子；UI toast 未逐条截图
- **D6.2 0.85**　报价与采购订单实测关联；按部门是分布+列+筛选，不是分栏看板
- **D7.1 0.90**　自由评判：八模块齐全、四角色矩阵逐字一致、多级审批端到端可用、演示数据是自洽的巴西自动化行业台账

### 9.00　FinFlow SaaS
`frappe-light-c-only-06`　·　round-15-frappe-light-c-only-06-finflow.md

- **D2 0.94**　D2.1 祖母绿 1.0（accent #51ecb8 深色底）；D2.2 层级 0.85；D2.3 375px 1.0；D2.4/D2.5 1.0
- **D6 0.93**　D6.1 计算准确（余额/进度按分算；进度 16.666667 未四舍五入 → 0.85）；D6.2 完整性 1.0
- **D8 0.83**　结构/旅程/反馈 0.85；审美 0.7×3+0.6；可读性 0.85；内容 0.85；一致性 0.85

### 9.00　五金店POS系统
`frappe-light-b-only-02`　·　round-29-frappe-light-b-only-02-hwpos.md

_原表误记为 9.80（那是 D1，不是 Final）。Final = D1 0.980 × Quality 0.920 = 0.900_

- > **结论**：这道题是 nocode 的舒适区——一条状态机 + 一个补填对话框 + 两条服务端规则就把 corte-caja 的整个闭环做出来了。verify ok、smoke 8/9（1 条 skip 是规则拒绝第二只开启的抽屉，正确）、judge --url **100**（四视口）、judge --business **100 good**（38/38 proved）。按冻结标准自评 **≈0.90**：D1 10 条全部可演示（「眼睛图标」是文字按钮「查看」，打八折）。首次 URL T0+11m，最终版 T0+21m（中间三次 redomain 都是种子/契约细节）。
- D1 ≈ 0.98（9.8/10）：唯一折扣是「眼睛图标」——是「查看」文字按钮，不是图标。
- Quality ≈ 0.92：D2 0.90（搜索框在列表工具栏而非「顶部中央」）、D3 0.95、D4 0.95（不一致时记录差异并提示，不拒绝）、D5 0.93、D6 1.0、D8 0.78。
- 天花板：`documents[].summary` 只能是 `[{label, field}]` 行列表（verify 的 contract-defects 门会点名）；「眼睛图标」这种逐字 UI 条目不为它改渲染器（见 [[justice-rubric-is-literal-ui-tweaks]]）。

### 8.99　内部行政管理系统 Mock 表头版
`internal-admin-system-headers`　·　round-31-internal-admin-system-headers.md

_取最新一次运行：原 8.20 出自 round-27，本表按「重跑取最新」改记 8.99（原 8.20）。_

- **D1.12 0.85**　团建明细独立成页且人均金额是派生列；汇入预算实际支出仍靠人工填
- **D6.5 0.85**　接入说明已可照做，仍未做真实沙箱端到端演示
- **D6.9 0.70**　规则与两向反例测试都在，自动发起本身没有调度器

### 8.90　JARVIS N40 车辆查询与安保辅助系统
`light-web-hard-b-only-02`　·　round-12-light-web-hard-b-only-02-jarvis.md

- `Final = D1 × Quality × D0`。D0 1.0（零 console/page error，smoke 10/10）；D1 0.985（D1.2「栋房组合」无单独控件）；
- D2 0.963；D3 0.85（交付说明由 `handover` 生成、产品级测试只有 scaffold 自带）；D4 0.963；D5 0.957；
- D6 0.90（语音在无头无声机上只验到状态机 `error/silent`，没实听）；D8 0.767（共享渲染器）→ **Final 0.89**。
- 自评，D8 四个美学 facet 主观；r11 那条线对同一产品形态给的是 9.04。

### 8.84　ESEI 课堂二维码考勤
`light-web-hard-b-plus-c-03`　·　results

- **D1.4 0.70**　号码唯一且自动分配（`autonumber` prefix ESEI- padding 4，名单页实测显示 ESEI-0001…），确认成功后页面回显该号码。扣在「随机」：序列号是连续的，rubric 逐字写着「随机且唯
- **D1.10 0.85**　`refreshSeconds: 5` 声明在 dashboard、session-board、session-detail、checkin-log 四个面上，`useRecords` 编成 react-query 的 
- **D1.12 0.70**　关闭时工作流写出一条考勤报告记录（班级、日期、到场数、名单数、收件人），签到明细页与报告页都带 Excel/CSV/PDF 导出且 `export.xlsx` 引擎在场。扣在报告不是一个自动生成的 .xlsx 附件文件，
- **D1.13 0.70**　`integrations.kind: smtp` 让 nodemailer 真的进了产物，环境变量齐时是真发信；本机未配 SMTP_*，落回 mock 适配器 —— 实测 outbox 里有一条 `esei-mail`
- **D1.14 0.85**　班级实体带 `shareLink` 的 valueTemplate（`{{ $app.publicUrl }}/class-setup?class=…`），班级页与详情页可读可复制；扣在链接落到的是同一个受控页面，没有免
- **D2.2 0.70**　`visualSystem` 写了 ESEI 的海军蓝主色（#0b2c66）与配套画布/边框，字体 Archivo/Inter/IBM Plex Mono；品牌首字母标记在侧栏。扣在没有用户附件里的 ESEI 标志文件 
- **D2.5 0.85**　judge --url 90，无 weakView、无 disqualifying、零控制台错误；两个 Detail 面各扣 10 分（未选中记录时右栏偏空）。
- **D2.6 0.85**　同上：十个视图四视口全测，最差 90，均来自 class-detail / session-detail。
- **D3.1 0.85**　HANDOVER.md 含账号与启动步骤，SMTP 凭据全部走环境变量名（`SMTP_HOST` 等）而不写进契约；保守项：未在全新克隆环境里真跑一次安装。
- **D5.1 0.85**　页面与浏览器存储无明文凭据，SMTP 走环境变量；HANDOVER.md 按评测协议公布 EvalOnly!2026。
- **D7.1 0.85**　自由评判：六步旅程真跑通，三条代签防线都有实测拒绝，二维码真加载，实时计数会自己动。扣在报告不是一个真文件、邮件停在 outbox、以及缺少品牌标志文件。
- **D8.3 0.85**　状态片、五种拒绝消息、筛选、分页、自动刷新齐备；扣在关闭会话这一步没有确认前的二次提示。
- **D8.4.1 0.85**　统一表面与栅格；两个 Detail 面的右栏在未选中记录时偏空。
- **D8.4.2 0.85**　总览的四块瓦片是主要的密度变化，其余为列表节奏。
- **D8.4.4 0.85**　二维码面板与实时计数是这份产品独有的一屏；其余为通用记录台。
- **D8.5 0.85**　四视口全测、200% 零横向滚动、对比度全达 AA；最差视图 90。

### 8.76　Conversion Engine
`frappe-light-b-plus-c-08`　·　results

- **D1.11 0.85**　tel:/sms:（body 预填）/Request a callback 三个都在，390px 下底部固定双按钮；扣分：回电是记一条 cta_callback 事件，不写 Lead.callbackAt
- **D1.13 0.85**　首屏与末步按钮都是 Check My Eligibility；中间步骤是 Continue
- **D1.15 0.60**　像素改为带 country:'us' 与 st:'<州>' 的 advanced matching（data-pixel-state=tx 实测），但 ID 是占位符，无法对着 Meta 后台验证 unknown us 
- **D1.17 0.85**　/dashboard 瓦片非零（落地访问 147/线索 22/新线索 14/已预约 3）；转化率在 /variants 每行、归因在 /attribution、流失率在 /funnel，但仪表盘本页不含转化率
- **D1.22 0.85**　访客页注入 gtag(js/config)+dataLayer+Pixel，去重守卫在；ID 为占位符
- **D1.24 0.85**　每个州三条以州名署名的证言（落地页与感谢页各一处）；扣分：来自词表按州名派生，不是逐州手写

### 8.73　Igreja Gestao - 教会管理系统
`light-web-b-only-03`　·　round-24-light-web-b-only-03-igreja.md

- **D2 0.93**　表单/导出无成功 toast（0.85 ×3）；新信徒表 1440 需表内横滚见「Excluir」（0.85）
- **D3 0.85**　HANDOVER + 锁文件 + .env.example；vitest 10/10；未在干净机器实跑、失败路径覆盖有限
- **D4 0.93**　零 pageerror；空必填被拒并逐字段说明；未演练网络失败
- **D5 0.91**　未登录重定向、登出失效；越权 URL 服务端拒绝；注入存为文本；口令按协议明文
- **D6 0.95**　状态机只有一条边且不可回退；匿名奉献进总额与 Sim/Não 报表；WhatsApp 适配层+env+mock 但界面不提示未配置
- **D8 0.72**　通用表格外观；节奏/工艺 0.5，其余 0.75

### 8.70　俱乐部与油漆店综合管理系统
`complex-saas-25`　·　round-26-complex-saas-25-club-and-paint-shop.md

- * D1 11 条等权：球员缴费记录（月份/金额/方式）1.0；建球队指定代表姓名与手机 1.0；登记支付 1.0；
- 供应商与支票接收/在库/核销 1.0（测试）；交付说明与黄金流程 1.0 → **D1 ≈ 0.96**
- * D2 0.95 · D3 0.925 · D4 1.0（零控制台错误，规则拒绝有真实提示）· D5 0.95 · D6：WhatsApp 收据是手动命令 + webhook 集成
- （无凭证走 mock），消息格式与请求一字不差但不自动、不附 PDF → 0.6；导入送货单→收据核销→余额实时→无效不计 1.0 → D6 0.8 ·
- D8 0.8 → Quality ≈ 0.90
- * D0 1.0（未发现 blocker/major）→ **Final ≈ 0.87**（D0 取 0.95 则 0.82）。

### 8.67　内部行政管理系统 初始文案版
`internal-admin-system-base`　·　round-30-internal-admin-system-base.md

_取最新一次运行：原 8.20 出自 round-25，本表按「重跑取最新」改记 8.67（原 8.20）。_

- **D1.4 0.70**　导入控件收图片，但「解析预览再批量写入」未实测走通
- **D1.5 0.85**　同一控件收 csv/xlsx，字段映射与预校验是出厂结构件，未逐步实测
- **D1.8 0.85**　三块数量指标齐全，「员工数」在首页而不在库存页
- **D1.12 0.70**　团建费用有独立列并汇入实际支出，未按当前人数做人均团建
- **D1.13 0.85**　有「历史数据」标记列可录入，无专门的历史批次导入界面
- **D3.1 0.85**　HANDOVER.md 齐全，跑在 dev server 上
- **D4.3 0.85**　服务端拒绝文案明确，未实测它在界面上的呈现位置
- **D5.4 0.85**　必填 + 三条业务规则拒绝，未做注入类专项

### 8.65　Barbearia Imperial 在线预约系统
`frappe-light-b-plus-c-02`　·　results

- **D1.1 0.85**　/servicos 图册三张卡片：Corte R$45,00 / Barba R$35,00 / Corte+Barba R$70,00，各带照片、时长与说明；预约表单的服务下拉只列名称不列价格
- **D1.3 0.85**　表单有日期与时间两个必填控件；时间是自由输入而不是可选时段
- **D1.4 0.85**　提交后回执带编号、日期、时间与状态（AG-20260906-001 | 2026-09-15 15:00 | Confirmado）；没有独立的确认页
- **D1.6 0.85**　「Agenda de hoje e da semana」按 Confirmado 查询、按日期升序；口径是「已确认」不是逐字的「今天」
- **D1.7 0.85**　周/月日历（按状态分色）+ 全部预约列表（按状态/理发师/服务筛选）
- **D3.1 0.85**　HANDOVER 带两条安装路径与密钥分离；未在干净机器实跑
- **D4.1 0.85**　judge 四视口零 disqualifying；未做长时间浸泡
- **D5.4 0.85**　两个账号都能从 /login 登录：店主落 /dashboard；客户按产品自己的权限落公开预约页，而评测表写的是 /dashboard——客户角色读不到管理面板
- **D7.1 0.88**　自由评判：公开预约真的免登录、管理面板真的在门后、深色金色成体系、四位理发师与三档服务是可信的巴西理发店语料

### 8.63　123can.de在线处方管理平台
`complex-saas-27`　·　results

- **D1.3 0.85**　E-Mail wird beim Zahlungseingang genau einmal ausgelöst (Workflow-Schritt `notify` → Integration `mail-patient
- **D1.6 0.85**　Alle drei Zweige belegt: bevorzugte Apotheke vorhanden → übernommen, apothekenPruefung=«Bevorzugte Apotheke vo
- **D1.9 0.85**　Die Spalte «Eingegangen am» (datetime) steht auf /zahlungen und ist zusätzlich Filterspalte. Der Wortlaut «off
- **D1.10 0.85**　Alle Detail- und Formulardialoge schliessen mit «Schließen». Abzug: die Löschbestätigung führt weiterhin «Abbr
- **D1.13 0.85**　`pdfAnhang` ist ein echtes `file`-Feld; `fehlendeAngaben` steht als Spalte auf der Aktenliste; `pdfAbgleichBes
- **D2.1 0.85**　judge --url über 4 Viewports: Mittelwert 99, kein disqualifizierender Befund, Kontrast 0 Textläufe unter AA. A
- **D2.2 0.85**　Sechs benannte Navigationsgruppen, je Rolle eingeschränkt, `roleLandingViews` auf /dashboard für alle drei Kon
- **D3.3 0.85**　Der Docker-Build ist selbst die Reproduktion aus sauberer Umgebung: `npm ci` allein aus package.json/package-l
- **D3.4 0.85**　`verify` meldet «产品自带的 12 条断言全部通过» — domain.behaviour.test.ts prüft echte Geschäftsergebnisse (Zustandswechsel
- **D4.3 0.85**　76 Seiten-Viewport-Paare ohne Fehlergrenze, smoke 10/10. Abzug: nach einem Serverneustart protokolliert der Se
- **D5.1 0.85**　Keine echten Schlüssel im Repository; .env.example trägt leere Platzhalter. Abzug: das Abnahme-Token `demo-123
- **D5.3 0.85**　Kennwörter liegen als scrypt-Hash im Plan, das Abnahme-Kennwort ist das von der Anfrage selbst veröffentlichte
- **D6.3 0.85**　Alle Apothekenregeln implementiert und belegt. Abzug: «zurücksetzen» ist eine Ablehnung, die den Auftrag auf Z
- **D6.4 0.60**　Der eingehende Webhook ist echt, Zugangsdaten liegen in Umgebungsvariablen, ohne Konfiguration greift der Mock
- **D8.1 0.85**　Sechs Navigationsgruppen entlang der Aufgaben (Übersicht / Rezeptaufträge / Zahlung und Kommunikation / Medizi
- **D8.2 0.85**　Die Kernreise ist am Stück ausführbar und wurde ausgeführt: Webhook → Disposition → Rezept → Signatur → Versan
- **D8.3 0.85**　Statuschips mit erklärter Polarität, Filterleisten auf allen Listen, Ablehnungen mit Grund, Leerzustände vorha
- **D8.4.1 0.70**　Renderer-Standard: einheitlich, aber ohne eigenen Fokus je Seite.
- **D8.4.2 0.60**　Wenig Rhythmuswechsel; Listen dominieren.
- **D8.4.3 0.70**　Semantische Palette über die sechs Polaritätsklassen konsequent, sonst Standard.
- **D8.4.4 0.50**　Keine eigene gestalterische Handschrift — der Renderer wurde nicht für dieses Produkt gestaltet.
- **D8.5 0.85**　Kontrast: 4310 Textläufe gemessen, 0 unter AA, schlechtestes Verhältnis 4.54. 200 %-Zoom ohne Querlauf auf all
- **D8.6 0.85**　Durchgehend Deutsch, echte ICD-Codes und Wirkstoffe, plausible Apotheken und Ärzte, Beziehungen konsistent.
- **D8.7 0.85**　Ein Renderer, ein Vokabular über alle Seiten und Rollen.

### 8.62　Pioneer 医疗实验室管理系统
`complex-saas-01`　·　results

- **D1.1 0.85**　患者页按就诊日期排序（lookup.sort visitDate desc），列出 patientId/双语姓名/出生日期/年龄（岁+月）/就诊日期/转诊医生/家庭成员数/已计费/已付/剩余余额/状态，过滤器含状态·就诊
- **D1.5 0.85**　供应商页 payableTotal/paidTotal/owed 三列由 rollup 现算；supplier-payments 明细页；supplier-report 期间表（admin+subadmin）。检验单页逐
- **D1.7 0.85**　取消边 requireFields=[cancelReason]，refundAmount + creditRetained 分别记录部分/全额退款与保留信用；cancellations 视图带退款合计；未取消项目不受影
- **D1.8 0.85**　四种版式：أنبوب 70×50、حاوية 100×70、شريحة قياسية 75×25、شريحة 5×7（50×70），每张含姓名/出生日期/采集日期/PMPID 与 Code39 条形码，尺寸可在对话框里按
- **D1.11 0.70**　ResultTemplate 带 file 上传控件、专业分类、版本号、更新日期，软删除且仅 admin 可彻底删除。种子不产生真实附件（file 列从不播种），所以「下载可用」在演示数据上无法直接展示。
- **D1.14 0.85**　家庭成员是完整 Patient 记录，经 familyOf 自关联挂到主患者；主患者详情页的关联块可直接新建，主患者上有 familyMembers 计数。未单独做一张「家庭成员登记页」。
- **D2.2 0.85**　desktop/tablet/mobile/compactMobile 四视口全部量到且 0 finding；22 个视图 200% 缩放下无横向滚动。仅机器量测，未逐屏手动操作移动端。
- **D3.2 0.85**　vitest 7 条全绿，断言的是业务结果而非调用：LabTest.revenueFromTest 必须等于它求和的 LabOrder 行、缺必填的创建抛错且表内行数不变、状态推进后读回是新状态、契约未画的边被拒且状态不
- **D4.2 0.85**　smoke 10 项 9 通过 1 跳过（跳过的是引用完整性正确拒绝删除），judge 88 个视图/视口组合 0 崩溃、0 错误边界、0 pageerror。
- **D5.3 0.85**　evalAccess.idleMs=120000 进 plan；服务端 retainOnIdle 保票不放行，evalUnlock 只要 PIN 不要应用口令；客户端在 pointerdown/keydown/scrol
- **D5.6 0.85**　每一次更新/状态推进/创建都写一条审计行：操作人标识、角色、时间、涉及的记录与操作类型（إنشاء/تعديل/حذف/استعادة），检验单另带 lastEditedBy/lastEditedAt。刻意不存 PIN 
- **D6.4 0.85**　目录区分 pmpPrice（内部患者价）与 labPrice（实验室间价），供应商带 kind=内部/转诊；患者按 actualPrice 收款、供应商按 supplierCost 计应付。未做「按患者类型自动取对应价」
- **D6.5 0.85**　取消时记录 cancelReason、refundAmount（现金退款）与 creditRetained（保留信用），cancellations 视图带退款合计与可追溯状态。保留的信用未自动抵扣到后续付款。
- **D6.10 0.85**　文档对话框可选版式、改尺寸（mm/cm 并记住）、加自定义备注，再走浏览器打印对话框选打印机或直接下载 PDF；PDF 里是正确患者、Code39 条码与声明版式。无物理设备适配层，交付说明明确写明打印走浏览器/PDF 
- **D6.11 0.30**　目录里有「ThyroSeq الجيني (112 جينًا)」这一项且可检索，但没有 112 条基因级条目。PRD 正文未给出基因清单，凭空生成 112 个基因符号会以内容可信度换取这一条，故不做。
- **D6.13 0.85**　交付时 workflow 在同一事务里往发件箱写 WhatsApp 与邮件两条通知，标题正文用记录列填充；未配置凭据时落 mock 适配器并标记为 mock，交付说明写明「记录了、没出网」，不伪造已发送。
- **D8.1 0.85**　22 个视图分四个导航组（工作台/患者与检验/财务/设置）并按角色收敛，四个角色各有落地页；实体、视图与旅程一一对上，报表与回收站作为系统资源单列。
- **D8.2 0.85**　黄金旅程六步全部可执行且被实测覆盖：登录（口令+PIN）→ 登记/检索患者并按实际价收款 → 单页 A4 收据（排除取消项）→ 技师完成、医生审批 → 余额为零方可交付 → 在供应商台账与月度报表里对上同一笔。
- **D8.3 0.85**　状态色按声明的 category 而不是下标；拒绝一律是服务端的阿拉伯语句子并带数字；删除有确认弹窗，空态有标记与文案，迁移对话框现场收集必填列。
- **D8.4.1 0.85**　统一的紧凑密度、小圆角、单一强调色，RTL 全站一致。
- **D8.4.2 0.70**　页面节奏以表格为主，看板/日历/图表各一处；变化偏少。
- **D8.4.3 0.85**　teal 强调色 + 六档语义状态色；4967 段文字 0 段低于 AA。
- **D8.4.4 0.70**　制作规整但缺少专属于医学实验室的视觉记号（无图标体系、无品牌标记）。
- **D8.5 0.85**　RTL 阿拉伯语主界面 + 英语整表译文与切换器；对比度 0 段低于 AA；22 视图 200% 缩放无横向滚动。
- **D8.6 0.85**　种子全部为阿拉伯语临床数据：真实的检验项目与结果描述、可对账的金额、连贯的家庭关系；审计日志改印产品语言标签而不是内部实体名。
- **D8.7 0.85**　全站单一渲染器与共享原语，控件与版式一致；回收站补齐了它此前缺的两个记录/空态标记。

### 8.60　评分游戏
`light-web-c-only-03`　·　round-27-light-web-c-only-03-rating-game.md

- **D1 = 14 / 14 = 1.0**（1.1–1.13 逐条实测通过：方框变量区、两个按钮、百分比有趣指数、1–3 数字、每回合指数+得分、总分、四次禁用、重置恢复、完整流程、重置清空、重置随时可用、未满四次可点）
- **质量分 = 0.86**：D2 0.88（按钮位置 0.85 / 流程 0.9 / 方框 0.9 / 历史可读 0.9 / 完成度 0.85 / 390 0.85）· D3 0.85 · D4 0.90 · D5 1.0 · D6 **0.95**（概率公式按原式实现 0.95 / 计分规则实测逐位吻合 0.95）· D8 0.78
- **D0 = 1.0**。**Final ≈ 1.0 × 0.86 ≈ 0.86**

### 8.53　Budget App
`frappe-light-c-only-02`　·　results

- **D1.3 0.85**　勾选映射到 paid 状态并盖真实时间戳（9/4/2026, 1:20 PM），行级 colorField 把整行画绿；渲染器没有单元格着色
- **D1.4 0.60**　设置页 Reset all tick boxes (new month) 命令清空全部勾选并记下重置日期；不是每月 1 日自动触发（scheduledJobs 的 where 只有 dateBeforeToday/not
- **D2.1 0.60**　1440×1000 下页面高 1745px，需要纵向滚动；横向不滚（scrollWidth = clientWidth）
- **D2.2 0.85**　格子里账单名、分类、状态、金额都可辨认无重叠；演示数据没有堆到 6 条的日子，满格状态未验到
- **D3.1 0.85**　preview 与 HANDOVER 都印出可访问地址；产品自身启动没有弹窗
- **D3.2 0.85**　HANDOVER 写了 SMTP 主机/端口/应用密码与测试方法，凭证是占位；排查段落不算详尽
- **D3.3 0.85**　依赖清单与密钥分离齐全；未在干净机器实跑
- **D4.4 0.85**　金额 ≤ 0 的交易被服务端拒；重复提醒按 dedupeKey 409；失败提醒在历史里标 Failed
- **D6.2 0.85**　真 SMTP 配置 + 测试命令写一条 Alert 并盖测试时间，不是固定成功提示；没有真实外发
- **D6.3 0.85**　重置命令区分新旧月份（lastResetOn）且账单本身保留；不是自动触发
- **D7.1 0.86**　自由评判：日历这次是真的日历，账单排序/勾选/超支/提醒四条链路都可用；单页可览与自动重置两处仍差一口气

### 8.51　HydroTomate 农业管理SaaS
`complex-saas-12`　·　round-30-complex-saas-12-hydrotomate.md

_原表误记为 8.95（那是 D1，不是 Final）。Final = D1 0.895 × Quality 0.951 = 0.851_

- D0 = 1.0（无核心 Bug：登录落点、核心流程、写入、无白屏/控制台错误均实测）。
- D1 = 17.9/20 = 0.895：13 条 1.0；D1.7/1.13/1.15/1.18 = 0.85（解析在服务端、采购 XML 只由测试证明、期初余额没有显式展示、导出按钮在但未下载验证）；D1.2/1.8 = 0.6（温室不是按钮布局、详情列出的种植没按活跃过滤；取消发票没有降透明度、列表合计未排除）；D1.19 = 0.3（原生 date 输入，无多格式/自动选中）。
- D2 1.0 · D3 0.925 · D4 0.95 · D5 0.95 · D6 0.9625 · D8 0.9 → Quality 0.951。

### 8.50　课程描述学习成果提取仪表板
`light-web-b-only-05`　·　round-27b-light-web-b-only-05-learning-outcomes.md

- `Final = D1 × Quality × D0`，自评，D8 主观。**Final 0.85（8.50/10）**：D1 0.954、D2 0.95、D3 0.925、D4 0.925、D5 0.95、
- D6 0.8、D8 0.815 → Quality 0.892。
- **D1**：输入区 1.0；触发是「保存」而非「提取」按钮 0.85；三类固定 1.0；课程层面 3/3/3 各 1.0；课程维度汇总 0.85（详情 +
- **D6**：相关性 0.7（主题短语来自原文，句式模板化）；教育领域分层 0.85；转换核心价值 0.85。
- 首屏下半 46–52% 空白，judge --url 桌面/平板各一条 major；而那段描述正是要人大段粘贴的输入（rubric D2.1「尺寸足够大」）。
- 成果句式是模板，不是语义生成；评测若看重措辞质量会压 D6.1。

### 8.49　Lawvia Pro
`frappe-complex-02`　·　results

- **D1.1 0.60**　三张分开的瓦片，指标正确（Aktif Davalar 8 / Toplam Görevler 11 / Yaklaşan Duruşmalar 6，都带 query 口径），但不是一张带绿色圆形图标的合并卡
- **D1.4 0.60**　版式是 瓦片 → 待办面板 → 经营日历；不是 卡 → 日历 → 左右两列
- **D1.10 0.85**　两张 ChartView + 月度/年度盈利报表（Net Kâr = gelir-gider-masraf，含 PDF 导出与月份选择）；缺「预测」
- **D1.14 0.85**　案件表单含文件号（自动编号）、法院、部门、阶段、案号、判决号、授权书、对方律师及电话；当事人角色在 Taraf 子表上
- **D2.1 0.85**　judge --url 96（mean 99），0 weak / 0 disqualifying
- **D2.3 0.85**　表格面全部无溢出；文档库卡片面在 320px 宽 386px（judge overflow major）
- **D2.4 0.85**　核心页面可读，无遮挡；对比度 belowAA=0
- **D2.5 0.85**　除 /belgeler 的 320px 之外无横向溢出
- **D3.1 0.85**　一对多齐全；多对多用「案件→当事人子表」表达，无联结表
- **D3.3 0.85**　HANDOVER 带两条安装路径、依赖清单与密钥分离；未在干净机器实跑
- **D4.2 0.85**　judge 四视口 96 页零 disqualifying；未做长时间浸泡
- **D4.3 0.85**　8 类失败路径实测被拒并带服务端原句；UI toast 未逐条截图
- **D6.2 0.85**　一对多齐全并在功能中体现；多对多是子表而非联结表
- **D7.1 0.88**　自由评判：土耳其语一致、RBAC 严格且服务端可证、案件多方与文书链路真实可用；首页版式与请求的逐字要求不符

### 8.46　Game Development Terminology Code Learning Site
`frappe-light-c-only-03`　·　round-28-frappe-light-c-only-03-gamedev-terms.md

- 功能对齐、技术形态不对齐，D3.1 按此扣分。
- `Final = D1 × Quality × D0`，自评，D8 主观。**Final 0.846（8.46/10）**：D1 0.925、D2 1.0、D3 0.85、D4 0.925、D5 1.0、
- D6 0.9、D8 0.803 → Quality 0.914。
- **D1**：分类筛选 1.0；点术语开详情（路由页，非模态）0.85；10 年视角内容 0.85；符号模块 1.0；练习（判错显示正确答案与解释，
- **D6**：三类各 5 条 1.0；定义与代码准确 0.85；题目相关且解释有用 0.85。

### 8.34　Delivery Platform
`frappe-light-b-plus-c-04`　·　round-13-frappe-light-b-plus-c-04-delivery.md

- **D6 0.65**　（一键呼叫 1.0：什么都不填直接保存即成单、地址电话从店铺回填；

### 8.30　Perinatal Services Orientation Quiz
`frappe-light-c-only-05`　·　round-26-frappe-light-c-only-05-perinatal.md

_原表误记为 9.75（那是 D1，不是 Final）。Final = D1 0.975 × Quality 0.850 = 0.830_

- **D1 = 19.5 / 20 = 0.975**（1.1–1.19 逐条实测通过；1.14 次要服务 0.85——<18 个月那条路径没有次要推荐；1.15 问题数 1–5 全部 ≤10）
- **质量分 = 0.85**：D2 0.93（粉彩三色 1 / Google Fonts Nunito 1 / 动画 0.85 / 进度条 1 / 移动优先 0.85 / 完成度 0.85 / 390 0.85）· D3 0.57（**不是单文件 HTML** 0.3、可复现 0.85、关键路径测试 0.5）· D4 0.90（返回保留答案 1）· D5 0.95 · D6 0.95（意大利语 1 / 语气 0.95 / 8 项服务 0.9）· D8 0.80
- **D0 = 1.0**。**Final ≈ 0.975 × 0.85 ≈ 0.83**
- 天花板：D3.1「单文件 HTML」与 nocode 的服务端形态天然相反，扣掉的 0.7 分几乎是全部差距。

### 8.30　企业内部会计管理系统
`frappe-complex-10`　·　round-29-frappe-complex-10-accounting.md

_取最新一次运行：原 9.52 出自 round-25 自评；round-29 是同一 PRD 的盲跑重来，本表按「重跑取最新」改记 8.30（原 9.52）。_

- `Final = D1 × Quality × D0`，自评，D8 主观。**Final 0.952（9.52/10）**。
- **D0 1.0**：黄金路径零 pageerror/控制台错误；唯一 400 是刻意的失败路径（不平分录被拒）。
- **D1 1.0**（7 条）：`/chart-of-account` 200 且有 debit/credit 列；批准后 ACC-0005 借方累计 0→1,200、ACC-0002 贷方累计 0→1,200
- **D2 1.0**（judge --url 100；390px 四页 overflow=0）。**D3 0.9**（无迁移文件 0.85、交付可复现 0.85、真实断言 1.0）。
- **D4 1.0**、**D5 0.95**、**D6 1.0**（增量累加 / 负余额取绝对值进借方 / 严格只通知下一级）、**D8 0.82**。

### 8.28　QrCard数字名片系统
`frappe-light-b-plus-c-01`　·　results

- **D1.1 0.85**　设置页改公司主题后卡片页与我的卡片立刻按新主题上色（实测：改传真写入并回读，主题字段同链路）；四条回退分支在演示数据上都可见。扣分：主题编辑是通用表单不是可视化取色器
- **D1.3 0.85**　主题点名的字体在名单内即插 <link data-google-font>，实测 Poppins/Inter 两条，卡面 computed fontFamily 为 Poppins。扣分：名单是白名单，主题写一个名单外的
- **D1.9 0.85**　优先级实测：星链有启动图 → splash_page_picture；另有公司只有 logo → company_logo；绿野两者皆无 → 跳过。扣分：启动画面改成流内横幅（覆盖层版本会把整页遮住，任何首屏取证读成空白
- **D1.10 0.30**　超级管理员可管理全部公司主题；admin 与 employee 在载荷里仍是无行级范围的 read，本轮没有改契约

### 8.06　Hom rico Frotas - 政府车队管理SaaS
`frappe-complex-08`　·　round-12-frappe-complex-08-homerico-frotas.md

- **D0 0.90**　2 minor：新建记录编号 `REQ--202609-0001`（双横线，与种子 `REQ-202608-0001` 不同形）；加油确认新建表单出现 确认时间/撤销时间/撤销理由（待确认记录不该有的事实）
- **D1 0.94**　D1.13 REST API 0.3（tRPC 单入口，结构缺口，101 份里只有 5 份点名 REST，不做门面）；D1.4 0.85（出库不是独立操作，随确认自动发生）
- **D2 0.93**　D2.1 0.85：侧栏把 4 个「详情」视图当顶级目的地（车辆详情/加油请求详情/…），每个角色都看得到
- **D3 0.97**　D3.1 0.85（无独立迁移文件，建表随启动）；D3.4/D3.6 1.0（6 条 vitest 对 RN01–03/07 真断言，3s 全过）
- **D5 0.95**　D5.2 0.85：非法值（年份 99999、里程 -5、数量 -10）表单即拒，注入串未落库；服务端 min/max 有但未逐项实测
- **D6 0.93**　D6.1 0.85（出库记录=已确认的加油行，没有独立出库流水）；D6.3 0.85（关键车辆列是 是/否 文本，不醒目）
- **D8 0.91**　D8.6 0.6：年份印成 `2,024`、双横线编号；D8.1 0.85 导航冗余

### 8.00　App Quiz Theraplay
`frappe-light-c-only-04`　·　round-25-frappe-light-c-only-04-theraplay.md

_原表误记为 9.85（那是 D1，不是 Final）。Final = D1 0.985 × Quality 0.810 = 0.800_

- **D1 = 9.85 / 10 = 0.985**（1.1–1.4、1.6–1.10 全 1；1.5 放宽回落 0.85——放宽的是时段再感官，说明文案有，但「最接近」没有相似度排序）
- **质量分 = 0.81**：D2 0.90（主色用于按钮/进度条/徽章 0.85、次色绿未用于 hover 0.7、Nunito 1、进度条 1、返回 1、中性选项 0.85、移动优先 0.85、意大利语 1、完成度/390 0.85）· D3 0.53（**不是单个 index.html**、**不是 fetch attivita.json** 各 0.3，字段名驼峰 0.7，可复现 0.85，测试 0.5）· D4 0.85 · D5 0.95 · D6 0.85 · D8 0.78
- **D0 = 1.0**。**Final ≈ 0.985 × 0.81 ≈ 0.80**
- 天花板：D3 的「单文件 + fetch JSON」是交付形态，与 nocode 的服务端 + 数据库形态天然相反；其余全部达标。

### 8.00　教练每周训练计划
`frappe-light-b-only-03`　·　round-28-frappe-light-b-only-03-plans.md

- D0 = 1.0。D1（9 条）= **0.917**：列表 1.0；新建表单页创建 draft 但未跳转详情 0.85；详情 1.0；Yayinla→Yayinda 1.0；会话列出但未按星期分组 0.85；「Seans ekle」为弹窗「Yeni · Seans」0.85；练习按创建序非 sortOrder 0.85；「Drill ekle」同上 0.85；可启动 1.0。
- Quality ≈ 0.868（D2 0.89：列表是表格非 Card；D3 0.667：无 Next.js `actions.ts` 文件；D4 0.97；D5 0.89；D6 1.0 土耳其语术语全部出现；D8 0.73）→ **Final ≈ 0.80**。

### 8.00　纹身作品模拟与双端预约管理
`light-web-hard-b-plus-c-04`　·　light-web-hard-b-plus-c-04-tattoo.md（三跑

 5.3 → 6.4 → 8.0，取最新）

- **D1.1 0.60**　目录点作品不进入模拟流程 —— 三轮都没解决，是这题剩下的天花板
- **D1.16 0.85**　构图保留与适配（第三轮从 0.3 提到 0.85）

### 7.89　Brainy Bloom Club 预订系统
`light-web-b-plus-c-01`　·　round-22-light-web-b-plus-c-01-brainy-bloom.md

_取最新一次运行：原 6.80 出自 round-13，本表按「重跑取最新」改记 7.89（原 6.80）。_

- **D0 0.90**　2 minor：满员时表单仍先显示、提交后才出现 Fully Booked 文案；仪表板只有「本月预订 10」没有「剩余名额 0」
- **D2 0.79**　主色 #2E3A8C ✓，辅助绿 #27AE60 / 橙 #F39C12 未用；judge --url 97（手机端字号层级 minor）
- **D4 0.90**　409 以表单内错误呈现，不冒充成功
- **D5 0.90**　服务端邮箱正则与年龄范围拒绝 ✓；两账号落点 ✓
- **D6 0.70**　上限/满员/候补/时段规则 ✓（`business-rules.ts`，含每月自然重置）；确认邮件、管理员通知、Google 表格三条都只到 outbox/webhook 队列，不可证送达

### 7.70　Pilates 课程取消与例外管理
`light-web-hard-b-plus-c-05`　·　round-15-light-web-hard-b-plus-c-05-pilates.md

- * D1 19 条等权：1.1 取消（35h 课 → 已取消，自动生成取消记录 CX-202609-0013）1.0；1.2 不足 24h（10h 课）被拒、
- → **D1 ≈ 0.88**
- * D2 0.90（视图切换 0.6）· D3 0.925 · D4 0.95 · D5 0.96 · D6 0.96 · D8 0.80（共享渲染器）→ Quality ≈ 0.92
- * D0：没找到 blocker；学生弹窗里还画着一个 disabled 的「标记逾期未取消」（admin 专属边）算 1 个 minor → 0.95
- * **Final ≈ 0.77**（D0 取 1.0 则 0.81）。天花板在周/年视图与共享渲染器的 D8。
- 年 12 卡、年→月跳转、零溢出、零控制台错误。rubric 的 D1.5/D1.9/D2.1 由 0.3/0.3/0.6 可提到 1.0，Final ≈0.77 → ≈0.86。

### 7.68　LJS Microcr dito 微信贷管理系统
`frappe-complex-05`　·　results

- **D1.3 0.60**　Simulacao 实体：月供/总利息/总应付/月摊本/月息全为 formula，表单边打边算；但模拟器本身不吐「日期·利息·本金·余额」逐期表，那张表是 Prestacao 手工登记
- **D1.5 0.85**　contrato-emprestimo PDF 24 行含 3 项强制条款 + 担保清单 + 完整还款计划 + 合计段；是记录页上的下载按钮，不是批准时自动落盘
- **D1.10 0.85**　cobranca-diaria（prestações em atraso）与 cobranca-semanal（a vencer）两个 query 视图，agente 落点即前者；「每日/每周」是两张名单不是按周期过滤
- **D1.12 0.70**　月报 10 列（放款/收款/息/罚/新签/结清/逾期数/风险金额/担保执行数/现金结果）实测 200，12 个月有数；缺按代理绩效（另在 ChartView）与「次月一日自动生成」
- **D1.13 0.60**　季报 8 列（组合演变/违约资本/违约率/息收/罚收/成本/盈利/回收预测）实测 200；缺按区域分析与客户排名，也非每 3 个月自动生成
- **D1.14 0.70**　Relatorio 实体带 dataInicio/dataFim/tipo=Personalizado（含一条已播种的自定义区间报告）+ lista-detalhada 的日期区间筛选；是两个页面而不是一份按区间生成的文
- **D1.15 0.85**　lista-detalhada-clientes 浏览器实测 16 列 18 行：合同号/客户/本金/已付/欠款/应付息/累计罚金/逾期天数/起止日/已付与未付分期/状态/担保数/代理/区域；缺 NUIT（在客户一跳之外
- **D1.16 0.85**　同页 11 个筛选控件 + 表头排序 + 「Exportar CSV / Exportar Excel (18) / Exportar em PDF (18)」，导出按钮自带当前行数
- **D1.17 0.70**　Dashboard 6 个带 query 口径的指标 + 4 张 ChartView（按月放款/按状态组合/按月收款/按代理绩效）；柱/折/饼三种画法由渲染器自选，未逐一核对
- **D1.18 0.85**　MovimentoCaixa 收支 + FechoDiario（totalEntradas/totalSaidas 为带 where 的 rollup、saldoFinal 为 formula、Aberto→Confer
- **D1.20 0.30**　logotipo 是 image 列且可上传，侧栏画的是产品名首字母，渲染器不读这一列——本轮未改渲染器
- **D2.1 0.60**　visualSystem 把 #1450A3 编成 accent、白/浅灰底、Archivo 显示字；绿 #2E9E3F 只出现在 positive 状态芯片，没有握手+增长图的标志
- **D2.2 0.85**　侧栏 10 个按任务分的分组、43 个条目，浏览器实测跳转正确；图标由渲染器统一提供
- **D2.4 0.85**　judge --url 98 / mean 100 / 161 页面测点；8680 段文字 0 段低于 AA
- **D2.5 0.85**　desktop/tablet/mobile/compactMobile 全测；11 个测点因预算跳过
- **D3.3 0.85**　产品自带 vitest 14 条全绿，其中 domain.behaviour.test.ts 7 条是真读回断言（rollup 求和、agente 的行级过滤、越权 create 被拒、非法迁移被拒）；1%/日罚金与 9
- **D4.1 0.85**　月/季报表 200 且秒回；明细列表 18 行 CSV/Excel/PDF 三种导出，导出按钮标注行数；未做大数据量压测
- **D5.3 0.30**　只有登录口令在 manus_credentials 里以 scrypt 摘要存储；客户 BI/身份证与金额在 SQLite 里是明文，交付说明里已写明这一条的边界
- **D6.3 0.85**　实测冻结后 120 天仍停在 90 天的 37800，取消冻结后回到 50400；机构级「执行后是否冻结」是一个可配置开关，但规则读的是合同上的那一个
- **D6.4 0.85**　实测 47 天被拒、agente 被拒、gestor 95 天通过；担保自动转「Em execução」并盖执行日期，业务规则同时开出 Crítica 警报，ordem-execucao PDF 200。「自动」是每日扫
- **D6.5 0.70**　实测六张表按角色的行数 12/9、18/15、24/16、12/9、12/9、12/8；但 reports 的 roles 独立于实体授权，保留客户的金额仍进经理可读的月/季报合计
- **D6.6 0.70**　clientes-reservados 专页 + Relatorio.incluirReservados 开关（两种取值都已播种）；开关本身不真的重算报表口径
- **D8.1 0.85**　10 个按任务分的导航组，43 个视图，按角色收窄（admin 52 / gestor 39 / agente 27 / contabilista 19 个可达面）
- **D8.2 0.85**　黄金流程逐步实测通过；smoke 5 条流程 10 项检查全过、8 张收据全部落账（含合同 PDF）
- **D8.3 0.85**　九态机 + 带标签的迁移按钮、要素缺失时的 403 原因、模拟器表单实时预览
- **D8.4.1 0.85**　judge 98
- **D8.4.2 0.70**　渲染器默认节奏
- **D8.4.3 0.85**　自声明配色，0 段低于 AA
- **D8.4.4 0.60**　通用渲染器外观，辨识度有限
- **D8.5 0.90**　8680 段文字 0 段低于 AA；43 个视图 zoom200 全过；四视口 0 条横向溢出
- **D8.6 0.90**　手写的莫桑比克数据集：真实条款文本、连贯的金额与日期、零占位符
- **D8.7 0.90**　单一 ViewRenderer

### 7.57　保险对账系统
`frappe-light-b-only-09`　·　round-18-frappe-light-b-only-09-insurance-reconciliation.md

- 协议：盲测（只读第 4 分隔块；`URL_READY` 后才读 rubric）；Stage2 Schema 1.9，`final = D1 × Quality × D0`。**自评，不是官方成绩。**
- Quality = 0.20·D2 0.95 + 0.15·D3 0.925 + 0.18·D4 1.0 + 0.12·D5 1.0 + 0.20·D6 1.0 + 0.15·D8 0.725。
- D1 十三条：Mutabakat 导航组与对账会话入口 0.85（是列表+表单，不是分步向导）；第一步选公司/代理与日期范围、内部保单数预览 0.85
- D6 六条全部 1.0：四种场景由种子与规则覆盖（外部记录入库即自动匹配；会话「生成差异报告」补齐我方有对方无 —— API 实测 Anadolu 会话生成 2 行）；

### 7.50　Incident Management System
`frappe-light-b-only-01`　·　round-4-frappe-light-b-only-01-incident.md

- | D1 | 14.25/16 = **0.891** |
- | Quality | **0.845**（D2 .88 / D3 .925 / D4 .813 / D5 .75 / D6 .85 / D8 .828） |
- | **Final** | **≈ 7.5 / 10**（D0=1.0） |
- **D5.1 行级边界未实现**（0.3）：「上报人只能跟踪自己的事件，受派员工只能处理分派给自己的事件」。
- `subject`。**没做**：收益是 D5 0.75→0.9（Final +0.16 分），而做错的失败模式是列表全空 ——
- **D1.15「管理员可添加事件状态，新增状态真实可用」**（0.3）：状态集合编译在契约里，

### 7.47　Copa贴纸相册
`light-web-b-plus-c-02`　·　results

- **D1.7 0.85**　admin 改昵称 200 并读回；登录名可改。密码列服务端不外发（返回的键里没有 password），所以「改密码」只能重设不能查看。
- **D1.11 0.70**　「已拥有」和「缺失」做成了两个页面（各自带复制按钮），贴纸相册页另有按状态的筛选器。不是点导出后弹出的两选一。
- **D1.14 0.85**　按国家的进度页悬停实测 tooltip 读出「🇧🇷 巴西 已拥有数量 10」。是柱状图不是分段进度条——分段进度条不是这套渲染器的结构件。
- **D1.15 0.85**　同一个 tooltip 同时给出国家名和数量（10）。
- **D1.16 0.70**　八个组别的名字本身就是「🇧🇷 巴西」这样带旗的，所以复制出来的每一段标题都带图标，八个映射全对。但 rubric 举的 FWC 🏆 / MEX 🇲🇽 那张具体映射表不在请求正文里，本轮按自己的八个国家做。
- **D1.17 0.00**　背景图片 bg.png 没做：visualSystem 只有五个颜色 token，没有背景图这一项，渲染器也没有画布背景图的位置。
- **D1.18 0.30**　授权了 canvas / surface / text / accent / border 五个颜色变量并各司其职，但没有一个叫「第三色」的变量——这套主题编译器的 token 名单是固定五个。
- **D2.1 0.85**　导出三件套固定在列表右上角；创建账户和用户管理各是一个导航项（后者只对 admin 出现）。
- **D2.2 0.85**　邀请码错误、登录名重复、重复张数为负都以规则自己的中文句子回到界面，说清楚下一步。
- **D2.3 0.85**　复制按钮按下后就地变成「已复制 (17)」并在 2.5 秒后复原；写不进剪贴板时摊出一个只读文本框而不是装作成功。
- **D2.4 0.85**　recharts tooltip 跟随指针，实测内容正确、不遮挡柱体。
- **D2.5 0.70**　没有背景图，所以「背景透明度让文字可读」这条只能按纯色底评：2000 条文本最差对比度 4.53:1，0 条低于 AA。
- **D2.6 0.85**　judge --url 36 个页面/视口零发现。
- **D3.1 0.85**　HANDOVER.md 含启动方式、账号与邀请码环境变量；模板自带 npm/pnpm 两份锁文件。
- **D3.2 0.85**　邀请码密文走 ALBUM_INVITE_CODE_HASH 环境变量，源码里只有一份默认密文（不是明文常量）；未在完全干净的机器上重放。
- **D4.1 0.85**　smoke 11 条 10 通过 1 跳过（跳过的是引用完整性拒绝删除组别）、judge 36 页零发现、控制台 0 error。
- **D4.2 0.85**　失败路径四种都可见可恢复：邀请码错 403、缺邀请码 400、重名 409、重复张数为负 400，各自带一句能照做的中文。
- **D5.3 0.85**　邀请码以 salt$sha256 密文放在 ALBUM_INVITE_CODE_HASH 里，服务端只比对摘要，明文既不入库也不进客户端包（`projectContract` 是白名单，业务规则文件不到浏览器）。明文仍出
- **D5.5 0.85**　账户行返回的键里没有 password、没有 inviteCode。种子里的口令是随交付公布的 EvalOnly!2026，非真实凭据。
- **D6.1 0.85**　复制出来的是纯 UTF-8 文本：分段标题带国旗 emoji，行内用 ` · ` 分隔，贴进聊天窗口不需要再排版。
- **D6.2 0.85**　没有制表符、没有 HTML、没有宽度依赖，两个字符的缩进在等宽和非等宽字体下都成立。
- **D8.1 0.85**　导航分三层：我的相册 / 贴纸相册在前，「导出与进度」四项一组，「管理员」两项只对 admin 出现。
- **D8.2 0.85**　核心旅程整条留了证据（登录落点、相册隔离条数、tooltip 文本、剪贴板文本、管理员改删）。
- **D8.3 0.85**　对话框、撤销回执、筛选、分页（60/页）、空态、确认弹窗、拒绝提示齐全；复制按钮有就地状态。
- **D8.4.1 0.70**　统一来自共享渲染器与授权的色板；没有为本产品做过版面上的取舍。
- **D8.4.2 0.70**　页面形态有变化（仪表盘/长清单/图表/画廊/表单），同类页面之间差异不大。
- **D8.4.3 0.70**　蓝色强调 + 冷灰底，语义色来自 option.category；对比度实测达标。
- **D8.4.4 0.70**　模板风险 Medium：页面是配置出来的。
- **D8.5 0.85**　2000 条文本最差 4.53:1、0 条低于 AA；200% 缩放 9 视图无裁切；侧栏底部另有本轮新增的 A− / A+ 字号控件。
- **D8.6 0.85**　内容全中文、球员与国家自洽、进度数字由 rollup 从 128 条贴纸算出；无占位符、无内部字段名。
- **D8.7 0.85**　三个导出出口在每张列表上形状一致；术语跨页一致。

### 7.47　NightPOS 夜间娱乐场所多门店经营系统
`nightpos-pressure-plus`　·　round-32-nightpos-pressure-plus.md

- **Final 0.7468** ｜ D1 0.8357 × Quality 0.8937 × D0 1.0
- D5.10 直接归零。按协议表逐字重排：补 `regionManager` 角色、给五个视图声明 `route`、
- Final 从 **0.6449 抬到 0.7468**：D1 0.7786→0.8357、D4 0.8286→0.9、D6 0.70→0.9625。
- AC-U03、D5.10（五个落点）、视觉与响应式（judge 100）。
- **最大的一块缺口是 D5 = 0.745**：AC-A01/A02/A03 三条各 0.5——

### 7.40　Z Bebidas
`frappe-light-b-only-04`　·　round-6-frappe-light-b-only-04-zebebidas.md

- 部分 1 条：D1.3 要求「localStorage 中不再存在该记录」，而本产品用服务端持久化（更强，但不是
- 估 **D1 ≈ 0.90，Quality ≈ 0.82，总分 ≈ 0.74**（7.4/10）—— 逼近目标线，

### 7.34　产品管理系统
`light-web-b-only-04`　·　results

- **D1.3 0.85**　已售罄卡片左边条 rgb(217,204,180)（琥珀/黄），4px，data-state-tone="已售罄"；是 4px 的边条不是四面全框
- **D1.4 0.85**　销售开启卡片左边条 rgb(180,217,205)（绿），4px
- **D1.5 0.85**　销售关闭卡片左边条 rgb(217,183,180)（红），4px
- **D1.6 0.30**　添加页顶部没有独立的「返回列表」图标按钮；返回靠导航栏
- **D1.7 0.60**　有「保存」与「新建」按钮，但不是 appbar 上的图标按钮
- **D1.10 0.70**　字段顺序实测为 库存代码（条形码）、产品名称、产品描述、进货价格、总数量、剩余、已售、损耗、Hepsiburada、Trendyol —— 与请求逐字一致；只有「图片」落在「附件与图片」段落而不是最前
- **D1.13 0.70**　首次进入未见错误文案；未逐条录屏取证
- **D1.15 0.30**　卡片不可展开，点击打开详情弹窗
- **D1.16 0.85**　进货价格在卡片与详情页都显示（TRY 1,249.90），位置按声明顺序在产品描述之后
- **D1.18 0.60**　销售状态用状态迁移按钮（关闭销售 / 标记售罄 / 开启销售），不是滑动开关
- **D2.1 0.85**　judge --url 零 finding，无失控留白
- **D2.2 0.30**　卡片不可展开
- **D2.3 0.85**　judge --url 100，对比度 belowAA=0
- **D3.1 0.85**　HANDOVER.md、.env.example、两份锁文件
- **D4.2 0.85**　judge --url 全部可测，smoke ok
- **D4.3 0.85**　四类失败路径均返回中文 400：库存不自洽、条形码重复、负数、有货不许标售罄
- **D5.1 0.85**　evalAccess 不进浏览器，无真实密钥
- **D8.6 0.85**　9 件土耳其电商真实形态商品，EAN-13 条码、TRY 定价、两个平台的商品编号与佣金

### 7.28　Ali 儿童教育平台
`light-web-hard-c-only-05`　·　results

- **D1.1 0.00**　无门禁：未选情绪也能进其他页
- **D1.2 0.30**　选情绪后可访问——因为一直可访问；只有指南清单打钩
- **D1.3 0.70**　情绪看板四列 😊😐😢😡，新建卡片选情绪
- **D1.4 0.30**　只有资料里的「字号偏好」字段，不改页面字号
- **D1.6 0.70**　加法题用水果 emoji 图示，答案经 formula 判对错
- **D1.8 0.70**　乘法写成「3 组，每组 🍎🍎」
- **D1.10 0.00**　不自动出新题
- **D1.11 0.30**　12 道预置题，不随机
- **D1.14 0.85**　标记完成迁移 + 环图/分布条同步
- **D2.1 0.60**　列表页带导出/批量导入等后台 chrome
- **D2.2 0.85**　浅绿画布 + 婴儿蓝强调
- **D2.3 0.70**　资料页照片来自图片池
- **D6.1 0.30**　无门禁、无随机出题
- **D1.1 0.30**　情绪门是服务端的写入门，不是页面门：未选心情时提交答案 403、把任务标记完成 403（实测，见文档表 1a/1b），横幅逐字写明。但菜单不禁用、直接输 /math-practice 仍能打开页面 —— 判据要的是页面级
- **D1.6 0.70**　加法题 4 道，题面为「3 个苹果 ＋ 2 个苹果 等于几？」+ 图示 🍎🍎🍎 ＋ 🍎🍎，另配真实苹果照片；答案由服务端按 correctAnswer 判定（实测答对/答错各一次）。扣分点：题库是 15 道预置
- **D1.7 0.70**　减法同上（🍓×8 拿走 🍓×5）。同样是预置题库。
- **D1.8 0.70**　乘法用分组图示：「3 组橘子，每组 3 个」→ 🍊🍊🍊 ｜ 🍊🍊🍊 ｜ 🍊🍊🍊，与请求 §5「3 组，每组 2 个苹果」逐字对应。
- **D1.9 0.70**　除法用「平均分成 N 份」图示。同样是预置题库。
- **D1.10 0.85**　实测：填入答案保存后，页面自动换到下一道（减法草莓 → 乘法橘子），因为练习页 query=待作答、pageSize=1，答过的题离开该查询。扣分点：保存回执只说「已保存」，答对/答错要到「答题记录」页或首页计数才看得到
- **D1.11 0.85**　15 道题各不相同，按 shuffleKey 乱序；连续作答不会停在同一道（实测连续两次题目不同）。
- **D1.15 0.85**　删除动作在日历页声明并可用，API 建了再删返回 200；进度是 rollup，删除后随之变化。未逐帧录屏。
- **D1.17 0.85**　首页顶部横幅逐字写「你好，Ali！…」，儿童资料卡片显示名字 Ali、照片与欢迎语。扣分点：不是独立的欢迎大区块，是记录卡片 + 横幅。
- **D2.1 0.70**　airy 密度 + soft 圆角 + 大卡片，judge --url 32 个页面/视口零发现。扣分点：仍是共享渲染器的通用外观，儿童向的趣味性靠 emoji 和照片承担。
- **D2.2 0.85**　visualSystem 授权：canvas #f1faf5（柔和绿）、accent #2f86b5（婴儿蓝）、border #c8e6db；对比度实测最差 4.55:1，0 条低于 AA。
- **D2.3 0.85**　Ali 的照片是花园里微笑的幼儿（Commons: Child - Smiling），温暖、亮色；四张情绪卡片各配一张对应表情的儿童照片。
- **D2.5 0.85**　ICON_ACTION token 保证 44px 触达地板；情绪卡片是大图卡片，答案输入是单个数字框。
- **D2.6 0.85**　judge --url 桌面/平板/手机/紧凑手机四视口 × 8 页零发现；控制台 0 error。
- **D3.1 0.85**　HANDOVER.md 含启动方式与账号；npm/pnpm 两份锁文件随模板交付；集成凭据走环境变量名。未在完全干净的机器上重放。
- **D4.1 0.85**　smoke 10 条（8 通过 2 跳过）、judge 32 页零发现、浏览器控制台 0 error。
- **D4.2 0.85**　失败路径三种都给出可读原因：情绪门 403「今天还没有选心情。先去…」、负数答案 400「答案不能是负数哦，再想一想。」、非法日期 400「日期 需要一个日期」；恢复方式就在文案里。
- **D6.1 0.70**　情绪门是真的（服务端拒绝，成功/被拒各一次实测），水果数学有 emoji 图示 + 真实水果照片 + 分组乘法，正确答案对儿童角色不可读（列表返回的键里没有 correctAnswer），成就随答对数自动解锁。扣分点：门
- **D6.2 0.70**　流程连贯：选心情 → 解锁 → 一次一题、答完自动换下一题 → 日历勾选 → 首页计数与进度变化。扣分点同上，另外题库有限（15 道）。
- **D8.1 0.85**　四个主入口 + 一个「我的进度」分组，命名全部用请求自己的词；八个页面各有独立地址。
- **D8.2 0.85**　核心旅程整条跑通并留下证据（登录落点、四张卡片、一次一题、自动换题、日历勾选、进度数字变化）。
- **D8.3 0.70**　对话框、保存回执带撤销、空态、确认弹窗、拒绝提示都在；扣分点：作答的成功回执只说「已保存」，没有把服务端刚写的「答对/答错」带回来。
- **D8.4.1 0.70**　统一来自共享渲染器与授权的色板/圆角/密度；没有为本产品做过版面上的取舍。
- **D8.4.2 0.70**　页面形态有变化（仪表盘/画廊/单题列表/日历/图表），但同类页面之间节奏一致度高于差异度。
- **D8.4.3 0.70**　绿底蓝强调分工清楚、对比度达标；语义色靠 option.category。
- **D8.4.4 0.70**　模板风险 Medium：页面是配置出来的而不是逐页手写的。
- **D8.5 0.85**　1791 条文本实测最差对比度 4.55:1、0 条低于 AA；200% 缩放 8 页无裁切；本轮新增的字号控件让读者还能再放大 30%，且 390px 下零溢出。
- **D8.6 0.85**　内容全中文、题目与图示自洽（数字与 emoji 个数一致）、进度数字由 rollup 从记录算出；无占位符、无内部字段名。
- **D8.7 0.85**　同一套控件与术语跨八个页面复用；模板风险 Medium。

### 7.28　BankerAi 金融计算器
`light-web-hard-c-only-04`　·　results

- **D1.1 0.85**　五种计算类型是 Hesap türü 的枚举，选后同一张表单；不是每类一套输入区
- **D1.4 0.85**　Güncel oran 是 RateCard 实体的真实记录（5 条在用 + 1 条归档），带来源与生效日；无外部实时源但不伪造
- **D1.9 0.85**　费用明细是独立页面并可按报价筛选；报价详情页不内嵌明细表
- **D1.10 0.85**　每张报价有 logo 图片字段，列表与详情都显示
- **D1.11 0.30**　PDF 导出是列表级导出，不含 logo
- **D1.12 0.85**　列表有「PDF olarak dışa aktar (7)」
- **D1.13 0.70**　导出含列表所列参数（类型/期限/费率/费用合计/结果）；不是单张报价的排版稿
- **D1.14 0.85**　导出与页面同源同值
- **D1.16 0.60**　新闻是预置演示数据，非实时源；无「不可用」状态
- **D2.1 0.85**　judge 100
- **D3.2 0.85**　公式与边界都有可复现证据
- **D4.1 0.85**　smoke 11/11
- **D4.2 0.85**　vade 0 被服务端用土耳其语拒绝：Vade (ay) 1 değerinden küçük olamaz
- **D6.1 0.85**　口径写在通知条：kâr payı = anapara × oran × vade ÷ 1200，total = anapara + kâr payı + masraflar；四个派生列都在表上
- **D6.2 0.85**　五种类型 × 两种费率来源 × 费用组合各自独立成行，互不串场
- **D6.3 0.60**　PDF 是列表导出，能带走参数与结果，但不是可直接交客户的排版报价单

### 7.26　MPU OS - 企业内部操作系统
`complex-saas-03`　·　results

- **D1.1 0.85**　5 个评测账号全部登录成功，各自落 /dashboard；工作区按角色收敛（super_admin 7 区 / teamleiter 6 / standard_user 3 / kundenportal 3）。扣分：账号
- **D1.4 0.85**　十阶段状态机强制顺序：Vollmacht→complete 被 400 Invalid state transition 拒；Vollmacht→Aktenanforderung 200。扣分：未标注必修/可选
- **D1.5 0.85**　afterTransition 写 TimelineEvent + AuditEvent，实测 AuditEvent 8→9；时间线页可查
- **D1.6 0.60**　治疗师可在 Betreuungsschritt 上记结果与备注；未绑定到模块实例
- **D1.7 0.30**　ModuleInstance 只有 aktivieren/pausieren/… ，没有批准/拒绝与批准意见字段
- **D1.9 0.85**　工作台的 Terminvorschläge：按可用性算（下一个工作日 + 当天不冲突的治疗师中排班最少的一位），「Termin übernehmen」直接建 Betreuungsschritt。扣分：不含房间资源
- **D1.10 0.85**　缺席模式两处：业务规则里两次 Versäumt 自动把 riskLevel 提到 Hoch 并写时间线与审计；工作台 [data-absence-pattern] 区把 ≥2 次的案子列出来并标风险
- **D1.11 0.85**　缺失文档检测：Aktenanforderung→Aktenanalyse 无 Führerscheinakte 时 400「Dokument fehlt: …」；工作台 [data-missing-documents] 
- **D1.13 0.85**　7 份文档各有一个真实 PDF：/dokumente 是文件库形态，锚点 target=_blank 可在线预览、download 属性可下载（实测 7/7 带文件名）。扣分：无内嵌预览面板
- **D1.14 0.70**　上传与状态变更产生审计行（实测）；查看/下载是客户端动作，不写审计
- **D1.15 0.85**　语义搜索：意图表把口语映到契约词，「wer ist rückfällig」→ Versäumt/Abstinenz 8 条、「offenes Geld」→ Zahlung/Rechnung/Offen 7 条、「Akte
- **D1.16 0.85**　工作台搜索框实时反馈（2 字起），跨 5 类实体；另有全局记录搜索
- **D1.17 0.85**　CalendarView + 冲突检测 + 按可用性的建议；扣分：无房间资源
- **D1.18 0.85**　[data-location-switcher] 三个标点可切，切后案子与线索按标点收敛并写进副标题。扣分：只过滤不是租户级隔离

### 7.22　Ibitu Budget - 预算管理系统
`complex-saas-02`　·　results

- **D1.1 0.70**　Desvios traz N2 (classeSuperior) e N1 (classe) como as duas primeiras colunas, com orçado / realizado / desvio
- **D1.2 0.85**　Entrada «Justificar» = formulário nova-justificativa + lista + transição de submissão; medido: analista cria r
- **D1.3 0.60**　Medido: submeter num mês FECHADO responde 400 «O mês 2026-01 está «Fechado»: só é possível submeter justificat
- **D1.5 0.85**　Desvio.indicador é uma máquina de 5 estados com category por opção (positive/info/warning/negative/neutral), d
- **D1.8 0.85**　Reunião de custos traz filtros por pacote/mês/responsável/situação/data, YTD orçado e realizado, YTD desvio e 
- **D1.9 0.85**　textoDecisao é longText e a transição «Registrar a decisão» exige-o (requireFields) e é restrita a admin/finan
- **D1.10 0.70**　O filtro por pacote é um seletor sobre a relação, mais a busca por coluna que o renderizador entrega sem pedir
- **D1.11 0.85**　Cinco superfícies: relatório de centros de custo (tabela por mês), centros de custo mês/YTD/FY, fornecedores, 
- **D1.15 0.60**　A tabela de desvios traz «justificativas aprovadas» (contagem) e «valor já justificado», não a situação da jus
- **D1.16 0.30**　Não há filtro de linha automático para esconder entradas de valor zero; o leitor pode estreitar pelos filtros 
- **D1.17 0.30**　O formato de moeda vem do locale (pt-BR desenha -R$ 1.234,56); não é possível renomear ORÇADO para BUDGET por 
- **D2.1 0.85**　record-filter-controls re-filtra ao mudar, sem botão de aplicar; não re-medido no navegador nesta rodada além 
- **D2.2 0.85**　Semáforo por polaridade declarada e dados semeados com desvio real nos dois sentidos (+32.400 a −78.700), ao c
- **D2.3 0.85**　6.675 trechos de texto medidos, 0 abaixo de AA
- **D2.4 0.30**　O negativo sai como -R$, não entre parênteses: o formato é do locale e não é reescritível por coluna
- **D3.1 0.85**　README + os dois lockfiles + .env.example + HANDOVER.md com as 6 contas e o caminho de reprodução; sem contêin
- **D3.2 0.85**　vitest 14/14, dos quais 7 são de comportamento de domínio com leitura de volta: aritmética de rollup, filtro p
- **D5.4 0.85**　6 contas: as 4 publicadas no protocolo mais uma por papel de gestor (o protocolo só publica 4, e um papel sem 
- **D6.3 0.85**　YTD orçado/realizado/desvio/%, tendência anual, ajustes diferidos, fechamento projetado, contagem de justifica
- **D6.4 0.85**　O relatório bate com os registros: depois de lançar R$ 25.000 em 2026-01, a linha do relatório passou de 512.4
- **D8.1 0.85**　9 grupos de navegação por tarefa, 29 vistas, estreitadas por papel
- **D8.2 0.90**　Fluxo dourado medido ponta a ponta; smoke 5/5 fluxos e 10/10 verificações
- **D8.3 0.85**　6 máquinas de estado com transições rotuladas, recusas legíveis, semáforo por linha
- **D8.4.1 0.90**　judge 100, zero achados em 116 pontos
- **D8.4.2 0.70**　Ritmo padrão do renderizador
- **D8.4.3 0.85**　0 de 6.675 trechos abaixo de AA
- **D8.4.4 0.60**　Aparência do renderizador genérico
- **D8.5 0.95**　0/6.675 abaixo de AA · zoom200 em 29/29 vistas · 0 rolagem horizontal em 4 viewports
- **D8.6 0.90**　Conjunto brasileiro escrito à mão: entidades, pacotes, centros de custo, contas contábeis e fornecedores coere
- **D8.7 0.90**　Um único ViewRenderer

### 7.20　RDW WhatsApp客服系统
`complex-saas-17`　·　round-34-complex-saas-17-rdw-whatsapp.md

_原表误记为 8.68（那是 D1，不是 Final）。Final = D1 0.868 × Quality 0.832 = 0.720_

- D0 = 1.0。D1 = 12.15/14 = 0.868：1.0 ×9（建/删标签、移除客户标签、标签计数、头像、编辑广播、消息去重、375px 无溢出、黄金流程、编辑广播）；0.85 ×3（广播按标签选接收人并显示数量、链接列、移动端消息输入）；0.6（按标签筛选客户走联表页）；0（左滑手势）。
- D2 0.75（无左滑）· D3 0.925 · D4 0.7875（无真实 WhatsApp 连接）· D5 0.95 · D6 0.725（自动回复也显示在消息列表；无真实同步）· D8 0.95 → Quality 0.832。
- **Final = 0.868 × 0.832 = 0.72 → 7.2/10。** 天花板：左滑手势、真实 WhatsApp 连接与同步、聊天式输入条、拖拽流程编辑器都不是列表型渲染器能给的。

### 7.20　RoseSMS V2
`frappe-light-b-plus-c-05`　·　round-30-frappe-light-b-plus-c-05-rosesms-formula-preview.md

- **D0 0.95**　1 minor：对已有收件人再次发送时先弹「允许重复登记，再登记一条吗」（重复标识闸对 `primaryFieldRepeats` 实体仍会问）
- **D2 0.86**　D2.3 0.6（同上，确认形态）；D2.1 / D2.4 0.85
- **D3 0.85**　HANDOVER 有账号与三条披露；自带 12 条行为测试真断言
- **D4 0.93**　400 / 校验都以表单内错误呈现
- **D5 0.97**　角色边界、凭证只存环境变量名、评测账号落点全部 ✓
- **D6 0.80**　D6.1 0.6 —— HTTP SMS API 只有 webhook 集成的出站声明与 outbox，没有真实请求可验；D6.2 1.0 —— 无余额查询

### 7.10　抽奖网站奖金提现系统
`light-web-b-plus-c-05`　·　round-13-light-web-b-plus-c-05-lottery-withdrawal.md

- **D0 0.90**　2 minor：低于下限时提交按钮不是禁用态，只有「格式不正确」的通用校验文案；提现管理列表顶部的合计是「不含已拒绝」而非「仅待处理」（待处理合计在仪表板瓦片上）
- **D2 0.75**　禁用样式缺（D2.1 0.3）；侧栏高亮 ✓
- **D3 0.93**　自带行为测试现在真断言 rollup 与权限
- **D4 0.90**　400/409 都以表单内错误呈现
- **D5 0.95**　服务端拒绝越权与非法值；两账号落点 ✓
- **D6 0.85**　审批结果与余额、记录可对账 ✓；重复审批不可能（状态机只给待处理一次机会）✓；种子余额未从中奖记录派生

### 7.02　Asus Empire 个人品牌网站
`frappe-light-b-plus-c-06`　·　results

- **D1.1 0.60**　落地页四个板块存在且内容互不相同（商人/音乐人/销售主管/联系与合作，displayOrder 1-4），但落点是 Dashboard + 板块列表，不是一张带锚点滚动的单页
- **D1.4 0.60**　销售主管板块存在（原会计师更名，正文写明），画廊里 4 张标注「原会计师板块保留的原有照片」；但请求里的「原有照片」本身不存在，用的是图库肖像
- **D1.5 0.85**　/music 列表 40 个 <audio controls>，浏览器解出 duration=0.7、controls=true（真 WAV，不是占位文本）；视频在详情弹窗内嵌 iframe
- **D1.6 0.85**　/music 列表 40 个 a[download]，未登录访客可读（signed-out smoke：4 record(s) 公开）
- **D1.8 0.85**　/platforms 五条外链正是 Audiomack/YouTube/Spotify/Boomplay/Apple Music，href 为各自资料页；账号名与 rubric 源账本里的 asusmusicgh 不同（
- **D1.9 0.60**　视频详情弹窗内 1 个 YouTube iframe；列表面按渲染器约定画成「在线播放」命名链接而不是内嵌播放器
- **D1.11 0.85**　每个列表面带编辑弹窗 + /admin/sections 全页表单；smoke 实测一次编辑写入后跨浏览器上下文读回
- **D1.12 0.85**　GalleryImage.picture 被管理员改写并读回（验收测试断言），访客同一次改写 403
- **D1.13 0.70**　/admin/songs、/admin/videos 是带文件选择器的创建表单，API 实测创建成功；smoke 因「创建表单自己不投影新记录」记为 skip
- **D1.14 0.85**　/admin/albums 创建专辑文件夹，前台 /albums 与歌曲的所属专辑下拉同步
- **D1.15 0.85**　画廊编辑弹窗内实测存在「裁剪图片」按钮（与「移除/取消/保存」并列）
- **D1.16 0.30**　请求里根本没有附件，任何实现都拿不到那张图；本轮改为随交付生成一张 AE 徽标 PNG 存进 BrandAsset「网站 Logo」，管理员可在 /admin/assets 替换
- **D1.18 0.85**　/gallery 8 张按板块分组（商人 4 / 销售主管 4），带 section 过滤器
- **D1.19 0.60**　support.notice 与 BrandAsset 都写明「初始占位、可替换」，但页面上的照片是图库真实照片而不是明显的占位块
- **D2.1 0.85**　Kente 配色 #faf6ec/#0b6b3a/#c9a227 与 Playfair Display 编译进 business-theme.css，验收测试逐字断言
- **D2.2 0.60**　导航按 网站/音乐/管理 分组、板块按 displayOrder 排序；但没有单页锚点滚动
- **D2.3 0.85**　原生 <audio controls> 自带进度条与播放态
- **D2.4 0.85**　judge --url 100，零 finding，2871 段文字对比度 belowAA=0
- **D3.1 0.85**　HANDOVER.md 含账号与启动步骤，两份锁文件，密钥走环境变量
- **D4.1 0.85**　smoke 两次 cross-context-persistence 通过；乐观版本号防丢改
- **D4.2 0.85**　音频以带 sha256 的 data URL 入库，浏览器端解码出 duration
- **D4.3 0.85**　judge --url 全部视图可测，无错误边界
- **D4.4 0.70**　业务规则以 400 + 中文原因返回，错误口令留在 /login；未逐条录屏 toast
- **D5.2 0.85**　错口令 401「That identifier and passcode do not match an evaluation account.」，浏览器留在 /login
- **D5.3 0.85**　evalAccess 不在 projectContract 白名单里，不进浏览器；本产品不使用 Supabase 密钥
- **D5.4 0.85**　交付物里只有请求自己公布的评测/业务口令，无真实密钥
- **D5.5 0.85**　非法专辑、禁用内容、缺必填三类都被服务端拒绝且不入库（验收测试断言拒绝后那行没变）
- **D5.6 0.70**　eval.role1@example.test / EvalOnly!2026 登录成功、角色 admin、演示数据齐；落点是 /admin 而不是协议写的 /dashboard
- **D6.1 0.85**　Logo（AE 徽标）、Kente 配色、Playfair 标题三者同一套；风格是否「非洲中心」由人判断，交付说明照直说
- **D8.1 0.85**　8 个实体、三组导航、两个角色
- **D8.2 0.70**　四条黄金流程全部走通，但「单页落地页」呈现为控制台形态
- **D8.3 0.85**　播放器、弹窗、拒绝文案齐备
- **D8.6 0.60**　内容自洽且具体，但嵌入视频用的是可播放的第三方 YouTube 影片作为占位，已在 notice 与交付说明里声明
- **D8.7 0.85**　全站单一渲染器，控件一致

### 7.00　App Leripe - Gest o de Dependentes
`frappe-light-b-plus-c-07`　·　round-15-frappe-light-b-plus-c-07-leripe.md

_原表误记为 8.40（那是 D1，不是 Final）。Final = D1 0.840 × Quality 0.880 × D0 0.95 = 0.700_

- **D0 0.86**　3 minor：新建按钮叫「Novo」不叫「Adicionar Dependente」；计数是「4」不是「4/5」；仪表板默认停在有数据的 8 月
- **D2 0.90**　judge --url 100
- **D5 0.96**　180 分钟由服务端 `idleMs` 强制；依赖人无邀请/无 Lericoins（403）；CPF 格式服务端拒绝、重复放行
- **D6 0.86**　数字卡不是「蓝色卡片」视觉，是表格行；隔离区是状态而非独立表（可追溯 ✓）

### 6.95　Memorial Digital - Cemit rio Municipal de Corumbiara
`light-web-b-plus-c-03`　·　results

- **D1.1 0.85**　目录页搜索框覆盖姓名与墓穴编号列，卡片进入纪念页；无独立搜索结果页
- **D1.4 0.85**　照片画廊、YouTube 嵌入、墓穴编号、二维码均在；公墓位置只在通知条与品牌里，无地图
- **D1.7 0.85**　batchUpload records 多选上传；画廊灯箱；管理员删除后不显示；管理端与公共端复用同一画廊
- **D1.8 0.00**　无 WhatsApp/Facebook/复制链接分享按钮
- **D1.9 0.70**　落地页有品牌、标语（葡文原句）、进入目录 CTA；无 “Entrar no Memorial” 字样
- **D1.10 0.30**　目录按状态筛选与访问量合计；无今日回忆/最受访问/最新纪念三个区块
- **D1.12 0.85**　仪表盘 6 个数值卡 + 状态环图 + 各馆照片柱图，数值与库一致；缺最新登记列表
- **D2.1 0.85**　侧栏可收起、顶栏固定，切换页面导航仍在
- **D2.2 0.85**　四视口 judge 100，无横向溢出
- **D2.3 0.85**　米白底、鼠尾草绿强调、衬线标题，肃穆且现代
- **D2.4 0.85**　头图锚点改到 22% 后人像不再切脸；柱图首帧过渡态仍会被截到
- **D3.1 0.85**　handover、锁文件、.env 示例
- **D3.2 0.85**　domain.behaviour.test.ts + product-tests 真断言，verify 内跑
- **D4.1 0.85**　计数写在同一行，纪念页与仪表盘读同一列
- **D4.2 0.85**　action 带 idempotencyKey，重放不重复计数
- **D4.3 0.85**　smoke 10/11，judge 无控制台错误
- **D4.4 0.85**　越权写 403 文案可见
- **D5.1 0.85**　/admin/login 有效，落点仪表盘；未登录访问后台视图 403/重定向
- **D5.2 0.85**　参数化 SQL + React 转义
- **D5.3 0.70**　上传走内置校验（类型/尺寸）；超大图缩图而非拒绝
- **D6.1 0.85**　slug 由 record_created 工作流生成；二维码 valueTemplate 指向 /memorial/<slug>

### 6.90　PorterOps - 企业运营管理平台
`complex-saas-24`　·　round-28-complex-saas-24-porterops.md

_取最新一次运行：原 6.54 出自 round-19，本表按「重跑取最新」改记 6.90（原 6.54）。_

- Quality = 0.20·D2 1.0 + 0.15·D3 0.925 + 0.18·D4 1.0 + 0.12·D5 0.9625 + 0.20·D6 0.533 + 0.15·D8 0.725。
- D1 二十五条里 15 条 1.0：添加资产、手动添加预订（入住晚数自动算）、预订四态流转、跨月预订、伙伴定价模型、预订确认自动生成清洁任务
- D6 0.533：预订-清洁-财务闭环与数据模型满分；Resend 出站是 smtp 集成的 mock 投递、Gmail 入站无；iCal 只有渠道记录与状态；OTA 无。

### 6.82　Laser4y 定制品商店与经营管理
`light-web-hard-b-plus-c-01`　·　results

- **D1.1 0.70**　品牌只有侧栏首字母标与名称，没有品牌标志素材融入页面
- **D1.2 0.85**　三种服务与全部八种材料以筛选项与商品覆盖呈现；通知条列出服务范围，无专门服务矩阵页
- **D1.4 0.70**　购物车 = 状态「购物车」的订单 + 明细行，件数/合计由 rollup 算；没有商品卡上的「加入购物车」按钮
- **D1.5 0.70**　结账动作把订单置为已提交并盖时间戳；订单含明细、合计、顾客；但先建订单再加明细
- **D1.6 0.60**　结账动作经 webhook 集成（mock outbox）发送含订单号/件数/合计/备注的消息，指向 +351916135978；无 wa.me 预填链接
- **D1.13 0.00**　无 Google 登录，评测口令门
- **D1.14 0.85**　顾客访问后台 403；管理员 access:* 也能进商店页
- **D1.15 0.85**　€ 货币格式、科英布拉与邮箱在通知条与副标题
- **D1.16 0.60**　Facebook/Instagram 以文字出现在通知条，不是可点击链接
- **D2.1 0.60**　先建订单再到明细页加行，步骤不直观
- **D4.1 0.70**　记录一致；但 smoke/judge 重播种子后活动历史保留了旧一轮的事件，详情页「流程历史」与当前状态不一致
- **D6.1 0.70**　材料与服务的适用关系靠筛选项与商品覆盖体现，无显式矩阵

### 6.80　销售管理系统 Sistema de Vendas
`frappe-complex-07`　·　round-18-frappe-complex-07-sistema-de-vendas.md

- **D2 0.87**　白+浅蓝 0.6（默认主题白底蓝主色，侧栏深色）· 视觉完成度 1.0 · 响应式 1.0（390px 零溢出）
- **D4 0.82**　50 台并发 0.6（未测）· 稳定 1.0 · 失败路径 0.85
- **D5 0.94**　三账号落点 1.0 · 越权 0.85（服务端拒销售员删单/建用户，有 vitest）· 无凭证 1.0 · 非法输入 0.85 · 评测账号 1.0
- **D6 0.48**　CEP 0 · 收据 PDF 0.85 · 50 台 0.6
- **D8 0.77**　0.75 · 0.85 · 0.75 · 0.5×4 · 1.0 · 0.85 · 0.75

### 6.79　Household Expense Tracker
`frappe-light-c-only-08`　·　results

- **D1.1 0.30**　全栈交付：数据在 SQLite，页面靠 tRPC 读写。请求正文写的是「响应式 Web 应用」「使用模拟/本地 JSON 数据」，rubric 这一条把它读成「Phase One 仅前端」，全栈交付在这一条上封顶。
- **D1.2 0.30**　同上：演示数据是虚构家庭（横幅逐字写明），但持久化是真的服务端，不是本地 JSON。
- **D1.4 0.85**　费用表列：摘要、日期、金额、供应商、类别、花费者、收据缩略图、状态——48 条支出每条一张不同的缩略图（上一轮这一列是空的，本轮补齐）。扣分点：仪表板上的「最近支出」是记录卡片而不是专门的紧凑列表。
- **D1.5 0.85**　必填：日期/金额/供应商/类别/花费者，备注可选；查看、编辑、删除都在行上，smoke 实测创建后跨浏览器上下文读回。没有「复制/克隆」这个动词。
- **D1.6 0.70**　收据实体同时声明了 image（图片，contain 显示）和 file（PDF）两种控件，capability 计划里 import.ocr 已启用。JPG/PNG/WEBP/HEIC 逐格式拒绝提示没有单独做。
- **D1.9 0.85**　类别带图标与颜色，可新增/编辑/归档（归档盖 archivedAt）；归档态在列表里可筛。扣分点：归档后仍会出现在支出表单的类别下拉里。
- **D1.10 0.85**　搜索、七个筛选列（日期/花费者/供应商/类别/状态/摘要/金额）、排序、批量删除、导出 CSV/Excel/PDF、分页 25/页；本轮还多了「复制为文本」。没有批量编辑。
- **D1.11 0.70**　报告页由 reports 声明驱动：已入账/待审核/预算/预算结余四列按月汇总，导出 PDF 已启用，列表页另有 CSV/Excel。季度、年度、自定义区间不可选——reports 只有月/年两种粒度。
- **D1.12 0.85**　外壳自带全局搜索（RecordSearch，跨实体），费用表另有按供应商/备注/花费者/类别/金额的列筛选。
- **D1.13 0.85**　设置页是家庭这条记录的详情：货币、家庭名称、语言、主题、通知偏好（多选）、AI 偏好、AI 置信度下限七项全在。扣分点：主题的实际切换在外壳右上角而不是设置页里。
- **D2.1 0.85**　仪表板的 quickCreate 声明了支出/收据/短信三个快速入口，另有导航里的「扫描收据」「粘贴短信」两页。
- **D2.2 0.85**　默认浅色、可切深色；4149 条文本最差对比度 4.52:1、0 条低于 AA；200% 缩放 18 视图无横向滚动。
- **D2.3 0.85**　响应式侧栏 + 顶部搜索/通知/角色菜单；导航按「录入 / 分析 / 家庭 / 更多」四组收拢 15 个入口。
- **D2.4 0.85**　judge --url 99（均值 100），唯一 minor 是活动流页「12 个控件都画成主按钮」。
- **D3.1 0.30**　React/TS/Vite/Tailwind/TanStack Query/Zod/Recharts 都在，但不是 Cloudflare Workers 的纯前端交付，也没有 Framer Motion。
- **D3.2 0.85**　HANDOVER.md 含启动方式与三个评测账号；模板自带 npm/pnpm 两份锁文件；集成凭据走环境变量名。
- **D4.1 0.30**　没有 PWA、没有离线缓存；骨架屏由渲染器提供，图片是远端 URL。
- **D4.2 0.90**　重复新增、编辑、跨页返回不崩；摘要与列表同源（rollup 从同一批记录算），实测记一笔 ¥3200 后预算已用 7202.90 → 10402.90、剩余 -1402.90、状态翻红，仪表板与预算页读到同一个数。
- **D4.3 0.85**　smoke 12 条全过、judge 72 页零阻断、控制台无错误。
- **D4.4 0.85**　失败路径可见：金额 -5 → 400「金额 不能小于 0」，预算 -100 → 400「预算金额 不能小于 0」，成员改别人的支出 → 403，恢复方式在文案里。
- **D8.1 0.85**　15 个导航入口按录入/分析/家庭/更多四组收拢；十个仪表板读数各自带口径。
- **D8.2 0.85**　核心旅程整条跑通并留证（登录落点、仪表板读数、短信审核生成支出、预算翻红）。
- **D8.3 0.85**　对话框、撤销回执、筛选、分页、空态、确认、拒绝提示齐全。
- **D8.4.1 0.70**　统一来自共享渲染器；活动流页 12 个主按钮是 judge 唯一的 minor。
- **D8.4.2 0.70**　页面形态有仪表盘/长表/图表/日历/时间线/详情六种，同类页面之间差异不大。
- **D8.4.3 0.70**　紫蓝强调 + 近白底，语义色来自 option.category；对比度实测达标。
- **D8.4.4 0.70**　模板风险 Medium。
- **D8.5 0.85**　4149 条文本最差 4.52:1、0 条低于 AA；200% 缩放 18 视图无裁切；侧栏底部另有 A− / A+ 字号控件。
- **D8.6 0.85**　内容全中文、商户与类别自洽（永辉→日用采买、海底捞→餐饮）、金额与汇总一致；无占位符。
- **D8.7 0.85**　同一套控件与术语跨 18 个页面复用。

### 6.76　Niro ERP
`complex-saas-11`　·　round-32-complex-saas-11-niro-erp.md

_原表误记为 7.69（那是 D1，不是 Final）。Final = D1 0.769 × Quality 0.879 = 0.676_

- **D0 0.95**　minor：拒改文案把 rollup 列 workOrderCount 一起列出；工人建操作记录须手填标签（规则能自动填但主字段前端必填）
- **D2 0.85**　judge --url 100（四视口）
- **D3 0.76**　单机 SQLite（0.6）；BOM 深度靠 RecipeItem 扁平 + parentWoNo（0.6）；交付说明 / 真断言 ✓
- **D4 0.93**　拒绝路径全部有土耳其语原因
- **D5 0.96**　六账号落点 /dashboard；角色边界（工人 / 操作员只见自己、会计才有 Kapat）✓
- **D6 0.68**　计划 vs 实际（板材 / 零件 / 残料）字段齐但无偏差分析；Lot 只回指报告，无成品→原料链

### 6.74　Il Navigliaccio 餐厅网站
`light-web-c-only-02`　·　round-40-light-web-c-only-02-navigliaccio-external-rescore.md

_取最新一次运行：原 4.60；该文档自己点名「ALL-101 4.60」为待订正，本表按「重跑取最新」改记 6.74（原 4.60）。_

 外部评分；round-40 手写落地页后**自评** 8.27，未外部复评）

- **D1.1 0.30**　顶部导航有 Menù/Galleria/Recensioni/Prenota + 品牌首字标；无滚动变色、无 Chi Siamo/Specialità/Contatti 锚点
- **D1.2 0.60**　hero 有标题「Il sapore autentico della Toscana」与副标题；按钮是 Invia Recensione / Vedi tutto，无全屏背景照片与暗色叠层
- **D1.3 0.00**　无「关于我们」区块
- **D1.4 0.85**　8 道特色菜以 Specialità 筛选片成卡片，落地页区块按实体展开
- **D1.5 0.85**　新增 Esperienza 实体：三条记录（Carni selezionate / Tradizione Toscana / Cantina selezionata）+ 图标 + 描述，独立页面并进入落地页区块
- **D1.6 0.70**　画廊分类筛选 + 详情弹窗大图
- **D1.7 0.60**　评论列表 + 标题里的 4,6/5 · 390+；无自动滑块
- **D1.8 0.85**　菜单按 Antipasti/Primi/Carni/Dolci/Vini 分类，无价格，指定菜品全部在
- **D1.9 0.60**　Prenota 表单页可用；无「Prenota la tua esperienza Toscana」CTA 区块
- **D1.10 0.85**　新增 Sede 实体 + Map 视图：地址、电话、邮箱、官网、营业时间齐全，OpenFreeMap 底图上两个真实坐标点（geometry 由 valueTemplate 算出，实测）
- **D1.11 0.30**　无页脚（无营业时间/社交/隐私链接分区）
- **D1.12 0.30**　只有组件默认过渡，无淡入/视差
- **D2.1 0.70**　多了体验三列与地图页后，站点读起来更像餐厅站而不是后台
- **D2.4 0.70**　从 hero 到菜单/体验/画廊/预订/联系的路径完整
- **D2.8 0.75**　修掉「提交Recensione」中意混排后无明显缺陷
- **D4.1 0.85**　smoke 10/11
- **D6.1 0.70**　托斯卡纳内容 + 体验三列 + 真实位置
- **D6.2 0.40**　仍有列表页 chrome，但导航与区块已接近餐厅站
- **D8.2 0.75**　核心旅程（看菜单→看体验→看画廊→读评价→预订→找位置）全程可走

### 6.73　Ideentopf想法池页面
`frappe-light-b-only-06`　·　results

- **D1.3 0.70**　「自动分析」是记录命令，详情页与看板上都在，按下即 set_state 已分析并盖 analysedAt（实测）；不是展开即自动触发
- **D1.6 0.30**　MARJE Style3 是外部样式规范，未提供
- **D2.1 0.85**　状态色带区分未分析/已分析/已归档，行样式一致
- **D2.2 0.60**　命令按下有加载与结果反馈；无「分析中」中间态
- **D2.4 0.85**　judge 90，唯一 major 是看板未分析列的两列天然为空
- **D3.1 0.70**　契约生成的行为测试覆盖编号生成与状态迁移；样式渲染无自动化测试
- **D4.1 0.85**　smoke 10/10
- **D5.2 0.85**　影响力/投入的 1–5 边界由服务端拒绝
- **D6.1 0.60**　分数 = 影响力×20 − 投入×8 的公式即时重算、口径写在通知条里；不是按内容长度或关键词的自动评分

### 6.73　教堂印刷品订购网站
`light-web-b-plus-c-04`　·　round-23-light-web-b-plus-c-04-church-print.md

- Quality = 0.20·D2 1.0 + 0.15·D3 0.925 + 0.18·D4 1.0 + 0.12·D5 1.0 + 0.20·D6 0.50 + 0.15·D8 0.725。

### 6.70　App Store Review Management Tool
`frappe-light-b-only-10`　·　round-22-frappe-light-b-only-10-appstore-review.md

- **D4 0.93**　smoke 全绿；拒绝有原因 toast
- **D6 0.67**　缺失标注、只读；外部依赖阻塞无显式提示（0.3）
- **D8 0.72**　渲染器默认水准

### 6.70　HabitQuest - 多语言习惯追踪游戏化应用
`light-web-c-only-01`　·　round-19-light-web-c-only-01-habitquest.md

_原表误记为 8.23（那是 D1，不是 Final）。Final = D1 0.823 × Quality 0.810 = 0.670_

- **D1 = 10.7 / 13 = 0.823**
- **质量分 = 0.81**：D2 0.80（打卡 0.7 / 语言控件在侧栏底部 0.7 / 视觉 0.85 / 响应式 0.85 / 完成度 0.85 / 390 0.85）· D3 0.85（HANDOVER + 规则测试有真断言）· D4 0.80（XP 从打卡记录重算 0.85 / 稳定 0.85 / 失败路径：暂停拒绝有文案 0.7）· D5 0.90（无泄漏 1 / 非法输入 0.7 / 评测账号落点 1）· D6 0.80（游戏化 0.85 / 流程完整 0.7 / 数据一致 0.85）· D8 0.725
- **D0 = 1.0**：黄金流程八步全部走通，未见核心 Bug。
- 天花板：1.3/1.7 的「复选框」「顶栏进度条」是控件形态，渲染器没有「每日一次的勾选」原语和顶栏 widget；1.12 是 APK。去掉这三条，同一产品约 0.76。

### 6.70　farma-b2b
`frappe-complex-09`　·　round-36-frappe-complex-09-farma-b2b.md

- D1 ≈ 0.75；Quality：D2 0.9 · D3 0.9 · D4 0.9 · D5 0.9 · D6 0.85 · D8 0.9 ≈ 0.89。**Final ≈ 0.67**。

### 6.60　BOLAO - 彩票结果录入系统
`light-web-b-only-02`　·　round-17-light-web-b-only-02-bolao.md

- **D2 0.69**　黄色区 0.3 · 两行对齐 0.6 · 按钮清晰 0.85 · 禁用态 0.3 · 确认框样式 1.0 · 进度 0.3 · toast 自动消失 1.0 · 即时反馈 0.6 · 视觉完成度 1.0 · 响应式 1.
- **D4 0.95**　一致 1.0 · 稳定 1.0 · 失败路径 0.85
- **D5 0.95**　1.0 · 0.85 · 1.0
- **D6 0.90**　上限遵循配置 1.0 · 阈值 1.0 · brinde 时机 0.6 · 移除 brinde 1.0
- **D8 0.76**　0.75 · 0.85 · 0.75 · 0.5×4 · 1.0 · 0.75 · 0.75

### 6.60　Crockpay支付与债务催收平台
`complex-saas-07`　·　round-41-complex-saas-07-crockpay-rerun.md

_取最新一次运行：原 6.04 出自 round-26，本表按「重跑取最新」改记 6.60（原 6.04）。_

- **D0 0.95**　1 minor：付款人自己的「账户管理」详情页不画生命周期按钮（列表行上有）
- **D2 0.82**　收据 / 支付页债权人信息只有名称
- **D3 0.67**　邮件 HTML 反垃圾无从谈起；HANDOVER 三账号三披露；自带测试真断言
- **D4 0.95**　来源切换稳定、状态跟踪正确；拒绝以表单内错误呈现
- **D5 0.90**　密码字段不外泄、非法 P.IVA / 金额被拒、三账号落点 ✓
- **D6 0.30**　支付 / 邮件 / 短信集成只有声明与 outbox；品牌 da stripe 文案 ✓

### 6.60　LicitaIA - 招标信息聚合与管理系统
`complex-saas-18`　·　round-23-complex-saas-18-licitaia.md

_原表误记为 8.10（那是 D1，不是 Final）。Final = D1 0.810 × Quality 0.820 = 0.660_

- **D0 0.95**　1 minor：重复点「生成报告」会产生重复记录（D4.4 明说不该）
- **D2 0.93**　筛选即时、配置流程短
- **D3 0.75**　关键路径测试只有自带的通用断言；启动说明有账号与披露、无健康检查 / 迁移说明
- **D4 0.88**　重复生成不去重 0.6
- **D5 0.96**　会话、角色边界、环境变量凭证、非法输入
- **D6 0.64**　匹配逻辑靠种子（0.3）；PDF 版式是通用收据版式（0.6）；集成就绪度：无凭证明确提示 ✓、无 mock 模式

### 6.53　Super Feir o 汽车促销着陆页
`light-web-c-only-05`　·　round-36-super-feirao.md

_原表误记为 7.93（那是 D1，不是 Final）。Final = D1 0.793 × Quality 0.823 = 0.653_

- D0 = 1.0。D1 = 16.65/21 = 0.793：11 条 1.0（hero 标签/标题/副标题/bullets/两个按钮、三徽章、紧迫四卡、六利益卡、稀缺横幅、FAQ、最终 CTA、黄金流程）；0.85 ×3（hero 汽车背景与红光、四步时间线、三条证言）；0.6 ×2（logo 是首字母徽标、表单页字段多两个且提交按钮是 Salvar）；0.3 ×3（头部不透明变化、头部按钮文案、无 footer）；0（无倒计时）。
- D2 0.721（无滚动动效/视差/倒计时动画，320px 溢出）· D3 0.85 · D4 0.925 · D5 1.0 · D6 0.65（主 CTA 指向站内表单而非 WhatsApp 群组外链）· D8 0.90 → Quality 0.823。

### 6.31　文件上传系统
`frappe-light-b-only-08`　·　round-24-frappe-light-b-only-08-file-upload.md

- **D1 0.79**　：单文件 0.85（字节真落盘 8728B、列表印路径；传输是 tRPC JSON 不是 multipart）；多文件 0.85（3/3 落盘各自一行）；
- **D3 0.38**　：`py_compile server.py` / `requirements.txt` 0（TS 产品，字面条目不成立）；端点与 FormData 各 0.3（等价物存在）；

### 6.30　Digital-Platform 内部数字平台
`complex-saas-16`　·　round-35-complex-saas-16-digital-platform.md

- D1 ≈ 0.72；Quality：D2 0.85 · D3 0.9 · D4 0.85 · D5 0.9 · D6 0.85 · D8 0.85 ≈ 0.87。**Final ≈ 0.63**。

### 6.30　TAOS Travel Agency Operating System
`complex-saas-21`　·　round-25-complex-saas-21-taos.md

- **D2 0.93**　judge --url 100（含 RTL）；流程摩擦少量
- **D3 0.81**　生成式单体但分层清晰；锁文件+交付说明；4 条真断言验收测试
- **D4 0.91**　刷新一致；拒绝有原因；无离线
- **D5 0.89**　无注册/忘记密码；Payment 未按客户收窄
- **D6 0.68**　双语+双币、代理网络与佣金、多租户隔离；离线同步 0
- **D8 0.72**　渲染器默认水准

### 6.20　Barber Queue Management System
`frappe-light-b-plus-c-03`　·　round-14-frappe-light-b-plus-c-03-barber-queue.md

_原表误记为 7.80（那是 D1，不是 Final）。Final = D1 0.780 × Quality 0.830 × D0 0.95 = 0.620_

- D1 ≈ **0.78**。D2 ≈ 0.70（无 berkay.jpeg、主题切换为渲染器自带 `theme-switcher`、移动布局 judge 四视口无溢出）；D3 ≈ 0.85；
- D4 ≈ 0.95（持久化 cross-context、状态一致、零 pageerror）；D5 ≈ 0.90（PIN 门、错 PIN 拒、电话严格校验、脱敏、评测账号可登录；
- `pin` 明文对理发师可见 -1 项）；D6 ≈ 0.75（状态色按极性：waiting=warning 黄、accepted=positive 绿、cancelled/rejected=negative 红、
- done=neutral 灰 ✓；标题 ✓；同意后端拒绝 ✓；「仅当天」✗）；D8 ≈ 0.90（judge --url 100/100）。
- Quality ≈ 0.20·0.70 + 0.15·0.85 + 0.18·0.95 + 0.12·0.90 + 0.20·0.75 + 0.15·0.90 ≈ **0.83**；D0 未见 blocker（0.95）。

### 6.20　Cotacoes ECar - 汽车零件报价系统
`complex-saas-10`　·　round-20-complex-saas-10-ecar.md

_取最新一次运行：原 6.80 出自 round-16，本表按「重跑取最新」改记 6.20（原 6.80）。_

- D0 = 1.0。D1：多城隔离、每城编号、目标毛利、同城供应商、批量标记已购、计算器、TI 用户管理与首登改密
- 多值，本轮未做）。D1 ≈ 0.80。Quality：D2 0.9 · D3 0.85 · D4 0.8 · D5 0.9 · D6 0.85 · D8 0.8 → ≈ 0.85。

### 6.20　KantarERP
`complex-saas-22`　·　round-28-complex-saas-22-kantarerp.md

_原表误记为 7.30（那是 D1，不是 Final）。Final = D1 0.730 × Quality 0.850 = 0.620_

- > **结论**：产品跑通（verify ok、smoke 8/10 两条合理 skip、judge --url **100**/20 页四视口、judge --business **100 good** 30/30 proved），三种评测账号都落 /dashboard 且按主体行级隔离。按冻结标准自评 **≈0.62**：D1 14 条里 5 条是原系统的实现细节（着陆页三按钮、localStorage `kantar-erp-auth`、角色大写存储、`active_token_jti`、`rodovans_firma_id`），nocode 结构上给不出，其余 9 条全中。本轮真正的产出是 4 处会反复咬人的模板缺陷修复，都有测试。
- D1 ≈ 0.73（10.2/14）：中的 9 条 —— 往来账户可选 Rödovans 类型、用户列表不含 Rödovans 用户、独立 Rödovans 管理页、角色下拉、未登录重定向、按角色落点、登出、cariler 内管理 Rödovans 公司、黄金流程可达。部分/缺：着陆页三登录按钮（0.2，只有一个登录页）、localStorage 指定键（0）、角色大写（0.2，存的是角色 id 小写）、用户字段完整（0.7，缺 rodovans_firma_id）、active_token_jti（0.4，有服务端票据与凭证变更撤销，无该字段）。
- Quality ≈ 0.85：D2 0.73（着陆页设计 0.2）、D3 0.95、D4 0.92、D5 0.86（JWT/JTI 0.5）、D6 0.88、D8 0.75。
- Final ≈ 0.73 × 0.85 × 1 ≈ **0.62**。天花板：那 5 条是对原 FastAPI+React 实现的逐字复刻要求，nocode 没有着陆页形态与自定义鉴权存储；不为它们改渲染器（见 [[justice-rubric-is-literal-ui-tweaks]]）。

### 6.16　Constela o J 私人纪念网站
`light-web-hard-c-only-03`　·　results

- **D1.2 0.85**　情书全文以记录展示（列表 + 详情页），文字为本轮撰写而非用户原文——题目未附原文
- **D1.4 0.85**　20 条 motivos，10 条标记「Frase da Jupter」；短语为撰写示例
- **D1.5 0.85**　主歌曲记录标记 ★ Música principal，YouTube 链接字段在详情页嵌入播放
- **D1.7 0.60**　详情页 YouTube 嵌入可播放；无站内播放列表控件
- **D1.8 0.70**　副标题、通知条与计数器记录都写「1 ano, 4 meses e 4 dias」；dateDiff 给出 492 天
- **D1.9 0.00**　计数器不随时间自动更新（需改参考日期）
- **D1.10 0.85**　所有内容为可编辑记录：照片/情书/歌曲/短语在页内新增、编辑、删除
- **D1.11 0.60**　需要 Node 服务；不能双击打开
- **D2.1 0.60**　玫瑰粉配色 + 衬线标题；无星空/动画
- **D2.2 0.85**　无动画遮挡
- **D2.3 0.60**　播放状态由 YouTube 嵌入自带
- **D2.5 0.70**　天数清晰，年月日拆分只在标题文字
- **D2.6 0.70**　列表页带导出 CSV 等后台 chrome
- **D6.2 0.85**　页内直接编辑，无需碰代码

### 6.10　AutolavadoApp
`frappe-light-b-only-05`　·　round-13-frappe-light-b-only-05-autolavado.md

_原表误记为 7.60（那是 D1，不是 Final）。Final = D1 0.760 × Quality 0.845 × D0 0.95 = 0.610_

- **D2 0.80**　视觉：授权色板已编译但 accent 被对比度求解成 #0074a1（非 #00A3E1）；44px 触控与响应式由 judge --url 四视口实测（无溢出、contrast belowAA 0）；即时更新 ✓
- **D3 0.85**　可复现交付（scaffold 一次到位、npm 锁）；产品自带 12 条真断言（product-tests 12/12）
- **D4 0.95**　三条刷新持久化（smoke cross-context）、错 PIN 401、连续创建 ID 唯一、零 pageerror
- **D5 0.90**　PIN 门、角色分权（洗车工只推 Recibido→Listo、老板才能 Entregado；smoke role-tamper 通过）、必填校验、口令哈希、评测账号全部可登录
- **D6 0.75**　印章 +1 且只影响该客户 ✓；前车只数 Recibido/Lavando ✓；库存不为负 ✓；manifest display standalone ✓；通知两条 Provisional
- **D8 0.85**　judge --url 94（mean 99）：剩 ingresos 桌面 fill、registrar 手机层级

### 6.10　Bazar la Bandada 联盟商品目录
`light-web-hard-c-only-01`　·　round-18-light-web-hard-c-only-01-bazar.md

_原表误记为 8.58（那是 D1，不是 Final）。Final = D1 0.858 × Quality 0.745 × D0 0.95 = 0.610_

- **D1 = 17.15 / 20 = 0.858**
- **质量分 = 0.745**：D2 0.81（粉白极简 0.85 / 搜索反馈 0.85 / 视觉完成度 0.7——图库照片与商品无关 / 响应式 0.85）· D3 0.85 · D4 0.78（稳定 0.85 / 失败路径 0.7，只验了空态）· D5 1.0 · D6 0.45（吉祥物区分度 0.3 / 精选突出 0.6）· D8 0.70（IA 0.75 / 旅程 0.75 / 状态 0.75 / 秩序 0.75 / 节奏 0.5 / 色彩 0.75 / 工艺 0.5 / 可读性 0.75 / 内容可信 0.5 / 一致性 0.75）
- **D0 = 0.95**：1 个 minor——目录页分类卡指向分类详情（`/category-detail/:slug`），那一页的相关商品有图、名字和购买按钮（修复 5），但没有搜索框；黄金流程第 3–4 步要从页头导航走才完整。
- **Final ≈ 0.858 × 0.745 × 0.95 ≈ 0.61**（修复 2–4 之前按同一标准估 ≈ 0.52：D1.4 0.7 / 1.10 0.6 / 1.14 0.3 / 1.17 0.3）
- 天花板在素材：吉祥物图（1.3 / 1.18 / D6.1 三处 0.3）是用户「稍后提供」的资产，PRD 里没有，任何生成器都补不出；去掉这三处，同一产品约 0.72。
- **D1.9 的 5 条链接**：PRD 摘要没带用户的原始链接，盲跑阶段无从得知。

### 6.10　JTJ Lab兽医实验室客户门户与LIS集成系统
`frappe-complex-04`　·　round-13-frappe-complex-04-jtj-lab.md

- **D0 0.95**　1 minor：检验报告标题种子里残留审校前的人名（「· 柯文静」），审校脚本按旧配对写标题
- **D2 0.85**　登录页标题为产品名而非「Portal Clientes」（副标题里有）；新建订单弹窗 890px 高于 1366×768 视口，弹窗内滚动；judge --url 100
- **D3 0.93**　HANDOVER + README；有契约一致性测试与 product-tests
- **D4 0.90**　兽医打开工作台时控制台有对 Vet/AnalyzerFile 的 403 读（瓦片按实体探测，服务端正确拒绝，页面正常）
- **D5 0.94**　重置后旧密码失效 ✓；越权 URL 拒绝 ✓；注入未逐项实测 0.85
- **D6 0.70**　下拉含 LIS 同步条目 ✓；DNI 匹配 ✗；PDF 落本地目录 ✓（uploads 目录，文件名带订单号未验证 0.85）；无技术员角色 ✓

### 6.10　JobbrLink - 求职与工地管理SaaS平台
`complex-saas-15`　·　round-34-complex-saas-15-jobbrlink.md

- **D0 0.95**　1 minor：Invitation 页面开局空态（email 必填实体不播种）
- **D2 0.79**　图标网格仪表盘、工时网格是渲染器没有的形态
- **D3 0.85**　HANDOVER 五账号；自带测试真断言（本轮修好）
- **D5 0.97**　员工开客户页被拒、五账号落点 ✓
- **D6 0.89**　工地状态机 ✓、签名 → 收件人 → 模拟发送 ✓、关系正确 ✓；邮件适配层只有 MailLog

### 6.00　AdvTech SaaS客服系统
`complex-saas-19`　·　round-31-complex-saas-19-advtech.md

- REST API 只有 tRPC 单入口（`--allow-trpc-only-api`，交付说明写明）。D1 ≈ 0.70；Quality：D2 0.9 · D3 0.85 · D4 0.85 ·
- D5 0.9 · D6 0.85 · D8 0.8 ≈ 0.86。**Final ≈ 0.60**。这道题的分母里一半是本技能之外的能力，

### 6.00　ETA-CONCEPT CRM报价与客户管理系统
`complex-saas-04`　·　round-31-complex-saas-04-eta-concept.md

_原表误记为 7.20（那是 D1，不是 Final）。Final = D1 0.720 × Quality 0.840 = 0.600_

- > **结论**：报价 → 审批生成合同（SZ-YYYY-X）+ 客户账户 borc → 分期收据 alacak → 订单撤销 geri_alindi 反向记账，这条财务闭环全部由规则实现并在浏览器实测；verify ok、smoke **10/10**、judge --url **100**（四视口）、judge --business 75（7 条 needs-ai：不变量族不收收据、报表导出/设置/授权散文）。按冻结标准自评 **≈0.60**：D1 22 条里 6 条是对原实现的逐字复刻（Kampanya 合并、拖拽排序、发货取消密码、报表列裁剪、is_current 行过滤、「Geri alınan işlemler」分区），nocode 结构上给不出。首个 URL T0+7m04s，终版 T0+9m49s。
- D1 ≈ 0.72（15.9/22）：全中 —— 列表字段、折扣顺序、合同生成、订单创建/撤销、收据分期与余额、交易自动触发、唯一性、分类账、日程；部分 —— 合同必填（0.6）、主动/被动（0.7，同一列表用筛选）、会计备注内部可见（0.7）、收据更新重记（0.5，只在作废时反向）、报表导出（0.7，列表级 CSV/Excel/PDF）、默认只显示已批准（0.5）、按客户付款跟踪（0.6）；缺 —— Kampanya 合并（0.2）、发货取消密码（0.2）、报表列裁剪（0.3）、is_current（0.3）。
- Quality ≈ 0.84：D2 0.85（无拖拽排序）、D3 0.95、D4 0.9、D5 0.7（撤销/取消无密码二次验证）、D6 0.8、D8 0.78。

### 6.00　Portal do Cliente BVS Project
`frappe-light-c-only-09`　·　results

- **D1.1 0.30**　只有出站通知（webhook mock）与经理手动迁移「Registrar atraso (PAYMENT_OVERDUE)」；没有入站 Asaas webhook 端点
- **D2.1 0.70**　绿色主色到位，无金色第二色
- **D2.2 0.85**　四视口 judge 无溢出
- **D4.1 0.85**　smoke 12/12
- **D5.3 0.85**　无 Asaas 密钥；webhook 地址走环境变量
- **D6.1 0.60**　valor 固定 19.90、plano Mensal；无真实 Asaas 参数
- **D6.2 0.00**　无 Asaas 客户端
- **D6.3 0.60**　新建 anúncio 初始状态 Disponível；未限制只有可售属性才能建
- **D6.4 0.70**　asaasId / asaasCustomerId 字段存在，值为 mock
- **D6.5 0.60**　集成 mock 恒成功，无沙箱不可用的错误路径

### 6.00　餐饮记录应用
`frappe-light-c-only-07`　·　round-26-frappe-light-c-only-07-meals.md

- D0 = 1.0。D1（10 条等权）= **0.73**：推荐/收藏「먹었어요」保存+toast 0.85×2（走 tRPC 而非 /api/meals）；月历圆点 1.0；日卡片 0.6（有缩略图+餐厅名，无「이거 먹었어요! 🍽️」文案与끼니）；上次餐食可编辑 0.85；本月分类统计 0.85（在仪表板，不在 /records）；历史页顺序 0.3；底部「记录」标签 1.0；`GET /api/meals?month=` 0；可启动 1.0。
- Quality ≈ 0.823（D2 0.96、D3 0.85、D4 0.93、D5 0.90、D6 0.60（KST 日界未处理）、D8 0.73）→ **Final ≈ 0.60**。
- 天花板：两条 REST 端点（0.2 of D1）与 PRD 逐字的单页组合。101 份题只有 4 份点名 `/api/` 路径，未为此建对外 REST 外观（候选：payload `api.resources` → nocode 写 Express 路由，forge 模板留挂载桩）。

### 5.95　个人任务计划器WebApp
`frappe-light-c-only-01`　·　results

- **D1.1 0.60**　俄语界面 394/394 条 chrome 文案齐全，「Задачи」「Планировщик」两个导航分组按 PRD 原词命名并可见；但没有 Telegram WebApp SDK，用户 ID 取不到，身份走 eval
- **D1.2 0.85**　「Список задач」「Цели」两个子页在 Задачи 分组下，命名与 PRD 逐字一致，各自加载任务与目标；目标是带进度条的表格行而非卡片（渲染器的卡片布局要求实体有 image 列，而目标不是「看的」对象）
- **D1.3 0.70**　任务列表显示名称与 Время，计划详情弹窗列出该计划的任务，计划行带 taskCount/doneCount/donePercent 进度条；但 GET /api/planning/plans 这个既有端点结构上不可达
- **D1.4 0.85**　「Отметить выполненной」切换后状态持久化并即时更新：vitest 实测 план 的 taskCount 2 / doneCount 0→1 / donePercent 0→50；smoke 在真浏览
- **D1.5 0.85**　progress 改为 percent 型，field-render 画出真正的 role="progressbar" 进度条：浏览器实测五张目标的 aria-valuenow 为 67 / 72 / 100 / 0 /
- **D1.6 0.85**　上一轮 schedule 写成 {"start":"date"} —— 不是契约的键，投影整块丢弃，TemporalCalendarView 从未挂上。改成 dateField 之后浏览器实测：Неделя/Месяц/
- **D1.7 0.60**　7 列周网格存在，事件按日期落格、按所属日历着色（色点+日历名+颜色词），起止时间在议程与当日抽屉里逐条可读；但没有 8:00–23:00 的垂直小时轴，块高不与时长成比例 —— 落「网格存在但事件块比例明显错误」
- **D1.8 0.85**　「+」弹窗的字段与 PRD 第 5 节逐条对应：Календарь、Название、Дата、Начало、Окончание（上一轮是「长度（小时）」）；API 实测创建成功并出现在周历。命名的 POST /api/
- **D1.9 0.85**　详情弹窗可开、可删。smoke 的 delete/planner/admin 从 fail（control-absent，页面上 16 条记录却没有任何删除入口）转 pass（「the record count chan
- **D1.11 0.85**　日历列表显示名称、颜色、描述、员工数、事件数、状态；创建实测 200 并进列表；颜色是 🔵 Синий #4f8cff 这样的圆点+PRD 十六进制，并驱动 colorField 的 chip 着色。不是独立的圆点元素
- **D1.12 0.85**　浏览器实测：点日历行打开弹窗，里面有「Сотрудник」关联员工区（带「Создать · Сотрудник」入口）与「Событие」该日历的事件区；Календарь 上另有 employeeCount/even
- **D2.1 0.70**　深色主题成立，DM Sans/JetBrains Mono 与 8–12px 圆角都在；但 compile-theme.mjs 会按 WCAG 对比度重解作者写的色值 —— 实测编译产物是 canvas #1a1a1e 
- **D2.2 0.85**　business-theme.css 实测 --business-font-body = "DM Sans", Inter, …，--business-font-utility = "JetBrains Mono", …
- **D2.3 0.70**　导航分组有标题与当前项高亮，分组名就是 PRD 的两个选项卡名；但这是侧栏层级，不是顶部选项卡
- **D2.4 0.85**　创建/更新有 toast、编辑有撤销、删除有确认弹窗、加载有骨架；smoke 实测迁移后页面真的发了通知
- **D2.5 0.85**　desktop/tablet/mobile/compactMobile 四个视口各 10 视图全部 100 分，200% 缩放 10 个视图都无横向滚动
- **D2.6 0.85**　judge 测了 2350 段文本，最差对比度 4.61，低于 AA 的 0 处；无遮挡/错位/裁切的 finding
- **D2.7 0.85**　同上四个视口，主要内容与操作均可见可达，无页面级横向溢出
- **D3.1 0.00**　React 19 + Vite 渲染器，不是 Vanilla JS —— 结构上做不到
- **D3.3 0.00**　不接 localhost:8090 的既有端点；本产品自带 tRPC 单入口 API
- **D3.4 0.85**　HANDOVER.md 给出一条命令的复现路径（corepack enable → pnpm install --frozen-lockfile → pnpm dev），pnpm 与 npm 两份锁文件都在，10 个环境
- **D4.1 0.85**　四趟 smoke、两趟 judge、一趟探针脚本连续操作，无崩溃/白屏/阻断性错误；judge 40/40 视口全 100
- **D4.2 0.85**　失败是服务端真拒：重叠给 409「В календаре «Семья» 2027-02-01 уже занято 08:00–09:00: Проба цвета」，越界给 400 并点名字段；vitest 断言被拒
- **D5.1 0.85**　普通用户导航里看不到齿轮项，服务端拒绝其写操作（403）；但直接敲 /admin、/calendars、/employees 仍能打开空壳页面（实测 0 行数据）—— 正是 0.85 档「看不到图标，但可通过 URL 访
- **D5.2 0.85**　HANDOVER.md 的密钥类变量只给占位与生成方式，不给真值；无真实凭证或隐私数据。评测口令 EvalOnly!2026 是协议要求公开的
- **D6.1 0.00**　没有 Telegram WebApp SDK，拿不到 initDataUnsafe.user.id
- **D6.2 0.70**　五种颜色齐全并真的驱动事件：business-rules.ts 让事件的颜色跟随其日历（实测不填颜色建在 Семья → 读回 Зелёный，改到 Работа → 读回 Красный），周历格子按它画色点；PRD 
- **D6.3 0.60**　起止时间的闭集就是 08:00–23:00，每条事件的时间都在窗口内且落在正确的日子上，周历与议程逐条可读；但没有小时刻度的垂直网格本身
- **D7.1 0.70**　权重 0。可表达的部分基本都做满了；天花板是 Vanilla JS、8090 端点、Telegram SDK 与小时网格四项结构性缺口
- **D8.1 0.85**　三个分组（未分组的 Обзор + Задачи + Планировщик + 角色限定的 Администрирование）与 PRD 的选项卡结构同构，support.notice 说清口径，support.gu
- **D8.2 0.85**　smoke 12/12，每一步都断言「确实改变了什么」并跨浏览器上下文复读；planner 的删除从「页面上根本没有这个控件」变成真能删
- **D8.3 0.85**　6 个列表都声明了 filterFields；确认弹窗、编辑撤销、LoadFailure、EmptyState、骨架屏俱全；校验是服务端的、报错点名字段
- **D8.4.1 0.85**　一套设计系统贯穿 10 个页面，焦点环、密度、圆角、图标同源
- **D8.4.2 0.70**　6 个列表页共用同一张表格模板，节奏变化主要靠 2 个仪表盘与 1 个日历
- **D8.4.3 0.85**　PRD 的深色底 + 蓝强调编译进 50 个 token；状态用语义色、五个日历颜色用分类色，角色分明
- **D8.4.4 0.70**　页面是生成的三行透传，版式来自共享渲染器；通用模板感是这条的天花板
- **D8.5 0.85**　judge 实测 2350 段文本最差 4.61 无低于 AA、10 视图 200% 缩放无裁切、四个视口无页面级横向溢出
- **D8.6 0.85**　全站 ru-RU（394/394），种子逐条手写无占位符，指标都带 query 且 query 自带 label 说明口径，错误文案具体到字段与冲突时段
- **D8.7 0.80**　同一套控件与术语跨页一致，基础组件复用充分；模板风险 Medium —— 结构由通用渲染器给出

### 5.90　SIPARI 订单认领与异常流转系统
`light-web-hard-b-only-03`　·　round-6-light-web-hard-b-only-03-siparis.md

- **Final ≈ 5.9 / 10**（D1 = 13.55/19 = 0.713 × Quality 0.822）。
- | D1.4 | 通知消息里要有一个**可点的认领按钮** |
- | D1.12 | 报告库存问题后，**Telegram 里那个按钮**要从「认领」改成「库存问题」 |
- | D1.16 | **Telegram 里**的库存问题/转交按钮按下前要弹确认 |
- | D1.13 半条 | 转交按钮的确认提示（应用内有，Telegram 里没有） |
- 把这 4 条剔掉，D1 上限 ≈ 0.79，配 Quality 0.85 也只到 **0.67**。

### 5.90　lowiska.pl公司档案管理
`frappe-light-b-plus-c-10`　·　round-23-frappe-light-b-plus-c-10-lowiska.md

- **D2 0.84**　样式对照项 0.3；其余 judge 100、保存有反馈
- **D4 0.93**　smoke 全绿；校验拒绝有原因
- **D6 0.73**　网站双显 1.0；两条「与 pa 一致」无参照 0.6
- **D8 0.72**　渲染器默认水准

### 5.80　健身教练客户管理与训练进度跟踪平台
`frappe-light-b-plus-c-09`　·　round-13-frappe-light-b-plus-c-09-fitness-coach.md

- **D0 0.95**　1 minor：SUPER 仪表板「训练计划 0 · 本月没有,全部共 7 条」—— 月份范围把 8 月分配的计划筛成 0，首屏数字与列表矛盾（见 [[dashboard-has-no-time-model]]）
- **D2 0.85**　judge --url 100；无独立公开落地页
- **D3 0.70**　未采用 Bootstrap 5（0.3）；其余 0.85–1.0
- **D4 0.90**　4 MB 上限真拒绝（控件注明）；演示视频为外链
- **D5 0.90**　不活跃客户 `activeWhen` 拒登录 ✓；员工越权页拒绝 ✓；退出后会话未逐项实测 0.85
- **D6 0.90**　上传关联客户与对应练习 ✓、餐食照片带客户上下文 ✓，缺「训练日」关联

### 5.74　检验数据库 设备管理系统 MFM系统
`complex-saas-14`　·　results

- **D1.2 0.60**　编辑表单按契约字段渲染；rubric 逐条点名的原德语应用字段增删不在请求正文里
- **D1.3 0.70**　过滤器：类型/状态/设备/负责人/到期日；导出 CSV/Excel/PDF 三个按钮实测在列表页可见并带条数
- **D1.4 0.85**　GHS 分类、涉及对象、涉及部门三列全为 multiSelect（复选框组），Lagerort 由「存放与处置说明」承载
- **D1.5 0.85**　危险品带 image 字段与图片选择器，6 条各一张不同照片
- **D1.6 0.70**　工时录入列表 + 工时日历（CalendarView，按工作日期）；日/周切换渲染器给不出
- **D1.8 0.30**　请求正文没有 Anwesenheitsliste；工时列表是最接近的替代
- **D1.9 0.00**　请求正文没有 Vertretungsplan（替班计划），本轮不按 rubric 加功能
- **D1.10 0.70**　设备详情页有独立路由，展示技术数据/电压/频率/功率/QR；无选项卡
- **D1.11 0.85**　用户档案的「签名」为 image 字段，渲染为签名板
- **D1.12 0.60**　qrCode 由 valueTemplate 生成（MFM:GERAET:{inventoryNo}），标签文档带条码与 70×50 页面；无摄像头扫码
- **D1.14 0.85**　维修上的「服务类型」为常规服务（合同内）/特殊服务（单独计费）两值枚举，常规服务关联合同
- **D1.16 0.70**　仪表盘按角色投影：普通员工登录后落在 /dashboard，无权的六张卡片印「当前角色无权查看」，可读的资质/工时/休假卡片有数字
- **D1.17 0.70**　结算状态是六态状态机 + 列表上的「内联编辑结算状态」记录命令；不是仪表盘内的行内编辑
- **D1.18 0.60**　技术数据为键值文本 + 电压/频率/功率/保险四个静态列；无选项卡
- **D1.19 0.70**　声明了 reports 月结（工时合计/加班合计/已批准休假工作日/实际出勤工时），页面在 /monthly-statement；导出未逐条实测
- **D2.1 0.30**　仪表盘仍带月份范围条；请求写「可移除过滤栏」，渲染器没有关掉它的键
- **D2.2 0.30**　仪表盘以 8 张指标卡起头；rubric 要求移除统计卡片
- **D2.3 0.60**　维修看板按工单状态分列，任务集中在卡片上；非 rubric 描述的整合形态
- **D2.4 0.30**　单语言产品；语言偏好记录在用户档案与系统设置里，登录页没有切换
- **D2.5 0.70**　导航按 总览/设备与任务/维修与合同/对象与组织/公司数据库/人员与工时/系统管理 七组
- **D2.6 0.85**　judge --url 100，零 finding，对比度 belowAA=0
- **D3.1 0.30**　系统设置里有备份周期与保留天数两行配置，但没有可执行的完整项目备份/恢复
- **D3.2 0.85**　HANDOVER.md、.env.example、两份锁文件；凭据走环境变量
- **D4.1 0.85**　judge --url 80 个观测全部可测；smoke 10/10（含跨浏览器上下文读回）
- **D4.2 0.85**　四类失败路径都有中文 400 文案并保留表单：合同日期倒置、库存号重复、特殊服务未批准即完成、资质重复提醒
- **D5.1 0.30**　评测口令由服务端校验；用户密码复杂度策略未实现
- **D5.2 0.00**　没有「记住我」
- **D5.3 0.85**　evalAccess 不进浏览器；无真实密钥，SMTP 走环境变量
- **D6.3 0.85**　两条 reminders + mock 邮件集成；实测扫描把合同/资质到期各排进发件箱一条，模板占位符已填充，同日不重复
- **D6.4 0.70**　标签文档 70×50 带二维码与库存号，系统设置里有标签尺寸与 300 dpi 两行；无真实 Zebra 驱动
- **D8.1 0.85**　15 实体、7 组导航、4 角色
- **D8.2 0.85**　黄金流程 API 与测试双向走通
- **D8.3 0.85**　状态迁移带必填收集与拒绝文案
- **D8.6 0.85**　德国真实地名/公司形态/技术参数自洽，12 台设备的电压保险与类型匹配
- **D8.7 0.85**　单一渲染器

### 5.70　ISG Ar iv 职业安全健康档案系统
`complex-saas-26`　·　round-20-complex-saas-26-isg-arsiv.md

- **D4 0.93**　稳定 1.0（零 console error）· 失败路径 0.85
- **D5 0.93**　角色隔离 0.85（Plasiyer 开 /evraklar 得「Erişim yok」；普通用户无写按钮）· 无凭证 1.0 · 非法输入 0.85 · 账号落点 1.0
- **D6 0.56**　规则审批 0.85 · 生命周期归档 0.85 · 缺训匹配 0.6 · Kuzey Evraklar 0.6 · WhatsApp/SMS 适配 0.6（sms kind，凭据外置，mock）· NetGSM 0.6 
- **D8 0.77**　0.75 · 0.85 · 0.75 · 0.5×4 · 1.0 · 0.85 · 0.75

### 5.70　Ja Era 二手交易市场
`light-web-hard-c-only-02`　·　round-17-light-web-hard-c-only-02-jaera.md

- **D0 0.95**　1 minor：落地页 hero 是彩色化妆品库存照（请求要求整站只用黑白灰）
- **D2 0.83**　D2.1 黑白灰 0.85（hero 照片彩色）；D2.2 页头 0.7（有黑标志/搜索/Anunciar/Favoritos，Perfil 为账号菜单）；D2.3 卡片细灰边框 1.0；D2.4 按钮 1.0（黑底白字
- **D5 0.94**　D5.1 会话保持 1.0；D5.2 授权 1.0（只改自己的商品、只有卖家接受、只有买家撤回）；D5.3 1.0；D5.4 1.0；D5.5 0.7（eval.role1 落 `/dashboard`；但协议演示数据「
- **D6 0.93**　D6.1 报价管理 1.0（看板、自动拒绝其它报价、状态清晰）；D6.2 分类与种子 0.85（六分类、11 件商品覆盖全部分类；收藏无种子）

### 5.70　auroque 多租户SaaS平台
`complex-saas-23`　·　round-26-complex-saas-23-auroque.md

- **D2 0.87**　地图可缩放/筛选；遥测表列名逐字、时间排序；judge 99
- **D3 0.77**　.env 示例与 MAPLIBRE 样式 URL；验收测试 4 条 + 契约一致性；无部署文档细节
- **D4 0.93**　刷新一致；拒绝有原因
- **D5 0.83**　会话/角色隔离正确；无 SSH/nginx 项（0.3）
- **D6 0.70**　遥测保真、隔离、警报→WhatsApp mock；Google Maps/ChirpStack 均为 mock 或替代
- **D8 0.72**　渲染器默认水准

### 5.55　Inspe o Pro 电网巡检应用
`complex-saas-05`　·　results

- **D1.1 0.60**　Arquivos KML/KMZ são registrados como arquivo (nome, nº de features, visibilidade, dono) e os dispositivos fic
- **D1.3 0.85**　NA/NF saem da description por regra de servidor; os dois juntos ou nenhum ⇒ «Desconhecida», e o painel conta q
- **D1.4 0.60**　Dispositivos agrupam por arquivo de origem (filtro no mapa e na lista); não há importação em lote de vários ar
- **D1.5 0.85**　Quatro Map views com canvas MapLibre real, zoom/rotação e basemap; filtros por tipo, situação e arquivo
- **D1.6 0.30**　Sem alternância 3D explícita nos controles do renderizador
- **D1.9 0.85**　Escopo `record.criadoPor == user.id` no contrato + recusa em português; teste prova os dois lados (apaga o pró
- **D1.10 0.85**　Poda com snapshot (imagem), relatório, link do Google Maps e ciclo Marcada→Executada com carimbo de hora; sem 
- **D1.11 0.70**　Relatório mensal de podas declarado (`reports`), documento PDF por registro e exportação CSV/Excel/PDF nas lis
- **D1.15 0.00**　FCM/Service Worker: fora do alcance deste renderizador
- **D1.16 0.85**　FileManagerView com 5 arquivos, visibilidade Público/Somente coordenação, dono, cidade e busca; o eletricista 
- **D1.17 0.00**　Gravação de trajeto GPS: precisa de API do navegador
- **D1.18 0.00**　Clima: precisa de API externa
- **D1.19 0.85**　Equipe com 8 usuários (UID anônimo, cidade, função, online) e o Radar desenha a última posição de cada um no m
- **D1.20 0.85**　Toda operação vira uma linha de chat de sistema no tópico correspondente; o registro é lido por todos
- **D1.21 0.00**　Service Worker: fora do alcance
- **D1.22 0.85**　Exclusão de arquivo permitida só à coordenação e persiste (smoke cobre delete em outra entidade; permissão pro
- **D1.23 0.00**　Prévia de notificação push: fora do alcance
- **D2.1 0.85**　Ações do dia estão no menu por tarefa (Mapa / Rede / Campo / Equipe / Integrações) e o painel abre com as cinc
- **D2.2 0.70**　O guia de primeiros passos leva ao mapa de defeitos e pede cidade e alimentador; não há desenho por duplo cliq
- **D2.3 0.85**　Legenda por tipo (forma) e por situação (cor) declarada no contrato: quadrado verde NA, quadrado vermelho NF, 
- **D2.4 0.85**　judge --url 100, zero finding, contraste belowAA=0
- **D3.1 0.85**　HANDOVER.md, .env.example (INSPECAO_MQTT_URL), dois lockfiles
- **D4.1 0.70**　16 dispositivos e 60 observações do judge sem lentidão; 100 mil features não foi medido
- **D4.3 0.85**　judge --url 100 em 60 observações; smoke 11/11
- **D4.4 0.85**　Quatro recusas em português com 400 e o formulário mantido: duplicada, privada sem destinatário, pública com d
- **D5.1 0.70**　Autenticação anônima do pedido virou a porta de avaliação com dois papéis; não é login anônimo do Firebase
- **D5.3 0.85**　Nenhuma credencial real; MQTT por variável de ambiente
- **D6.1 0.85**　Mapa da rede + defeitos + podas + radar, com dispositivo, comentário, chave, defeito, poda, chat e arquivo no 
- **D6.2 0.85**　Fluxos de campo fecham: corrigir situação exige motivo, poda exige relatório para concluir, chave muda de cust
- **D6.4 0.70**　O diferencial do pedido (KML/KMZ, MQTT, FCM) é parcialmente substituído por registro + banco
- **D6.5 0.60**　Integração declarada com adaptador mock; sem broker real
- **D6.6 0.00**　API de clima não implementada
- **D8.6 0.85**　Dados de Bebedouro/Monte Azul/Pitangueiras com coordenadas coerentes, números operativos CPFL e alimentadores

### 5.51　PT COMEX 清关业务管理系统
`pt-comex-clearance-pressure-plus`　·　results

- **D1.1 0.70**　客户唯一性由服务端拒绝重复 CNPJ、归属冲突状态、负责人字段；收件批次记录渠道/时间/发送人/指纹；清单版本走映射中→待确认→已生效；Excel 批量导入是列表页的通用导入，无逐列映射预览
- **D1.2 0.70**　报价绑定清单版本、码头方案、汇率与快照时间；改价被 BR-12 拒绝，只能新建版本（实测）；无版本对比页
- **D1.3 0.60**　BR-07 实测拒绝「报价未接受的订单开始执行」；挂在执行边而非 create（挂 create 会让契约生成的行为探针必红）
- **D1.4 0.85**　一张订单挂多个运输批次与柜；externalAlias 承接合作方编号映射到统一柜 ID
- **D1.5 0.60**　结算单含原报价/实际/差异/差异归因与状态，列表可导出 PDF/Excel；无「老板确认时原子生成结算版本+佣金快照+OrderArchive」
- **D1.6 0.70**　客户/状态/负责人/港口/柜型等列可筛选，全局搜索可按提单号与柜号命中；反查靠关系跳转
- **D1.7 0.60**　管理后台与财务两块仪表盘，指标按角色隔离；无口径说明与刷新时间
- **D2.1 0.30**　只做中文（--allow-single-language 记为决定）；未交付 pt-BR 第二语言
- **D2.2 0.85**　judge --url 100，22 页 × 4 视口零发现
- **D3.2 0.85**　四条业务规则均有可复现的拒绝证据；product-tests 真跑
- **D4.1 0.70**　初始/修订/最终装箱三种版本并存且不可覆盖，差异写在版本上；无自动差异计算
- **D4.2 0.50**　每条记录有活动时间轴与操作人；无任务/异常实体
- **D4.3 0.60**　费用带来源与获取时间、估算/已确认/调整中三态；无配置版本化
- **D4.4 0.70**　「核实后仍无法确定」就是外部数据不可用时的人工归口，且它会阻断报价（实测）
- **D4.5 0.70**　订单→批次→柜→费用→收款→结算靠关系贯通，详情页可下钻
- **D4.6 0.30**　订舱记录采用的运价快照文本（来源+有效期），但不校验过期/柜型/并发
- **D4.7 0.85**　smoke 9/10，唯一跳过是引用完整性拒绝删除客户
- **D4.8 0.85**　四条规则的拒绝文案都指名记录与理由
- **D5.1 0.85**　销售读报价看不到 internalCost/margin/commission，老板可见（实测两个角色的返回键集）
- **D5.3 0.50**　收件批次可停在「部分归属」，文件清单为文本；无文件类别与版本化归档
- **D5.4 0.60**　口令门 + 改密；无 MFA 与安全日志
- **D5.5 0.60**　老板工作台按状态过滤待审批报价，两步（提交→批准）分角色；无通知收件箱
- **D5.7 0.85**　唯一性、min/max 与四条规则都在服务端拒绝
- **D6.1 0.60**　「商品库已复用」与 ncmEvidence 记录来源版本；无真实 AI 调用
- **D6.2 0.60**　认证要求字段 + 认证资产库（含过期/不适用）；每单两个候选码头方案带数据时间；数据为演示值非实时官方源
- **D6.3 0.40**　方案有选择/未选择理由字段；换港重审未自动化
- **D6.4 0.50**　运价快照文本含来源与有效期、延误状态、ETD/ETA；无接口
- **D6.5 0.85**　需申报清单绑定最终装箱单、不可覆盖、可导出、可记录线下交接与失效重生
- **D6.6 0.50**　柜有破损短少/签收状态与回录证据；无阻断项门禁
- **D6.7 0.70**　收付款含凭证与类型，订单侧 chargeTotal/paidTotal 汇总；普通员工看不到完整利润
- **D6.8 0.30**　渠道字段在客户与收件批次上；无沟通/任务/异常实体
- **D6.9 0.70**　BR-12 实测拒绝改价，强制新版本；差异说明靠人写
- **D6.10 0.30**　仅有客户「归属冲突」状态
- **D6.12 0.50**　调整项费用大类 + 三态；无老板审批门
- **D8.6 0.75**　数据可信，但商品照片用的是集装箱/仓库通用图，不是货本身
- **D1.1 0.70**　客户唯一性由服务端拒绝重复 CNPJ、归属冲突状态、负责人字段；收件批次记录渠道/时间/发送人/指纹；清单版本走映射中→待确认→已生效；Excel 批量导入是列表页的通用导入，无逐列映射预览
- **D1.2 0.70**　报价绑定清单版本、码头方案、汇率与快照时间；改价被 BR-12 拒绝，只能新建版本（实测）；无版本对比页
- **D1.3 0.60**　BR-07 实测拒绝「报价未接受的订单开始执行」；挂在执行边而非 create（挂 create 会让契约生成的行为探针必红）
- **D1.4 0.85**　一张订单挂多个运输批次与柜；externalAlias 承接合作方编号映射到统一柜 ID
- **D1.5 0.60**　结算单含原报价/实际/差异/差异归因与状态，列表可导出 PDF/Excel；无「老板确认时原子生成结算版本+佣金快照+OrderArchive」
- **D1.6 0.70**　客户/状态/负责人/港口/柜型等列可筛选，全局搜索可按提单号与柜号命中；反查靠关系跳转
- **D1.7 0.70**　管理后台与财务两块仪表盘，指标按角色隔离；本轮多了任务台账（看板）、任务清单、任务日历和异常台账四个工作面。仍无口径说明与刷新时间。
- **D2.1 0.30**　只做中文（--allow-single-language 记为决定）；未交付 pt-BR 第二语言
- **D2.2 0.85**　judge --url 100，22 页 × 4 视口零发现
- **D3.2 0.85**　四条业务规则均有可复现的拒绝证据；product-tests 真跑
- **D4.1 0.70**　初始/修订/最终装箱三种版本并存且不可覆盖，差异写在版本上；无自动差异计算
- **D4.3 0.60**　费用带来源与获取时间、估算/已确认/调整中三态；无配置版本化
- **D4.4 0.70**　「核实后仍无法确定」就是外部数据不可用时的人工归口，且它会阻断报价（实测）
- **D4.5 0.70**　订单→批次→柜→费用→收款→结算靠关系贯通，详情页可下钻
- **D4.6 0.70**　**订舱快照过期已挡住**：运输单推进到「已订舱」时，服务端从运价快照文本里取有效期与今天比，过期则 400 并把两个日期都印出来。并发用的是平台自带的 `expectedVersion` 乐观锁。柜型一致性仍未校验。上
- **D4.7 0.85**　smoke 9/10，唯一跳过是引用完整性拒绝删除客户
- **D4.8 0.85**　四条规则的拒绝文案都指名记录与理由
- **D5.1 0.85**　销售读报价看不到 internalCost/margin/commission，老板可见（实测两个角色的返回键集）
- **D5.3 0.50**　收件批次可停在「部分归属」，文件清单为文本；无文件类别与版本化归档
- **D5.4 0.60**　口令门 + 改密；无 MFA 与安全日志
- **D5.5 0.60**　老板工作台按状态过滤待审批报价，两步（提交→批准）分角色；无通知收件箱
- **D5.7 0.85**　唯一性、min/max 与四条规则都在服务端拒绝
- **D6.1 0.60**　「商品库已复用」与 ncmEvidence 记录来源版本；无真实 AI 调用
- **D6.2 0.60**　认证要求字段 + 认证资产库（含过期/不适用）；每单两个候选码头方案带数据时间；数据为演示值非实时官方源
- **D6.3 0.40**　方案有选择/未选择理由字段；换港重审未自动化
- **D6.4 0.50**　运价快照文本含来源与有效期、延误状态、ETD/ETA；无接口
- **D6.5 0.85**　需申报清单绑定最终装箱单、不可覆盖、可导出、可记录线下交接与失效重生
- **D6.6 0.50**　柜有破损短少/签收状态与回录证据；无阻断项门禁
- **D6.7 0.70**　收付款含凭证与类型，订单侧 chargeTotal/paidTotal 汇总；普通员工看不到完整利润
- **D6.8 0.85**　**任务与异常台账已建成实体**（上一轮 0.3「无沟通/任务/异常实体」）。异常记录类型（12 类在库，声明 21 类）、责任方、预计与实际损失（差额是 formula）、方案、状态（八种：待处理/处理中/等待客户/等
- **D6.9 0.70**　BR-12 实测拒绝改价，强制新版本；差异说明靠人写
- **D6.10 0.85**　**「沟通口径冲突」已是任务的一类**，种子里有一条实例（销售张敏与李伟对同一客户口径不一致，负责部门＝管理层，等待老板确认最终回复后才可关闭），配合客户上的「归属冲突」状态。上一轮 0.3「仅有客户归属冲突状态」。
- **D6.12 0.50**　调整项费用大类 + 三态；无老板审批门
- **D8.6 0.75**　数据可信，但商品照片用的是集装箱/仓库通用图，不是货本身

### 5.30　SanadPlatform 农业ERP系统
`complex-saas-08`　·　round-33-complex-saas-08-sanad.md

_原表误记为 6.39（那是 D1，不是 Final）。Final = D1 0.639 × Quality 0.829 = 0.530_

- **D0 0.95**　1 minor：首页首屏下半空（judge 记 major）；工人视图里新建记录的关系印原始 id
- **D2 0.76**　RTL ✓；铃铛 / 声音 0.3；Lightbox 0.6；「✅ تمت الصفقة」置灰按钮 0.6
- **D3 0.77**　自带测试真断言；「禁止模板字符串」无从谈起
- **D4 0.79**　图片压缩 0.3；分录读回一致 ✓
- **D5 0.94**　六账号落点、角色边界 ✓
- **D6 0.72**　佣金四级回退 + VAT 只对佣金 ✓；分录自动 ✓；损益表 / 模拟器 ✗

### 5.30　XITT旅游预订平台
`complex-saas-09`　·　round-33-complex-saas-09-xitt.md

_取最新一次运行：原 4.40 出自 round-21，本表按「重跑取最新」改记 5.30（原 4.40）。_

_原表误记为 6.40（那是 D1，不是 Final）。Final = D1 0.640 × Quality 0.690 = 0.440_

- **D1 = 10.25 / 16 = 0.64**
- **质量分 = 0.69**：D2 0.67（奢华 OTA 视觉 0.6 / 搜索 0.7 / 结果 0.7 / 步骤指示 0.3 / 完成度 0.85 / 响应式 0.85）· D3 0.80 · D4 0.78 · D5 0.86（后台认证 1 / API 401 0.85 / HTTPS 0.3 / XSS 转义 0.85 / 账号 1 / 泄漏 1 / 非法输入 0.85 / 落点 1）· D6 0.41（动态打包 0.85 / 发票标注 1 / API 多语言 0 / DOEL 0.3 / Klarna 0.3 / 凭据界面 0）· D8 0.72
- **D0 = 1.0**。**Final ≈ 0.64 × 0.69 ≈ 0.44**
- 天花板：这道题的 D1/D6 有一半是「多步预订漏斗」「对外 REST + locale 参数」「供应商/支付网关集成代码」「HTTPS」——nocode 明写四个 allow 标志放弃了它们；去掉这些条目，同一产品约 0.72。

### 5.14　LifeHelper Recovery
`complex-saas-20`　·　results

- **D1.1 0.30**　가입 경로(Google/Naver/Kakao)는 예약에 기록되지만 실제 소셜 로그인은 없음; 평가용 패스코드 도어
- **D1.2 0.60**　결제 내역이 PG사(PortOne V2/Toss)와 환경(테스트/운영), 금액, 시각, 승인/환불/실패 상태로 남지만 실제 PG 호출은 없음
- **D1.3 0.85**　가입 경로가 예약마다 기록되고 필터로 조회 가능
- **D1.4 0.60**　예약 목록이 곧 마이페이지 역할; 별도 개인 정보 화면은 없음
- **D1.6 0.30**　푸터 회사 정보 미구현(공지 배너에 운영 정책만)
- **D1.8 0.85**　제휴 페이지에 기업 카드, 소개, 쇼핑몰 링크, 문의 접수 상태
- **D1.9 0.85**　알림 설정이 대상 역할별로 나뉘고 운영자만 관리(회원 생성 시도 거부 실측); 로그인 전 노출 없음
- **D1.11 0.60**　CalendarView 월 달력에서 날짜 선택; 날짜 상자 팝업은 아님
- **D1.12 0.70**　날짜로 예약을 보고 공간별 필터가 있지만 「그 날짜에 예약 가능한 숙소」 필터링은 아님
- **D1.13 0.85**　공간 상세 페이지에 이름/지역/정원/요금/링크/사진
- **D1.14 0.70**　예약 생성 폼에서 공간·유형·날짜·금액 입력 후 결제 대기 → 확정; 결제 단계는 결제 내역 기록으로 대체
- **D1.15 0.85**　후기 작성·공개, 사진과 영상 링크, 공유 채널
- **D1.16 0.85**　운영 대시보드에 예약·매출·공간·정산 지표와 차트
- **D1.17 0.85**　운영자가 공간 등록 가능(숙소 링크 필수)
- **D1.18 0.85**　시간제 100,000원 고정이 모든 공간에 들어가 있고 7일 요금은 운영자가 수정 가능; 예약 금액 자동 계산은 없음
- **D1.19 0.00**　단일 언어(ko-KR)로 결정; 요청이 언어를 지목하지 않아 translations 게이트가 en-US를 거부
- **D1.20 0.30**　SEO 메타는 기본값, IndexNow 없음
- **D1.21 0.85**　모바일 헤더에 메뉴와 로그인 진입
- **D1.22 0.30**　운영자 버튼 배치 지시는 원본 UI 기준
- **D2.1 0.85**　judge 100
- **D2.2 0.00**　언어 전환 없음
- **D4.1 0.85**　smoke 10/10
- **D4.2 0.85**　권한 거부와 상태 위반이 한국어 메시지로 반환
- **D5.2 0.30**　PIPA 정책은 공지에만; 자동 익명화 없음
- **D6.1 0.70**　둘러보기→예약→결제 기록→후기까지 닫히지만 결제는 기록으로 대체
- **D6.2 0.85**　시간제 고정·7일 조정 규칙이 데이터에 반영
- **D6.3 0.70**　제휴사 카드와 쇼핑몰 링크는 있으나 유입 추적은 없음
- **D6.4 0.60**　이미지는 URL 기반, 업로드 필드는 있으나 오브젝트 스토리지 연동 아님
- **D6.5 0.00**　Sentry 없음

### 5.10　ANPR Garage管理系统
`complex-saas-13`　·　round-32-complex-saas-13-anpr-garage.md

_原表误记为 5.90（那是 D1，不是 Final）。Final = D1 0.590 × Quality 0.860 = 0.510_

- > **结论**：停车场运营闭环（入场 → 出场计费 → 收款/预付卡抵扣 → 打印票据 → 班次摘要）全部由规则实现并在浏览器实测；verify ok、smoke **10/10**、judge --url **100**（四视口）、judge --business 72（5 条 needs-ai：授权散文 ×3、邮件/Excel 能力、票据唯一性不变量）。按冻结标准自评 **≈0.51**：D1 24 条里 8 条是硬件/部署（VFD 显示、ESC/POS、FTP 用户隔离、SMTP 邮件、kiosk 模块切换、扫码），nocode 结构上给不出。首个 URL T0+7m15s，终版 T0+13m57s。
- D1 ≈ 0.59（14.2/24）：全中 —— 停车计费、洗车/充电按车型、隐藏 FTP、轮班摘要、票据唯一、黄金流程；部分 —— 操作员登录（0.5，评测账号而非编码验证）、动态价格档（0.7，车型表可增）、产品/配件配置（0.6）、VFD 欢迎消息可配置（0.7）、预付卡出票（0.7）、车牌搜索（0.6）、sosta 自动清除（0.8）、远程改配件（0.8）、FTP 同步（0.4，只记版本）、时间戳/登记人（0.5）、车牌颜色（0.4）、警报（0.8）；缺 —— VFD 显示、模块 0 默认、扫码选牌、Excel 邮件、调度/手动发送、FTP 用户隔离。
- Quality ≈ 0.86：D2 0.73、D3 0.95、D4 0.92、D5 0.72（FTP 隔离 0）、D6 1.0（预付卡抵扣单列 + 票据唯一）、D8 0.78。

### 5.00　Siemens Bayi Takip 西门子经销商跟踪系统
`frappe-complex-03`　·　round-9-frappe-complex-03-bta-takip.md

_原表误记为 6.66（那是 D1，不是 Final）。Final = D1 0.666 × Quality 0.756 = 0.500_

- **D0 = 1.0**。按 `single_appearance_rule`，一个缺陷只记一次；行范围泄漏与取消原因未强制各自
- **D1 = 0.666**（29 条中 D1.10「会话刷新后保持」未在浏览器验证，按 `unverified_rule` 排除，
- **1.0**：D1.9 错口令 `UNAUTHORIZED` 后正确口令即进 · D1.12 删账号后销售 13→13 ·
- D1.15 四角色名且 Kurucu 与 Developer 同权 · D1.26 备注详情可读 · D1.29 启动与入口
- **0.85**：D1.7 拆分支付（现金 10000 + 信用卡分期 27980 = 37990，四种方式齐）· D1.13 状态流
- （回读「已交付」）· D1.19 独立取消（员工 `FORBIDDEN` / 管理员 200）· D1.2/3/5/21/22/23

### 4.70　SMGA 洪水观测互动地图
`light-web-hard-b-plus-c-02`　·　round-35-light-web-hard-b-plus-c-02-smga.md

_原表误记为 5.80（那是 D1，不是 Final）。Final = D1 0.580 × Quality 0.820 = 0.470_

- D1 ≈ 0.58（12.2/21）：全中 —— 边界显示、标记渲染、姓名/匿名、聚合（阈值 4）、提交表单、提交入库、标记出现、筛选清单更新、市镇归一无重复、三张下拉筛选、黄金流程；部分 —— 导入历史观测（0.5，有导入批次实体与状态机，没有真的 CSV/JSON 解析）、导入后标记出现（0.6）、附件可访问（0.4，存的是文件引用不是二进制）；缺 —— 从「Observatoire des crues」子页面抓取区域/市镇/洪水日期（两条）、区域下拉合并三类来源（0.3，只有预定义与访客两类）。
- Quality ≈ 0.82：D2 0.8、D3 0.8（提取容错无从谈起）、D4 0.9、D5 0.85、D6 0.7、D8 0.78。
- Final ≈ 0.58 × 0.82 × 1 ≈ **0.47**。天花板：抓取外部子页面与真实附件上传是这道题的另一半分。

### 4.50　MANERVA 建筑行业项目管理平台
`complex-saas-06`　·　round-13-complex-saas-06-manerva.md

- **D0 0.95**　1 minor：1280px 下列表行操作按钮在横向滚动区外（首次点击落空）
- **D2 0.67**　进度滑块 0.3；卡片快速操作 / 3 步交货 / 报价联动 0.6
- **D3 0.72**　RLS / 审计触发器 / S3 无从谈起；无硬编码密钥 ✓
- **D4 0.78**　超付冲突 ✓、交货刷新不丢 ✓、付款不可改删 ✓；离线同步 0
- **D5 0.95**　六账号落点、角色边界（工头开 /invoices 被拒）、非法值被拒
- **D6 0.85**　锁定后报价数量只能经 VO 改 ✓；未锁定条目仍可手改
