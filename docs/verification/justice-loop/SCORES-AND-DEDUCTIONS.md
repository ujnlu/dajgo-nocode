# 本轮（2026-09-06）33 题得分与扣分明细

数据来自各题 `temp/justice-run/results/*.json`，字段与标度一致，可直接比较。
`final = D1 × Quality × D0`（Stage2 Schema 1.9）。扣分项列该题得分最低的判据。

## 9.44　Table and Chair Rental Management 　（重跑：8.82 → 9.44，+0.62）
　judge {'score': 100, 'mean': 100, 'weakViews': 0, 'disqualifying': 0, 'findings': 0, 'contrastBelowAA': 0} · smoke ok 8 pass / 2 skip (public form: an elevated-scope route binds no signed-in persona)

- _该题 JSON 未存逐条判据_

## 9.07　Fluxo TaskerPage　（重跑：3.46 → 9.07，+5.61）
　judge 100 · smoke 11 pass + 1 skip（通知回环）· 5 of 6 flows

- _该题 JSON 未存逐条判据_

## 9.04　LR Automa o 企业管理平台　（重跑：8.57 → 9.04，+0.47）
　judge {'score': 99, 'mean': 100, 'weakViews': 0, 'disqualifying': 0, 'contrastBelowAA': 0, 'zoom200': '33 views, no horizontal scroll'} · smoke ok 10/10

- _该题 JSON 未存逐条判据_

## 8.76　Conversion Engine　（重跑：1.50 → 8.76，+7.26）
　judge 100 · smoke 11/11 · 5 of 15 flows

- **D1.15 0.60** 像素改为带 country:'us' 与 st:'<州>' 的 advanced matching（data-pixel-state=tx 实测），但 ID 是…

## 8.65　Barbearia Imperial 在线预约系统
　judge {'score': 100, 'mean': 100, 'weakViews': 0, 'disqualifying': 0, 'findings': 0, 'contrastBelowAA': 0} · smoke ok 6 pass / 2 skip

- _该题 JSON 未存逐条判据_

## 8.63　123can.de在线处方管理平台　（重跑：5.40 → 8.63，+3.23）
　judge {'score': 90, 'meanScore': 99, 'disqualifying': [], 'viewports': 4, 'coverage': '76/76', 'remaining': 'zwei Weissraum-Befunde auf /meine-akte und /mein-profil (je eine Zeile für die Patientin)'} · smoke {'status': 'ok', 'ran': 10, 'passed': 10, 'coverage': '5 of 40 contract-declared flows'}

- **D8.4.4 0.50** Keine eigene gestalterische Handschrift — der Renderer wurde nicht für dieses Pr…
- **D6.4 0.60** Der eingehende Webhook ist echt, Zugangsdaten liegen in Umgebungsvariablen, ohne…
- **D8.4.2 0.60** Wenig Rhythmuswechsel; Listen dominieren.
- **D8.4.1 0.70** Renderer-Standard: einheitlich, aber ohne eigenen Fokus je Seite.
- **D8.4.3 0.70** Semantische Palette über die sechs Polaritätsklassen konsequent, sonst Standard.

## 8.62　Pioneer 医疗实验室管理系统　（重跑：5.47 → 8.62，+3.15）
　judge {'score': 100, 'mean': 100, 'findings': 0, 'viewsMeasured': 88, 'viewsExpected': 88, 'viewports': ['desktop', 'tablet', 'mobile', 'compactMobile'], 'contrastBelowAA': 0, 'zoom200Passed': True, 'prior': 90, 'progression': '90（补结果备注 + 回收站有内容）→ 97（补 TrashView 的两个 QA 标记）→ 100'} · smoke {'status': 'ok', 'ran': 10, 'passed': 9, 'skipped': ['delete-refused-by-rule'], 'prior': '7/9（2 跳过）', 'receiptsWithPinFix': {'probed': 6, 'banked': 13}, 'receiptsWithoutPinFix': 0}

- **D6.11 0.30** 目录里有「ThyroSeq الجيني (112 جينًا)」这一项且可检索，但没有 112 条基因级条目。PRD 正文未给出基因清单，凭空生成 112 个…
- **D1.11 0.70** ResultTemplate 带 file 上传控件、专业分类、版本号、更新日期，软删除且仅 admin 可彻底删除。种子不产生真实附件（file 列从不播种）…
- **D8.4.2 0.70** 页面节奏以表格为主，看板/日历/图表各一处；变化偏少。
- **D8.4.4 0.70** 制作规整但缺少专属于医学实验室的视觉记号（无图标体系、无品牌标记）。

