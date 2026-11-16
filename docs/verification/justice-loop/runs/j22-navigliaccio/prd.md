
# Il Navigliaccio 餐厅网站产品需求文档

## 1. 产品目标与范围
构建一个高端、现代、高度专业的网站，传达优雅、真实、手工艺品质和温暖温馨的氛围，让访客感觉进入了一个精致的托斯卡纳小餐馆，每个细节都传达品质、传统和热情好客。最终结果应向高端网站设计看齐，具有优雅美感、沉浸式图像、优秀的可读性，并注重将访问转化为预订。

网站范围包括：首页（Hero、关于我们、特色、体验、画廊、评论、预订CTA、联系）、菜单页、联系页以及页脚。提供品牌信息、菜单展示、图片画廊、顾客评论、预订入口和联系信息。支持多设备响应式。

## 2. 用户、场景与交付形态
- 用户：餐厅的潜在顾客，希望了解餐厅、查看菜单、预订餐位、查看评价、获取位置信息。
- 场景：顾客通过搜索引擎或社交媒体进入网站，浏览首页，查看特色菜，阅读评论，决定预订，点击预订按钮。
- 交付形态：响应式网站，针对桌面、笔记本、平板和智能手机完美优化。

## 3. 核心对象与关系
- 餐厅：名称"Il Navigliaccio"，类别"托斯卡纳餐厅"，地址：Via Giuseppe Garibaldi 5, 20082 Binasco (MI)，电话：02 9009 6162，网址：https://www.ilnavigliaccio.com，评分：4.6/5，390+条评论，价格范围：40-50欧元/人。
- 品牌价值观：传统托斯卡纳、优雅、原料品质、真诚烹饪、浪漫氛围、美食体验、优质肉类、精选葡萄酒、家庭式热情、专业。
- 菜单：分为开胃菜(Antipasti)、第一道菜(Primi)、肉类(Carni)、甜点(Dolci)、葡萄酒(Vini)。每个菜品有名称、描述、可选照片，不显示价格。
- 特色菜：包括Fiorentina、Tagliata con Lardo、Stinco di Maiale、Salumi Toscani、Crostini Toscani、Morellino di Scansano、Babà、Cantucci con Vin Santo等。
- 图片画廊：分类为Piatti、Carne、Sala、Vini、Dolci、Atmosfera。
- 评论：展示真实顾客评论，平均评分4.6。
- 预订：提供预订按钮，可能集成在线预订系统。

## 4. 端到端核心流程
- 主要浏览流程：顾客访问网站 → 首页Hero展示标题和两个按钮（"Prenota un Tavolo"和"Scopri il Menù"）→ 滚动浏览关于我们、特色、体验、画廊、评论、预订CTA → 点击"Prenota un Tavolo"按钮，进入预订流程。预订流程的具体交互由Builder自主设计，因用户未明确预订步骤，可链接至外部预订系统或集成预订表单。
- 导航流程：用户通过导航栏（Home、Chi Siamo、Menù、Specialità、Galleria、Recensioni、Contatti）跳转至相应部分。

## 5. 功能模块
### 5.1 导航栏
- 透明背景，滚动后变为波尔多色（#6E1F27）。
- Logo在左侧。
- 菜单项：Home、Chi Siamo、Menù、Specialità、Galleria、Recensioni、Contatti。
- 突出显示的"Prenota"按钮。

### 5.2 Hero区域
- 全屏，大背景照片（餐厅或佛罗伦萨牛排），深色覆盖层。
- 标题："Il sapore autentico della Toscana"。
- 副标题："Tradizione, carne selezionata e sapori autentici nel cuore di Binasco."。
- 两个按钮："Prenota un Tavolo"和"Scopri il Menù"。
- 文本入场动画，动画滚动指示器。

### 5.3 关于我们
- 情感文字描述餐厅哲学，示例："Ogni piatto racconta una storia fatta di tradizione, passione e materie prime selezionate. Il Navigliaccio porta in tavola il meglio della cucina toscana, con particolare attenzione alle carni pregiate e ai sapori autentici."
- 旁边：餐厅照片。

### 5.4 特色
- 卡片展示特色菜：🥩 Fiorentina、🥩 Tagliata con Lardo、🥩 Stinco di Maiale、🥩 Salumi Toscani、🥖 Crostini Toscani、🍷 Morellino di Scansano、🍮 Babà、🍪 Cantucci con Vin Santo。
- 每张卡片：图片、标题、简短描述，优雅的悬停效果。

### 5.5 体验
- 三列图标，标题与描述：
  - Carni selezionate - Solo tagli di qualità superiore.
  - Tradizione Toscana - Ricette autentiche.
  - Cantina selezionata - Vini toscani accuratamente scelti.

