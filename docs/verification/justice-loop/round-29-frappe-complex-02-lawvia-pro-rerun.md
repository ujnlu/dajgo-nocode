# Round 29 · frappe-complex-02 Lawvia Pro（重跑，tr-TR）

- 基线：`round-14-frappe-complex-02-lawvia-pro.md` 修复后一臂 **7.82**（D0 1.0 / D1 0.880 / Quality 0.889）
- 本轮：**8.49**（D0 1.0 / D1 0.927 / Quality 0.917）
- 运行根 `/home/ubuntu/lhs/dajago/justice-apps/lawvia-r2`，worktree `wt-lawviar2`（分支 `rerun-lawvia-r2`）
- 协议：盲测；评分标准在 `app/URL_READY` 之后才切出来

## 上一轮判掉、这一轮捡回来的

1. **D1.10「交互式图表 / 月度年度 / 办公室盈利能力」0.7 → 0.85**。上一轮判「预测与盈利能力是算式产品，契约表达不了」。契约里有 `reports`，而它要一个 **`systemResource: "report"` + `reportId`** 的视图才画得出来——这一条在 `payload-help` 的 `reports` 词条里写着，上一轮没读到。本轮 `ofis-karlilik` 用三个来源（`FinansKaydi` 的 Gelir / Gider、`MasrafAvans` 的 Masraf）按各自的业务日期分月，`Net Kâr` 是 `gelir - gider - masraf` 的算式列；页面带年份/月份选择、全年十二行（无流水的月份补零）和「Raporu PDF indir」。实测 `manusDomain.report` 对 `kidemsiz_avukat` 答 `This report is restricted`——`reports.roles` 独立于源实体的读授权。仍不是 1.0：请求要的是「预测」，这张表是实绩。
2. **D1.8「每客户对账单，无剩余余额」0.85 → 1.0**。上一轮因种子重述缺陷主动撤掉了带 `where` 的合计。本轮把那个缺陷修了（见下），三列都在：`Toplam Vekâlet Ücreti`（该客户全部 Gelir 之和）、`Tahsil Edilen Toplam`（已收）、`Kalan Bakiye`（前两者之差）。实测 Aydın İnşaat 170.000 / 85.000 / 85.000，Karadeniz 62.000 / 62.000 / 0。
3. **D4.1「数千条毫秒响应」由 unverified 改为实测 1.0**。上一轮把这条剔除了。本轮用探针分批写入 2000 条 `Gorev`（0 失败），随后 `list Gorev(2016)` **83ms**、`list Dava(16)` 5ms、按标题检索 **68ms**。
4. **D1.2「主面板不显示任何财务数据」**：这一条上一轮拿了 1.0，本轮**先被自己打破又修回来**，过程值得记：首页的「Bekleyen işler ve riskler」面板（`action-queue-band.tsx`）按设计**不读这一页声明的 `entities`**，而是走整份契约里所有带生命周期的实体——于是 `Gelir Gider Kaydı · Beklemede 7`、`Masraf ve Avans · Açık 5`、`Banka Hesabı · Aktif 3` 全都印在了一个明令「绝对不显示任何财务数据」的首页上。改法不是改渲染器（那条设计有它自己的实测依据），而是**把不是生命周期的东西不要声明成生命周期**：银行账户的「Aktif/Kapalı」、客户的「Aktif/Pasif」、律师的在职状态、收支记录的「Beklemede/Tahsil Edildi」、垫付款的「Açık/Mahsup Edildi」都是**取值**不是**流程**，改成 `select` 之后首页只剩 Duruşma / Zamanlanmış İş / Dava Dosyası / Muhabir Avukat 四块，一个金额、一个财务实体都没有。
5. **文档管理由「有上传控件」变成「有真文件」**。`file` 列从来播不出种子（页面上永远演示不了下载）。`validation.remoteOrigins` 让服务端接受 https 地址而不是字节，于是十条 `Belge` 各带一份可访问的 PDF（`dummy.pdf` / `sample.pdf` / `pdf-test.pdf` / `dictionary.pdf`，逐个 `curl` 验过 200），belge 页面上每张卡片都有文件名与「Görüntüle」。表单里的真 `file` 选择器不变。

## 仍未拿满的

