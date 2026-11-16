# Nocode 修复证据与独立验收交接

## 当前职责边界

按用户最新要求，开发方只负责修复源码、反例验证、本地工程回归和交付安装包。
正式评测由其他人员独立执行；开发方不上传评测平台、不创建或重跑正式 Run、
不改 Rubric/权重/有效标记、不自行裁定评分，也不再要求开通 operator/admin 权限。
本地测试只能证明其覆盖的行为，不能作为正式评分或提分证明。

下面的历史分数与权限信息保留为此前调查记录，不是后续开发的执行指令或权限要求。

## 结论

此前把 **0.804 称为 nocode 基线是错误的**：该 Run 使用的是另一套 Skill。
本次核验的真实 `dajgo-nocode` Run，10 个 Case 页面显示分数的算术平均为
**0.1266，约 0.127**。这是旧包的历史成绩，不是当前本地修改后的成绩。
10 个 Case 均存在认证或越权类 D0 blocker；其中 5 个 Case 的 D0 为 0.1，
另外 5 个为 0.5。优先验证访问边界和业务闭环，比继续堆视觉规则更有依据。

当前有本地修复和回归证据，没有新版同口径官方复测证据；不能声称已经提分。
后续本地 HTTP 核查发现的公共字段过滤缺口，现已按用户批准方案修复，并补齐查询
计算顺序回归，见“字段过滤修复与最终交付”。这不表示所有产品的所有权限问题均已解决。
0.9 是争取方向，不是必须达到的交付条件。保持快速生成，避免为分数降级能力、
改评分标准或把具体题目的答案写进公共实现。

## 核验范围与来源

- 核验日期：2026-09-03。
- 证据状态：**评测平台 Run Config / Case Evaluation 页面核验**。
- 本次没有可用的 DC-serving SQL 查询工具，因此不是“SQL 口径已校验”。
- 通过内置浏览器读取页面；只汇总平台可见配置和反馈，没有修改平台记录。
- 所有下表 Case 均为 attempt 1，已完成，10/10 unresolved。

