# Round 26 · light-web-b-plus-c-03 Memorial Digital（科伦比亚拉市政公墓数字纪念馆）

- 运行根：`/home/ubuntu/lhs/dajago/justice-apps/jt-memorial`（inputs/ 内含 payload、plan.mjs、decision、rubric）
- 分支：`justice-memorial`；盲测（URL_READY 前未读评价标准与 inspector zip）
- 结果：**6.95 / 10**（D1 0.80 × Quality 0.869 × D0 1.0）；judge --url 100（四视口 × 12 页零发现）；smoke 10/11 通过、1 跳过（admin 对「筹备中」记录按「隐藏」= 状态机上不存在的边，400 是对的）
- 墙钟：brief 04:17 → 首次 URL_READY 04:27（10 min）→ 终版 URL 04:44；阶段合计 15.0 min（含 4 轮 redomain、3 轮 smoke/judge）

| 阶段 | 秒 |
|---|---|
| brief / delivery / derive ×6 / scaffold ×4 | ~20 |
| fixtures review/apply ×6 | ~4 |
| verify ×4 | ~90 |
| preview ×3 | 14 |
| smoke ×3 | 382 |
| judge ×3 | 351 |

## 扣分项与归因

| 条目 | 分 | 归因 |
|---|---|---|
| D1.8 分享按钮（WhatsApp/Facebook/复制链接） | 0 | 渲染器无分享原语；题目专属 |
| D1.10 首页「今日回忆 / 最受访问 / 最新纪念馆」三区块 | 0.3 | 落地页只有实体卡片区；视图没有排序键，做不出「最受访问」 |
| D1.9 “Entrar no Memorial” 入口字样 | 0.7 | 落地页 CTA 是「查看全部」；原句是葡文专名 |
| D1.1 / D1.4 / D1.12 | 0.85 | 搜索是页内搜索框、无地图、仪表盘缺「最新登记」列表 |
| D5.3 上传边界 | 0.7 | 超大图缩图而非拒绝（产品决定，见 oversized-photo-was-refused-everywhere） |

## 本轮修的通用缺陷

1. **公共角色按字面量过滤读被判成「私人记录，不播种」**（`generation-governance.mjs` `publiclyReadableEntityNames` + `demo-fixtures.ts` `isPublicCatalogEntity`）。访客对逝者的 read 从 `true` 收窄成 `record.status == "已开放"`，`fixtures --apply` 立刻要求 `empty-state`，服务端播种器也会把整表丢掉；而运行时 `scopedGrantAllows` 一直在执行这个表达式。新增 `literalOnlyRead`：每个子句都是「一列 == 常量」才算公共，引用 `user.*` 的照旧不算。测试 `new-sKills/tests/public-catalogue-literal-read.test.mjs`（计划侧 + 运行时播种器 + 谓词边界，3/3）。A/B：改前匿名可见 6/6（含已隐藏），改后 4/6，管理员仍 6/6。
2. **EntityDetail 头图从正中裁切**：2.33:1 的框把人像的眼睛以上全切掉。`object-[center_22%]` 锚到上三分之一，人像保脸、横构图无感。截图前后对比在 `jt-memorial/shots/memorial.desktop.png`。

## 本轮确认已存在但没进文档的键

- `evalAccess.loginPath: "/admin/login"`：App.tsx 的 `SIGN_IN_NAMESPACES` 由它推出 `/admin`，三种拼法都开门。payload-help 没提这个键，是从 `render-app.mjs` 的注释里找到的。
- `evalAccess.scope: "elevated"`：公共半 + 管理门。`roles.defaultRole` 在 map 形式里不接受（DERIVE_INVALID），但角色名叫 `visitor` 时它本身就是地板。

## 本轮踩的坑（写进约束，不改源码）

- `rules.sharing` 里写字面量 `condition` 编译通过、verify 全绿、运行时不执行（匿名仍见 6/6）。可执行的写法是授权表达式 `read: 'record.status == "已开放"'`。
- 字段类型 `paragraph`/`options` 在 forge 侧是 `DOMAIN_PLAN_UNSUPPORTED`，要写 `longText` / `status`(带 transitions) / `select`；derive 不拦，scaffold 才炸。
- `visualSystem.typography` 的字体必须在 `compile-theme.mjs` 的白名单里（"Source Sans 3" 不在，"Cormorant Garamond" 在）。
- 计数器（蜡烛/鲜花）用 `record_command` 工作流 `update_record: {"candleCount": "$record.candleCount + 1"}`，访客角色在实体授权里写 `actions: [...]` 即可运行，不需要 update 权限；`action` 过程要 uuid 形式的 `idempotencyKey`。