- **D1.1 0.6 / D1.4 0.6**（与上一轮同）。请求逐字要「一张带绿色圆形图标的单一指标卡」和「卡 → 日历 → 左右两列（听证会 | 任务）、桌面端永不上下堆叠」。渲染器的 Dashboard 是「每个 metric 一块瓦片 → 待办面板 → 经营日历」，三个指标是对的（Aktif Davalar 8 / Toplam Görevler 11 / Yaklaşan Duruşmalar 6，且都带 `query` 口径），版式不是。这是一份请求的逐字版式口味，不为它改首页骨架。
- **D1.14 0.85**：案件表单有文件号（自动编号 `DVA-2026-0001`）、法院、部门、阶段、案号、判决号、授权书、对方律师及其电话；「当事人角色」在 `Taraf` 子表上而不是案件表单里的一列——因为一个案件有多个原告与多个被告，角色是每个当事人的属性。
- **D3.1 / D6.2 0.85**：多对多用「案件 → 当事人子表」表达，没有联结表。语料里没有第二份请求点名联结表，这个技能也只有子表一种表达。
- **D1.10 0.85**：见上，缺「预测」。

## 本轮修的通用缺陷（三处，各带 A/B 与测试）

### 1. 种子重述把作者手写的语义值翻掉（`no-code/dajgo-nocode/scripts/fixtures.mjs` `reconcileFilteredRollups`）

带 `where` 的 `rollup` 要在演示数据上看得出「过滤过」，所以播种器会重述子行的那一列。原来的判据是**每个父行都要有算数的和不算数的各一条**，无条件把每组的第一行写成 `passing`、最后一行写成 `failing`——父多子少时几乎翻遍整表。

- 实测（本轮产物，8 个客户 × 4 个带 `where` 的合计 × 20 条手写流水）：**5 处被改写**。一笔「Aydın İnşaat vekâlet ücreti birinci taksit」（律师费收入，2026-03-05，已收）被写成 **Gider**，一张「İptal edilen bilirkişi avans faturası」（已作废的鉴定预付发票）被写成 **Gelir**，另有三处 `durum` 被翻。产品的「Gelirler ve Tahsilat」页里躺着支出，月度盈利报表 2026-03 印着「Gelir ₺0 / Gider ₺85.000」。
- 判据改成与同文件里 `reconcileHoppedRollup` 那一半对齐（它一直是这么写的）：**每个父行至少有一条算数的**（否则那一列每行都空），**整份语料至少有一条不算数的**（否则过滤器看不出来）。这正是 round-14 的未修积压第 1 条写下的结论。
- A/B（同一份 `plan.mjs`、同一条 `fixtures --apply --reviewed`）：修前 20 条流水里 5 条与作者写的不一致；修后 **20/20 逐字一致**，报表 2026-03 恢复成「Gelir ₺85.000」。
- 测试：`no-code/dajgo-nocode/tests/filtered-rollup-both-sides.test.mjs` —— 原来那条钉住旧判据的 `每个父行都拿到一条算数的和一条不算数的` 改写成 **`缺算数行的父行被补上，已经齐的父行一个字不动`**（断言 `restated === 1`，并断言本来就齐的那一组两行原样留着），另新增 **`全都算数时翻出一条被排除的，且不让任何父行变空`** 守住互补的那一半。11 条全绿。

### 2. 行为探针给闭集列加唯一化后缀（`assets/manus-web-dev/scripts/compile-database-provider.mjs`）

一条复合 `unique`（`["dava", "rol", "sira"]`）说的是**元组**唯一，而每一个被点名的列都会走到唯一化那一支——其中 `rol` 是个 `select`。生成的测试写 `"rol": "Davacı" + probeSuffix()`，服务端按契约拒：`Taraf Rolü mevcut seçeneklerden biri değil`，`verify` 的 `product-tests` 门整份红，红的是生成器不是产品。与同一处已有的两条豁免（`validation.pattern`、日期标识）同形：**一个列的类型装不下的值不是探针，是一次拒绝**。闭集列现在原样取样。
- 测试：`new-sKills/tests/generated-probe-values-obey-field-types.test.mjs` 新增 `a closed-option column named in a composite unique keeps its option verbatim`。

### 3. `requiresChildren: {min: 2}` 生成两条一模一样的子记录（同一文件）

补完第 2 条之后 `product-tests` 仍红，换了一句话：`Aynı dosyada aynı rol için bu sıra numarası zaten kullanılıyor.`——两条子记录连 `sira` 都一样，撞在产品自己的 `unique` 上。文本列由 `probeSuffix` 每次取新值、闭集列按定义不能变，能变的是数值列：把 `unique` 里点名的数值列按序号抬一格，并且**替换**掉 `payloadFor` 写的那一行（同名键写两遍的对象字面量在更严的 TypeScript 配置下是 `ts(1117)`）。
- A/B：修前 `product-tests` fail（两条 400），修后 `verify` ok，生成的两条子记录是 `sira: 1` 与 `sira: 2`。
- 测试：同文件新增 `two required children differ in the numeric column their unique rule names`（含「同名键只写一遍」的断言）。

