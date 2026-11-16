# Round 18 — frappe-light-b-only-09 保险对账系统（zh-CN，土耳其术语）

- 状态：**已完成一轮**（盲测生成 → rubric 逐条实测 → worktree 修复 → 复验），2026-09-05
- URL：`http://127.0.0.1:4338`（运行根 `/tmp/jt-insurance`，技能分支 `justice-insurance`）
- 协议：盲测（只读第 4 分隔块；`URL_READY` 后才读 rubric）；Stage2 Schema 1.9，`final = D1 × Quality × D0`。**自评，不是官方成绩。**

## 评分

| | D0 | D1 | Quality | **Final** |
|---|---|---|---|---|
| 当前产物 | 1.0 | 0.808 | 0.938 | **7.57** |

Quality = 0.20·D2 0.95 + 0.15·D3 0.925 + 0.18·D4 1.0 + 0.12·D5 1.0 + 0.20·D6 1.0 + 0.15·D8 0.725。

D1 十三条：Mutabakat 导航组与对账会话入口 0.85（是列表+表单，不是分步向导）；第一步选公司/代理与日期范围、内部保单数预览 0.85
（闭集下拉不是 radio；预览数由规则按公司+日期范围算出 6/4/2）；Excel/CSV 上传与列映射 0.85（同一导入对话框，本题未在浏览器里再点一遍）；
Groq AI 匹配 0.6（无 AI：按保单号+总保费的确定性匹配、写出匹配建议、可手动覆盖 —— API 实测 override 落库）；详情页左右两栏 0.6
（EntityDetail 分组展示内外字段，不是并排两栏）；状态切换 AGREED/DISAGREED/PENDING 1.0（API 与看板/列表流转）；四种场景 1.0；导出 Excel 0.85；
İPTAL 灰色徽标 1.0；批注 +/- 1.0；OCR 取第一个保单号 0.3（装了 OCR 管线，没有「取第一个保单号」逻辑）；AXA 文件上传修复 0.6；可启动 1.0。
D6 六条全部 1.0：四种场景由种子与规则覆盖（外部记录入库即自动匹配；会话「生成差异报告」补齐我方有对方无 —— API 实测 Anadolu 会话生成 2 行）；
cancelledCount、endorsementDelta 都进结果列。

## 修复（`justice-insurance`，零题目专有词）

1. forge `fixture-integrity` 与 nocode `fixture-quality` 的「一值两列」判据：关系列存目标标识，同一行文本键写同一标识是外键写明了，
   不是复制（对账结果的 `police`/`externalRecord`/`policeNo` 三对被判死 10/11 行）。两处加豁免，各配测试。
2. `smoke` 挑角色只看授权不看能不能登录：声明了 evalAccess 的产品，授权最宽的 admin 没有账号，每页 0 条、报「no such control」（1/6）。
   现在优先用门有账号的角色（`byRole`），同一产物 10/10。
3. 工作流 `create_record` 步骤建出的记录不经过 business-rules 的 beforeCreate（自动匹配没跑）：产品侧改为 afterCreate 里
   `domainRepository.create`，走完整创建路径。判据侧未改，记为已知形状。

## 打点

brief→scaffold→fixtures→verify→preview 命令合计约 1m50s；brief → URL_READY 14 分钟（含载荷手写与规则）；三次 redomain（详情视图、
去工作流+预览列、agent 授权）各 16–60s；smoke 61s、judge --url 39–55s。
