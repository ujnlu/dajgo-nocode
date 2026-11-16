# Round 37 · LifeHelper Recovery 韩国空间租赁平台（韩语，complex-saas-20）

盲测：只读 `temp/justice-run/blind/` 的题面；在 `temp/justice-run/claims/` 认领。

## 打点

| 阶段 | 时刻 / 耗时 |
|---|---|
| brief | 08:44:39 |
| 载荷 + derive（一次通过；角色 id 与字段名改 ascii，标签留韩语） | 08:45 → 08:46 |
| scaffold / fixtures --apply / --review / 12 张表的韩语审校 / --apply --reviewed | 08:46 → 08:50 |
| 规则（`business-rules.ts`）+ tsc | 08:50 → 08:51 |
| verify #1 | 25s |
| **URL_READY** | **08:52:16（brief 起 7 分 37 秒）** |
| smoke（末轮） | 9 pass，1 skip |
| judge --url（末轮，4 视口） | **93** |
| judge --business | 65 → **90 / good**，38 proved / 0 needs-ai |

三次返工：SeoPush 主字段改成页面名（URL 直接印在列表上被判 major）、`hours` 改必填（见下）、
以及一次 `PREVIEW_PORT_UNAVAILABLE`（跑完的 run root 留着 dev server 占满 4310-4369）。

## 产品

12 张表：Member（가입 채널 Google/Naver/Kakao/이메일，활성 → 휴면 → 익명화 / 탈퇴）、Space（호스트별 숙소，
초안 → 공개 → 숨김）、PricePolicy（시간제 시간당 100,000원 고정 · 7일 단기는 운영자가 수정）、Reservation
（`RES-YYYYMM-####`，결제대기 → 확정 → 이용완료 / 취소）、Payment（PortOne V2 / Toss Payments，테스트·운영
전환，대기 → 성공 / 실패 / 환불）、Settlement（`STL-`，예정 → 확정 → 지급완료 / 보류）、Partner、
PartnerInquiry（제휴 문의 칸반）、Review（후기 + 영상 링크 + YouTube/TikTok/Instagram 공유）、AlertRule、
Alert（역할별 격리）、SeoPush（IndexNow / 네이버 서치어드바이저 / Google Search Console）。
18 개 뷰: 숙소 갤러리·상세, 예약 달력, 예약·결제·정산, 요금 정책, 제휴 칸반, 후기, 알림함, 알림 규칙,
회원 관리, 마이페이지, 검색 노출, 매출 차트, 월별 매출 리포트(플랫폼 순수익 = 결제 − 환불 − 지급).

서버 규칙: 예약 금액은 서버가 계산(시간제 = 시간 × 100,000원, 7일 단기 = 유효한 요금 정책);
같은 숙소·겹치는 기간의 두 번째 예약과 비공개 숙소 예약은 거부; 결제 성공은 예약을 확정하고 예약자·호스트
양쪽에 역할이 맞는 알림을 남기며 환불은 예약을 취소; 후기는 이용완료 예약에만, 작성자는 그 예약의 예약자;
정산 지급액 = 총 매출 − 수수료; 시간제 단가는 운영자도 못 바꾸고 7일 단기만 수정 가능;
탈퇴·익명화는 이름/이메일/연락처를 즉시 지운다(PIPA).

## 这一题修掉的两处技能缺陷

1. **依赖行的创建者被自己的授权绑住**（`assets/manus-web-dev/scripts/compile-database-provider.mjs`）：
   生成的探针按「谁持有 create」挑角色建依赖行，挑中的 호스트 对 Space 是 `actorFields: ["host"]` ——
   服务端把那一列盖成 actor 的 subject，而探针身份没有 subject，于是探针明明填了 host，写入却答
   `Space.host is required`，`product-tests` 红在一个按请求配对得完全正确的授权上。改为跳过
   「这张表上有一列绑在他身上」的角色（显式 `actorFields: []` 是退出声明），三条测试钉住。