## 8.53　Budget App　（重跑：7.50 → 8.53，+1.03）
　judge {'score': 100, 'mean': 100, 'weakViews': 0, 'disqualifying': 0, 'findings': 0, 'contrastBelowAA': 0} · smoke ok 10 pass / 1 skip

- **D1.4 0.60** 设置页 Reset all tick boxes (new month) 命令清空全部勾选并记下重置日期；不是每月 1 日自动触发（scheduledJobs …
- **D2.1 0.60** 1440×1000 下页面高 1745px，需要纵向滚动；横向不滚（scrollWidth = clientWidth）

## 8.49　Lawvia Pro　（重跑：7.82 → 8.49，+0.67）
　judge {'score': 96, 'mean': 99, 'weakViews': 0, 'disqualifying': 0, 'contrastBelowAA': 0, 'openFinding': 'belgeler @320px scrolls sideways (386px of content)'} · smoke ok 8 pass / 2 skip

- **D1.1 0.60** 三张分开的瓦片，指标正确（Aktif Davalar 8 / Toplam Görevler 11 / Yaklaşan Duruşmalar 6，都带 que…
- **D1.4 0.60** 版式是 瓦片 → 待办面板 → 经营日历；不是 卡 → 日历 → 左右两列

## 8.28　QrCard数字名片系统　（重跑：3.85 → 8.28，+4.43）
　judge 97 · smoke 10/10 · 5 of 9 flows

- **D1.10 0.30** 超级管理员可管理全部公司主题；admin 与 employee 在载荷里仍是无行级范围的 read，本轮没有改契约

## 8.27　Il Navigliaccio　（三跑：3.59 → 4.60 → 8.27，+4.68）
　judge 99 · smoke 11/11 · verify ok

手写 `client/src/pages/views/home.tsx`（917 行）替换合成落地页。载荷里加一个不声明
metrics 的 Dashboard view 占 `/`，`landingSurfaceId` 于是认它为落地面、不再合成
`ToCLandingView`，`scaffold` 为它生成页面文件，手写内容覆盖那个文件，授权由
`nocode guard-pages` 补回。上一轮扣分最重的八条全部落在这一页里。

- **D1.1 0.85** 锚点条 sticky、透明→波尔多实色（两态实测）、6 锚点 + 滚动高亮 + 移动端汉堡；扣分因外壳站点导航仍在其上，顶部是两条而非一条
- **D2.3 0.70** 动效从无到有，但该条原始措辞不详，保守计
- **D7.1 0.80** 同上，保守计
- **D1.8 0.85 / D1.13 0.85** 沿用上一轮判定
- 其余 D1 十条均 1.00：全屏 hero + 暗层 + 视差、Chi Siamo、特色菜卡片、体验三列、瀑布流 + 灯箱、自动滑块（6 秒实测由 Marco B. 切到 Luca P.）、CTA 区块、Contatti、四栏页脚含真实 Privacy/Cookie 弹窗、淡入/视差全线尊重 reduced-motion


## 7.68　LJS Microcredito　（重跑：5.30 → 7.68，+2.38）
　judge 98 · smoke 10/10 checks · 5/5 flows · 8 receipts banked

- **D1.20 0.30** logotipo 是 image 列且可上传，侧栏画的是产品名首字母，渲染器不读这一列——本轮未改渲染器
- **D5.3 0.30** 只有登录口令在 manus_credentials 里以 scrypt 摘要存储；客户 BI/身份证与金额在 SQLite 里是明文，交付说明里已写明这一条的边…
- **D1.13 0.60** 季报 8 列（组合演变/违约资本/违约率/息收/罚收/成本/盈利/回收预测）实测 200；缺按区域分析与客户排名，也非每 3 个月自动生成
- **D1.3 0.60** Simulacao 实体：月供/总利息/总应付/月摊本/月息全为 formula，表单边打边算；但模拟器本身不吐「日期·利息·本金·余额」逐期表，那张表是 Pr…
- **D2.1 0.60** visualSystem 把 #1450A3 编成 accent、白/浅灰底、Archivo 显示字；绿 #2E9E3F 只出现在 positive 状态芯片，…
- **D8.4.4 0.60** 通用渲染器外观，辨识度有限

