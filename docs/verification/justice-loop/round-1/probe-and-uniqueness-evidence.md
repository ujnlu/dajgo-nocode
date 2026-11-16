# 三项修复的实测证据（2026-09-04）

对应 `score-todo.md` 的 P0-3 / P0-1 / P1-1。每条都给 A/B，不给声称。

---

## 1. fixtures 过运行时唯一约束（P0-3）

**缺陷**：`effect.unique` 在每次写入时被强制（`record-invariants.ts:242`、
`repository.ts:2410` 的 `uniqueConflict`），种子生成器从不读它。行本身入库正常——播种直接
写库——之后对这些行的**任何**更新、迁移、记录命令一律 409。

**标定**（68 份真实 `fixture-plan.json`）：

| | |
|---|---:|
| 有 fixture plan 的 app | 68 |
| 声明了 `effect.unique` 的 | 28 |
| 种子已经撞车的 | **2** |

7% 的命中率，但命中即整实体只读。

**新增**：`scripts/fixture-unique-coherence.mjs`，在 `reconcileFixtureRelations` 之后运行
（顺序是必需的：它读关系已经定下来的组合，且刻意拒绝修改关系列本身）。

三类列永不改写：identity（`relationPool` 以它为键且早已建好）、state（下游断言状态覆盖）、
relation（关系一致性刚刚定完）。修不了就报 `unresolved`，阻断 `--apply`。

**A/B（两个真实产品）**：

```
complex-saas-13 ANPR_Garage
  before: Ticket(plate+passage) 重复 7 行
  after : 0 重复 | changed=7 unresolved=0

frappe-complex-09 farma-b2b
  before: Cliente(cnpj) 重复 11 行
  after : 11 条 unresolved —— cnpj 在 12 行上全是 "待补充"
```

第二个暴露了另一件事：生成器对无法回答的编码列回落到一个**常量占位符**。
扫全部 6,054 个种子列，38 个是单值列（≥6 行），`待补充` 占 9 个，还有 `ORD-0001`、
`WO-0001` 这类本该逐行不同的单据号。所以报错文案分两种：列冻结在一个值上时说
「这列没有数据可供去重」，而不是让调用方去改记录条数。

**测试**：`tests/fixture-unique-coherence.test.mjs`，9 条。含运行时键语义的镜像
（空值组件不参与判重）、三类不可改列、两种不可修复的分支。

---

## 2. receipt 探针（P0-1）

**缺陷**：授权家族要 receipts 含 `allowed/denied/masked/projected`，而全流程里唯一写
`.manus/semantic-evidence.json` 的入口是 `nocode evidence`——它要求模型在生成的 app 里逐条
需求手写 `.test.ts`。61 次运行中 `evidence` 只被调用 20 次。

**新增**：`scripts/lib/receipt-prober.mjs` + `semantic-proof.mjs` 的 `recordProbeEvidence`，
由 `smoke` 在既有 preview 上调用。**只读**——`manusDomain.list` 是 query，不写库，
不需要恢复路径。

判据没有放宽：一行要**两侧都观测到**才算数。

| 观测 | 结论 |
|---|---|
| 授权角色读到记录 + 未授权角色被拒 | `allowed` + `denied`，入账 |
| 未授权角色读回了记录 | **leak**，报为发现，不入账 |
| 授权角色读到 0 条 | 不入账——空表证明不了门 |
| `readFields` 收窄但响应带了别的列 | **leak**，不入账 |
| preview 不应答 | 不入账，并说明原因 |

**覆盖率（58 份真实 ledger，472 条未证明行）**：

| | 授权行 | 占授权家族 | 占全部未证明行 |
|---|---:|---:|---:|
| 只按 `entity:` 键配角色对 | 31 | 37% | 6% |
| 加宽后（view→entity 回退 + 总门时用匿名作否定侧） | **59** | **71%** | **13%** |

**这条要说清楚：13%，不是我先前估的 66%。** 落选的 83−59=24 条里，
「每个角色都能读且没有总门」占多数——那种情况下匿名读可能正是产品本意
（`PUBLIC_SURFACE_GAP` 是专门的一支），把它记成 `denied` 会把一个正确的公开页判成边界。

