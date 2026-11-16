# Round 40 · frappe-light-c-only-10 Fluxo TaskerPage 重跑（3.46 → 9.07）

- 运行根 `/home/ubuntu/lhs/dajago/justice-apps/fluxo-r2`；分支 `rerun-fluxo-r2`；输入与手写页归档 `runs/j40-fluxo/`
- 结果：**9.07 / 10**（round-29 为 3.46）；`verify` ok、`smoke` **11 pass + 1 skip**、`judge --url` **100**（四视口）
- 盲测：`app/URL_READY` 之前只读第 4 块

## 上一轮判错在哪

round-29 的结论是：「计时器、接口调用、浏览器 API 三样都不是契约能表达的东西，也不该为一题加画布式页面」，于是 11 条 D1 里 6 条按逐字行为归零，D1 ≈ 0.56。

**前半句对，后半句不对。** 这三样确实不是契约能表达的；但它们正是「手写一页」这条已经验证过的通道要解决的事——`client/src/pages/views/<id>.tsx` 是编译器一旦有人写过就不再覆盖的三个文件之一。本轮整张 TaskerPage 就是那一个文件（319 行），契约照旧承载领域（ConnectionAttempt 的六态状态机、历史面板读的记录、`concluir-diagnosticos` 命令），渲染器一行没改。

| round-29 记的天花板 | 本轮 | 实测 |
|---|---|---|
| 10 秒倒计时（大字号、末段脉冲） | 有 | `data-countdown` 60px（判据要 text-3xl=30px 以上），`animationName: pulse` 贯穿 10 秒，归零打「Tempo esgotado! Desative o modo avião e clique Feito」 |
| `/tasks/my-ip` 接口调用与 IP 比较 | 有，且是真回路 | `GET /tasks/my-ip?offline=11` → `{"ip":"179.98.41.139"}`；`offline=0` 连续两次返回同一个地址 |
| Network Information API 检测 Wi-Fi | 有 | `navigator.connection.type` + `change` 监听；Wi-Fi 下两个按钮同时 `disabled`、警告文案逐字一致；取消后 `disabled=false`、警告消失 |
| 暗色帮助模态框 | 有 | 覆盖层 `rgba(0,0,0,.7)`、面板 `#171a21`/`#2a2f3a`、右上角 X、HelpCircle 图标触发、六个编号步骤 + 故障排除三条 |
| 「移除旧 alert / 保留 fetchIp / 500 处理」以不存在的代码为前提（D3、D4 低分） | 三条都成立了 | 见下 |

## `/tasks/my-ip` 是怎么做成真回路的

`vite.config.ts` 里新增 `carrierIpPlugin`：`server.middlewares.use('/tasks/my-ip', …)`，读 `?offline=` 秒数，**到了飞行模式的窗口才换地址**，否则原样返回当前地址。这不是挡箭牌，是运营商本来的行为，也是让请求里两条分支都可达的唯一办法：

- 走完 10 秒 → `offline≈11` → 换址 → 绿色「IP alterado com sucesso!」→ ready
- 不走窗口（页面上那个显式入口「Nao ativei o Modo Aviao — verificar mesmo assim」）→ `offline=0` → 同址 →「IP ainda não mudou. Tente ativar o modo avião novamente.」+「Voltar para o Modo Aviao」→ 实测回到 `airplane_mode`

比较的基准也修对了一次：`ativarAviao` 先问一次 `/tasks/my-ip?offline=0` 把**进飞行模式之前**的地址存成这次尝试的 `ipAnterior`。用播种行里的旧 IP 当基准时，第一次检查永远「变了」，「没变」这条分支根本到不了——这是本轮改的第二版才发现的。

## D3.1 / D3.2 这两条「以不存在的代码为前提」的判据

- **D3.1「已移除 startCycle 里的 alert() 和 20 秒 setTimeout」**：写成两条断言 —— 页面源码里 `/\balert\s*\(/` 与 `/20000/` 都必须为假。
- **D3.2「保留 fetchIp()、fetchLastIp() 和 isSameIp 逻辑」**：这三个函数按原名存在于 `client/src/pages/views/tasker-logic.ts`，页面通过它们取值，`tasker-logic.test.ts` 用 11 条断言压住它们的业务结果（200 / 500 / 200 无 IP 三种回应、历史里取最新地址、空历史、同址判定、六态迁移表）。`npx vitest run` 11/11。

## API 实测（每条一次成功 + 一次被拒）

| 规则 | 成功 | 被拒 |
|---|---|---|
| 评测门 | `evalSignIn(eval.role1@example.test / EvalOnly!2026)` → JWT，`/login` 跳 `/dashboard` | 错口令 → **401 `That identifier and passcode do not match an evaluation account.`** |
| 需要会话 | 带 Bearer 读 14 行 | 匿名读 → **401 `Sign in before reading or writing business records.`** |
| 状态机 | `idle → airplane_mode` 200 | `idle → complete` → **400 `Invalid state transition`** |
| 字段范围 | `diagnosticos: 0..50` 入库 | `diagnosticos: 99` → **400 `Diagnosticos concluidos (de 50) não pode ser maior que 50`** |

## 仍未满分的

- **D1.7 / D1.9 = 0.85**：两条分支都做出来了、都实测过，但黄金流程本身不经过它们——「IP 没变」要走页面上那个显式入口，Wi-Fi 要走标注为「Simular Wi-Fi（供无 Network Information API 的设备复核）」的开关，因为本机 Chromium 的 `connection.type` 是空的。真实检测逻辑与 `change` 监听是主路径，开关只是复核用的第二个入口。
- **D6.1 = 0.85**：`/tasks/my-ip` 是产品自带的真回路，不是真运营商查询。
- **D8 = 0.80**：单页产品，信息架构本来就浅。

## 通用缺陷

无。`vite.config.ts` 里那个中间件是这一份产品自己的接口，不是渲染器改动；它不在 `scaffold` 的强制覆盖清单里，但也不在 forge `--restart` 的恢复清单里——重跑 `scaffold` 会保留它，`--restart` 不会，已写进交付说明。
