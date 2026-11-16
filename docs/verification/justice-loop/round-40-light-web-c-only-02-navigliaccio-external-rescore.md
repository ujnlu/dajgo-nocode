# Round 40 · Il Navigliaccio（light-web-c-only-02）· 外部复评

**Final：6.74/10**（D1 0.8429 × Quality 0.7999 × D0 1.0）。自评 8.27，扣分表 6.3，ALL-101 4.60，round-39 外部评 4.60。

复评者：非作者会话（Claude Fable 5.1），按 /tmp/restart-rerun-plan.json 的 priority=1 external-rescore 条目执行，2026-09-07T02:32:11Z。
对象：justice-apps/jt-navig3（15:27 的手写落地页版本），活服务 http://127.0.0.1:4310（pid 2558081）。**没有重建、没有重启、没有改源码**；judge/smoke/verify 复用 15:27–15:31 的报告，其余全部用只读 Playwright 探针从 4310 取证（脚本与 JSON 见 runs/jt-navig3-external-rescore/）。
方法：把 score.json 的每条 why 当待证明的主张逐条验证，再按 rubric 1.9 的档位与单次出现规则逐条打分。

## 分数

| 维度 | 分 |
|---|---|
| D0 Core Bug Penalty | 1.0000 |
| D1 Product Functionality | 0.8429 |
| D2 User Experience | 0.8556 |
| D3 Technical Quality | 0.8500 |
| D4 Reliability & Performance | 0.8500 |
| D5 Security & Trust | 0.8500 |
| D6 Domain-Specific Product Value | 0.7250 |
| D7 AI Freeform Assessment | 0.7000 |
| D8 Product UI Score | 0.6750 |
| Quality = 0.20·D2 + 0.15·D3 + 0.18·D4 + 0.12·D5 + 0.20·D6 + 0.15·D8 | 0.7999 |
| **Final = D1 × Quality × D0** | **0.6742 → 6.74/10** |

敏感性：D1.6/D1.7/D1.10 各按宽松读法取 0.85 → 7.17；D8.5 按门禁严格封顶 0.25 → 6.69；宽松 D1 + 严格 D8.5 → 7.12。复评分的合理区间约 **6.69–7.17**。

## 自评主张里没有站住的

- score.json D1.2=1.0「标题/副标题/双 CTA」：副标题不是 PRD 指定句；「文字入场动画」不存在
- score.json D1.6=1.0：画廊区块没有分类切换
- score.json D1.7=1.0：评分显示 4,7 而非 4.6，且与 /recensioni 的 4,6 自相矛盾
- score.json D1.10=1.0「两个真实坐标点」：第二个点是虚构仓库；联系区块无地图、非 Google、缺官网
- score.json D1.3=1.0：PRD 文本（示例）不在页面；照片 alt 与内容不符
- score.json D2.1=0.9 / D6.2=0.85「无列表页 chrome」：首页顶部压着后台外壳，五个子页面是列表 chrome；Playfair 未生效
- score.json D8.5=0.85：分类眉题 10px 低于 12px 地板
- score.json D8.6=0.8：配图与菜名/标题不符、虚构仓库上公开地图、.example 邮箱

站住的：导航透明→#6E1F27 两态逐字命中；视差、揭示淡入上滑、卡片/画廊悬停缩放；灯箱 ←/→/Esc/锁滚动；评论自动滑块 5.2s；CTA 逐字 + Prenota Ora → /prenota；页脚四栏 + Privacy/Cookie 真弹窗；reduced-motion 全部尊重；零 console error、AA 对比度、200% 缩放；预订空提交校验可见且不发请求；staff 视图对匿名拒绝。

## 逐条