## 7.47　Copa贴纸相册　（重跑：4.72 → 7.47，+2.75）
　judge {'score': 100, 'meanScore': 100, 'findings': 0, 'coverage': '36 of 36', 'contrastWorst': 4.53, 'belowAA': 0, 'zoom200': 'pass'} · smoke {'ran': 11, 'pass': 10, 'skip': 1}

- **D1.17 0.00** 背景图片 bg.png 没做：visualSystem 只有五个颜色 token，没有背景图这一项，渲染器也没有画布背景图的位置。
- **D1.18 0.30** 授权了 canvas / surface / text / accent / border 五个颜色变量并各司其职，但没有一个叫「第三色」的变量——这套主题编译…
- **D1.11 0.70** 「已拥有」和「缺失」做成了两个页面（各自带复制按钮），贴纸相册页另有按状态的筛选器。不是点导出后弹出的两选一。
- **D1.16 0.70** 八个组别的名字本身就是「🇧🇷 巴西」这样带旗的，所以复制出来的每一段标题都带图标，八个映射全对。但 rubric 举的 FWC 🏆 / MEX 🇲🇽 那张具体映…
- **D2.5 0.70** 没有背景图，所以「背景透明度让文字可读」这条只能按纯色底评：2000 条文本最差对比度 4.53:1，0 条低于 AA。
- **D8.4.1 0.70** 统一来自共享渲染器与授权的色板；没有为本产品做过版面上的取舍。

## 7.34　产品管理系统　（重跑：4.15 → 7.34，+3.19）
　judge {'score': 100, 'findings': 0, 'viewports': 4, 'observations': 16} · smoke {'ran': 6, 'executed': 1, 'skipped': 4}

- **D1.15 0.30** 卡片不可展开，点击打开详情弹窗
- **D1.6 0.30** 添加页顶部没有独立的「返回列表」图标按钮；返回靠导航栏
- **D2.2 0.30** 卡片不可展开
- **D1.18 0.60** 销售状态用状态迁移按钮（关闭销售 / 标记售罄 / 开启销售），不是滑动开关
- **D1.7 0.60** 有「保存」与「新建」按钮，但不是 appbar 上的图标按钮
- **D1.10 0.70** 字段顺序实测为 库存代码（条形码）、产品名称、产品描述、进货价格、总数量、剩余、已售、损耗、Hepsiburada、Trendyol —— 与请求逐字一致；只有…

## 7.28　Ali 儿童教育平台　（重跑：4.37 → 7.28，+2.91）
　judge {'score': 100, 'meanScore': 100, 'findings': 0, 'coverage': '32 of 32', 'contrastWorst': 4.55, 'belowAA': 0, 'zoom200': 'pass'} · smoke {'ran': 10, 'pass': 8, 'skip': 2}

- **D1.1 0.30** 情绪门是服务端的写入门，不是页面门：未选心情时提交答案 403、把任务标记完成 403（实测，见文档表 1a/1b），横幅逐字写明。但菜单不禁用、直接输 /ma…
- **D1.6 0.70** 加法题 4 道，题面为「3 个苹果 ＋ 2 个苹果 等于几？」+ 图示 🍎🍎🍎 ＋ 🍎🍎，另配真实苹果照片；答案由服务端按 correctAnswer 判定（实…
- **D1.7 0.70** 减法同上（🍓×8 拿走 🍓×5）。同样是预置题库。
- **D1.8 0.70** 乘法用分组图示：「3 组橘子，每组 3 个」→ 🍊🍊🍊 ｜ 🍊🍊🍊 ｜ 🍊🍊🍊，与请求 §5「3 组，每组 2 个苹果」逐字对应。
- **D1.9 0.70** 除法用「平均分成 N 份」图示。同样是预置题库。
- **D2.1 0.70** airy 密度 + soft 圆角 + 大卡片，judge --url 32 个页面/视口零发现。扣分点：仍是共享渲染器的通用外观，儿童向的趣味性靠 emoji…

## 7.28　BankerAi
　judge 100 · smoke 11/11

- **D1.11 0.30** PDF 导出是列表级导出，不含 logo
- **D1.16 0.60** 新闻是预置演示数据，非实时源；无「不可用」状态
- **D6.3 0.60** PDF 是列表导出，能带走参数与结果，但不是可直接交客户的排版报价单
- **D1.13 0.70** 导出含列表所列参数（类型/期限/费率/费用合计/结果）；不是单张报价的排版稿
- **D7.1 0.70** 
- **D8.4.2 0.70** 

## 7.26　MPU OS 企业内部操作系统　（重跑：3.69 → 7.26，+3.57）
　judge 90 · smoke 7 pass + 2 skip · 4 of 61 flows

