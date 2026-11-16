# Round 29 · frappe-light-c-only-10 Fluxo TaskerPage

- 运行根：`/home/ubuntu/lhs/dajago/justice-apps/jt-fluxo`；分支 `justice-fluxo`；盲测；pt-BR（无重音）
- 结果：**3.46 / 10**；judge --url 100；smoke 11/12（1 跳过：通知回环）
- 墙钟：brief 05:22 → URL_READY 05:24:29（**2.5 min**），一次过，无重跑

## 为什么天花板在这里

题目是单页前端状态机：10 秒倒计时（大字号、末段脉冲）、调用 `/tasks/my-ip` 比较 IP、Network Information API 检测 Wi-Fi 并禁用按钮、暗色帮助模态框。nocode 能给的是：状态机（idle → airplane_mode → verify_ip → ready → running → complete，含「IP 未变」回退边）、看板一步一按钮、历史列表、`support.guide` 六步清单当帮助、`support.notice` 当 Wi-Fi 警告、暗色 visualSystem。计时器、接口调用、浏览器 API 三样都不是契约能表达的东西，也不该为一题加画布式页面（见 justice-rubric-is-literal-ui-tweaks / overlay-composer-rejected-by-corpus）。

| 维度 | 分 | 归因 |
|---|---|---|
| D1 | ≈0.56 | 11 条里 6 条是计时器/接口/浏览器 API 的逐字行为 |
| D2 | ≈0.64 | 计时器 0 分；帮助是浮动面板不是模态框 |
| D3 / D4 / D6 | 低 | 「移除旧 alert」「保留 fetchIp」「/tasks/my-ip 500 处理」「集成就绪度」全部以不存在的代码为前提 |

## 载荷要点

- `support.guide` 的 `where` 用后续状态集合表达「这一步已做过」，六步随记录推进自动打钩；这是 nocode 里最接近「操作指引」的原语。
- 单实体、单角色、单账号，brief→URL 2.5 分钟，是全批最快的一条。
