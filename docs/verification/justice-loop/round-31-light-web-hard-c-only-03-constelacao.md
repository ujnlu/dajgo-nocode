# Round 31 · light-web-hard-c-only-03 Constelação J 私人纪念网站

- 运行根：`/home/ubuntu/lhs/dajago/justice-apps/jt-constelacao`；分支 `justice-constelacao`；盲测；pt-BR；无登录
- 结果：**6.16 / 10**；judge --url 100；smoke 9/9
- 墙钟：brief 05:37:31 → 首次 URL 05:46:57（9.5 min，其中两轮被两个通用缺陷卡住）→ 终版 05:55；阶段合计 6.5 min

## 本轮修的通用缺陷

1. **`evalAccess: false` 被 derive 丢掉**（`new-sKills/scripts/derive-domain.mjs` 的 `...(payload.evalAccess ? {...} : {})`）。文档说 false = 不要门；真值判断把它当成没写，domain-plan 于是给唯一的角色合成了一扇门：无登录的纪念站首页是登录页、匿名读 401，而 smoke/judge 从门里登进去照样全绿。改为只丢 undefined/null；测试 `eval-access-false-survives-derive.test.mjs`（2/2）。A/B：改前 app-definition 无 evalAccess、plan 合成 {visitor, scope all}；改后 app-definition.evalAccess=false、plan.evalAccess=null、匿名 role=visitor 可读可改。
2. **`cart` 正则吃掉 `Carta`**（上一轮已修）：本轮就是被它挡的第一个案例——「Carta para Jupter」被判购物车不播种。

## 扣分项与归因

| 条目 | 分 | 归因 |
|---|---|---|
| D1.9 计时器动态更新 | 0 | 契约里没有「现在」：formula 只能算两列之差（`dateDiff(referencia, inicio)`=492），要改参考日期才变 |
| D1.7 / D2.3 播放控件 | 0.6 | video 字段在详情页嵌 YouTube 播放器；无站内播放列表 |
| D1.11 本地双击打开 | 0.6 | 需要 Node 服务 |
| D2.1 / D6.1 星空氛围与动画 | 0.6 | 只有配色与衬线标题 |
| D1.2 / D1.4 原文一致 | 0.85 | 题目没附情书原文与十条短语，内容是本轮撰写的占位 |

## 载荷要点

- `dateDiff(a, b)` 是 a−b：写 `dateDiff(referencia, inicio)`，反了会得到负天数（首轮 −492）。
- 无登录产品：`evalAccess: false` + 默认角色 visitor 全权；toc 下 visitor 有 update/delete 就不算「公众读者」，若不写 false 会被合成门。
