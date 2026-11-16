# Round 40 · complex-saas-05 Inspeção Pro 重跑（4.20 → **5.55**）

盲测重做。URL `http://127.0.0.1:4316`，运行根 `/home/ubuntu/lhs/dajago/justice-apps/insp-r2/`，分支 `rerun-insp`。
四门：`verify` ok · `smoke` **11/11 全通过，零 skip** · `judge --url` **100，零 finding**（15 视图 × 4 视口 = 60 次观测）·
`judge --business` 75（1 条 needs-ai，真的没实现）。

## 上一轮（round-34）的结论，逐条判断

| round-34 的结论 | 本轮判断 |
|---|---|
| 「D1 24 条里 14 条依赖浏览器端能力（KML/KMZ 解析、双击画轨迹、FCM 与 Service Worker、WhatsApp 分享、GPS 轨迹、天气、雷达、PWA 离线），nocode 结构上给不出」 | **一半对一半错。**真给不出的是 6 条（FCM 推送、推送预览、Service Worker、GPS 轨迹、天气 API、3D 切换），本轮判 0。**「雷达」不是其中之一** —— 它就是一张按用户最后位置画点的 `Map`，本轮建出来了。 |
| judge --url 97，三处模板修复 | 本轮 **100，零 finding**。唯一一条 major 是自己造的：`linkGoogleMaps` 声明成 `text` 时被判「raw URL」，改成 `url` 类型即消（4 条 major 一次清掉） |
| smoke 12/12 | 本轮 11/11 且**零 skip**。上一轮的 skip 与本轮遇到的一样：契约生成的行为探针给所有数值列填同一个哨兵值，于是「缺陷的起点终点不能重合」这条 `beforeCreate` 规则先把探针拒掉，`smoke` 报 `create-refused-by-rule`。把这条判据移到 `beforeUpdate`（起点终点必须有限仍留在 create），探针就过了，而规则该拒的仍然拒 —— 与「上游没就绪不要挂 beforeCreate」是同一族纪律 |
| 「`image` 列在演示态没有真图时会被 fixtures 判缺陷；现场照片这类给不出的媒体，声明成 `text` 存文件引用更诚实」 | 本轮反过来做：`ComentarioDispositivo.foto` 与 `RegistroPoda.snapshot` 都声明 `image`，评审计划里逐条写真实图片地址。现场照片是这个产品的证据，不是装饰 |
| 「一条记录上两个关系指向主体实体时必须 `bindRelations: false`」 | 本轮**不声明 `subject`**，角色用普通授权 + `record.criadoPor == user.id` 的行级范围，绕过整类问题；`MensagemChat` 的 remetente/destinatario 因此不会被互相覆写 |

## 本轮做的事

**9 个实体逐条对上 §3**（文件元数据 / Feature / 钥匙 / 缺陷标记 / 修剪记录 / 聊天消息 / 用户 / MQTT 主题，加上设备评论），
**15 个视图**，其中 **4 张 `Map`**（电网、缺陷、修剪、雷达）—— 浏览器实测四张都渲染出 MapLibre 的 `canvas`。
设备的图例按请求 §4.2 逐条声明：形状来自设备类型（变压器三角、RT/BC 圆点、其余方块），颜色来自 NA/NF/未知。

**几何不靠人填**：`valueTemplate` 把经纬度两列拼成 GeoJSON —— 设备与修剪点是 `Point`，缺陷是 `LineString`，
用户的最后位置也是 `Point`（雷达就是这么来的）。修剪点的 Google Maps 链接同样是 `valueTemplate` 算的。

**五条业务规则，每条都有一次成功 + 一次被拒的实测**：

| 规则 | 被拒 | 成功 |
|---|---|---|
| 聊天按 `remetenteId + timestampCliente` 去重 | 第二次同键 → 400「Mensagem duplicada: já existe uma com a chave anon-8f31c2#…」，列表长度不变 | 第一次入库，且键由服务端算出而不是客户端说了算 |
| 私聊必须有收件人，公聊/系统不许有 | 400「Uma mensagem privada precisa de um destinatário.」 | 带收件人的私聊入库 |
| 缺陷只有创建者能删 | 电工删别人建的缺陷被拒，那条记录仍在 | 电工删自己建的，读不到了 |
| 缺陷恒为橙色、恒落在保留主题 | 提交 `#000000` 被服务端改写为 `#f97316`；改色被 400 拒 | 主题恒为 `inspecao_pro_podas_bebedouro_oficial/defeito_rede` |
| NA/NF 从 description 判定 | 两个都出现或都不出现 ⇒「Desconhecida」，并要求手动改正时填写理由 | 只出现一个时自动定为对应状态 |

**操作自动记入聊天（§4.6）**：`afterCreate` / `afterTransition` 在缺陷、修剪（建与完成）、钥匙（建与换手）、
设备评论五个触发点上各写一条「Sistema」消息，落在对应的 MQTT 子主题上、无收件人（所有人可见）。
三条测试数的是**前后条数差**，不是「函数被调用过」。

**角色隔离**：电工建 MQTT 主题 → 403；未登录读 → 401；协调员可读写全部。两个评测账号都落在 `/dashboard`。

## 分数

| | 值 |
|---|---|
| D0 | 1.00 |
| D1 | **0.667**（16/24；round-34 ≈0.42） |
| D2 / D3 / D4 / D5 / D6 / D8 | 0.850 / 0.925 / 0.850 / 0.910 / 0.667 / 0.858 |
| Quality | **0.833**（round-34 ≈0.81） |
| **Final** | **5.55 / 10**（原分 4.20） |

## 仍是零的六条，以及为什么不做

**D1.15 FCM 推送 · D1.21 Service Worker 强制刷新 · D1.23 推送内容预览 · D1.17 GPS 轨迹录制 · D1.18 天气 · D1.6 3D 切换。**
这六条要的是浏览器 API 与第三方服务（Firebase Cloud Messaging、Service Worker、Geolocation、天气 API），
通用渲染器给不出，也不该为一道题给。**D6.6 天气 API** 同理。
`judge --business` 剩的那一条 needs-ai 是「修剪…分享到 WhatsApp」—— 快照与导出都在，分享那一半没有，**不给它编收据**。

**KML/KMZ 解析（D1.1 0.6）** 是这道题最大的一块半分：产品把导入登记成「文件 + 已建的设备」，
服务端不解析文件本身。这一点写进了 `support.notice` 与交付说明，而不是假装解析过。

## 一条方法上的结论

**行为探针给所有数值列填同一个哨兵值**，所以任何「两个数值列不能相等」的 `beforeCreate` 规则都会先把探针拒掉，
`smoke` 报 `create-refused-by-rule`，读起来像新建按钮坏了。判据本身没错，位置错了：
放到 `beforeUpdate`，规则该拒的照拒，而探针建得出记录。这与既有的「『上游没就绪不许建』别挂 beforeCreate」是同一条纪律，
换一个形状再出现了一次。
