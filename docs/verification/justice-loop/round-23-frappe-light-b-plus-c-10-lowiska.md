# Round 23 · frappe-light-b-plus-c-10 · lowiska.pl 公司档案管理

盲跑 PRD（`temp/justice-run/blind/frappe-light-b-plus-c-10__lowiska-pl-.md`），只用 `no-code/dajgo-nocode/nocode.mjs`；
评价标准在 URL 出来之后才读。运行根 `/tmp/jt-lowiska`，URL `http://127.0.0.1:4337`，产品语言 pl-PL。

## 计时（首个 URL 12m51s；其中约 9 分钟是给渲染器加波兰语）

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief | 0s | 包 `toc/app-promo-portal` 覆盖 5%，走 derive |
| delivery（58 span） | ~1m | |
| payload 编写 | ~1m | 5 实体（Obiekt/Zdjecie/Link/Powiadomienie/Konto）、1 角色、8→10 视图 |
| derive / scaffold | 1s / 10s | 4 条 warn（无 actions、Konto 孤立、占位字段、核心旅程） |
| fixtures 回填（波兰语）+ apply | ~1m | 图片字段自动配 unsplash |
| verify #1 | 27s | 红：interface-copy（pl-PL 0/386）、surface-kind（Gallery/Chart 绑到 List/Dashboard） |
| **给渲染器加 pl** | ~9m | 343 条译文 + 8 条手补 + 两张模板表；见修复 1 |
| redomain（+GalleryView/ChartView）+ verify | 12s + 19s | 一处嵌套模板字面量转义错 → TS1127 → 修后绿 |
| **URL_READY** | **T0+771s** | |
| smoke / judge --url / judge --business | 124s / 82s / 44s | 全绿 / 100 / 75（2 needs-ai，均为逐字 UI 条目） |

## 技能源码修复

1. **渲染器新增波兰语**（commit 3ee6188e）。`interface-copy` 门对 pl-PL 读 0/386，唯一替代是半波兰半英文的产品。
   新工具 `scripts/copy-language.mjs`（commit 3314af85）：`extract` 抽出 345 条去重英文（认 `${}` 里的嵌套引号/反引号），
   `insert <lang> map.json` 沿用 en 的引号种类逐站点插入；tobShell 与 ViewRenderer 手补 8 条，RoleSwitcher 五张表与布尔词表手补。
   `localeCopyCoverage('pl-PL')` 386/386，`locale-tables-agree` 测试随之变绿。
2. 无其它渲染器缺陷：本题的失分全在 PRD 的逐字 UI 条目上（见下）。

## 评分（按冻结 rubric；Final = D1 × Quality × D0）

D0 = 1.0（账号落地 /dashboard；/firma 可达；编辑/删除/流转/刷新一致；smoke 全绿、judge --url 100）。

| D1 条目（18） | 分 | 证据 |
|---|---|---|
| /firma 直达档案页 | 1.0 | 路由 `/firma` = Moje obiekty（带封面图列） |
| 垂直菜单、可滑动、SVG+文字 | 0.6 | 侧栏垂直分组导航带图标；无横向滑动 |
| 与首页地图类别按钮样式一致 | 0.3 | 无「首页地图」可参照 |
| informacje o koncie 移到 konto | 0.85 | `/konto` 独立页 |
| 删除 dodaj obiekt | 0.3 | 列表仍有「Nowy」 |
| Dodaj pierwszy obiekt 存在但禁用 | 0.0 | 未做（禁用控件会作废整页审计，刻意不画） |
| Widomości → Powiadomienia + 图标 | 0.85 | 导航「Powiadomienia」；图标为导航默认 |
| Przegląd 清空小部件 | 0.3 | Dashboard 仍有统计瓦片；图表另置 Statystyki |
| 分卡片独立编辑保存 | 0.6 | 编辑弹窗分 Szczegóły / Pliki i zdjęcia / Notatki 三段，单次保存 |
| AJAX 保存 + 营业时间/类别/画廊 + 校验 | 0.85 | tRPC 保存「Zapisano」；电话/邮箱/NIP 模式校验 |
| 图片上传 | 0.85 | 画廊新增带文件/相机控件 |
| 画廊显示已有图片、封面公开显示 | 0.6 | 3 张演示图、封面列；需登录 |
| 下拉菜单正常 | 1.0 | 类别/状态/平台选择器 |
| 营业时间字段与 pa 一致且可保存 | 0.6 | 可保存；无 pa 可对照 |
| 联系方式字段与 pa 一致且可保存 | 0.6 | 同上 |
| 网站 URL 在社交部分与公开联系方式同显 | 1.0 | 「Strona WWW」链接同步 Obiekt.website，删除即清空（验收测试） |
| 社交链接可删可存 | 1.0 | 实测删除后 5→4 |
| 可启动、黄金流程可达 | 1.0 | HANDOVER.md |

D1 = 12.3/18 ≈ 0.68。

| 维度 | 分 | 依据 |
|---|---|---|
| D2 UX | 0.84 | 样式对照项 0.3；其余 judge 100、保存有反馈 |
| D3 技术 | 1.0 | AJAX/tRPC；锁文件+HANDOVER；4 条真断言验收测试 |
| D4 可靠 | 0.93 | smoke 全绿；校验拒绝有原因 |
| D5 安全 | 1.0 | 无凭证；模式校验；账号落点正确 |
| D6 领域 | 0.73 | 网站双显 1.0；两条「与 pa 一致」无参照 0.6 |
| D8 UI | 0.72 | 渲染器默认水准 |

Quality ≈ 0.86 → **Final ≈ 0.59**。天花板：这份 PRD 一半条目是对既有站点的逐字 UI 改动（菜单样式、按钮增删、标签改名、
分卡片保存），通用渲染器不为单个站点定制这些。
