# Round 26 · complex-saas-23 · auroque 多租户 SaaS（LoRaWAN 项圈 / 地图 / 遥测 / 财务）

盲跑 PRD（`temp/justice-run/blind/complex-saas-23__auroque_-SaaS-.md`），只用 `no-code/dajgo-nocode/nocode.mjs`；评价标准在 URL 出来之后才读。
手写产物入库 `runs/complex-saas-23-auroque/`（payload / seed-values / business-rules / 验收测试 / 探针 / acceptance.json），
运行根 `/tmp/jt-auroque`，URL `http://127.0.0.1:4351`，产品 pt-BR。

## 计时（首个 URL 7m41s）

| 阶段 | 用时 | 备注 |
|---|---|---|
| brief | 0s | 包 `tob/saas-dashboard`；brief 判 zh-CN，产品改 pt-BR（PRD 里 produtor/Financeiro/sanidade 都是葡语） |
| delivery（55 span） | ~30s | |
| payload 编写 | ~4m | 12 实体（遥测 27 列逐字对应 PRD）、4 角色（一张 Membro 表承三种租户角色）、17 视图（Map + overlay 围栏、ChartView、Calendar、Board） |
| derive | 0s ×3 | 自己的 `NOCODE_RESERVED_FIELD_NAME` 拦下 `Dispositivo.version`；回声门 17% → 每实体补 `requestTerm`；两列时间改非必填 |
| scaffold | 8s | |
| fixtures 回填 + apply | ~1.5m | 两次被 review-validation 拦（Raca 四个物种各一条） |
| verify | 32s → 21s | 首次红：product-tests（生成的行为探针给 CNPJ 写 'domain-behaviour-probe'）→ 修复 3 后绿 |
| **URL_READY** | **T0+461s** | |
| smoke / judge --url / judge --business | 81s / 63s / 18s | 见下 / 99（地图页两条 minor 字号档）/ 75（4 needs-ai） |

## 抓到的通用缺陷 → 技能源码修复

1. **播种后库里残留启动种子行**：第一台设备仍是 `Coleira LoRaWAN演示 1`（tenant=demo-produtor-1），produtor 读设备 0 台、地图无点。
   重建脚本改为清掉 `.data/app.sqlite*` 再 apply（记忆已有），本轮未改工具。
2. **行为探针不认 `validation.pattern`**（commit 4b180c06）。`domain.behaviour.test.ts` 给 CNPJ 列写 `'domain-behaviour-probe'`，
   服务端按契约拒绝，product-tests 三条全红。生成器改为按模式取样（采样器移植到 `assets/manus-web-dev/scripts/lib/pattern-sample.mjs`）。
3. **规则抛 `INVALID_ARGUMENT` 到浏览器是 500**（commit eecd8fe4）。tRPC 不认这个码 → INTERNAL_SERVER_ERROR，smoke 报 create-refused，
   前端把业务拒绝画成崩溃；router 现在把未知码映射为 BAD_REQUEST。
4. **smoke 更新流程挑到带模式的列**（commit 6642f3ee）。哨兵满足不了 DevEUI 十六位十六进制，得到「拒绝得对」的 inconclusive；
   改为优先挑没有 `validation.pattern` 的自由文本列。
5. 从属记录的租户由父记录决定（本题规则）：遥测的 tenant 取自设备，不让表单选——选错就拒绝会让 smoke 的随机选择必红。

未修（记录在案）：
- judge --business 4 条 needs-ai：「一键回滚」「代码回滚」「快速回滚与备份恢复」（部署运维语句，契约无对应物）与「超级管理员拥有所有权限…审计员只读」（授权收据恒空）。
- 地图页 mobile/compactMobile「只有两档字号」minor ×2（Map 结构的控件区，未追）。
- Produtor 表对 produtor 角色可见全部 6 家（只读，无跨租户写）；无 Google Maps（用 MapLibre + demotiles，无密钥即可显示）。

## 评分（按冻结 rubric；Final = D1 × Quality × D0）

D0 = 1.0（四账号落地 /dashboard；创建/流转/命令/刷新一致；judge --url 99；smoke 唯一一条是探针自身的 inconclusive）。

| D1 条目（18） | 分 | 证据 |
|---|---|---|
| 租户创建与隔离 | 0.85 | superadmin 建租户；produtor 只见本租户设备 1/遥测 3/动物 2/财务 1；验收测试拒绝跨租户绑定 |
| 租户管理员管理本租户用户和设备 | 0.85 | Membro/Dispositivo 增改仅本租户 |
| 设备通信日志（超管） | 0.6 | 遥测表含来源 ChirpStack/EMQX 与原始 payload（hex）；无 MQTT 原文流 |
| 品种登记入口与功能 | 1.0 | 侧栏「Cadastro de raças」，增改可用 |
| 遥测表基本字段 | 1.0 | lat/long/temp/bat/pulsed/buzzed… 19 列逐字 |
| V1/V3 字段映射 | 0.6 | 字段全集含 ence_on/dist/rms/gyro/steps/tx_interval/device_on；无按版本解码器 |
| 温度单一格式 | 1.0 | beforeCreate 把十分度归一为 °C（验收测试） |
| 脉冲仅逃逸时记录 | 1.0 | 种子 12 条中 2 条 pulsed>0；pulsed>0 → 逃逸警报 + 动物 fugido（验收测试） |
| 实时地图显示设备位置 | 0.6 | MapLibre 地图「12 elementos geográficos」（6 设备点 + 6 围栏）；非 Google Maps |
| 主账号注册 + whatsapp_alertas | 0.85 | Membro 表 whatsapp_alertas（格式校验）；警报自动写入该号码；非「租户内选项卡」 |
| 动物族谱树 | 0.6 | Animal.sire/dam 关系与详情关联记录；无树形可视化 |
| sanidade 与动物屏幕联动 | 0.85 | 事件计数 rollup、动物详情关联记录、日历 |
| 审计自动验证 | 0.85 | 「Executar auditoria」命令 → 真实扫描跨租户引用、写报告（验收测试）；每日 offline 任务；非监听改动 |
| 审计架构文档与隔离风险 | 0.85 | 报告含架构段与风险清单 |
| 部署备份与回滚 | 0.3 | 记录 backupPath /home/temp/…；无部署流水线 |
| 部署仅同步结构 | 0.0 | 无 |
| 可复用 deploy 任务 | 0.0 | 无 |
| 可启动、黄金流程可达 | 1.0 | HANDOVER.md |

D1 = 12.75/18 ≈ 0.71。

| 维度 | 分 | 依据 |
|---|---|---|
| D2 UX | 0.87 | 地图可缩放/筛选；遥测表列名逐字、时间排序；judge 99 |
| D3 技术 | 0.77 | .env 示例与 MAPLIBRE 样式 URL；验收测试 4 条 + 契约一致性；无部署文档细节 |
| D4 可靠 | 0.93 | 刷新一致；拒绝有原因 |
| D5 安全 | 0.83 | 会话/角色隔离正确；无 SSH/nginx 项（0.3） |
| D6 领域 | 0.70 | 遥测保真、隔离、警报→WhatsApp mock；Google Maps/ChirpStack 均为 mock 或替代 |
| D8 UI | 0.72 | 渲染器默认水准 |

Quality ≈ 0.80 → **Final ≈ 0.57**。天花板：ChirpStack/EMQX 真实接入、Google Maps、部署流水线与回滚都不是契约能声明的。