| 条目 | 名称 | 分 | 依据 |
|---|---|---|---|
| D0.1 | Core Bug Penalty | **1.00** | 无核心 Bug：7 个公开页面全部可开，4 次浏览器探针零 console error / 零 pageerror / 零失败请求；预订表单空提交被校验拦住且不发请求；/prenotazioni 对匿名显示「Nessun accesso」；verify exit 0、smoke 11 检查 5/5 流程、judge --url 99（15:27–15:31 报告复用）。 |
| D1.1 | 导航栏行为与内容 | **0.85** | 页面自带锚点条实测：scrollY=0 时无实色背景（深→透明渐变），600px 时 rgba(110,31,39,.996)，1500px 时 rgb(110,31,39)=#6E1F27 逐字命中；Prenota 为金色实心按钮；滚动到区块后对应条目变金并带 aria-current。扣分：导航拆在两条横条上——页面条只有 ↑Inizio / Chi Siamo / Specialità / L'esperienza / Galleria / Recensioni / Contatti / Prenota，没有「Home」「Menù」；上方外壳条才有 Home / Menù，却没有 Chi Siamo / Specialità / Contatti；Logo 只在外壳条。 |
| D1.2 | 英雄区全屏展示 | **0.60** | 全屏（header 高 900=innerHeight）、Unsplash 背景照 + 深色渐变叠层、视差（transform 260→151.55px @scroll 400）、h1 逐字正确、两个按钮逐字正确、↓ 指示器 bounce 无限循环，都成立。扣分两处：副标题是「Carni selezionate cotte sulla brace, paste fatte in casa e una cantina scelta bottiglia per bottiglia. A due passi dal Naviglio, dal 1998.」，PRD 指定的「Tradizione, carne selezionata e sapori autentici nel cuore di Binasco.」全页不存在；hero 文字没有入场动画（h1 首帧 opacity=1、无 animation、源码 hero 段没有 Reveal 包裹，只有 ↓ 在动）。按 0.6 档「标题/副标题有误」计。 |
| D1.3 | 关于我们区块 | **0.85** | #chi-siamo 存在：CHI SIAMO 眉题 + 标题「Una trattoria toscana alle porte di Milano」+ 三段文案 + 512×640 照片 + 三个数字（1998 / 4,7 / 390+），两栏布局。PRD 指定（标注为示例）的「Ogni piatto racconta una storia…」整句不在页面上，按「文本略有偏差」计；照片 alt 写「La sala del Navigliaccio」但图是牛排配薯条（记入 D8.6）。 |
| D1.4 | 特色菜卡片展示 | **1.00** | 8 张卡片齐全（Fiorentina / Tagliata con Lardo / Stinco di Maiale / Salumi Toscani / Crostini Toscani / Babà / Cantucci con Vin Santo / Morellino di Scansano），每张有图、分类眉题、标题、描述；悬停实测：卡片 hover:-translate-y-1，图片 scale none→1.05（0.7s）。图片内容与菜名不符的问题记在 D8.6，不在此重复扣。 |
| D1.5 | 体验三列展示 | **1.00** | #esperienza 三列（grid 3 列）：🥩 Carni selezionate「Solo tagli di qualità superiore, frollati in casa.」/ 🌿 Tradizione Toscana「Ricette autentiche, come si facevano in famiglia.」/ 🍷 Cantina selezionata「Vini toscani accuratamente scelti dal nostro sommelier.」，图标 + 照片 + 文案，PRD 三句全部包含。 |
| D1.6 | 图片画廊功能 | **0.60** | 瀑布流成立（[column-count:3]，sm 2、移动 1），12 张大图，hover 图片 scale 1.04 + 标题浮层；灯箱成立（role=dialog aria-modal=true，✕ ‹ ›，→ 键切到下一张「Crostini toscani · Piatti」，Esc 关闭，body overflow hidden↔visible）。扣分：画廊区块没有任何分类切换控件（filters=[]），六个分类名只在灯箱标题里出现一个；/galleria 页有分类筛选但那是普通三列网格 + 详情弹窗，不是这块画廊。按 0.6 档「缺少分类切换」计。 **可争议：**若把 /galleria 页的分类筛选算作满足，则 0.85。 |
| D1.7 | 评价滑块与评分 | **0.60** | 自动滑块成立：5.2s 间隔，实测 0s「Ottima qualità…」Luca P. → 6s Francesca M. → 11s Andrea T.；6 条评论、5 个圆点、hover 暂停；「oltre 390 recensioni」。扣分：平均分显示为「4,7/5」，是用 6 条种子评论（5,5,5,4,5,4）实算的，不是 PRD 指定的 4.6/5；同一产品的 /recensioni 页标题和顶部通知条却写「4,6/5」。按 0.6 档「评分显示错误」计。 **可争议：**若把 4,7 视为「轻微偏差」，则 0.85；修法是一行——显示场地记录的评分而不是实算。 |
| D1.8 | 菜单内容与分类 | **0.85** | /menu：Categoria 下拉含 Tutti/Antipasti/Primi/Carni/Dolci/Vini，18 道菜，PRD 指定 8 道全部在，有描述，全页无价格（正则 €/EUR/prezzo 零命中）。扣分：这不是「现代布局」的菜单页，而是渲染器的记录列表——「18 record」「Esporta CSV」「Esporta Excel (18)」「Cancella filtri」「Ripartizione」占比条、每张卡上印「Categoria / Specialità della casa / Descrizione」字段名和「Apri」按钮。 |
| D1.9 | 预约CTA区块 | **1.00** | CTA 区块 523px 高、背景照 + 暗层，h2 逐字「Prenota la tua esperienza Toscana」，金色「Prenota Ora」171×56 → /prenota 表单页。 |
| D1.10 | 联系方式与地图 | **0.60** | #contatti 有地址、电话（tel: 链接）、邮箱、营业时间和照片，但区块内没有嵌入地图，只有「Apri la mappa」跳到 /contatti；那页是 OpenFreeMap/MapLibre 画布（不是 Google Maps），显示「2 elementi geografici」——两个无标签灰点，其中一个是种子里虚构的「Il Navigliaccio · magazzino」（Via Matteotti 18，另有电话/邮箱）；官网 https://www.ilnavigliaccio.com 不在联系区块和页脚里，只在外壳通知条。按 0.6 档「地图未嵌入」计。 **可争议：**若接受「地图在单独页面 + 非 Google」，则 0.85。 |
| D1.11 | 页脚完整性 | **1.00** | 页脚四栏实测：衬线字标 Il Navigliaccio + CUCINA TOSCANA · BINASCO + 简介 / ESPLORA 8 个快速链接（6 锚点 + Menù completo + Prenota un tavolo）/ ORARI / CONTATTI（地址、tel:、mailto:、Instagram、Facebook 图标）/ 分隔线 / © 2026 Il Navigliaccio · Tutti i diritti riservati / Privacy Policy、Cookie Policy 各打开一个 aria-modal 弹窗（512 / 410 字），Esc 可关。Logo 为文字字标而非图形。 |
| D1.12 | 动画效果实现 | **1.00** | 实测六类动效都在：淡入 + 上滑（Reveal：opacity 0→1，translate 0 40px→0，0.7s，错峰 0/110/220ms）、视差（hero 背景 transform 随 scrollY 变化）、悬停（卡片抬升 + 图片缩放、画廊浮层）、微交互（导航色 0.5s 过渡、当前区块高亮、圆点、↓ bounce）、平滑滚动（html scroll-behavior: smooth，锚点点击实测）；prefers-reduced-motion 下视差归零、scroll-behavior 变 auto。hero 文字缺入场动画已在 D1.2 扣过。 |
| D1.13 | 响应式基础适配 | **0.85** | 320/375/390/768/1024/1366/1920 七档宽度 scrollWidth 全等于 innerWidth（无横向溢出）；768 下 Specialità 变两列、锚点条收成汉堡；judge zoom200 14 视图无横滚。扣分：390 下从汉堡菜单点「Specialità」后，页面按菜单展开时的高度算滚动位置，菜单收起后内容上移，落点比区块顶低 339px，标题 h2 在视口上方 -227px（截图 mob-after-burger-specialita.png：只看到 Fiorentina 卡片的半张图）。 |
| D1.14 | 应用可启动且黄金主流程入口可达 | **1.00** | 服务在 4310 持续监听（pid 2558081，运行 11h），首页 1.4s 到 networkidle，黄金流程八步入口全部可达。 |
| D2.1 | 整体视觉高端感 | **0.85** | 色板逐字命中（body #F8F4EE、文字 #222、波尔多 #6E1F27、金 #C8A15A），大照片、宽留白、意大利语文案，首页读作高端餐厅门面。扣分：标题字体不是 Playfair Display——Google Fonts 链接里有它，但 document.fonts 只装载了 Inter / Noto Sans SC，h1/h2 计算字体为 ui-serif/Georgia，全页 0 个元素用 Playfair。 |
| D2.2 | 导航可用性与清晰度 | **0.85** | 页面锚点条：sticky、全部可点、当前区块高亮、Prenota 醒目。扣分：每一页顶部还压着一条后台外壳——「Cerca record」搜索、「Passa al tema scuro」、「Ospite」角色切换、「Tutte le funzioni (3)」下拉，以及第二套导航；页脚下方还有第二个 © 行。用户要学两套导航。 |
| D2.3 | 交互动画流畅度 | **0.85** | 动效全部走 opacity/translate/scale 过渡，探针过程中无卡顿迹象；未做帧率/长任务测量，按 unverified 不给 1.0。 |
| D2.4 | 用户转化引导 | **0.85** | 从 hero「Prenota un Tavolo」、锚点条「Prenota」、CTA「Prenota Ora」、页脚「Prenota un tavolo」四处都到 /prenota。扣分：落点是渲染器的通用表单页——绿色「+ Nuovo」按钮、提示「Compila i campi qui sotto e salva」、提交按钮叫「Salva」，转化的最后一步失去预订语气。 |
| D2.5 | 响应式体验质量 | **1.00** | 390 下 hero 按钮 350×56、汉堡菜单项 350×49、无小于 32px 的触控目标、无横向溢出、灯箱可开；768 两列。移动端的两个问题分别记在 D1.13 与 D2.9。 |
| D2.6 | 无障碍基础 | **0.85** | judge 报告：2487 段文本最差对比度 4.52:1、0 段低于 AA；26 张图 25 张有 alt，唯一空 alt 是装饰性 hero 背景；Tab 序列焦点可见（outline auto）。扣分：灯箱打开后焦点停在触发按钮上没有移入对话框（focusIn=false）；体验三列用 emoji 当图标。 |
| D2.7 | 视觉一致性 | **0.60** | 首页是定制的波尔多/奶油/衬线视觉系统，而 /galleria、/recensioni、/contatti、/esperienza 四个公开页是渲染器默认输出：「12 record」「Esporta CSV / Excel」、AUTORE / VALUTAZIONE (1-5) / AZIONI 表头、「Valutazione · Totale 28」统计卡、地图页的「Mostra tutto / 2D / Inclinazione 3D / Ruota / Cerca sulla mappa / 2 elementi geografici」。一个站两套视觉。 |
| D2.8 | 核心页面视觉完成度 | **1.00** | 桌面 1440 下逐区块截图（hero / chi-siamo / specialità / esperienza / galleria / recensioni / CTA / contatti / footer）无重叠、裁切、不可读文字；judge fill 0.975、deadTail 0。 |
| D2.9 | 目标视口响应式可用 | **0.85** | 桌面与 390 核心流程都能走完，无横向溢出。扣分：390 下外壳 header 折成三行（字标 / 图标 / Home Menù Tutte le funzioni (6)）高 180px，加上 76px 锚点条，首屏前 256px（30%）是两条横条。 |
| D3.1 | 交付可复现与配置分离 | **0.85** | README.md 有 corepack/pnpm/npm ci、dev/check/build/start 步骤，pnpm-lock 与 package-lock 都在，无 .env、无密钥。扣分：README 是模板通用文本（0 处提到本产品），README-reminders.md 讲的是 SMTP + Python 提醒调度（本产品没有）；本次复评未在干净环境重装启动，只复用了运行中的服务。 |
| D4.1 | 常规操作下运行稳定 | **0.85** | 连续操作 7 个页面 + 灯箱/滑块/锚点/表单，零 console error、零 pageerror、零失败请求。扣分：服务日志里每个匿名请求都打一行「[Auth] Session verification failed DataError: Zero-length key is not supported」（forge-preview.log 286 次），不影响功能。 |
| D4.2 | 失败路径可见且可恢复 | **0.85** | /prenota 空提交：红色摘要「Campi da controllare prima di salvare: 4」逐项列出 Nome e cognome / Telefono / Data / Coperti — Obbligatorio，首个字段高亮，不发请求（0 个 POST）。未制造网络/服务端失败，按 unverified 不给 1.0。 |
| D5.1 | 交付物不泄露真实敏感凭证 | **0.85** | 交付文件无 .env、无密钥模式命中；localStorage 只有 theme，无 cookie；URL 无令牌；日志无凭证；评论作者只显示缩写。匿名 GET manusDomain.list(Reservation) 返回 200 且 0 条——库里本就 0 条，UI 路由 /prenotazioni 对匿名拒绝，repository 被拒读时抛 FORBIDDEN，但没有往评测库写一条预订就无法实证行级过滤，按 unverified 计。 |
| D6.1 | 托斯卡纳品牌传达 | **0.85** | 首页托斯卡纳叙事扎实：Chianina、lardo di Colonnata、Chianti / Maremma、brace、pane sciocco，体验三列、评论、色板全部到位。扣分：离开首页的五个页面没有任何品牌氛围（同 D2.7 的根因，此处按「氛围渲染可更强」计）。 |
| D6.2 | 高端设计感知 | **0.60** | 首页单看接近 agency 水准；但第一屏就压着后台外壳（搜索/主题/Ospite/Tutte le funzioni），七个公开页有五个是数据视图，Playfair 没生效，配图是随机 Unsplash（记 D8.6）。整体不到 agency 出品。 |
| D7.1 | Independent Product Assessment | **0.70** | 自由评判：真实可用的餐厅官网首页——视差、揭示、灯箱、自动滑块、CTA、页脚弹窗都是真的，控制台干净，AA 对比度，200% 缩放通过，减少动效被尊重；但它是「一页手写 + 六页后台渲染器」的拼合：两套导航、两个页脚、菜单是记录列表、地图是带 2D/3D 控件的管理视图并画着一个虚构仓库、预订页是「Salva」表单；数据可信度有硬伤（4,7 vs 4,6、Fiorentina 配印度套餐照片、甜品照片标成 Tagliata、.example 邮箱）；PRD §8 的 SEO 关键词与 meta description 完全没有（只有 <title>Il Navigliaccio</title>）。 |
| D8.1 | Product Logic & Information Architecture | **0.75** | 首页区块顺序与黄金旅程一致（hero→about→specialità→esperienza→galleria→recensioni→CTA→contatti），锚点命名清楚；扣：导航拆两套、子页面按实体而非按访客任务组织。 |
| D8.2 | Core Journey & Task Success | **0.75** | 旅程八步实测走通：打开→hero→about/specialità→/menu（8 道菜）→画廊灯箱（→ / Esc）→评论滑块→Prenota 按钮→表单→联系区块/地图页。返回路径：Esc、↑Inizio、浏览器返回。未实际提交预订，最后一步的「结果」无证据，不给 1.0。 |
| D8.3 | Interaction, States & Feedback | **0.75** | 校验摘要 + 字段级「Obbligatorio」+ 首字段高亮；hover/active/focus 状态齐；灯箱锁滚动；滑块 hover 暂停。缺：提交成功/失败态未触发；提交按钮文案「Salva」。 |
| D8.4.1 | Unity and Order | **0.75** | 首页焦点、阅读顺序、留白与分组清晰（深浅交替带、居中眉题+标题+副文），但顶部 76+70px 双横条与底部双页脚破坏整体秩序。 |
| D8.4.2 | Pleasant Variety and Rhythm | **0.75** | 首页节奏好：全屏 hero、两栏 about、暗底三列卡、浅底三列、瀑布流、波尔多满幅评论、CTA、两栏联系；子页面是平铺列表。 |
| D8.4.3 | Color Composition | **0.75** | 色彩角色清楚：奶油底、波尔多强调/满幅、金色行动色、深棕暗区；子页面混入默认组件色（绿色「+ Nuovo」、青/橙「Ripartizione」条）。 |
| D8.4.4 | Craftsmanship and Distinctiveness | **0.50** | 首页工艺可见（0.3em 字距眉题、衬线展示字、金线细节），但 Playfair 从未装载而落回 Georgia，配图是未经挑选的 Unsplash 随机图，且六个子页面是未调整的渲染器默认组件。模板风险：Medium（首页 Low、其余 High）。 |
| D8.5 | Readability, Accessibility & Responsive Behavior | **0.50** | 通过：对比度最差 4.52:1、200% 缩放 14 视图无横滚、320–1920 无溢出、触控目标 ≥44px、焦点可见、表单有 label。失败：Specialità 八张卡的分类眉题 text-[10px]（CARNI/ANTIPASTI/DOLCI/VINI），所有视口都是 10px，低于 12px 地板且系统性出现。 **可争议：**若把眉题视为「有意义文本」严格套门禁则封顶 0.25；视为装饰则 0.75。 |
| D8.6 | Content & Data Credibility | **0.50** | 占位与矛盾：Fiorentina 卡片配的是印度套餐（photo-1546833999），Stinco di Maiale 配亚洲拼盘，画廊「Tagliata e lardo · Carne」灯箱里是奥利奥巧克力甜品（photo-1563805042），Chi Siamo 照片 alt「La sala」实为牛排薯条；公开地图上的第二个点是种子虚构的「Il Navigliaccio · magazzino」（Via Matteotti 18、02 9009 6163、magazzino@…）；联系区块与页脚邮箱是 info@ilnavigliaccio.example。评分 4,7/4,6 的矛盾已在 D1.7 计。 |
| D8.7 | Consistency & Component Discipline | **0.75** | 首页内部组件语言一致（圆角胶囊按钮、眉题、卡片），渲染器页面内部也一致，但两者之间术语与控件不同（Prenota vs Salva/Nuovo、锚点 vs 路由）。模板风险已在 D8.4.4 报告，此处不再扣。 |

