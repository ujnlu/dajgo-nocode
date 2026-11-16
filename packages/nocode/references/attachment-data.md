# 用户给了一份数据文件

> **Owns:** 附件数据进产品的唯一通道——`nocode data` 的 profile、`industry/data-mapping.json` 的映射形状、`--apply` 的四条规则与三种拒绝收场。
> **Read when:** `brief` 报出 `attachment`，或请求里交来一个 zip / csv / 表格。
> **Never:** 不要手抄或写脚本抄附件行；不要往源文件加合成唯一列、不要在 `constants` 里编逐行的值；profile 之后再改源文件会被 `--apply` 拒。

`brief` 报出 `attachment`，或者请求里点了名一个 zip / csv / 表格时读这一篇。走 `nocode data`，
**不要手抄**。

## 为什么这一篇存在

一趟实测（35m36s，其中命令只占 4m22s）在请求第一句就拿到一个 24 文件的压缩包。当时这个技能
从 brief 到 fixtures 没有任何一步提附件，于是那趟运行手写了 550 行 Python 去抄其中一部分；
12 分钟后才从 `scaffold` 的 `ATTACHMENT_NOT_PROFILED` 里偶然发现有这条命令——而那条警告只扫
**已经拷进 run root** 的文件，压缩包还在下载目录，第一次 scaffold 根本没触发。脚本作废，随后
又花了 6 分钟补映射。最终 `data --apply` 用 2 秒导入 1657 行，**没有一行进过上下文**。

这是这条通道唯一的卖点，也是它必须替代手抄的理由：导入八千行和导入三行，代价一样。

## 列名在 brief 就到手了

`brief` 现在会打开这个文件，把每个文件的真实列名印在 `REQUEST_STACK.attachment.columns` 里，
整份 profile 落在 `forge/data-profile.json`（`data` 后面写的是同一个位置）。**载荷要照着那份
列清单写**：`derive` 是这条流水线唯一一次授权 turn，之后再发现一列就是一次 `redomain` ——
app 被挪走、种子计划重排、映射被丢掉。

同一份 24 文件归档实测：三次 redomain，改的全是开跑前就在磁盘上的列形状。清单会单独点名其中
两种——`repeatedNames`（同名列出现两次，值不同，要**两个**字段）和 `unnamedColumns`（没有表头
的真实列，也各要一个字段）；第三种是共享前缀的一串列（`购买数量（1.19）`、`购买数量（1.20）`…），
那是 N 个字段不是一个，看列名就能数出来。

读不到（路径在另一台机器上、没有 `unzip`、里面全是 PDF）就没有这个块，退回下面两步，`brief`
不会因此失败。brief 这份 profile 不锁任何东西：`--apply` 校验的是 `data` 自己重新剖析的那份，
所以「先清洗再第一次 profile」那条仍然指的是 `data`。

## 两步

```bash
nocode data ./app <file.zip|dir>   # 剖析：文件、列、类型、样例行
#   写 industry/data-mapping.json
nocode data ./app --apply          # 每一行编进 industry/fixture-plan.json
```

第一步的完整 profile 写在 `forge/data-profile.json`，stdout 只印索引——原始 profile 约 16k
token，实测被截断三次而且答案不在里面。写某个文件的 `fieldMap` 时从那个文件里读**那一个文件**
的列，不要重跑 profile。

## 映射的形状

```jsonc
{
  "schemaVersion": 1,
  "skip": ["<这个产品不建模的文件>"],
  "sources": [{
    "path": "<下面列出的某个文件>",
    "entity": "<契约里的某个实体>",
    "identityColumns": ["<列>", "<列或 constants 的键>"],   // 让一行唯一的那一列，或几列拼起来
    "identityJoin": " · ",
    "constants": { "<字段>": "<该文件每一行都成立的值>" },
    "valueMap": { "<字段>": { "<文件里的值>": "<契约声明的值>" } },
    "fieldMap": { "<列>": "<字段>", "<另一列>": null }
  }]
}
```

四条规则。它们在实测里各占了一轮被拒——现在 `--apply` 把能同时判定的都放在一次里报，
分成 `mapping`（信封本身）、`rows`（映射到的行）和 `plan`（会产生的计划）三组，一次改完再跑：

- **每个文件都要交代**：给它一条 `sources`，或者把名字写进 `skip`。附件里常有这个产品没有实体
  的部分。
- **被映射文件的每一列都要出现在 `fieldMap`** 里，映到字段或映到 `null`。漏写一列会被拒——这正是
  真实的「单价」列从一个所有门都绿的产品里消失的方式。
- **`identityColumns` 决定唯一性**。采购流水上光靠品名跨月不唯一；profile 的 `uniqueColumns`
  列出了本来就唯一的列。实测头三轮全栽在这里。它**也可以写 `constants` 的键**——两个文件喂同
  一个实体、区别只在文件名时就靠这个：两份月度费用台账都是 1月…12月，加上 `constants` 里的年份
  就成了 `2025 · 1月` 和 `2026 · 1月`。
- **不要往源文件里加一列合成的唯一列**。身份列一旦重复，它的值就会顶替主字段，成为每张表、每张
  卡片、每个弹窗里这条记录的名字。实测有一趟这么干了，产品的「月份」列 32 行里 28 行印着
  `monthly-expense-2025.csv:2`，「姓名」列 91 行里 21 行印着 `equipment-roster.csv:4`，而所有
  门都是绿的。现在 `--apply` 会直接拒绝这种身份。
