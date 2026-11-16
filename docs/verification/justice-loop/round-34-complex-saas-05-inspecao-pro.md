# Round 34 · complex-saas-05 Inspeção Pro（自评 ≈0.34；3 处模板修复，judge --url 87 → 97）

> **结论**：地图型产品在 nocode 上能跑通一半——设备点按类型/状态上色的电网地图、缺陷轨迹（LineString）、修剪点与 Google Maps 链接、钥匙、KML/KMZ 文件、去重的聊天，全部实测；verify ok、smoke **12/12**、judge --url **97**（四视口）、judge --business 65（4 条 needs-ai）。按冻结标准自评 **≈0.34**：D1 24 条里 14 条依赖浏览器端能力（真解析 KML/KMZ、双击画轨迹、FCM 推送与 Service Worker、WhatsApp 分享、GPS 轨迹录制、天气 API、雷达、PWA 离线），nocode 结构上给不出。
>
> **三处模板修复**（本轮产出，都有钉点测试，且 judge 分数从 87 升到 97 实测证明）。

## 时间线（T0 = brief）

| 环节 | 时刻 | 结果 |
|---|---|---|
| brief → delivery → 载荷（8 实体，pt-BR）→ derive | T0+4m | derive 拒两次：`createdAt` 撞系统列（正是 R27 加的门）；角色 id 必须是 `roleTitle` 的取值 |
| scaffold → 分片 → 种子 → apply → verify | T0+7m | 三次返工：钥匙编号重复、workflow 建的 ChatMessage 缺 `sentAt`、两个 image 列全空 |
| `bindRelations: false` → verify ok | T0+12m | 主体绑定把 `sender` 与 `recipient` 都覆盖成本人（两个关系同指 AppUser） |
| 三处模板修复 → redomain | T0+20m | judge 87 → **97**，inert 门由红转绿 |
| smoke / judge --url / judge --business / handover | 66s / 60s / 3s / 0s | 12/12 / 97 / 65（4 needs-ai）/ 2 账号 |

## 模板修复（都有钉点测试）

1. **地图相机控件未就绪时被画成禁用**（`geographic-map-view.tsx`）。四个按钮（显示全部 / 2D / 三维倾斜 / 旋转）在 `!available || !ready` 时是 `disabled`，禁用态文字被 judge 判「对比度 1.74:1 — button "2D"」，两张地图页各中一条 major。改为未就绪时整组不渲染（「显示全部」保留按数据边界的禁用，那不是就绪状态）。同一条纪律此前已写过：控件该缺席不该禁用。
2. **inert 扫描器不认可选链调用**（`inert-controls.mjs`）。`CALL` 只匹配 `a.b(`，于是 `instance.current?.easeTo({pitch:0})` 被数成**零个调用**，零个调用掉进「只报信」分支 —— 报出来的 finding 里 `announces` 是空的，自己就说了它证不出任何一次 toast。两个真正在移动相机的地图按钮被判死按钮。已让正则认 `?.`，并加一条：数出零个调用但处理器里明明有调用括号时跳过（读不懂不是证据）。
3. **漏斗图摘要打出未取整浮点**（`chart-view.tsx`）。摘要行做的是裸插值，一个按经度求和的分组打出 `-193.60880000000003 · 50% · -194.8816`，17 位有效数字既读不懂，又在 320px 上把整页推成横向滚动（342px 内容 / 320px 窗口）。同文件里 `compactNumber` 早就在，只是没用上；改为两处都走它，copy 的签名收成 `string` 以防下一个调用点再传裸数字。

## 探针实证 / 验收测试

- 验收 4/4：NA/NF 从 KML 描述读出（两者都出现或都不出现 → 「Desconhecida」，可手动改正）；缺陷强制 GeoJSON 轨迹、固定橙色、落在 `inspecao_pro_podas_bebedouro_oficial/defeito_rede`，且只有创建者能删；聊天按 `remetenteId + timestampCliente` 去重（重复入库被拒），私聊必须有收件人、公聊不许有；文件名按真实扩展名纠正（`rede.kml.kmz` → `rede.kmz`），「Somente coordenação」的文件对电工既不在列表也取不到。
- smoke 12/12（12 个面全部可交互且有可见变化）。

## 按标准自评

- D1 ≈ 0.42（10/24）：全中 —— 设备详情与评论、缺陷创建与展示、缺陷仅创建者可删、公私聊、系统消息、去重、文件列表与删除、按城市查修剪并给 Google Maps 链接、地图交互（缩放/旋转/2D-3D）、黄金流程；部分 —— 导入后持久化（0.5，是录入不是解析）、设备按文件分组（0.6）、修剪标记（0.5，无快照/WhatsApp）、匿名认证（0.4，评测账号）；缺 —— 真解析 KML/KMZ、缺失 description 警告、批量导入、FCM 推送与预览、Service Worker 强制刷新、GPS 轨迹、天气、雷达定位、按周日志。
- Quality ≈ 0.81：D2 0.78、D3 0.95、D4 0.85、D5 0.8、D6 0.6（后端集成就绪度按 Firebase 计分）、D8 0.78。
- Final ≈ 0.42 × 0.81 × 1 ≈ **0.34**。天花板明确：这道题的一半分在浏览器端与 Firebase/FCM/MQTT 上。

## 契约层结论

- 一条记录上有**两个**关系指向主体实体（`sender` 与 `recipient` 都指 AppUser）时，主体绑定会把两个都覆盖成本人 —— 私聊的收件人被改写成发件人自己。这类实体上必须 `subject.bindRelations: false`，再由规则约束发件人。
- 角色 id 必须是 `subject.roleField` 那一列的**取值**：`roleTitle` 写 `Eletricista` 而角色 id 写 `engineer`，scaffold 报 `DOMAIN_PLAN_UNSUPPORTED: account engineer must be an option of roleTitle`。把角色 id 直接写成业务里的那个词最省事。
- `image` 列在演示态没有真图时会被 fixtures 判缺陷（灰框 + alt 文案）；现场照片这类给不出的媒体，声明成 `text` 存文件引用更诚实。
- 分片记录数在 `redomain` 后会变（本轮 DeviceComment 3 → 6），种子脚本一律按 `i % 数组长度` 取，别按固定条数写。