## 根因说明

shell.chrome.on.every.page / subpages.generic.list.chrome / brand.subpages.no.atmosphere / design.level.whole.site / menu.page.recordlist.layout / booking.page.generic.crud.form 六个键同一根因：手写只覆盖了 /，外壳与其余六个公开视图是渲染器默认输出。按 rubric 的单次出现规则它们各自记在不同维度的不同观察面上；若主会话要严格归并，合并后 D2/D6 会上浮约 0.05–0.1。

## 与三张表的分歧（只报告，不改表）

- ALL-101-SCORES.md 记 4.60「自评 8.27，未外部复评」→ 本次外部复评 **6.74**；条目交主会话改。
- SCORES-AND-DEDUCTIONS.md 记 8.27（作者自评）；扣分表按 round-40 早期文档的「≈0.63」取 6.3——那份文档描述的是 10:57 的声明式版本，不是 15:27 的手写版本。
- results 目录里的 light-web-c-only-02__Il_Navigliaccio_-.json 是 round-39 的 4.6，本文件不覆盖它。

## 复评未做的

- 未在干净环境重装启动（D3.1 按 unverified 计 0.85）。
- 未制造网络/服务端失败（D4.2 同上）。
- 未往评测库写预订记录，因此匿名 API 读预订只做了间接验证（D5.1 同上）。
- 未测帧率（D2.3 同上）。

截图未入库（runs/ 惯例只存 JSON 与脚本）：文中提到的 png 都由 runs/jt-navig3-external-rescore/probe*.mjs 对 4310 重跑即可再生，副本暂在 /tmp/navig-ext/。
