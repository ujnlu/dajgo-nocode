# Round 13b — frappe-complex-04 JTJ Lab 兽医实验室客户门户

- 状态：**已完成一轮**（盲测生成 → 浏览器实操评分），2026-09-05；与 LJS 同一车道 `justice-r15`
- 运行根：`/tmp/r15-jtj`，URL `http://127.0.0.1:4335`
- 协议：同 round-13（盲测；URL_READY 后读标准；Stage2 Schema 1.9 自评）
- 选题理由：两角色门户 + 行级隔离 + 账号管理 + 文件上传下载；正是 `roles.<role>.subject`（账号表登录）与 `evalAccess.accounts[].subject` 绑定的形状

## 生成打点（机器 load 高，同伴 6+ 会话并行）

| 阶段 | 墙钟 | 说明 |
|---|---|---|
| brief / delivery / prd-payload --draft | 20:42:35 → 20:42:36 | pack `toc/app-promo-portal` 7%，走 derive |
| 载荷作者轮（8 实体 / 6 生命周期 / 2 角色 / 10 视图 / 账号表 subject 绑定） | → 20:47:07 | **4.5 min** |
| derive | 1s | 零拒绝，3 条 warn |
| scaffold | 25s | |
| fixtures --apply / --review --split / 审校脚本 / --apply --reviewed | → 20:49:54 | 首次被「Vet 缺必填 email」挡（技能缺陷，见修复 8） |
| verify | 87s | ok（fixtures warn） |
| preview → **URL_READY** | **20:51:26（brief 后 8m51s）** | |
| 补邮箱 → 重应用 → 重启 → verify#2 | 117s | ok |
| smoke / judge --business / judge --url | 144s / 55s / 55s | **ok 5/5** / 75 disqualified（9 needs-ai）/ **100** |

**brief → URL 8m51s**，命令累计约 2.5 min，作者轮约 5 min。

## 评分（自评，浏览器实操，全部有 readback）

黄金流程在真浏览器里走通：`admin@jtjlab.com`、`vet@jtjlab.com`、`eval.role1@example.test` 三个账号登录并落 `/dashboard`；管理员在「兽医账户管理」编辑 Martín Pérez 医生的登录密码为新值 → 用 `martin.perez@vetsanmartin.com.ar` + 新密码登录成功落到兽医工作台，旧口令 401「不匹配」；管理员在检验报告编辑表单上传 PDF → 兽医报告列表出现 `report-test.pdf` 并成功下载；兽医导航只有门户六项，`/vets`、`/price-lists` 得「无权访问」；兽医患者列表 2 条（只有自己的），订单 2 条，报告 1 条；新建订单表单里患者下拉只列自己的两只、兽医字段自动绑定本人、实践下拉 12 项（含 LIS 同步条目）。

| 维度 | 分 | 主要扣分 |
|---|---:|---|
| D0 | 0.95 | 1 minor：检验报告标题种子里残留审校前的人名（「· 柯文静」），审校脚本按旧配对写标题 |
| D1 | **0.756** | 16 条等权。0.3：注册页（兽医自助注册无公开入口，只有管理员建号）、DNI 自动匹配导师（下拉选择，不自动创建）、导出 `.ana`（只有 CSV/Excel/PDF 导出）；0.6：价格未自动取自价目表（手填）、批准状态未过滤实践下拉、跨兽医匿名历史；1.0：两账号登录落点、账号创建/编辑/重置密码、订单创建关联实践、患者/导师维护、报告查看下载、上传后兽医可见、行级隔离、导入文件选择器、兽医看不到后台、启动可达 |
| D2 | 0.85 | 登录页标题为产品名而非「Portal Clientes」（副标题里有）；新建订单弹窗 890px 高于 1366×768 视口，弹窗内滚动；judge --url 100 |
| D3 | 0.925 | HANDOVER + README；有契约一致性测试与 product-tests |
| D4 | 0.90 | 兽医打开工作台时控制台有对 Vet/AnalyzerFile 的 403 读（瓦片按实体探测，服务端正确拒绝，页面正常） |
| D5 | 0.94 | 重置后旧密码失效 ✓；越权 URL 拒绝 ✓；注入未逐项实测 0.85 |
| D6 | 0.70 | 下拉含 LIS 同步条目 ✓；DNI 匹配 ✗；PDF 落本地目录 ✓（uploads 目录，文件名带订单号未验证 0.85）；无技术员角色 ✓ |
| D8 | ≈0.85 | |
| Quality | 0.851 | |
| **Final** | **≈0.61** | 剩余缺口是三条真能力：自助注册门、DNI 查找即建、价目表默认价 |

## 本轮修的技能缺陷

8. **审校校验要求生成器自己不写的必填列**（nocode `fixtures.mjs` `reviewProblems`）：账号表实体把登录邮箱设为必填，`--apply --reviewed` 永远被「Vet[i] is missing required email」挡住，而 `--apply` 那条路同样空值照常入库。改为 `providerStripsField` 的列不计缺失。

## 这题证明了什么（写进下一题的载荷）

- `roles.vet.subject: { entity: "Vet", roleField: "role", activeWhen }` + Vet 上一个 `email` 类型列 + 一个标签含「密码」的文本列 = **真登录**：管理员在表单里改密码，兽医用邮箱+新密码进门，旧口令 401；`evalAccess.accounts[].subject: { entity: "Vet", id: "initial-vet-1" }` 让评测账号也站在一条种子行上，行级隔离在演示数据上就看得见。
- `subject` 让 Patient/Order/LabReport 上指向 Vet 的关系自动改写成 `record.vet == user.subjectId`，新建表单的下拉随之只列自己的记录、兽医字段自动绑定——一行授权都不用手写。

## 未修积压

1. 自助注册：地板角色匿名浏览被客户端门挡住（与 LJS 积压 3 同根），公开注册表单无处安放。
2. 「按 DNI 查找即建」：`lookup.identityField` 只服务记录页检索，表单里的关系选择器没有「输入 DNI → 命中则选、未命中则建」的路径。
3. 关系字段的默认值来自另一实体（订单价格 ← 实践当前价）：`valueTemplate` 只算派生串，表单没有「按关系带入默认值」。
4. 新建表单在 1366×768 高于视口：字段分组已在，缺一个两栏布局或分步。
5. 审校脚本：标题类字段若拼接了配对方的旧标识，要按新值重写（本题报告标题）。
