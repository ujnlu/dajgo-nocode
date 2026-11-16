# Round 22 · complex-saas-05 Inspeção Pro 电网巡检应用（pt-BR）

盲测协议：URL 生成前只读 PRD 块；rubric 在 URL_READY 后切出。工作区 `wt-justice-lr01`，产物根 `/tmp/jt-inspecao/app`，手写件镜像 `~/lhs/jt-artifacts/inspecao/`。

## 1. 计时

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief（tob/it-operations, zh-CN → 载荷 pt-BR）+ delivery + draft | 2s | |
| 手写 payload（8 实体/15 视图/3 动作/5 工作流/1 文档，葡语标签；地图按类型/状态配色配形 + 缺陷线 overlay） | ~5 min | 一次 derive 通过（只有 warn） |
| scaffold + fixtures + 8 份分片审校 | 20s + 手写 ~2 min | 首次 `--apply --reviewed` 被拒：Chave 12 行只差编号 |
| 钩子 + verify + preview | 30s | |
| **brief→URL_READY** | **≈6m30s**（03:27:04→03:33:34） | |

URL 之后 2 轮 redomain：工作流里的 `$now` 写进 datetime 列被渲染成毫秒数（改由钩子盖 ISO）；用户列表补 `uid` 列。

## 2. 盲测与自评（rubric D1 24 条等权 0.042）

PRD 的一半是渲染器没有的形态：KML/KMZ 解析、MQTT/FCM 推送、PWA 离线、轨迹录制、天气。能落的：

| rubric | 实测 | 自评 |
|---|---|---|
| D1.1–1.4 KML 导入/持久/警告/分组 | 无解析；「Arquivos KML/KMZ」列表 + 上传文件 + Equipamento 关联文件、可批量 CSV 导入设备点 | 0.3 |
| D1.5 缩放/旋转/样式 | MapLibre 底图，Girar/2D/3D 控件；无卫星切换 | 0.6 |
| D1.6 2D/3D | 按钮 aria-pressed 配色反馈 | 1.0 |
| D1.7 设备详情/评论/状态 | 点击点开详情；钥匙详情页内联评论（含照片）；DESCONHECIDO→NA/NF 流转 | 0.85 |
| D1.8 缺陷标记 | Defeito 表单填城市/馈线/GeoJSON 线；地图橙色叠加；创建者/时间自动盖章 | 0.6（不能在地图上画） |
| D1.9 仅创建者删除 + 通知 | `delete: record.creatorId == user.id`（测试：他人被拒、本人可删）；创建即系统消息 | 0.85 |
| D1.10 修剪标记/快照/WhatsApp | Poda 表单 + snapshot 图片；无 WhatsApp 分享 | 0.6 |
| D1.11 修剪报告 PDF/Excel/图片 + Google Maps 链接 | 列表按城市筛选 + CSV/Excel/PDF 导出；`mapsLink` valueTemplate 指向 Google Maps | 0.85 |
| D1.12 公聊/私聊 | 发送消息表单（publica/privada/sistema）；私聊未按接收者收窄 | 0.6 |
| D1.13 系统消息自动记录 | 钥匙开关、缺陷、修剪 → 系统消息（探针 + 测试） | 1.0 |
| D1.14 持久化 + 去重 | dedupeKey 冲突拒绝（测试） | 0.85 |
| D1.15/1.23 推送 | 无 | 0 |
| D1.16 文件共享 | 列表/上传/搜索/删除 | 0.85 |
| D1.17 轨迹 | 无 | 0 |
| D1.18 天气 | 无 | 0 |
| D1.19 用户/雷达 | 用户列表 + 「Radar」在线用户地图 | 0.85 |
| D1.20 操作日志 | 系统消息即日志 | 0.85 |
| D1.21 SW 强刷 | 无 | 0 |
| D1.22 删除文件持久 | 是 | 1.0 |
| D1.24 可启动 | HANDOVER + 两账号落 /dashboard | 1.0 |

D1 ≈ 13.0/24 = **0.54**。D2 ≈ 0.8；D3 ≈ 0.925（4 条验收：缺陷→聊天与创建者删除、钥匙动作、去重、修剪）；D4 ≈ 0.85；D5 ≈ 0.85；D6 ≈ 0.55；D8 ≈ 0.9。Quality ≈ 0.80；D0 = 1.0。**Final ≈ 0.43**——天花板由形态决定（地图绘制、KML 解析、推送、离线、天气占 10 条）。

内部判据：smoke 5/5；`judge --business` 72/disqualified —— 剩 1 条 needs-ai 是 FCM 推送（无法离线证明）+ 2 个种子空列 minor（Equipamento.file 关系与 Comentario.photo）；其余 38 条 proved（验收测试绑 4 条：缺陷→聊天与创建者删除、钥匙动作、去重、修剪）；`judge --url` 四视口 97/99（6 条 minor 均为地图页手机端「只有两档字号」——地图页只有标题与画布，属已知偏好项）。

## 3. 发现

- 聊天列表把 `sentAt` 印成 `1788665674404`。先归因到 workflow `sentAt: "$now"`（它存数字），改成钩子盖 ISO 后好了；复盘发现渲染器对数字 epoch 本有守卫，真正把它变成印不出的**数字串**的是钩子里的 `String(record.sentAt ?? '') || now`。通用改动：`formatFieldValue` 的日期分支对 12–14 位纯数字串也按 epoch 读（新增测试）。
- 地图 status 下拉印的是取值码（NA/NF/DESCONHECIDO）而不是 option 标签；探针按标签选项没选中。候选改进：`mapFilterValues` 对 options 字段按标签显示（未修）。
- `filledBy` 列（dedupeKey）会在钩子之前被剥离：客户端要能提交的去重键不能标 filledBy。