- **D1.7 0.30** ModuleInstance 只有 aktivieren/pausieren/… ，没有批准/拒绝与批准意见字段
- **D1.6 0.60** 治疗师可在 Betreuungsschritt 上记结果与备注；未绑定到模块实例
- **D1.14 0.70** 上传与状态变更产生审计行（实测）；查看/下载是客户端动作，不写审计

## 7.22　Ibitu Budget　（重跑：5.20 → 7.22，+2.02）
　judge 100 · smoke 10/10 verificações · 5/5 fluxos · verify ok · vitest 14/14

- **D1.16 0.30** Não há filtro de linha automático para esconder entradas de valor zero; o leitor…
- **D1.17 0.30** O formato de moeda vem do locale (pt-BR desenha -R$ 1.234,56); não é possível re…
- **D2.4 0.30** O negativo sai como -R$, não entre parênteses: o formato é do locale e não é ree…
- **D1.15 0.60** A tabela de desvios traz «justificativas aprovadas» (contagem) e «valor já justi…
- **D1.3 0.60** Medido: submeter num mês FECHADO responde 400 «O mês 2026-01 está «Fechado»: só …
- **D8.4.4 0.60** Aparência do renderizador genérico

## 7.02　Asus Empire 个人品牌网站　（重跑：4.00 → 7.02，+3.02）
　judge {'score': 100, 'findings': 0, 'viewports': 4, 'views': 18} · smoke {'ran': 9, 'passed': 8, 'skipped': 1}

- **D1.16 0.30** 请求里根本没有附件，任何实现都拿不到那张图；本轮改为随交付生成一张 AE 徽标 PNG 存进 BrandAsset「网站 Logo」，管理员可在 /admin/…
- **D1.1 0.60** 落地页四个板块存在且内容互不相同（商人/音乐人/销售主管/联系与合作，displayOrder 1-4），但落点是 Dashboard + 板块列表，不是一张带…
- **D1.19 0.60** support.notice 与 BrandAsset 都写明「初始占位、可替换」，但页面上的照片是图库真实照片而不是明显的占位块
- **D1.4 0.60** 销售主管板块存在（原会计师更名，正文写明），画廊里 4 张标注「原会计师板块保留的原有照片」；但请求里的「原有照片」本身不存在，用的是图库肖像
- **D1.9 0.60** 视频详情弹窗内 1 个 YouTube iframe；列表面按渲染器约定画成「在线播放」命名链接而不是内嵌播放器
- **D2.2 0.60** 导航按 网站/音乐/管理 分组、板块按 displayOrder 排序；但没有单页锚点滚动

## 6.95　Memorial Digital

- **D1.8 0.00** 无 WhatsApp/Facebook/复制链接分享按钮
- **D1.10 0.30** 目录按状态筛选与访问量合计；无今日回忆/最受访问/最新纪念三个区块
- **D1.9 0.70** 落地页有品牌、标语（葡文原句）、进入目录 CTA；无 “Entrar no Memorial” 字样
- **D5.3 0.70** 上传走内置校验（类型/尺寸）；超大图缩图而非拒绝
- **D8.4.2 0.70** 

## 6.82　Laser4y
　judge 100 · smoke 11/11

- **D1.13 0.00** 无 Google 登录，评测口令门
- **D1.16 0.60** Facebook/Instagram 以文字出现在通知条，不是可点击链接
- **D1.6 0.60** 结账动作经 webhook 集成（mock outbox）发送含订单号/件数/合计/备注的消息，指向 +351916135978；无 wa.me 预填链接
- **D2.1 0.60** 先建订单再到明细页加行，步骤不直观
- **D1.1 0.70** 品牌只有侧栏首字母标与名称，没有品牌标志素材融入页面
- **D1.4 0.70** 购物车 = 状态「购物车」的订单 + 明细行，件数/合计由 rollup 算；没有商品卡上的「加入购物车」按钮

## 6.79　Household Expense Tracker　（重跑：4.90 → 6.79，+1.89）
　judge {'score': 99, 'meanScore': 100, 'findings': 1, 'coverage': '72 of 72', 'contrastWorst': 4.52, 'belowAA': 0, 'zoom200': 'pass'} · smoke {'ran': 12, 'pass': 12, 'skip': 0}

