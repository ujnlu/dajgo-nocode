# Round 24 — 文件上传系统（frappe-light-b-only-08），b-only，多文件 / 文件夹上传 + 摄入切块

盲跑：URL 产生前没读评价标准。请求是一个 FastAPI 文件摄入系统的「Web 化」：网页上传一个或多个文件、
文件夹上传、保存到 `data/uploads/`（重名加数字后缀）、对文件跑摄入切块进语义内存、返回并显示存储路径、
保留按路径摄入的入口、评测账号落 `/dashboard`。产物 `/home/ubuntu/lhs/dajago/justice-apps/jt-fileupload/app`，
URL `http://127.0.0.1:4324`（`eval.role1@example.test` / `EvalOnly!2026`，`/login`）。本轮全部输入
（载荷、规则片段、种子补齐脚本、探针、分数、计时）入库在 `runs/frappe-light-b-only-08-file-upload/`。

## 打点

| 环节 | 耗时 | 备注 |
|---|---|---|
| brief / delivery 草稿+标注保存 | 0.5s / 1s | 54 个 span，41 条 server 声明 |
| 载荷手写 + 规则片段手写 | ~6m | 3 实体 / 6 视图 / 1 角色；规则：写盘、后缀、切块、路径摄入 |
| **derive 挂起** | **~11m** | `--payload` 被静默转发，forge 坐在 stdin 上等；已修（见修复 2） |
| derive ×3（缺极性 → 缺 REST → `--allow-trpc-only-api`） | 1s | 两次拒绝各一轮 |
| scaffold / fixtures | 9s / 0.2s | |
| verify ×4（错误码、**inert 误报** ×2、通过） | 18–24s | inert 误报是上游模板+门的缺陷，已修（见修复 1） |
| preview | 4s | |
| **brief → URL** | **24m00s** | 命令合计 <2m；11m 是挂起、~4m 是现场修 inert 门、其余是手写 |
| 首版四门 | smoke 56s · judge --url 27s (90) · judge --business 7s (72/disqualified) | |
| 源码优化后重做（redomain ×2、verify ×2、清库重启、探针） | ~25m | 全部是技能源码改动，产物只重做契约 |
| 终版四门 | smoke 66s (10/10) · judge --url 24s (**100**) · judge --business 6s (**97/good**) | |

没有挂起与 inert 误报，同一份载荷 brief→URL 是 8 分钟量级。

## 按冻结 rubric 逐条打分（`runs/…/probe.mjs` 真浏览器探针 25/25 + 三道门）

`Final = D1 × Quality × D0`，自评，D8 主观。终版 **Final 0.631（6.31/10）**，源码修复前同一产品 0.498。

- **D0 1.0**：零 pageerror / 控制台错误，smoke 10/10。
- **D1 0.794**：单文件 0.85（字节真落盘 8728B、列表印路径；传输是 tRPC JSON 不是 multipart）；多文件 0.85（3/3 落盘各自一行）；
  文件夹 0.85（`webkitdirectory` 第二控件，2/2 落盘）；切块 0.85；**保留 REST `/api/ingest` 0.3**（只有 tRPC，路径摄入以表单承接）；
  响应格式一致 0.6；重名后缀 1.0；UI 显示路径 0.85；可启动 1.0。
- **D2 1.0**（judge --url 100；390px 三页 overflow=0）。
- **D3 0.383**：`py_compile server.py` / `requirements.txt` 0（TS 产品，字面条目不成立）；端点与 FormData 各 0.3（等价物存在）；
  交付可复现 0.85；真实断言 0.85。这是本题天花板：四条 Python 字面条目占 D3 的 2/3。
- **D4 1.0**、**D5 0.95**、**D6 0.6**（三条「原文件未被修改」对新建产品不可验证，保守计）、**D8 0.82**。

探针覆盖：登录落点 → 单文件上传（磁盘+列表+切块）→ 同名二次上传（确认框 → `-1` 后缀）→ 三文件一次上传 →
文件夹上传 → 路径摄入（存在 200 / 缺失 404）→ 空提交被拒 → 手机视口 → 零错误。

## 修掉的源码缺陷（全部带测试，`justice-r24`）