### 5.6 图片画廊
- 瀑布流布局，大照片，缩放动画，灯箱效果。
- 分类：Piatti、Carne、Sala、Vini、Dolci、Atmosfera。

### 5.7 评论
- 自动滑块，展示真实评论，示例：
  - ★★★★★ "Bellissima serata con amici, crostini super come la Fiorentina... perfetta!"
  - ★★★★★ "Locale top, carne buonissima, personale gentile."
  - ★★★★★ "Ottima qualità, antipasto grandioso."
- 显示平均评分 4.6，390+ recensioni。

### 5.8 菜单
- 现代布局，分类：Antipasti、Primi、Carni、Dolci、Vini。
- 每个菜品：名称、描述、可选照片，不显示价格。
- 包含特色菜：Antipasto Toscano、Fiorentina、Tagliata con Lardo、Crostini ai Fegatini、Stinco di Maiale、Babà、Cantucci con Vin Santo、Morellino di Scansano。

### 5.9 预订
- 大号CTA区域，标题："Prenota la tua esperienza Toscana"。
- 按钮："Prenota Ora"。
- 可能集成在线预订系统（Possibilità di integrare un sistema di prenotazione online）。

### 5.10 联系
- 嵌入谷歌地图。
- 信息：Il Navigliaccio, Via Giuseppe Garibaldi 5, 20082 Binasco (MI), Telefono: 02 9009 6162, Sito ufficiale: https://www.ilnavigliaccio.com

### 5.11 页脚
- Logo、快速链接、营业时间、社交链接、Privacy Policy、Cookie Policy、Copyright。

## 6. 状态、规则、权限与异常
- 导航栏滚动状态：页面顶部时透明，向下滚动后变为波尔多色（#6E1F27）。
- 其他状态、权限、异常处理未由用户约束，由 Builder 自主设计。

## 7. 页面与信息架构
- 页面/单页部分：首页（包含Hero、Chi Siamo、Specialità、Esperienza、Galleria、Recensioni、Prenotazione、Contatti），菜单页，联系页（可整合在首页底部）。
- 导航结构：Home、Chi Siamo、Menù、Specialità、Galleria、Recensioni、Contatti、Prenota（按钮）。
- 页脚：包含快速链接、法律信息。

## 8. 非功能、体验与外部依赖
- 视觉风格：极简奢华，意大利精致餐饮，大照片，宽敞空间，少量情感文字，优雅动画，视差效果，平滑滚动，玻璃效果，柔和阴影，圆角，大量白色，干净布局。风格让人想起托斯卡纳山丘、葡萄酒、木材、天然石材、豪华小餐馆的温暖。
- 颜色：主色 Bordeaux #6E1F27, Rosso vino #8B1E2D, Crema #F8F4EE, Beige caldo #EFE3D1, Verde oliva #556B2F, Marrone legno #5B3A29, Bianco #FFFFFF, 文本 #222222。
- 字体：标题 Playfair Display，正文 Inter。
- 动画：淡入，上滑，视差，优雅悬停，微交互，平滑滚动。
- 响应式：针对桌面、笔记本、平板、手机完美优化。
- 性能：快速加载，图片懒加载，SEO得分>95，WCAG可访问性，优化Core Web Vitals。
- SEO：针对关键词优化：Ristorante Toscano Binasco, Fiorentina Milano, Carne Toscana Milano, Ristorante carne Milano Sud, Ristorante Toscana Milano, Tagliata Toscana, Miglior Fiorentina Milano, Carne alla brace Binasco。
- 外部依赖：Google Maps嵌入，可能集成在线预订系统。

## 9. 验收场景与评测入口
（以下验收场景仅用于评测交付，不属于用户新增业务诉求）
- 验证首页Hero区域显示标题、副标题和两个按钮，按钮可点击。
- 验证导航栏初始透明，向下滚动后背景变为波尔多色。
- 验证特色卡片展示8道特色菜，鼠标悬停有优雅效果。
- 验证图片画廊为瀑布流布局，点击图片可打开灯箱，分类筛选。
- 验证评论滑块自动播放，显示平均评分4.6和评论数量。
- 验证菜单页面无价格显示，包含指定菜品。
- 验证预订CTA区域存在，点击按钮可触发预订流程（链接或表单）。
- 验证联系信息正确，谷歌地图可加载。
- 验证页脚包含所有要求元素。
- 验证响应式设计在桌面、平板、手机上的布局和功能。
- 验证性能：页面加载速度，懒加载，可访问性基本检查。

## 评测交付协议（非业务需求）
本题无需登录；评测入口：`应用首页`。交付时提供可公开访问的应用 URL。