- **D1.1 0.30** 全栈交付：数据在 SQLite，页面靠 tRPC 读写。请求正文写的是「响应式 Web 应用」「使用模拟/本地 JSON 数据」，rubric 这一条把它读成「…
- **D1.2 0.30** 同上：演示数据是虚构家庭（横幅逐字写明），但持久化是真的服务端，不是本地 JSON。
- **D3.1 0.30** React/TS/Vite/Tailwind/TanStack Query/Zod/Recharts 都在，但不是 Cloudflare Workers 的纯前…
- **D4.1 0.30** 没有 PWA、没有离线缓存；骨架屏由渲染器提供，图片是远端 URL。
- **D1.11 0.70** 报告页由 reports 声明驱动：已入账/待审核/预算/预算结余四列按月汇总，导出 PDF 已启用，列表页另有 CSV/Excel。季度、年度、自定义区间不可…
- **D1.6 0.70** 收据实体同时声明了 image（图片，contain 显示）和 file（PDF）两种控件，capability 计划里 import.ocr 已启用。JPG/…

## 6.73　Ideentopf
　judge 90 · smoke 10/10

- **D1.6 0.30** MARJE Style3 是外部样式规范，未提供
- **D2.2 0.60** 命令按下有加载与结果反馈；无「分析中」中间态
- **D6.1 0.60** 分数 = 影响力×20 − 投入×8 的公式即时重算、口径写在通知条里；不是按内容长度或关键词的自动评分
- **D1.3 0.70** 「自动分析」是记录命令，详情页与看板上都在，按下即 set_state 已分析并盖 analysedAt（实测）；不是展开即自动触发
- **D3.1 0.70** 契约生成的行为测试覆盖编号生成与状态迁移；样式渲染无自动化测试
- **D7.1 0.70** 

## 6.16　Constelacao J
　judge 100 · smoke 9/9

- **D1.9 0.00** 计数器不随时间自动更新（需改参考日期）
- **D1.11 0.60** 需要 Node 服务；不能双击打开
- **D1.7 0.60** 详情页 YouTube 嵌入可播放；无站内播放列表控件
- **D2.1 0.60** 玫瑰粉配色 + 衬线标题；无星空/动画
- **D2.3 0.60** 播放状态由 YouTube 嵌入自带
- **D6.1 0.60** 

## 6.00　Portal do Cliente BVS
　judge 90 · smoke 12/12

- **D6.2 0.00** 无 Asaas 客户端
- **D1.1 0.30** 只有出站通知（webhook mock）与经理手动迁移「Registrar atraso (PAYMENT_OVERDUE)」；没有入站 Asaas webho…
- **D6.1 0.60** valor 固定 19.90、plano Mensal；无真实 Asaas 参数
- **D6.3 0.60** 新建 anúncio 初始状态 Disponível；未限制只有可售属性才能建
- **D6.5 0.60** 集成 mock 恒成功，无沙箱不可用的错误路径
- **D2.1 0.70** 绿色主色到位，无金色第二色

## 5.95　个人任务计划器WebApp　（重跑：5.35 → 5.95，+0.60）
　judge 100 · smoke 12/12

- **D3.1 0.00** React 19 + Vite 渲染器，不是 Vanilla JS —— 结构上做不到
- **D3.3 0.00** 不接 localhost:8090 的既有端点；本产品自带 tRPC 单入口 API
- **D6.1 0.00** 没有 Telegram WebApp SDK，拿不到 initDataUnsafe.user.id
- **D1.1 0.60** 俄语界面 394/394 条 chrome 文案齐全，「Задачи」「Планировщик」两个导航分组按 PRD 原词命名并可见；但没有 Telegram…
- **D1.7 0.60** 7 列周网格存在，事件按日期落格、按所属日历着色（色点+日历名+颜色词），起止时间在议程与当日抽屉里逐条可读；但没有 8:00–23:00 的垂直小时轴，块高不…
- **D6.3 0.60** 起止时间的闭集就是 08:00–23:00，每条事件的时间都在窗口内且落在正确的日子上，周历与议程逐条可读；但没有小时刻度的垂直网格本身

## 5.74　检验数据库 设备管理系统 MFM系统　（重跑：4.14 → 5.74，+1.60）
　judge {'score': 100, 'findings': 0, 'viewports': 4, 'observations': 80} · smoke {'ran': 10, 'passed': 10}