## 报告而未修

- **首页「待办与风险」面板不读 `view.entities`**（`action-queue-band.tsx`）。这是刻意的（注释里有它自己的实测依据：一份 HR 首页漏掉了通知与请假），但它的代价是**一份点名「首页不许出现 X」的请求没有任何声明位可以说这句话**。本轮的绕法是把不是流程的取值不要声明成状态机——可行，但那是把版式约束伪装成领域建模。若语料里出现第二份这样的请求，值得给 Dashboard 加一个「只用本页声明的实体」的开关。
- **工作流 `values` 里的 `$record.<field>` 不做串内插值**。`"baslik": "Belge talebi: $record.dosyaNo"` 原样落到页面上（实测：任务标题印成 `Belge talebi: $record.dosyaNo`）。`reminders` 那一族用的是 `{{field}}`，两套写法不通用，而 `payload-help` 只说「`$record.<field>` 是可用的替换」，没说它只能整值替换。本轮改成整值 `"$record.dosyaNo"`，标题即文件号。

## 实测证据（节选）

四角色（浏览器 `/login` 登录 + API 探针，40 条零失配）：

| 角色 | 落点 | 导航 | 财务深链 |
|---|---|---|---|
| `yonetici_avukat`（eval.role1） | `/dashboard` | 22 | 全部可开 |
| `finans_sorumlusu` | `/davalar` | 14（含全部财务） | 全部可开 |
| `kidemsiz_avukat` | `/dashboard` | 14（无财务） | `Erişim yok` ×3 |
| `sekreter` | `/dashboard` | 14（无财务） | `Erişim yok` ×3 |

```
kidemsiz / sekreter 读 FinansKaydi / BankaHesabi / MasrafAvans → 403 Role is not allowed to read …
kidemsiz 读 Musteri → 200，但服务端只发非财务列（无 toplamFatura / tahsilEdilen / kalanBakiye）
finans   读 Musteri → 200，三列俱全
同一案件加 2 个 Davacı + 2 个 Davalı → davaciSayisi=2 davaliSayisi=2
同一 (dosya, rol, sıra) 再加一个 → 409 Aynı dosyada aynı rol için bu sıra numarası zaten kullanılıyor.
无当事人的案件推进 → 400 Dava Dosyası cannot move to Yargılama yet — Dava Tarafı: 0/2
有当事人的案件推进 → 200，读回 Yargılama
不填判决号推到 Karar → 403 Transition required field is missing: kararNo
Dava 上按「Belge Talebi Görevi Oluştur」→ 200，新建任务 DVA-2026-0001，指派给该案责任律师
kidemsiz 建收入记录 → 403；finans 建 → 200
MasrafAvans 金额 -100 → 400 Tutar 0 değerinden küçük olamaz；金额 0 → 400（业务规则原句）
银行账户回读：açılış 185.000 + gelen 512.000 − giden 305.600 = güncel 391.400
2000 条压测：写入 0 失败，list Gorev(2016) 83ms、list Dava 5ms、检索 68ms
```

## 内部门与最终分

`verify` ok；`smoke` **8 过 2 跳**（跳的是被引用完整性拒绝的删除，与 round-15 同一条约定）；`judge --url` **96**（mean 99、0 weak、0 disqualifying、对比度 belowAA=0、200% 缩放 24 视图零横向滚动）；自写探针 **40 条零失配**。

| | D0 | D1 | D2 | D3 | D4 | D5 | D6 | D8 | Quality | **Final** |
|---|---|---|---|---|---|---|---|---|---|---|
| Round 14（修复后） | 1.0 | 0.880 | 0.88 | 0.925 | 0.85 | 0.925 | 0.90 | 0.86 | 0.889 | **7.82** |
| Round 29（本轮） | 1.0 | 0.927 | 0.88 | 0.925 | 0.90 | 1.00 | 0.95 | 0.865 | 0.917 | **8.49** |

D2 没有涨：`judge` 在 **compactMobile（320px）** 上把 `/belgeler` 判了一条 `overflow major`——文书卡片一行是「缩略图 + 文件名 + 三个土耳其语按钮」，量到 386px。这一行的宽度在 `record-cards.tsx` 里是按 **390px** 逐像素调过的（注释里有那次测量的全部算术），把文件名的 `max-w-[14rem]` 再压或给动作组加 `flex-wrap` 都会推翻那次测量，而出厂的 416 个包没有一个会给 `file` 列播种（这一页有文件名可量，正是因为本轮用 `remoteOrigins` 播了真文件）。所以按「不为一道题改渲染器」记着不动，D2.3 / D2.5 各记 0.85。
