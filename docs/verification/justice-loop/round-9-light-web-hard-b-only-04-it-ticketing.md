# Round 9 — light-web-hard-b-only-04 IT 网络工单管理系统

- 状态：**已完成两轮**（盲测生成→评分→worktree 修复→重建→复评），2026-09-05
- URL：初版 http://127.0.0.1:4377（/tmp/jt-it04），重建 http://127.0.0.1:4379（/tmp/jt-it04b，worktree 技能）
- 协议：盲测（题目第 5 分隔块；URL_READY 后才读 rubric + inspector）；评分走 Stage2 Schema 1.9（Final = D1 × Quality × D0，六档判据）

## 评分

| 轮 | D1 | Quality | D0 | **Final** |
|---|---|---|---|---|
| 初版（旧技能） | 0.882 | 0.702 | 0.95 | **0.588** |
| 重建（修复后） | 0.932 | 0.839 | 1.0 | **0.782** ✓ ≥0.75 |

初版主要扣分（全部有浏览器证据）：D6=0.3（未签名可关单+已关闭仍可编辑落库 v5 实证）、签名无画板（D1.6/D2.1=0.3）、close 侧效把 `account:User:initial-user-1` 原样上屏（D0 minor+D8.6）、日期格式 YYYY/M/D 非 DD/MM/YYYY（D1.3=0.6）、技术员可读用户面板（D5.1=0.3）、列表默认混排已关闭（D1.10=0.6）。

重建后实测：未签名时关闭按钮**不渲染**（command-availability 读 requireFields，D6.1=1.0 档）；vitest 证明未签名 transition 被拒/签名后关闭/戳主体行 id/已关闭 update 被拒（终态锁）；画板在编辑弹窗真实渲染。保守项：无头合成指针画笔→确认键翻转未端到端复现（D1.6 记 0.85）；已关闭行编辑按钮客户端是否隐藏未复核（D6.2 记 0.6）。

## 修复（全部可泛化，零题目专有词）

1. **手写签名板**（commit 75fb80ed）：`signature-pad.tsx` + entity-form 挂载 + 两端测试；判据语料标定 11,073 字段命中 1、零误伤；出口合成 File 走 accept() 原路。
2. **载荷模式修正**（文档级教训）：relation 戳当前用户要用 `{{ $user.subjectId }}`（`$user.id` 是会话 id，存进去解析不出显示名）；终态锁要在 transition 上声明 `terminalType`（closed-record.ts 机制早已在，derived 载荷没人告知要写这个键）；`requireFields` 配合 command-availability 是「未满足即藏按钮」，不再是「别声明」。

## 积压处置（2026-09-05 第二轮）

1. **已修（897b3514 / worktree 391ab932）种子 datetime 压平**：当时记的「校验器要 ISO、下游只认 YYYY-MM-DD HH:mm 两组件矛盾」是**误诊**——真根因是 `buildPlannedFixtures` 对每条种子重放 `record_created` 工作流时用固定 `DEMO_EPOCH` 无条件 `Object.assign`，把评审值全部盖平（重放的本意只是替掉「<列名>演示 N」占位）。修法：`seedValueReplaceable` 只盖空值与占位形状。/tmp/jt-it04c 实证：12 行错峰 ISO 落库存活。
2. **已修（同提交）multiSelect 数组被当标量拒**：逐元素对表；多元素种子过闸实证。
3. **本轮新发现并已修**：`visual-theme` 门产出行却没进 `OWN_GATES`，`judge --business` 对每个产品恒拒评（`--fresh`/删 gate-baseline 都解不开）；主线 93170507 一族先修，我方留钉测试。**机制积压**：`completeRows` 要求 expected 与 rows 精确等长，条件门两个方向都无路（漏注册→恒拒评；注册了没产出→也恒拒评），加门要么恒产出要么改机制。
4. **derive 旅程门误报**：「列表→详情→填写→关单」被判 STRUCTURAL_VIEW_GAP，实为 EntityList+EntityDetail+transition 原生路径。
5. 角色级 `bindRelations:false` 被静默忽略（必须写在 subject 里），错位应报错——actor-subject-row-scope 曾把管理员读成 0 行。
6. 技术员可达用户面板（关系显示名依赖目标实体 read；正解是投影时嵌显示名）。
7. 日期显示格式声明（DD/MM/YYYY HH:MM 类需求无处声明）；列表按「可处理」措辞的默认过滤；登录者本人作为 relation 值显示原始 username（他人显示全名）。
8. preview 端口竞争输给同伴时 smoke 静默评了别人的应用（persona-unbound 是唯一信号）。

## 打点（生成墙钟）

- 初版：brief→URL 23min、→四门全绿 36min（load 17–30 且 3 次 redomain：bindRelations 错位、signature 类型改 file、transitions 授权；verify×5=343s；端口冲突浪费一轮 smoke+verify）。
- 重建（空载 load 3）：brief+delivery+derive 2s、scaffold 11s、fixtures 1s、verify 28s、smoke 47s、verify+双 judge 60s，**全链 ≈6min**。管线本体不慢；初版超时来自载荷返工与并行争抢，三处返工已由文档教训/积压项覆盖。