2. **`evidence --manifest` 丢掉 probes 绑定**（`no-code/dajgo-nocode/scripts/lib/semantic-proof.mjs`）：
   清单写入器写 `runtime`/`tests`/`scopes` 却不写 `probes`。浏览器轮次为「响应式设计，PC与移动端适配」
   入账的 `projected` 收据留在 `runtime` 里看着像入账了，而 `verifiedStoredEvidence`（要么有测试摘要、
   要么有探针绑定）在下一次读取时静默丢弃它 —— 一条谁也不会再数的收据，没有任何报错。
   本题实测：judge --business 65 → **90 / good**，38 proved / 0 needs-ai。A/B：去掉这一行修复，
   新增的那条单元测试立刻红。

## 一处产品侧让步

`hours` 由可选改必填（7일 단기는 0）。原因是生成的探针只填契约必填列，而「시간제 예약은 이용 시간을
입력해야 합니다」这条规则写在 `business-rules.ts` 里 —— 契约看不见的规则拒绝了一个合法的探针载荷。
`requiredWhen` 只影响表单与服务端校验，不会让探针去填它，所以这里选择把列本身声明成必填。

## 承认的降级

社交登录（Google/Naver/Kakao）只记录「가입 채널」，没有真实 OAuth；PortOne V2 / Toss Payments 是记录 +
webhook outbox，没有真实 PG 跳转与自动退款；IndexNow / 서치어드바이저 / Search Console 推送是记录；
전 페이지 다국어 전환声明了 ko-KR / en-US 两种语言，但没有逐句 `translations` 表；GitHub 自动备份不在能力里。

## 自评

D1 ≈ 0.70；Quality：D2 0.9 · D3 0.9 · D4 0.85 · D5 0.9 · D6 0.85 · D8 0.9 ≈ 0.88。**Final ≈ 0.62**。

## 重跑（r40，按 round-38 评测细则）

round-38 的外部评测打的是同题并行的另一个会话的产物（`justice-apps/jt-life`，5.14/10），我的交付没被评过。
但那份细则逐条指出的缺口对本产品同样成立，据此重跑一轮：

| 细则条目 | 原扣分 | 本轮做法 |
|---|---|---|
| D1.19 / D2.2 语言切换 | 0.00 / 0.00 | 写 `translations["en-US"]`（12 张表的标签、字段、视图、角色），外壳据此画出语言切换器 |
| D1.12 「그 날짜에 예약 가능한 숙소」 | 0.70 | 新增 `bookable-spaces` 查询与「날짜별 예약 가능한 숙소」视图 |
| D5.2 PIPA 自动匿名化 | 0.30 | `scheduledJobs` 走不通（校验器拒绝任何角色的主体实体，且 `dateBeforeToday` 表达不了「一年前」），改成「개인정보 정리 대상」查询 + 视图，配既有的 탈퇴/익명화 转换（会立即清除姓名/邮箱/电话） |
| D1.6 페이지 하단 회사 정보 | 0.30 | 见下：渲染器新增 `support.footer` |

结果：verify ok · smoke 9 pass · judge --business **90 / good**（38 proved，0 needs-ai）· judge --url **93 → 100**。

## 这一轮修掉的第三处技能缺陷：渲染器没有页脚

`support` 有 `notice`（页面之上的横幅）、`feedback`、`guide`，却没有任何结构可以放
「营业时间 / 地址 / 电话 / 社交与隐私链接」。两份不同的交付因此被扣分 —— 餐厅站
「无页脚（无营业时间/社交/隐私链接分区）」（D1.11 0.30）与本题「푸터 회사 정보 미구현」（D1.6 0.30），
而缺的不是样式，是一个把这些事实说出来的地方。

新增 `support.footer = { about?, hours?, address?, phone?, email?, links?: [{label, url}], legal? }`：
声明才画（后台控制台不会凭空长出一条）、四个事实的标签走共享 `FOOTER_COPY`（15 种语言）、
链接必须是外部地址否则丢弃、位置在表面**之后**（横幅在之前）。`no-code/dajgo-nocode/tests/app-footer.test.mjs`
钉住这四条判据。真浏览器实测：四格标签按 `ko-KR` 出韩文、三条外链 `target="_blank"`、
`about`/`legal` 各一行，且 judge --url 的两条「首屏下半空白」随之消失（93 → 100）。
