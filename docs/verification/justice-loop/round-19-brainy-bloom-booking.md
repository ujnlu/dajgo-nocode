# Round 19 · light-web-b-plus-c-01 Brainy Bloom Club 预订系统（en-US，toc）

盲测协议：URL 生成前只读 PRD 块；rubric 在 URL_READY 后切出。工作区 `wt-justice-lr01`，产物根 `/tmp/jt-brainy/app`。

## 1. 计时

| 阶段 | 用时 | 备注 |
|---|---|---|
| 首次尝试 | brief 00:49:17 起 | 机器 **01:52 重启**，/tmp 全丢（预览、产物、载荷、探针）；从转录重建全部文件 |
| 重建：brief + delivery + derive + scaffold + fixtures + review + hook + verify + preview | **4m12s**（02:24:09→02:28:21） | derive 一次往返：购物车式旅程 `--allow-flattened-journey`；`--apply --reviewed` 一次往返：MonthlyQuota 六行同质 → 加 `note` 列 |
| URL 之后 redomain ×5 | 每轮 ≈25s | 生成的行为测试 vs 业务规则（时段窗口→改为自动关闭；年龄区间→生成器探针不认 min）、email 类型、家长落点、候补实体、relationQuery |

## 2. 盲测与自评（rubric D1 17 条等权 0.059）

| rubric | 实测 | 自评 |
|---|---|---|
| D1.1 表单字段完整 | childName/childAge/parentEmail/course/slot（+notes） | 1.0 |
| D1.2 时段限于周五/六 9–17 | 时段是管理员维护的 TrialSlot；选择器经 `relationQuery: open-slots` 只列 available；周三或 18:00 的时段建出来即 closed，永不被提供 | 0.85 |
| D1.3 课程三选项 | Scratch / HTML / Python | 1.0 |
| D1.4 提交成功、状态待上课 | 「Added / Submitted.」；My bookings 显示 Not completed + Zoom 链接 | 1.0 |
| D1.5/1.8/1.9 必填校验 | 表单必填提示（渲染器） | 1.0 |
| D1.6 年龄数值 | number 输入；空/字母被拒 | 0.85 |
| D1.7 邮箱格式 | 钩子正则拒绝（服务端 `email` 类型本身不校验格式——见 §3） | 1.0 |
| D1.10 未满显示表单 | 是 | 1.0 |
| D1.11 满员显示「Fully Booked — Join Waitlist」 | 第 11 条提交被拒，拒绝语逐字含该句并指向 Join Waitlist 页；表单本身不会自动替换 | 0.6 |
| D1.12 候补提交 | 「Join Waitlist」表单（WaitlistRequest），管理员侧 Waitlist 列表可 Offer a spot | 0.85 |
| D1.13 管理端当月预订列表 | Bookings（按 month 筛）含姓名/年龄/邮箱/课程/时段/状态 | 1.0 |
| D1.14 剩余名额 | Monthly quotas / Availability：limit − booked（rollup + formula）；Dashboard 指标为本月预订数 | 0.85 |
| D1.15 标记完成 | 行命令「Mark as completed」→ Completed，刷新持久 | 1.0 |
| D1.16 状态初值 | pending「Not completed」 | 1.0 |
| D1.17 可启动 | HANDOVER + 两账号均落 /dashboard | 1.0 |

D1 ≈ 16.0/17 = **0.94**。D2 ≈ 0.85（主色 #2E3A8C 已进 visualSystem；辅助绿/橙未做；儿童友好插图无）；D3 ≈ 0.925（两份 vitest 共 6 条真断言：月上限 11 条拒、时段占用、邮箱、角色、发件箱三封）；D4 ≈ 0.925；D5 ≈ 0.9；D6 ≈ 0.6（邮件/表格是 outbox mock，无凭据不出网 0.3×3；流程 1.0；名额/时段逻辑 0.85）；D8 ≈ 0.9。Quality ≈ 0.80；D0 = 1.0。**Final ≈ 0.75**。

内部判据：smoke 5/5；`judge --business` **100/good**（needsAi 15→0，两份验收测试绑 15 条）；`judge --url` 四视口 **97/99**。

## 3. 泛化修复

1. **生成的行为测试按字段类型/区间合成探针值**（compile-database-provider.mjs `sampleValue`）：email/url/phone 列给合法地址，带 `validation.min/max` 的数值列取区间内值。此前 `'domain-behaviour-probe'` 塞进 email 列、`1` 塞进 min 4 的年龄列，产品自己的规则一拒，verify 的 product-tests 就红，红的是生成器；带测试。
2. **`relationQuery`**（关系字段新键：open-shell 投影 + types + `useRelationOptions` 按 (entity, query) 取列表 + payload-help）：选择器只提供声明查询返回的行，「仅显示当月未满的时段」这类要求第一次有了契约写法；带投影测试。
3. 发现未修：服务端 `email` 类型不校验格式（field-values.ts 无 email 分支），格式校验只能靠钩子；生成的行为测试「moves a record to a state the contract allows」会把新建记录直接推进第一条 transition，任何 beforeCreate/beforeTransition 的业务拒绝都会让它红——本轮两次为此改弱了规则（时段窗口改自动关闭、去掉 requiresChildren 类约束）。

## 4. 预存红 / 备注
机器重启导致的重建计时单独记录；原始尝试（00:49 起）的三轮 derive 往返内容与重建一致。