| 配置 | 真正的 nocode Run | 被误作基线的跨 Skill Run |
|---|---|---|
| 名称 | v-fullstack-dajgo-gpt5.6sol-high | staticskill-verdent-gpt-5.6-sol-high |
| Run | [a9cc29c6-dbc6-407a-ae24-f0e43d47f6b5](https://dev-eval.verdent.ai/runs/a9cc29c6-dbc6-407a-ae24-f0e43d47f6b5) | [b3e6e146-e16c-4148-80b8-5e1cce6c68ec](https://dev-eval.verdent.ai/runs/b3e6e146-e16c-4148-80b8-5e1cce6c68ec) |
| Skill IDs | dajgo-nocode | static-product-ui, deploy-skill, db-skill |
| 模型 | gpt-5.6-sol | gpt-5.6-sol |
| think_level | 3 / high | 4 / xhigh |
| agent | beta/2.14.0-beta.1/linux-x64 | beta/2.12.0-beta.6/linux-x64 |
| rubric_source_field | rubric | stage1_rubric |
| Case schema | 1.9 | 1.2 |
| pass_k | 1 | 1 |
| benchmark | saas-0820 / all | saas-0820 / all |

模型名称相同不足以证明同口径：Skill、推理强度、agent 和 rubric 均不同。
跨 Skill 的失败可用于提出通用缺陷假设，但不能据其分数计算 nocode 增益。

[Skill 版本页](https://dev-eval.verdent.ai/skills)搜索 `dajgo-nocode`，当时仅显示一个
Active 版本：0.0.1，创建时间 2026-09-01 19:33:13，8.0 MB，页面缩略摘要
`f79717a64b…831152`。这不等于读取到了该 Run 的完整包摘要；下次必须记录
Run 实际绑定的版本/完整摘要，不能凭显示名称推断已加载最新代码。

## 真实 nocode 的逐题历史分数

数值取自 Case 页面三位小数展示；均值不是数据库未舍入精度。
页面的 Schema 1.9 展示 D0、D1、Quality 及最终分数；不能套用另一 schema 的解释。

| Case（链接到 attempt 1） | D0 | D1 | Quality | Final |
|---|---:|---:|---:|---:|
| [complex-saas-01](https://dev-eval.verdent.ai/results/a9cc29c6-dbc6-407a-ae24-f0e43d47f6b5/complex-saas-01?attempt=1) | .100 | .595 | .516 | .031 |
| [frappe-complex-03](https://dev-eval.verdent.ai/results/a9cc29c6-dbc6-407a-ae24-f0e43d47f6b5/frappe-complex-03?attempt=1) | .100 | .443 | .433 | .019 |
| [frappe-light-b-only-01](https://dev-eval.verdent.ai/results/a9cc29c6-dbc6-407a-ae24-f0e43d47f6b5/frappe-light-b-only-01?attempt=1) | .500 | .756 | .728 | .275 |
| [frappe-light-b-plus-c-09](https://dev-eval.verdent.ai/results/a9cc29c6-dbc6-407a-ae24-f0e43d47f6b5/frappe-light-b-plus-c-09?attempt=1) | .100 | .608 | .585 | .036 |
| [frappe-light-c-only-02](https://dev-eval.verdent.ai/results/a9cc29c6-dbc6-407a-ae24-f0e43d47f6b5/frappe-light-c-only-02?attempt=1) | .500 | .544 | .609 | .166 |
| [frappe-light-c-only-08](https://dev-eval.verdent.ai/results/a9cc29c6-dbc6-407a-ae24-f0e43d47f6b5/frappe-light-c-only-08?attempt=1) | .500 | .346 | .596 | .103 |
| [internal-admin-system-base](https://dev-eval.verdent.ai/results/a9cc29c6-dbc6-407a-ae24-f0e43d47f6b5/internal-admin-system-base?attempt=1) | .500 | .665 | .672 | .223 |
| [internal-admin-system-headers](https://dev-eval.verdent.ai/results/a9cc29c6-dbc6-407a-ae24-f0e43d47f6b5/internal-admin-system-headers?attempt=1) | .100 | .688 | .608 | .042 |
| [light-web-b-plus-c-03](https://dev-eval.verdent.ai/results/a9cc29c6-dbc6-407a-ae24-f0e43d47f6b5/light-web-b-plus-c-03?attempt=1) | .500 | .808 | .744 | .300 |
| [light-web-hard-b-only-02](https://dev-eval.verdent.ai/results/a9cc29c6-dbc6-407a-ae24-f0e43d47f6b5/light-web-hard-b-only-02?attempt=1) | .100 | .920 | .770 | .071 |

仅为理解量级：把这些已舍入的 D1 × Quality 相乘再取均值约为 0.412。
这是假设其他维度不变且 D0=1 的算术诊断，**不是修复后的预测分数**，也不是可更改
D0 的理由。即使访问控制修复有效，业务完整性仍须独立验证，不能据此承诺 0.9。

## 旧失分与当前源码的对应关系

源码基准为 `a53ad900` 加本地 Dialog 与 PDF 修改。下列“已有”仅表示实现及相应测试存在，
不表示旧评测产物被追溯修复，或新版已经通过官方验收。

| 通用缺陷类别 | 当前可定位实现 / 测试 | 仍需的端到端证据 |
|---|---|---|
| 未登录可读写、客户端角色提权（10/10） | ProviderAdapters/local-sqlite 的 router、persona-authority；`new-sKills/tests/no-free-role-escalation.test.mjs`、`eval-door-is-synthesized.test.mjs` | 用生产启动方式验证匿名拒绝、普通用户不能升权，同时保留真正公开页面 |
| 新建账号不能登录、停用后会话未撤销 | account-sign-in、repository；`account-sign-in.test.mjs`、`atomic-business-hooks.test.mjs` | 创建→登录→本人的数据范围→停用→旧会话失效全过程 |
| 导入只生成批次元数据、不生成业务行 | CSV / XLSX / OCR 规划器、导入回执；nocode 的 `csv-import.test.mjs`、`xlsx-import.test.mjs`、`ocr-import.test.mjs` | 实际文件→映射→校验→目标实体持久化→汇总更新；不能拿解析测试替代写库证明 |
| PDF 是纯文本占位、长记录截断/重叠 | `record-pdf.ts`；布局单测及真实 PDF/浏览器集成夹具 | 本轮已验证真实文件内容、分页和边界，见下文；复杂 RTL、缺字字体及所有业务详情入口仍未穷尽验证 |
| 派生值陈旧、跨实体金额/库存不守恒 | formula / rollup、事务钩子、semantic-proof；`derived-fields.test.mjs`、`semantic-proof.test.mjs` | 基础值变更后的 readback、拒绝非法写入、取消/退款回滚；具体业务关系必须来自需求契约 |
| 泛用 CRUD 缺少实际业务闭环 | 需求与编译契约绑定的验证、有限次数语义修复 | 独立行业中完整完成一条真实任务；不能用“实体存在”证明工作流完成 |

固定行业名、题号、评分阈值不进入公共逻辑；公共能力按契约启用。
不能将所有产品强制变成服务器产品，例如明确要求纯前端/离线的需求仍需按其契约验收。

## 本地验证记录与边界

本次核对后重新执行了两组针对性测试，**44 + 58 = 102 通过，0 失败**：

- `new-sKills/tests`：no-free-role-escalation、eval-door-is-synthesized、account-sign-in、
  sign-in-rate-limit、read-field-projection、atomic-business-hooks、server-upload-validation、
  activity-feed-integrity。
- `no-code/dajgo-nocode/tests`：csv-import、xlsx-import、ocr-import、record-pdf、
  derived-fields、semantic-proof、semantic-repair-closure、dialog-focus-restoration。

部分是执行行为测试，部分是源码契约检查，不能把总数包装成 102 个完整用户流程。
此前本轮已执行的全量结果：根测试 1374 通过；nocode 测试 1702 通过、4 跳过；
独立生成的冷链产品构建通过。首次焦点浏览器验证仅覆盖 1280px 的受控图片弹窗路径：
打开后焦点进入弹窗，关闭后回到同一个缩略图按钮；不能外推所有模态/非模态组合。

Dialog 证据来自跨 Skill 的重复缺陷和本地独立产品复现，已经在 renderer-backlog
单独标明来源。它不额外增加模型调用、逐页设计步骤或运行时依赖。

更正来源后重新打包，构建内置的 nocode 全量测试再次得到 1702 通过、4 跳过、
0 失败。新版独立包为 `no-code/dajgo-nocode/dist/dajgo-nocode.zip`，包含本地未提交
的 Dialog 修复、测试和来源更正。构建成功不表示已经上传或被官方 Run 使用。

首次归档 SHA-256：`0e309878c854c9955e139778276d7bc8525046899eedb2c92c41597193f7c984`。
该包早于下述边界修复，不能用它代表后续源码。

### 恢复工作后的反例验证

对上一轮修复做真实 React/Radix 交互复核，发现初版无条件恢复焦点会覆盖组件库的
原生行为。新增可重复运行的浏览器测试夹具，修复前 **10 条路径中 3 条失败**：

- 标准 DialogTrigger 存在、经备用按钮打开时，关闭后错误返回备用按钮。
- 非模态弹窗点击外部输入框后，焦点被抢回打开按钮；有/无 DialogTrigger 均复现。

修复把恢复动作降为真正兜底：先让 Radix 处理原生焦点，只有焦点落到 BODY 且原
打开元素仍连接时才恢复；调用方取消事件、已接受的非模态外部交互都保留控制权。

修复后 **10/10 通过**，除上述三个反例，还包括受控弹窗关闭/Escape、普通标准
触发器关闭、非模态 Escape、调用方阻止外部关闭、自定义关闭焦点、打开元素移除。
浏览器夹具在 `no-code/dajgo-nocode/tests/dialog-focus-browser.mjs`，断言在
`dialog-focus-browser-checks.mjs`；并不包含官方题目名或业务答案。

同次全量回归：根测试 **1374 通过**；nocode **1702 通过、4 跳过、0 失败**。
修改的 Dialog 组件及其类型依赖通过严格 TypeScript 检查（0 diagnostics）；这不是
对整个生成产品的全量类型检查。测试依赖复用生成应用的安装，不添加生产依赖，
也不增加逐页模型调用或生成阶段。官方创建评测入口复核后仍为 Permission required。

当时的 Dialog 边界修复包大小为 11,781,104 bytes；SHA-256 为
`0b069f62c697ce0d3abf26acc9e2002170c4ae91d26a3294499db124c81e2d63`。
包内 Dialog 与当前源码摘要相同，包内焦点源码契约测试通过。
这个包替代前述首次归档；仍未上传、未进行官方复测。

## PDF 修复：长记录完整分页与实际占高

本地代码核对发现 `record-pdf.ts` 在纵坐标小于页底边界后直接 `break`，没有换页，
也没有返回缺失提示。绘制调用层的确定性复现：传入 100 个 ASCII 字段，只调用了
前 30 个字段的绘制，最后一个为 `field-30`；70 个字段没有进入绘制流程。
随后使用当前源码与真实 `pdf-lib` 生成 PDF，并用 `pypdf` 提取文本、Poppler 渲染
检查：实际文件确实只有 1 页、30 个字段，`Field 100` 不存在。截断不是依赖替身造成的。

另一个仅有 3 个字段的样本复现了长文本重叠：首字段自动换成多行，正文从页面顶部
约 121 pt 延伸到 249 pt，但后两个字段仍被放在约 143 pt、165 pt，直接压在首字段
正文上。图片检查确认肉眼可见的文字叠加。原因是 `drawText` 会换行，而外层始终只
把下一字段的位置下移 22 pt，没有使用实际占高。

上述旧安装包 `0b069f62…e2d63` 包含这个问题。用户随后同意修复方案，现已完成：

- 字体和画布两条路径使用同一套按实际字宽换行、按行高分页的布局；短记录单页，
  长记录不再遇到页底就丢掉剩余字段，也不再把多行文本当作一行安排后续字段。
- 中文默认路径每页独立使用 1240 × 1754 画布，不增长一张无限高画布再缩成单页，
  也不再用 `fillText` 的最大宽度参数横向压字；保留组合字符/emoji 的 grapheme 边界。
- 代码复核发现并修复了测量阶段的控制字符兼容回归，清理行为与现用 pdf-lib 对齐。
- 真实文件的字形边界检查进一步发现标准字体测量包含 kerning、但实际 PDF 绘制
  不应用相同 kerning。标准字体改用缓存的单字形 advance 累加；嵌入字体仍整段测量，
  不拆散其字体布局。两项后续修复都经历了新增测试先失败、修复后通过。

### 本轮工程证据（不是评分）

`record-pdf.test.mjs` **10/10 通过**。它的布局/依赖替身测试仅证明相应调用行为；
原先“真实 PDF 签名”的测试名称已更正，不能将替身返回的签名当作真实文件证明。

另用真实 pdf-lib 1.17.1、现有能力清单中的 fontkit 1.1.1 与实际字体生成 6 份文件，
重新打开后由 pypdf 核对全文顺序与完整性，由 pdfplumber 检查字形页边界和行间隔。
再用真实浏览器 Canvas 生成 2 份中文文件并重新打开；8 份共 18 页均经 Poppler 渲染
及图片检查，未见本次覆盖样本的截断、重叠或整体压缩。

| 工程样本 | 修复后的真实结果 |
|---|---|
| 100 个独立字段 | 4 页，100/100 字段按顺序保留，包含最后一个字段 |
| 原始 3 字段长备注反例 | 1 页，后两个字段排在完整备注之后 |
| 单字段跨页长段落 | 3 页，末尾字段保留且不重叠 |
| 长连续标识符、显式空行 | 1 页，字符完整且位于边距内 |
| 短记录及导入控制字符 | 1 页，正常导出 |
| 实际 Unicode 字体子集（希腊文、重音组合） | 3 页，全文与字形边界检查通过 |
| 默认中文画布短记录 | 1 页，可读 |
| 默认中文/emoji/组合字符长记录 | 4 页，61 个字段，包括末尾标记，画布尺寸固定 |

同次根目录全量测试 **1374 通过**；nocode **1710 通过、4 跳过、0 失败**。
修改的 `record-pdf.ts` 使用实际 pdf-lib/fontkit 类型和生成应用编译选项进行严格
TypeScript 检查，0 diagnostics；不等于对所有生成产品做过全量类型检查。
只读代码复核的控制字符 P2 已关闭，最终未发现新增阻塞问题。

本轮保留原有 `document.pdf` 能力开关、下载 MIME/文件名逻辑与按需加载路径；
没有新增生产依赖、逐页模型调用、正式评测操作或题目特例。

### 可重复的本地验证入口

在 `no-code/dajgo-nocode` 下：

```sh
node --test tests/record-pdf.test.mjs
node tests/record-pdf-integration.mjs DEPENDENCY_ROOT OUTPUT_DIR FONTKIT_ROOT FONT_FILE
node tests/record-pdf-browser.mjs ESBUILD_ROOT PDF_DEPENDENCY_ROOT OUTPUT_DIR
python3 tests/record-pdf-verify.py OUTPUT_DIR
```

大写参数替换为本机路径：依赖根目录应可解析真实 pdf-lib / esbuild / fontkit；
字体应覆盖样本中的希腊文和重音字符。浏览器夹具启动后点击两个导出按钮，保存
两份命名固定的本地 PDF；最后执行 Python 检查并将所有页渲染为图片检查。
测试工具复用已有依赖，缺少的 fontkit 只安装在独立诊断目录，未修改生产依赖清单。

范围限制：默认中文路径仍是图片 PDF，不承诺文字可选中/搜索；字体覆盖、复杂 RTL、
非常规字体字高、所有浏览器与超大记录的性能尚未穷尽验证。本地样本通过不能替代
独立测试方的正式验收，更不能据此声称达到某个评分。

### 上一版交付包（Dialog / PDF 修复）

`no-code/dajgo-nocode/dist/dajgo-nocode.zip`，11,790,467 bytes。
SHA-256：`08326a467e602eb967b18feacb71696ee55c4aab99eb10978a21e0e490dab4d6`。

构建内置全量回归再次得到 **1710 通过、4 跳过、0 失败**。417 个行业包的 151 类
视图仍全部可解析（83 个有专门映射、68 个使用结构回退），137 个图库资源验证通过。
本包替代上述旧包，包含 Dialog 与 PDF 修复及相应工程测试；代码仍在工作区，
未提交、未推送、未上传正式平台。源码基准 `a53ad900`，包摘要标识此次实际交付内容。
解包后 PDF 与 Dialog 实现逐字节匹配当前源码；在解包目录执行 PDF 回归与 Dialog
源码契约检查，**11/11 通过**。这不替代此前单独执行的真实浏览器交互检查。

## 后续 HTTP 核查：字段过滤缺口（修复前的复现记录）

此轮自动继续不恢复旧目标中的“开发方自行正式评测到 0.9”。前一状态答复未改变
源码或获得新的行为证据；本轮转向此前明确缺少证据的账号生命周期。

检查方法：从当前源码编译真实 local-sqlite router/repository，加载真实 tRPC 服务，
以 `NODE_ENV=production`、关闭测试 persona 的模式发本地 HTTP 请求。每次运行使用
独立 SQLite 数据目录，账号、口令和数据均为合成测试值；未访问正式平台或用户数据库。
账号字段由当前 `prdEntities` 解析，再交给 `compileDomainPlan` 编译。
上下文中 OAuth 用户为空；这验证本地账号入口，不覆盖 OAuth 认证提供方。
Cookie 由 HTTP 客户端手动携带，因此不能代替浏览器对 Secure/SameSite 的实际处理验证。

实际通过的链路：

- 匿名读取与伪造管理员 persona 都返回 401。
- 管理员创建账号后，新账号可以登录；身份对应本人记录，而非创建它的管理员。
- 行级范围有效：只读到关联自己的工单；读取另一账号或新建账号均返回 403。
- 停用后，原 Cookie 再请求返回 401，重新登录也被拒绝。
- 重新启用后可登录；重置口令后，旧 Cookie 与旧口令失效，新口令可用。
- 退出后重放原 Cookie 被拒绝。

**这些链路通过不等于字段级授权通过。** 独立断言发现：

1. 普通 Account 表的 `password` 明确带 `sensitive: true`，`get` 仍返回其
   `scrypt-v1` 哈希。管理员和账号本人均可读回；不是明文口令被读回。
2. 普通 Ticket 表的测试 `privateKey` 明确标敏感，`internalCost` 又被成员的
   `readFields: ['title', 'account']` 排除；成员 `list` 响应仍包含两项。
   行过滤正确不能弥补字段过滤失效。
3. PRD 解析另有口令词汇不一致：服务端接受 `loginPasscode`、`pwd`、`登录口令`、
   `密碼` 作为登录口令，PRD 的敏感字段识别却没有覆盖它们。`loginPasscode` 已走完
   PRD 解析→契约编译→真实 HTTP 读回的复现链路，不只是正则推断。

共同读取缺口定位于
`assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts`：
`list/get` 调用 `publicRecord(..., true)` 暂缓字段过滤，再交给 `withRollups`；后者在
`rollups.length === 0` 时直接返回，只有存在汇总字段时才走到 `projectReadableRecord`。
这会影响没有汇总字段的普通表，与行业、题目、角色名称无关。

本轮只诊断并记录证据，未改上述生产实现，未重建交付包。诊断脚本保留在本机临时目录
`/tmp/dajgo-account-http.CnVa91/check.mjs`（环境绑定的临时复现，不是可分发回归测试）。
所有本地 HTTP 服务在检查结束后已关闭，没有后台测试进程待等待。

建议方案已发给用户确认：所有有内容的读取路径统一经过最终字段过滤；账号口令使用
与登录相同的识别规则保护，补齐 PRD 敏感标记。保留创建时一次性口令交付和重置流程，
并防止空白编辑覆盖原口令。仅扩大名称正则不能修复普通表提前返回；只补提前返回又
无法覆盖遗漏敏感标记的可登录口令，因此需要分别补回归。按 brainstorming 的确认门槛，
当前停在方案确认前，不把这一项提前写成“已修复”。

### 补充对照：汇总分支与现有测试覆盖缺口

仅改变合成 Ticket 的 `itemCount` 字段是否声明 `rollup`，保持账号、实体、字段敏感
声明、角色权限和数据创建步骤不变，再次运行同一真实 HTTP 夹具。两组均创建关联
Event；启用汇总组额外断言管理员读取的计数为 1，证明实际执行了汇总计算。

| 合成契约条件 | 成员列表返回敏感字段 / 禁读字段 | 成员详情返回敏感字段 / 禁读字段 |
|---|---|---|
| 无汇总声明 | 两者均返回（缺陷） | 两者均返回（缺陷） |
| 有汇总声明 | 两者均被过滤 | 两者均被过滤 |

复现命令（环境绑定的本地诊断，不是正式评测）：

```sh
CREDENTIAL_FIELD=password WITH_ROLLUP=0 node /tmp/dajgo-account-http.CnVa91/check.mjs
CREDENTIAL_FIELD=password WITH_ROLLUP=1 node /tmp/dajgo-account-http.CnVa91/check.mjs
```

Account 保持无汇总，两组均仍返回已标敏感的口令哈希。诊断中的断言确认当前缺陷
触发条件，而不是宣称授权正确；不能通过给所有实体添加汇总字段来绕过缺陷。
两次请求均在独立测试数据库上运行，服务随后正常关闭，未更改生产实现或交付包。

同时重跑 `new-sKills/tests/read-field-projection.test.mjs`，结果为 **6/6 通过**。
检查测试源码可见，它们验证编译契约、源码片段和独立 `projectRecordFields` 函数，
没有调用真实 `repository.list/get` 完整路径，因此未覆盖 `withRollups` 的提前返回。
后续修复应补充无汇总 / 有汇总的列表与详情行为回归，保留原有权限语义，不以删除
敏感数据或限制生成能力换取通过。上述为批准前的记录；用户随后明确回复“修”。

## 字段过滤修复与最终交付

用户已批准“统一读取过滤＋统一口令保护”。本轮只修公共源码并做本地工程验证，
不参与正式评测，不以本地测试冒充评分。没有新增模型调用或生产依赖，没有添加
题目 / 行业特例，也没有通过删除汇总、查询或账号流程缩减产品能力。

实际改动：

- `repository.ts`：显式敏感字段和实际登录口令共用有效敏感集合，公共读取与空白
  编辑共用同一规则；使用原有 `passcodeFieldOf`，不扩大登录实体识别范围。
- 将汇总计算与公共返回投影分离，无汇总表不再绕过过滤，也不增加一次公式重算。
- `prd-payload.mjs`：补齐现有登录识别的 passcode、pwd、密碼、口令敏感标记。
- 只读复核发现并关闭了一项查询回归：固定 `where/sort` 必须能读取已授权记录的
  内部字段。`runQuery` 现在先做行授权和计算，固定条件 / 排序使用内部操作数；自由
  搜索仍只匹配可读字段，`contract-runtime.ts` 在返回记录及数值聚合前执行字段投影。
  未授权金额不会通过聚合重新外泄。此修改没有放宽行权限。

### 新增测试的失败到通过证据

首次新增 35 项中 **18 项按预期失败**：普通表的创建 / 列表 / 详情 / 编辑泄露字段，
隐藏字段可被搜索，未标敏感口令的空白编辑会擦除原值，PRD 漏标四类口令名称。
修复后 35/35 通过，再增加查询、汇总账号反例至 39 项。

复核使用同一编译契约及 SQLite 数据，对照基准源码和修改版，确认固定内部字段查询
被错误清空；新加两个普通 / 汇总查询测试均先失败，再修复。最终新增 **41/41 通过**：
28 项真实适配器行为回归及 13 项 PRD 正反例。独立只读复核再次执行 41/41，P2 已关闭。
现有字段投影源码检查随计算函数拆分更新，行为回归不依赖源码正则断言。

最终全量工程结果（Node v25.2.1）：

- 根目录 `npm test`：**1374 通过，0 失败**。
- `new-sKills` 的 `npm test`：**1043 通过，0 失败**。
- nocode 构建内置完整测试：**1723 通过，4 项原有跳过，0 失败**。

日志目录：`/tmp/dajgo-field-fix.Xuyj9d`，分别为 `root-final.log`、`forge-final.log`、
`build-final.log`。这些是本地工程结果，不是分数，也不是所有平台 / 业务需求的证明。

### HTTP 与安装包证据

修复前的本地 HTTP 夹具已更新为正确授权断言，复用实际生产模式 tRPC / SQLite。
检查显式敏感 password 普通表，以及故意移除敏感标记的 loginPasscode 普通 / 汇总
契约：创建一次性交付、后续不返回口令或哈希、空白编辑保留、本人行范围、匿名和伪造
管理员拒绝、停用、重置、退出及旧会话失效均通过。最终还验证固定内部字段查询可用，
隐藏字段自由搜索无结果、隐藏金额聚合不外泄。HTTP 服务均在结束时关闭。

这些请求使用合成数据、独立数据库和手动携带的 Cookie，仍不覆盖 OAuth 身份提供方、
浏览器 Cookie 属性执行及所有业务 UI，不能替代独立测试方验收。

最终交付：`no-code/dajgo-nocode/dist/dajgo-nocode.zip`，**11,791,861 bytes**。

SHA-256：`ec576e49116c3a13041c88af1234369ffdedaad6cbed89cb1043f04b23d82bfa`。

基准为 `a53ad900` 加当前工作区修复；未提交、未推送、未上传正式评测。
解包后 repository、contract-runtime、prd-payload、Dialog、PDF 五个实现逐字节匹配
源码；安装态 PRD / PDF / Dialog 针对性检查 **24/24 通过**。forge 源码行为回归保留
在仓库中，其测试目录不是 vendored forge 的发布内容，不声称包内含全部源码测试。
构建替换了原生成目录；旧 ZIP 已备份为
`/tmp/dajgo-field-fix.Xuyj9d/dajgo-nocode-before-field-fix.zip`，可恢复。

### 长期任务停止规则

按用户最新要求，没有可推进或可更新内容时停止自动跟进，不制造重复任务或反复报
相同状态。当前任务旧评分 goal 保持 `blocked`，不谎称旧 0.9 目标完成，也不恢复正式
评测循环。现存 `8-prd` 自动跟进属于另一任务，核验时仍有真实有效修复在进行，未中断；
已更新其规则为“确认无可行动增量且无有效运行子任务时自动暂停”，并通知执行任务。

## 独立测试方参考：由测试方自行决定并执行

这些建议用于保证证据可追溯，不替代独立测试方的测试集、标准或结论。

1. 冻结新版包，记录完整 SHA-256、源提交、未提交差异与版本；平台绑定实际新版本。
2. 固定同一模型、think_level、agent、rubric 字段/schema、题目集合、attempt/pass_k。
   若旧环境已不可复用，应让旧包与新包都在同一个当前环境重跑，不能直接减历史分。
3. 可先用少量跨领域用例检查登录/启动是否可评；该冒烟检查不能作为全量成绩。
4. 完整保留全部结果、失败与未验证项，不只选最佳 attempt。按 D0 缺陷、D1 闭环、
   Quality 分别比较；同时记录耗时、模型调用和费用，防止以明显变慢换表面提分。
5. 已看过这 10 题的反馈，因此它们只能作为回归集合，不能再称作未见测试集。
   另留未用于修改的行业/需求变体验证泛化；已用过的冷链案例也不再是未见样本。
6. 只有稳定、跨案例复现的缺陷才进入下一轮公共修复；若剩余问题需产品特定设计，
   明确能力边界，不无限堆模板、不删功能来换通过率。

此前查看页面时角色为 viewer。打开 [新建评测页](https://dev-eval.verdent.ai/runs/new)
后，平台显示 `Permission required`，明确只有 admins 和 operators 能创建评测。
此前没有提交任何新 Run，也没有上传版本。用户已明确正式评测由独立测试方负责，
因此该权限不再是开发方修复工作的前提；无需为开发方开通更高权限。