- **`constants` 补文件本身携带的事实**，不是补每一行的值——部门、币种、来源标签、文件名里的年份。
  不要在这里编造逐行的值。

## 清洗在先，profile 在后

`--apply` 会把每个源文件和 profile 记下的校验和比对。所以最顺手的顺序——先 profile、看见哪些行
是脏的、改掉、再 apply——恰好会失效，报 `TABULAR_IMPORT_RECEIPT_INVALID`，而 forge 的原话
（`source receipt differs: beverages.csv` ×5）说的是症状不是解法。**先把源文件清干净再第一次
profile**，这一轮就不会发生。真发生了，`nocode data` 会附上 `NOCODE_RECEIPT_STALE` 说怎么走出来。

**清洗指的是把那些文件本身改干净，不是只挑几个文件另起一个目录。** 一份 profile 会整份替换上
一份：从那一刻起 `--apply` 只对**新**这份里的文件要 `sources`/`skip`，`fixtures` 只给「没有源
映射的实体」排种子，后面每道门读的都是同一份新 profile ——所以它们彼此一致，而少掉的那些文件
再没有任何一处会问起。实测：一次运行 brief 剖到 24 个文件 2643 行，被两条空行的
`FIXTURE_PLAN_INVALID` 挡下后，把 5 个文件复制进 `clean-data/` 重剖，19 个文件、约 2490 行在
两条命令之间离开了产品，交付出来的台账只剩活下来的 5 个（10 实体 / 13 个页面；同一份档案上一轮
按「一个台账一个实体」交付时是 35 个去处）。`nocode data` 现在会把这件事说出来 ——
`NOCODE_ATTACHMENT_NARROWED` 点名少掉的文件和行数，并跟着这份 profile 记到磁盘上，`--apply`
的回执里再说一遍。它只报不拦：清洗是认可的顺序，产品真不建模某个台账也是作者的权利，不认可的
只有「悄悄发生」。

## 导入之后，列会自己回到页面上

`scaffold` 在**一条记录都还没有**的时候就按「种子生成器填不动哪些字段」把列表的列收窄了，
forge 的 `openShell` 当场把这个收窄烘进 `client/src/contract.ts`。这个预测对生成的记录是准
的，对导入的记录是瞎的：生成器只答得上词表认识的字段形状，而附件的列名是表格作者随手起的。

实测（24 个文件的档案，导进 `c1…c38`）：某实体的六列是 序号/购买日期/月份/名称/数量/价格，
预测留下 `[序号, 月份]`、摘掉另外四列，而那四列在全部 987 行导入记录上都有值。交付出去的是
一张没有品名也没有价格的采购流水，用户连报九条「显示不全」——**每一道静态门都是绿的**，因为
投影和契约是同一个预测写的，它们当然一致。

`nocode data <root> --apply` 现在自己把这些列还回去，并在 stderr 上说一句
「N column(s) the imported rows fill were predicted empty before the import」，重算结果在
返回值的 `surfaceProjection` 里。还回去的依据是记录本身：导入之后仍然每行都空的列不会回来，
被人手工写进 `industry/surface-projection.json` 的条目也不会被推翻（那是一个决定，不是预测）。

一次 `redomain` 之后没有重跑导入的，`nocode fixtures <root> --apply` 从盘上的计划重算同一件事；
`nocode verify` 的 `projection-reach` 两个方向都报——投影裁掉而契约还画的（每行一个破折号），
和记录填得动而契约不画的（这一节说的这种）。

## 它和 `fixtures` 的关系

`data --apply` 覆盖它导入的那些实体；其余实体照旧由 `nocode fixtures ./app --apply` 生成。
导入的行也要过和生成行同一套校验——类型、日期格式、身份唯一、生命周期状态齐全。所以

- 数字列必须是数字。从 CSV 来的值默认是字符串，`amount` 声明成 currency 而值是 `"54"` 会被拒。
- 日期必须是 `YYYY-MM-DD`。`2026/1/27`、`1.16`、`2025年3月` 都不是。
- 声明了状态机的实体，导入的行要覆盖到每个声明过的状态，否则补一条或用 `nocode extend` 收窄。

这三条现在也和上面的行级发现一起报，`plan` 那组里。注意 `plan` 是拿**映射成功的那些行**算的，
所以修完 `rows` 里的身份列会多出行、`plan` 的结论可能变——下一轮两组都要重读。

`--apply` 的拒绝现在只有三种收场，且都一次报全：

- `TABULAR_MAPPING_INVALID` —— 信封坏了（缺 `schemaVersion`、某个 source 缺 `entity` /
  `identityColumns` / `fieldMap`）。没有 `fieldMap` 的 source 没有行可查，所以这一类短路其余检查。
- `TABULAR_IMPORT_RECEIPT_INVALID` —— 源文件在 profile 之后被改过。同样短路：其余发现都是
  对着 profile 已经不再描述的文件算出来的。
- `the mapping has N problem(s)` —— 行级和计划级的全部发现，分组列出。

字段类型那个坑还在：`industry/domain-plan.json` 里字段类型的键叫 `sourceType`
（`currency`/`number`/`percent`），不是 `type`。
