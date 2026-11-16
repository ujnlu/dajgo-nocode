# Round 28 · frappe-light-c-only-09 Portal do Cliente（BVS Project）

- 运行根：`/home/ubuntu/lhs/dajago/justice-apps/jt-bvs`；分支 `justice-bvs`；盲测；界面语言 pt-BR
- 结果：**6.0 / 10**；judge --url 90（两页单行/三行留白 major）；smoke 12/12
- 墙钟：brief 05:04:35 → URL_READY 05:08:40（**4 min**）；两次 derive（订阅详情页缺声明）

## 扣分项与归因

| 条目 | 分 | 归因 |
|---|---|---|
| D1.1 / D6.2 / D6.5 Asaas 入站 webhook、access_token 头、沙箱失败路径 | 0.3 / 0 / 0.6 | 平台只有出站集成（webhook/smtp，未配环境变量即 mock），没有入站端点与第三方客户端 |
| D6.1 / D6.4 订阅参数与 Asaas 返回值 | 0.6 / 0.7 | 字段齐全（asaasId、asaasCustomerId、valor 19.90、plano），值为演示数据 |
| D6.3 只有可售属性才能建 anúncio | 0.6 | 需要一条手写 beforeCreate 规则；行为探针会用未标记可售的属性建 anúncio 而被拒，这轮没加 |
| D2.1 绿/金设计系统 | 0.7 | visualSystem 只有一个 accent |

## 本轮的运行事故（harness）

- 首轮 judge 打 55：截图全是同伴会话的 LicitaIA 登录页（`persona cliente did not bind (page reports admin)`）。我的 preview 在 4347 端口，smoke 之后进程消失，同伴的服务顶上同一端口，judge 就去评了别人的产品。重起 preview（又拿到 4347）后 judge 90。判据：`manusDomain.contract` 的 name/digest 与自己的契约比对，才能确认 URL 上跑的是自己的产品；judge 应在开跑前做这一比对（未改，归 judge 车道）。

## 载荷要点

- 客户 own-scope 靠 `scope: "own"`（创建者），Marketplace 对全体客户 read:true；cliente 见 1/6 属性、4/4 anúncios（实测）。
- `Tenho Interesse` = record_command → create_record MarketplaceInterest（`anuncio: $record.id`、`interessado: $user.id`）+ notify smtp（mock）；`interessados` rollup 立即 +1。
- 订阅支付/取消 = record_command：set_state + 时间戳 + webhook 通知；状态机把 PAYMENT_OVERDUE 建成经理的一条迁移。