**整份 backlog 被探针清空的 app：0/58。** 所以这一条**不能**单独解除 30/30 的
disqualified——workflow 家族（round-0 70 条 / round-1 21 条）需要写侧探针，那是下一个缝，
刻意没有在这一轮里做。

**测试**：`tests/receipt-prober.test.mjs` 8 条（含「未授权角色读回记录必须判 leak 而不是
receipt」这条反例）、`tests/probe-evidence-binding.test.mjs` 6 条（探针行与测试行同一套
identity/scope/词表；契约投影一动就作废；`.manus` 拷到另一个 run root 不跟着走）。

写这些测试时发现一处**未修的缺口**：`FAMILY_PATTERNS` 的 authorization 一行只认中文词
（`授权|权限|仅管理员|读取权限|脱敏|字段级|无权|readFields`）。英文同义句落回
`completeness`，被「结构键都编译了」直接判 proved——**门一次都没查**。
非中文请求的授权需求因此从来不进这个家族。这条没在本轮修，因为
`request-languages.mjs` 是同伴正在改的车道。

---

## 3. judge --url 的分数取最差十分位（P1-1）

**缺陷**：`scoreApp` 在 view 之间取算术平均。40 份真实报告里平均分 90–100，而同一批带着
274 条 findings。

**改动**：`score` 取最差十分位（至少 1 个 view），旧的算术平均保留为 `meanScore`
只作对照。另加 `weakViews`（低于 70 分的页），**只报不拦**。

**A/B（同 40 份报告离线重算）**：

| | 区间 | 中位 |
|---|---|---:|
| 旧 · 算术平均 | 90–100 | 99 |
| 新 · 最差十分位 | **70–100** | **90** |

32/40 分数下降；8 个不降的确实没有坏页。**下降就是这一步在工作。**

**两个被否掉的阈值**（行动计划里提过，实测都不成立）：

- `blocker ≥ 1` → 实测 12 个 blocker **全部是 `fill`**，而 `DISQUALIFYING` 有据地把
  `fill` 排除在外（对空页设闸会逼着运行去裁图凑密度）。
- `major ≥ 5` → 40 份里命中 23 份，拦下的普通运行比坏运行多。

所以 `weakViews` 报而不拦：它在 40 份里命中 4 份，且从未在一个产品里出现两次。

**测试**：`tests/visual-score-decile.test.mjs` 5 条；`tests/judge-disqualifying.test.mjs`
里那条钉住旧稀释行为的断言改成钉住新契约（`score < meanScore`，且 `meanScore` 仍显示
稀释），没有删掉它保护的东西。

---

## 回归

nocode 全量串行跑：**2871 条，2743 通过，11 失败，117 跳过**。

**11 条红全部是既有的或同伴车道的，与本轮无关**——逐条按校验和确认涉及的源文件与 HEAD 一致，
且没有一条导入本轮新增/修改的模块：
| 文件 | 条数 | 归属 |
|---|---:|---|
| `tests/fixture-relation-author-pairing.test.mjs` | 5 | 既有；只导入 `fixture-relation-coherence.mjs`，该文件与 HEAD 一致 |
| `tests/seeder-workflow-coherence.test.mjs` | 3 | 既有；只导入 provider 的 `demo-fixtures.ts` 与 `domain-plan.mjs`，两者与 HEAD 一致 |
| `tests/bound-relation-backfill.test.mjs` | 1 | 既有；文件与 HEAD 一致 |
| `tests/verify-machine-evidence.test.mjs` | 2 | **同伴已暂存**的 `verify.mjs` 新增 `declared-kind` 闸门，而该测试用 `STATIC_GATES` 拼完整清单，新闸门不在名单里 |

最后一条是同伴的车道，没有代改。

本轮直接相关的测试全绿：`smoke*` 77、语义证明与证据 5 个文件共 55、
视觉判据 4 个文件共 84、打包完整性 6。
