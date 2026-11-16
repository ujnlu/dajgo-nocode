# Round 24 · light-web-b-only-03 · Igreja Gestão 教会管理系统

盲跑 PRD（`temp/justice-run/blind/light-web-b-only-03__Igreja_Gestao_-_-.md`），只用 `no-code/dajgo-nocode/nocode.mjs`；
评价标准在 URL 出来之后才读。运行根先在 `/tmp/jt-igreja03`（被同伴的测试清扫整目录删掉，见教训），
最终计时运行在 `/home/ubuntu/lhs/jt-runs/igreja03`，URL `http://127.0.0.1:4313`，产品语言 pt-BR。
本轮的载荷、交付决策脚本、审校脚本、计时与取证副本在 `runs/j24-igreja/`。

## 计时（最终干净根：brief → 四门全绿 168s）

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief / delivery | 0s / 0s | 包 `tob/saas-dashboard` 覆盖 16%，走 derive；交付决策由 `mkdecision.mjs` 标 9 个 server 跨度 |
| payload 编写（首轮） | ~3m | 4 实体（Member / NewBeliever / FinancialRecord / Message）、3 角色、6 视图、2 工作流、1 集成、1 单据 |
| derive / scaffold | 1s / 16s | 3 条 warn（缺 formula 声明、所有权范围、§5「财务处管理」无面）|
| fixtures --apply → --review --split → `review-shards.py` → --apply --reviewed | 1s | 审校值（葡语账目描述与消息正文）首轮手写 ~1m，此后脚本回放 |
| verify | 27s | 静态门全绿；semanticProof 32/40（8 条 needs-ai：导出 ×6、授权 ×2）|
| **URL_READY** | **T0+51s** | |
| render + verify（本轮多付的一次，改渲染器后重渲染）| 28s + 30s | |
| smoke ∥ judge --url | 51s | smoke 5/5，回执入账 9（授权 2、单据 1、导出 6）；judge --url 100 |
| verify（重证）/ judge --business / handover | 5s / 2s / 0s | 40/40 proved；100 good |

首轮探索（两次 redomain、同伴清掉 /tmp 后重建、逐条探针）不计入生成时间；端到端算上两个人工输入回合约 7–8 分钟。

## 技能源码修复（全部跨产品）

1. **播种语言接通**：`vocabularyLanguage` 写死 zh/en，同伴落盘的 PATTERNS_PT/TR 从没被一条种子读到 —— pt-BR 产品每行「Membro No. 1」。
   改读 `VOCABULARY_LANGUAGES`；补 IDENTITIES_PT / IDENTITIES_TR（人物/公司/单号/任务 + 「全名」标识列判据）与 pt/tr 「谁」列；同形标识列按实体错开起点。
2. **导出回执一族**：`capabilityProbePlan` 只探 `documents` 布局，「PDF 与 Excel 导出」写四遍只有契约键碰巧落在带布局实体上的那句能证，
   `judge --business` 逢 needsAi 即 disqualified（本题 75/disqualified）。smoke 现在在列表页真按 CSV/Excel/PDF、记落盘字节，
   点名的每种格式都到才给 `projected`；按钮先等可用再按（与 judge --url 并行时 3s 点击超时曾把能用的导出判成没落盘）；
   探了却没入账的行把 `why` 印进 smoke 输出。修后 judge --business 100/good。
3. **交付说明附 `generated-app/.env.example`**（集成凭据模板，留空即 mock）。
4. **改密码浮层进侧栏槽位**：固定右下角的「Alterar minha senha」压住铺到视口底部的表格末行「Registrar batismo」；
   `OwnPasswordSecurity` 找到壳层 `[data-own-account-slot]` 就 portal 进角色切换器下面。
5. **分段条按声明取色**：`statusTone` 从不读第一个参数，pt 状态词表认不出全落灰；新 `statusSwatch` 先 category、再词表、最后按位置（与芯片同序）。
6. **趋势卡选账本实体**：曾画「Membro · Tendência」按出生/受洗日期累加派生贡献；改为优先带真实金额列的实体；出生日期词表补 nascimento/nacimiento/doğum 等。
7. 图表布尔维度图例 true/false → Sim/Não；带生命周期按钮或照片列的四列表格不再收窄到 max-w-5xl（曾把「Registrar batismo」截在表格右缘外）。

测试：新增 3 份，按新规则更新 5 条既有断言；基线 1dc5e456 上本就红的 11 条未动（playwright-core 路径 ×2、record_created 播种、多语言文案缺 ru / zh-TW 各一条、命令行按记录筛 ×2）。

## 评分（按冻结 rubric；Final = D1 × Quality × D0）

D0 = 1.0（四账号落 /dashboard；无白屏/崩溃；零 pageerror；smoke、judge 全绿）。

| D1（17 条等权） | 分 | 证据 |
|---|---|---|
| 登录成功 / 失败处理 | 1.0 / 1.0 | 四账号登入；错口令与不存在账号同一句提示 |
| 牧师 / 司库 / 秘书角色边界 | 1.0 / 1.0 / 1.0 | 牧师财务只读；司库无新信徒入口且 URL「Sem acesso」；秘书无财务/报表 |
| 新增 / 编辑 / 查看成员 | 1.0 ×3 | 刷新后仍在；详情显示改后的地址 |
| 无捐赠者奉献 / 查看奉献 | 1.0 / 1.0 | Membro 非必填；匿名 PIX 入列 |
| 注册新信徒=congregado / 转为 membro / 列表 | 1.0 ×3 | 新建不可选状态；行内「Registrar batismo」；受洗后不可回退；工作流同步生成成员 |
| 导出 PDF / Excel | 0.85 / 0.85 | 18KB PDF、18.9KB xlsx 含数据；版式通用 |
| 浏览器+移动 / 可启动 | 1.0 / 1.0 | 375px 无溢出可新增；HANDOVER.md |

D1 = 16.7/17 = **0.982**。

| 维度 | 分 | 依据 |
|---|---|---|
| D2 UX | 0.933 | 表单/导出无成功 toast（0.85 ×3）；新信徒表 1440 需表内横滚见「Excluir」（0.85）|
| D3 技术 | 0.85 | HANDOVER + 锁文件 + .env.example；vitest 10/10；未在干净机器实跑、失败路径覆盖有限 |
| D4 可靠 | 0.925 | 零 pageerror；空必填被拒并逐字段说明；未演练网络失败 |
| D5 安全 | 0.91 | 未登录重定向、登出失效；越权 URL 服务端拒绝；注入存为文本；口令按协议明文 |
| D6 领域 | 0.95 | 状态机只有一条边且不可回退；匿名奉献进总额与 Sim/Não 报表；WhatsApp 适配层+env+mock 但界面不提示未配置 |
| D8 UI | 0.725 | 通用表格外观；节奏/工艺 0.5，其余 0.75 |

Quality ≈ 0.889 → **Final ≈ 0.873（8.7/10）**。

## 教训

- `/tmp/jt-*` 会被同伴的测试清扫整目录删掉（多个运行根同时消失，preview 进程也随之死掉）；运行根放家目录（`/home/ubuntu/lhs/jt-runs/`），
  载荷/决策/审校脚本要能从仓库副本一键重放。
- 同一台机器上 preview 端口会被同伴的服务顶替（我的 4330 被 jt-vendas 占用后，探针拿到的是别人的 404「Unknown entity」）；
  取证前先 curl 一次确认端口上是自己的实体。
- 手工演练回执探针时传入伪造观察会真的写 `.manus/semantic-evidence.json`；演练完必须删。
