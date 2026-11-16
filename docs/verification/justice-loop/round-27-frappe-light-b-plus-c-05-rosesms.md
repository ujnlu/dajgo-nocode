# Round 27 · frappe-light-b-plus-c-05 RoseSMS V2（重复题；本轮价值在 5 处技能修复）

> **先说结论**：这道题同伴会话已做过两次（round-13 自评 ≈0.78、round-24 7.68），claim 文件也是 `session-akhisar status=done score=0.768`。本轮盲做时没先看 `round-*.md`，只看了 claims 目录——它不是真相（101 题只有 5 个 claim，而 round 文档已覆盖 30+ 题）。产品本身不再重复交付；**保留的是本轮撞出来的 5 处模板/工具缺陷修复**，都已实测并进了测试。

## 本轮产物（仅作证据，不作交付）

| 环节 | 用时 | 结果 |
|---|---|---|
| brief → delivery → payload → derive → scaffold | T0+3m12s | derive 首次 exit=1（保留字段名/生命周期歧义，已由 precheck 点名），二次通过 |
| fixtures --review --split + seed-values.mjs + --apply --reviewed | 1s | 10 用户 / 12 短信 / 12 流水，计费按 GSM-7 与 Unicode 规则算出 |
| verify（首次） | 20s | **blocked**：验收测试「expected undefined to be 12」——服务端算出的列被剥掉（见修复 1） |
| verify（修复后） | 20s | ok；product-tests 11/11（5 条验收 + 生成的行为测试） |
| URL_READY | T0+4m56s | http://127.0.0.1:4352（已关） |
| smoke / judge --url / judge --business | 79s / 33s / 20s | ok 10/11（1 skip 通知回路）/ **100**（四视口）/ 75 disqualified（2 needs-ai：授权收据永不入账、「整体布局」散文） |
| handover | 0s | HANDOVER.md，2 账号 4 披露 |

探针（管理员/用户各一遍）：超额创建 400「余额 150 不能超过信用额度 100」；充值超额 400；编写区四字段（发送者/收件号/内容/已确认扣除），177 字 → 2 段 2 信用 → 未确认时行上无发送按钮；已确认的待确认行有「确认并发送」+ 不可逆确认框，发送后状态已发送、回执 mock-…、发送者余额 15→14、写一条扣除流水；普通用户列表只见本人、面板只见本人，导航不再出现「用户操作/信用流水」。

按冻结标准估分（不作数，题已由同伴交付）：D1 ≈ 0.82（实时计费与确认对话框两条只能部分满足：nocode 表单没有实时计算，确认框是通用的不可逆提示），Quality ≈ 0.80，D0=1 → **≈0.66**。同伴 0.768 更高，因其做了公式函数 + 表单实时预览（round-13g）。

## 技能修复（本轮真正的产出，全部有测试）

1. **`repository.create` 把 `beforeCreate` 写的 `filledBy` 列又剥了一次**（`assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts`）。客户端输入在 `boundInput` 处剥一次是对的；对 hook 返回值再剥一次，会把产品规则算出的 charCount/segments/creditCost/balanceAfter 全部抹成 undefined。任何「服务端算出的列」都中：短信计费、结余、税额。改为第二次只做主体关系覆盖。
2. **生成的 rollup 行为测试按「送进去的值」断言**（`compile-database-provider.mjs`）：`expect(readBack()).toBe(opening + 10)`，产品 beforeCreate 一改写该列就必红。改为 `opening + Number(counted.<field>)`，断言仍是「在重算」，只是锚在存下来的数。钉点测试 `generated-rollup-probe-obeys-where` 同步。
3. **打包器遇符号链接 node_modules 崩 EISDIR，且包里将没有 playwright-core**（`new-sKills/package-tree.mjs` 复制 node_modules 加 `dereference: true`；`build.mjs` 的 `treeDigest` 跳过符号链接）。worktree 缺 node_modules 时 `browser-runtime-resolution` 两条测试红，链接过去后又炸这一处——两头都堵上了。
4. **`seed-replay` 测试钉住了一个具体导出名**：actor-subject.ts 被别的模块 import 了 `sameTenant` 后，ESM 链接期先报它，`/initialDataReconciliation/` 永远匹配不上。改为点名模块 `/actor-subject\.ts/`。
5. **生命周期词表缺俄语与波兰语**（`records.ts` LIFECYCLE_WORDS）：布尔词表有 ru/pl 而状态词表没有，forge 测试「状态词表覆盖同一个渲染器会说的每一种语言」红。补齐 63 个状态词 × 2 语言。

另两条契约层实测结论（进记忆）：`navigation` 条目的 `roles` 确实会把管理页从普通用户导航里收起（judge 按默认角色打分，按行限定只剩 1 行的列表会得留白 blocker，100→75→100）；`integrations` 的 `kind: "sms"` 适配器早已支持却没进 payload 帮助（只列 feishu_todo/webhook/mock），声明后 `integration.sms` 能力 16 条 blocked → 0。

## 测试

- forge：`node --test new-sKills/tests/*.test.mjs` 1352/1352。
- nocode：`node no-code/dajgo-nocode/build.mjs --allow-dirty-forge --allow-unverified-behaviour` 3219 pass / 0 fail / 163 skipped（天花板 126，同伴新增的 37 条门控断言未抬；用 RoseSMS 安装态跑它们有 11 条红，均为组件测试的模块桩问题）。

## 教训

- **先看 `docs/verification/justice-loop/round-*.md`（含 origin），再看 claims**。claims 只有 5 个，round 文档已覆盖 30+ 题；本轮 30 分钟花在一道做过两次的题上。
