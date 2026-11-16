# Round 12 — JARVIS N40 车辆查询与安保辅助（light-web-hard-b-only-02），第二个会话

盲跑：URL 产生前没读评价标准。**同一道题当天另有一个会话（justice-r11，`round-11-light-web-hard-b-only-02-jarvis.md`）
在并行跑，两边互不知情**——本文记的是第二条线抓到的、与 r11 不重复的缺陷，以及一次走错路的记录。
产物 `/tmp/jt-jarvis/app`，URL `http://127.0.0.1:4321`（`eval.admin@jarvis.example.test` /
`eval.guard@jarvis.example.test`，口令 `EvalOnly!2026`）。

## 打点（机器同时有两个同伴会话在跑 smoke，load 14/8 核）

| 环节 | 耗时 | 备注 |
|---|---|---|
| brief | 3s | pack 错（15%）→ derive 路径 |
| delivery 决策 + payload 手写 | ~4m50s | 全是模型时间；`--draft` 只画出 4/9 页面、搜索历史叫 `Entity2`、车牌给成 autonumber |
| derive ×2 / scaffold / fixtures | 1s+1s / 12s / 1s | 生成器无韩语词表：0/20 值是韩文 |
| 手写夹具（18 车 + 8 检索）+ apply --reviewed | ~2m | 第一次被审校误拒两次（见修复 1） |
| verify ×2 | 47s + 16s | 第一次红在「keyword 与 vehicle 同串」 |
| preview | 5s | |
| **brief → URL** | **12m13s** | 命令 1m25s，其余是模型往返 |
| smoke / judge --url | 55s / 72s | 10/10 · 100/100 |
| 第二圈（切到 `lookup`、rebase、三次 redomain、探针、四门） | ~70m | 含走错路的那段 |

## 按冻结 rubric 逐条打分（`/tmp/jt-jarvis/probe/probe.mjs` 真浏览器探针 + 闸门）

`Final = D1 × Quality × D0`。D0 1.0（零 console/page error，smoke 10/10）；D1 0.985（D1.2「栋房组合」无单独控件）；
D2 0.963；D3 0.85（交付说明由 `handover` 生成、产品级测试只有 scaffold 自带）；D4 0.963；D5 0.957；
D6 0.90（语音在无头无声机上只验到状态机 `error/silent`，没实听）；D8 0.767（共享渲染器）→ **Final 0.89**。
自评，D8 四个美学 facet 主观；r11 那条线对同一产品形态给的是 9.04。

改源码前的盲跑首版，真浏览器上四条 0 分：检索不写历史、无语音、保安改임시 메모被 403、重复车牌静默放行。

## 走错的那一段，记下来

「每次检索写搜索历史」「按分类语音提示」「多类归一优先分类」三件事，代码里早就有一个**实体级 `lookup`
策略**（`record-lookup.ts` + `lookup-controls.tsx`：exact→后四位→多词 AND、`priority.multiField` 归一、`sort`、
`history` 每次落定检索 create 一条、`speech.rules` + `{{field}}` 插值 + `data-speech-state`）。它从没进过
`payload derive` 的帮助（r11 的 87704d1f 才补上），`ls structures/` 里的 `lookup-controls.tsx` 我没打开，于是
用 business-rules + 两个新 View 键（`searchLog` / `voice`）把同样三件事又做了一遍——投影白名单、类型、帮助、
判据四端都接了。fetch 到 r11 的记录后**全部撤回**，产品改用 `lookup` 重做，结果一致。
教训进了记忆：造能力前先 `grep -ril <能力词> structures/`，再 `git fetch` 看上游与其他 worktree。

## 留下的修复（`justice-r12`，已 rebase 到 `origin/use-no-code` 906aacaa，全部带测试）

1. **`fixtures --apply --reviewed` 的两条误拒**（`scripts/fixtures.mjs`）：`primaryFieldRepeats` 的实体只要被任何
   关系指着就一律拒重复，哪怕种子里没有一条引用指向重复的标识——现在只在**真的被引用**时拒并说出是哪条引用；
   单值闭集列拿到数组时按名拒，不再靠 `String([['A'])==='A'` 溜过去（上游同时提交了 multiSelect 数组逐项查，
   冲突处保留上游）。`tests/fixture-review-multiselect-and-repeats.test.mjs`、`identity-repeats.test.mjs`。
2. **允许重复的领域也要问一句**（`record-form-dialog.tsx`）：没声明 `lookup.identityField` 时 `if (repeats) return true`
   静默放行；请求写的是「显示已有记录数并要求管理员确认」。换一句带条数、说明「允许重复」的确认文案（14 语）。
3. **服务端 `updateFields` 收窄只看客户端提交的键**（`repository.ts`）：`beforeUpdate` 钩子盖的
   `lastSeenAt`/`priorityRank` 让只授权 `tempNote` 的保安每次保存都 403，静态门全绿。真跑仓储的断言在
   `new-sKills/tests/adapter-behaviour.test.mjs`（夹具 `plan.ts` 加 `annotator` 角色）。

## 没修、记在这里的

* `judge --business` 75/disqualified：剩 1 条 needs-ai（授权类要运行时证据），是 [[authorization-repair-is-a-closed-loop]]
  那一族。「交付形态」那条在 rebase 后由 smoke 回执证明（46/47 proved）。
* `redomain` 把不在模板里的结构件（我那两个 `voice-*.tsx`）当手写文件抄回新应用，typecheck 红；删掉即可。
  改契约里一个字段的类型会让 `redomain` 丢掉那个实体的全部种子，`--review` 重生成时又只带未定实体，
  其关系指向已定实体的记录被判 `unknown source record`——绕法是把已定实体也写回 `planning-response.json`。
* 期间 judge --business 连答四次 unscored：verify 多发的 `visual-theme` 门没登记进 `OWN_GATES`，
  上游 71b35077 / 93170507 已修，我在旧基线上重修后撤回。判法进了记忆：拆 `validObservation` 的合取项。
* 套件里的红都在 `origin/use-no-code` 基线上同样红（locale 三条、row-level-authority 两条、
  verify-machine-evidence 一条、pt/tr 词表六条——等的是主树里同伴暂存未提交的 `value-vocabulary.mjs`）。
* `prd-payload --draft` 对这类 PRD 的骨架读得太少（4/9 页面、`Entity2`、车牌 autonumber），作者一轮 5 分钟，
  是下一轮最值得压的时间。