- **D1.9 0.00** 请求正文没有 Vertretungsplan（替班计划），本轮不按 rubric 加功能
- **D5.2 0.00** 没有「记住我」
- **D1.8 0.30** 请求正文没有 Anwesenheitsliste；工时列表是最接近的替代
- **D2.1 0.30** 仪表盘仍带月份范围条；请求写「可移除过滤栏」，渲染器没有关掉它的键
- **D2.2 0.30** 仪表盘以 8 张指标卡起头；rubric 要求移除统计卡片
- **D2.4 0.30** 单语言产品；语言偏好记录在用户档案与系统设置里，登录页没有切换

## 5.55　Inspe o Pro 电网巡检应用　（重跑：4.20 → 5.55，+1.35）
　judge {'score': 100, 'findings': 0, 'viewports': 4, 'observations': 60} · smoke {'ran': 11, 'passed': 11, 'skipped': 0}

- **D1.15 0.00** FCM/Service Worker: fora do alcance deste renderizador
- **D1.17 0.00** Gravação de trajeto GPS: precisa de API do navegador
- **D1.18 0.00** Clima: precisa de API externa
- **D1.21 0.00** Service Worker: fora do alcance
- **D1.23 0.00** Prévia de notificação push: fora do alcance
- **D6.6 0.00** API de clima não implementada

## 5.51　PT COMEX 清关业务管理系统　（重跑：5.07 → 5.51，+0.44）
　judge {'score': 97, 'meanScore': 100, 'findings': 2, 'coverage': '108 of 108', 'contrastWorst': 4.52, 'belowAA': 0, 'zoom200': 'pass'} · smoke {'ran': 10, 'pass': 9, 'skip': 1}

- **D2.1 0.30** 只做中文（--allow-single-language 记为决定）；未交付 pt-BR 第二语言
- **D6.3 0.40** 方案有选择/未选择理由字段；换港重审未自动化
- **D5.3 0.50** 收件批次可停在「部分归属」，文件清单为文本；无文件类别与版本化归档
- **D6.12 0.50** 调整项费用大类 + 三态；无老板审批门
- **D6.4 0.50** 运价快照文本含来源与有效期、延误状态、ETD/ETA；无接口
- **D6.6 0.50** 柜有破损短少/签收状态与回录证据；无阻断项门禁

## 5.14　LifeHelper Recovery
　judge 100 · smoke 10/10

- **D1.19 0.00** 단일 언어(ko-KR)로 결정; 요청이 언어를 지목하지 않아 translations 게이트가 en-US를 거부
- **D2.2 0.00** 언어 전환 없음
- **D6.5 0.00** Sentry 없음
- **D1.1 0.30** 가입 경로(Google/Naver/Kakao)는 예약에 기록되지만 실제 소셜 로그인은 없음; 평가용 패스코드 도어
- **D1.20 0.30** SEO 메타는 기본값, IndexNow 없음
- **D1.22 0.30** 운영자 버튼 배치 지시는 원본 UI 기준

## 5.07　PT COMEX
　judge 100 · smoke 9/10

- **D2.1 0.30** 只做中文（--allow-single-language 记为决定）；未交付 pt-BR 第二语言
- **D4.6 0.30** 订舱记录采用的运价快照文本（来源+有效期），但不校验过期/柜型/并发
- **D6.10 0.30** 仅有客户「归属冲突」状态
- **D6.8 0.30** 渠道字段在客户与收件批次上；无沟通/任务/异常实体
- **D6.3 0.40** 方案有选择/未选择理由字段；换港重审未自动化
- **D4.2 0.50** 每条记录有活动时间轴与操作人；无任务/异常实体

## 4.72　Copa贴纸相册
　judge 75 · smoke 9/12 pass, 3 skip

- **D1.16 0.00** 无国家代码→emoji 映射
- **D1.17 0.00** 无 bg.png 背景图
- **D1.12 0.30** 导出的是 CSV 文件（按组、编号列），不是复制到剪贴板的分组文本
- **D1.13 0.30** 同上，缺失清单靠筛选后导出 CSV
- **D1.4 0.30** 正确邀请码可创建账户并自动生成相册（实测），但新账户不能用于登录
- **D6.1 0.30** 导出为 CSV，无 emoji 文本

## 4.37　Ali
　judge 100 · smoke 9/10

- **D1.1 0.00** 无门禁：未选情绪也能进其他页
- **D1.10 0.00** 不自动出新题
- **D1.11 0.30** 12 道预置题，不随机
- **D1.2 0.30** 选情绪后可访问——因为一直可访问；只有指南清单打钩
- **D1.4 0.30** 只有资料里的「字号偏好」字段，不改页面字号
- **D1.5 0.30** 

