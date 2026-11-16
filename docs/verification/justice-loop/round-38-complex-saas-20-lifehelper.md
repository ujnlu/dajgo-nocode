# Round 38 · complex-saas-20 LifeHelper Recovery（ko-KR）

- 运行根：`/home/ubuntu/lhs/dajago/justice-apps/jt-life`；分支 `justice-life`；盲测
- 结果：**5.14 / 10**；judge --url 100；smoke 10/10
- 墙钟：brief 09:09 → URL_READY 09:16（7 min，含语言门两轮 + audience 一轮 + 端口清理）；阶段合计 5.3 min

## 实测证据

| 探针 | 结果 |
|---|---|
| 三角色可读集（공간/예약/정산/알림/결제） | 회원 6·3·X·X·3，호스트 6·7·4·X·X，운영자 6·7·4·6·6 |
| 회원이 알림 설정 생성 | 거부「Role is not allowed to create AlertRule」 |
| 결제 대기 → 예약 확정 | 성공 |
| 정산 지급액 공식 | 2 400 000 × (1−12%) = 2 112 000；1 200 000 × (1−10%) = 1 080 000 |

## 三个决定

1. **单语言（ko-KR）**：PRD 写「多语言：平台支持全页面语言切换」但**不点名任何语言**。先按目标市场声明 `languages: ['ko','en']` + `translations['en-US']`，derive 拒绝：「`translations` carries "en-US", which the request never names as an interface language」。于是改用 `--allow-single-language` 记为决定。D1.19 / D2.2 两条因此为 0。
2. **audience 从 toc 改 tob**：toc 下 결제 내역 / 정산 / 알림 설정 被判「私人或交易记录，必须 empty-state」，演示数据一条都进不去（与 round 27 Laser4y 同一形状）。
3. **端口耗尽**：`PREVIEW_PORT_UNAVAILABLE: no free port in 4310-4369`。本会话前 13 个案例的 preview 服务全都还在跑，占满 60 个端口。清掉后一次起来。

## 扣分项

社交登录（D1.1）、真实 PG 调用（D1.2）、IndexNow/SEO（D1.20）、对象存储（D6.4）、Sentry（D6.5）、PIPA 自动匿名化（D5.2）都是外部集成，结构上给不出；语言切换（D1.19/D2.2）是上面第 1 条的代价。可表达的部分都到位：三角色隔离实测、预约状态机、정산 공식、제휴·후기·알림 三个模块。
