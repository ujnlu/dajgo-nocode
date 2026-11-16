# Round-6 · 预算应用（en-US）与 Ideentopf 想法池（zh-CN）

（编号说明：同伴会话也在用 round-N 命名，这一份按题目区分，不按轮次抢号。）

| | frappe-light-c-only-02 预算应用 | frappe-light-b-only-06 想法池 |
|---|---|---|
| URL | `http://127.0.0.1:4318` | `http://127.0.0.1:4324` |
| `verify` / `smoke` | ok / ok | ok / ok |
| `judge --business` | 50 / disqualified | 75 / disqualified |
| `judge --url` | 90 | 90 |
| semanticProof | needsAi 15 → **8** | needsAi 5 |

## 这两道题各自撞出来的

### 1. `derived: { type: "formula" }` 这个写法，编译器一个读者都没有

**这一轮最重的一条，而且它是回头查出来的。** `payload derive` 的 shape 那一行把
`derived?` 列在字段键里，照着写出来的是 `derived: { type: "formula", formula: "…" }`。
`compileField` 读的是三样别的：字符串 `formula`、对象 `rollup`、布尔 `derived === true`。
对象三样都不是。

代价在五金店 POS 上是可见的：`subtotal` 是 1200，`iva` 声明 `subtotal * 0.16`，
**页面上的 IVA 印的是 2830** —— 播种器往那个「普通可空数字列」里写的一个造出来的数。
而那道题的验收场景第 9 条逐字写着「主页产品列表的 16% 税额计算正确」。
`derived` 那个对象在 `final-app-definition.json` 里看得见，在 `domain-plan.json` 里没有，
所有静态门都是绿的。

已加 `NOCODE_DERIVED_OBJECT_UNREAD`（block，逐字段给出该写的键）。
**此前三道题里所有的派生列都是死的**，已全部改写重跑。

### 2. 能力包的读盘核对要放在 scaffold 的**最后**

第一版紧跟着安装查——那时候包还在；等 `scaffold` 返回时没了。也就是说那一步之后
还有东西把它们拿走。判据要问的是「这个函数交出去的那一刻在不在」，现在问的是那一刻。

### 3. 查询 id 会被改名，而引用它的视图不会跟着走

`queries[].id` 写成中文时被规范成 `idea-query` / `api` 这类名字，
而 `views[].query` 里的原名**不会**被一起改 —— 于是 `DERIVE_INVALID: view … reads query
"未分析想法", which this payload does not declare`。视图 id 被改名时导航是跟着走的
（`defaults.viewIds` 会报），查询 id 这一侧没有对称处理。用 ascii id 可绕过。

### 4. 字段名必须 camelCase ascii，而这条要等前面几层报完才轮到它

一份把字段名写成中文的 payload，前后报了四层：查询引用 → 结构性缺声明 → 模块未承接 →
最后才是 `must be camelCase`。这是「一次只报一层」在一份 payload 上的完整演示，
四次 `derive` 才走到底（每次 <1s，所以代价是往返而不是时间）。

## 两道题共同的天花板：判据把「交付形态」路由进了 needs-ai

预算应用剩 7 条、想法池剩 4 条，全是这一族：

- `completeness` 且 `contractKeys` 为空 ——「响应式设计」「UI一致性」
  「使用 shadcn/ui 的 Card 组件」「所有样式遵守 MARJE Style3」。
- `authorization` 收下了「权限：无特殊权限要求」，然后要 allow/deny 两侧证据 ——
  一个明说没有权限的产品给不出 denied 那一半。

这些句子对产品**都成立**，但它们描述的是交付形态而不是产品持有什么，契约里没有键可以指向。
`judge --business` 只要 needsAi>0 就 disqualify，所以这是目前挡在 100 分前的最后一个
系统性障碍。POS 能拿到 100，只因为它剩下的 5 条恰好全是 capability 一族——探针能证。

预算应用的 50 分里还有另一半，而那一半是**对的**：`requestOutcomeMissing 6`
（SMTP 发信、APScheduler、独立脚本、Windows 任务计划程序、README、启动弹窗）
这条流水线确实不建。那不是判据的问题，是能力本身的边界，交付说明里逐条写清即可。