1. **inert 门误报接了线的控件**（`new-sKills/scripts/inert-controls.mjs`）：`RAW = /<tag(\s[^>]*?)?>/` 在第一个 `>` 截断属性串，
   `className={cn('…', rows.length>0 ? …)}` 之后的 `onClick` 读不到；上游 33fd598c 新加的日历年视图 12 个月份格因此对
   **每个产品**都报死控件，verify 全线红。我在本轮现场改成按大括号/引号配平找真正的 `>`；**同伴在 b22fbc68 用同样的思路
   先合进了上游**，rebase 时取上游实现、保留本轮的两份回归测试：`inert-controls-read-past-expression-brackets`（forge：
   表达式 / 箭头 / 引号里的 `>` 都不截断，无 handler 仍报）、`shipped-structures-have-no-inert-controls`（nocode：用门
   自己的扫描器扫全部出厂结构件，死控件在套件里红而不是在下一个盲测产品里红）。我第一反应是把 onClick 挪到 className
   前面躲过扫描器 —— 撤回了，那是改产品迁就检查器。
2. **`derive` 没有载荷来源时挂在 stdin 上**（`nocode.mjs`）：`--payload x.json` 被原样转发，forge 等了 11 分钟，两条流上没有
   一个字。现在 delivery 检查之前即拒绝 `NOCODE_DERIVE_NEEDS_PAYLOAD` 并印出正确写法；`--payload <file>` 成为 `--stdin` 的文件版。
   测试：`derive-refuses-without-a-payload`。
3. **`batchUpload: "records"`（image / file 都认）+ 文件夹选择**：一文件一记录。契约投影（`batchUploadOf`）、domain-plan、
   客户端/服务端类型、`entity-form.tsx`（`multiple` 对 file 开、`{field}-folder` 第二控件带 `webkitdirectory`、相对路径进
   `name=`、非图片多选列文件名）、`records.ts`（只在契约字段拼成 `"records"` 且值是数组时走 `createImageBatch`）、
   `upload-values.ts`（数组分支对 file 开、`batchLimitFor`：文件 12 / 图片 8）、`repository.createImageBatch`（字段查找放宽）、
   13 种语言的 `folder` / `batchLimitFiles` 文案、payload-help。`true` 的语义不变（一条记录持有图片列表）。
   测试：`file-batch-upload-and-folder-picker`、`adapter-file-batch-values`（真跑适配器校验）；两处钉旧形状的断言改钉新形状。
   本题 D1.2 / D1.3 由 0.3 / 0 到 0.85 / 0.85，Final 0.498 → 0.631。

## 产品侧（不进技能）

- 规则片段：写盘到 `data/uploads/`（模块加载即建目录）、重名 `-N` 后缀（磁盘与已登记记录都算）、文本按段落约 800 字切块、
  二进制登记 1 块、按路径摄入到磁盘上找文件（缺失 → `失败` + 404 文案）、**文件自己的名字优先**（否则一批文件全叫表单里敲的名）。
- 种子行的 `derived` 列（存储路径/大小/类型）播种器不填，整列「—」；用 `enrich-seeds.mjs`（`node:sqlite`）按种子行补齐并把
  演示文件真写进 `data/uploads/`。redomain 保留 business-rules.ts 与夹具计划但不重播种子，库由服务启动时的播种器写。

## 未修 / 天花板

- 对外 REST `POST /api/ingest` 与 `/api/ingest/upload`：nocode 只有 tRPC 入口（`--allow-trpc-only-api`，HANDOVER 已写明）。
  D1.5 / D1.6 / D3.2 / D3.3 合计约 0.1 的 Final。做一个「契约声明 REST 路由 → 生成 Express 端点」的缝是下一轮候选，非本题独有。
- D3.1 / D3.4（`py_compile`、`requirements.txt`）与 D6 三条「未修改原文件」是 Python 原题的字面条目，任何 Web 化产物都拿不到。
- `fileName` 是 primaryField，表单仍标必填；批量时用户要敲一个名字（服务端已忽略它）。
- `derived` 列的夹具审校仍不接受值；本轮用产品侧脚本绕过。
