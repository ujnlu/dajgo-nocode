# Round 36 · light-web-c-only-05 · Super Feirão Limpa Pátio（汽车促销落地页，pt-BR）— 6.5 / 10

盲跑 PRD（`temp/justice-run/blind/light-web-c-only-05__Super_Feir_o_-.md`），只用 `no-code/dajgo-nocode/nocode.mjs`；评分标准在 URL 出来之后才读。
运行根 `/home/ubuntu/lhs/jt-runs/feirao`，产物在 `runs/j36-super-feirao/`。

## 这题的形状与做法

一页 11 个区块的转化型落地页，PRD 把每一句文案都写死了。nocode 的 toC 落地页渲染器（`toc-landing-view.tsx` + `landing-plan.ts`）从两处取内容：**实体**（按标签/字段形状分成 catalogue / testimonial / faq / pricing / schedule / collects 区块）和 **View 的 `sections`**（pack 自己的逐字文案）。
6 个实体：Veiculo（车辆目录，带图与 FIPE 差价）、Beneficio（六个利益点）、Passo（四步 + 前后两步，走 TimelineView）、Depoimento（证言，label 带 testimonial 命中评价模式）、Pergunta（label 带 FAQ，渲染成手风琴）、Lead（线索表单 + 四步状态机）。
6 个逐字 section：hero（标题/副标题/5 个 ✅ bullets/3 个徽章/两个按钮文案）、stats（紧迫感四卡）、lead-form、features（Como Funciona 四步）、cta ×2（稀缺横幅、最终 CTA）。
`visualSystem` 写死红黑白灰（canvas #0d0d0f、accent #e10600），`support.feedback` 给全站浮动 WhatsApp 按钮。

**取证：44 条逐字文案，44 条在页**（`probe4.log`）。

## 载荷层的两套词汇（这题最花时间的一处）

`views[].sections` 在 payload 里用 **pack 的词**，在 contract 里用 **渲染器的词**，`open-shell.mjs` 逐键翻译：

| payload（pack 词） | contract（渲染器词） |
|---|---|
| `type` | `kind` |
| `actions: ['文案', …]` 或 `[{label}]` | `actionLabels` |

我先按 payload-help 之外的直觉写了 `kind` / `actionLabels`，两个键都被静默丢掉：`kind` 变 `null`（hero band 认不出来）、按钮文案整个消失。载荷帮助里没有 `sections` 这个键，两套词汇也没有文档。

## 技能侧改动（三处，通用，带测试）

`sections[].actionLabels` 早就投影进 `contract.ts`（`types.ts` 上写着「what a button should *say*」），而 `landing-plan.ts` 与 `toc-landing-view.tsx` 里一次都没读过它：

1. **DeclaredBand 画出声明的按钮文案** —— 目的地仍由消费者角色的授权解析（`actionView`），没有目的地就不画（拒绝惰性按钮）。第一个是主按钮，其余次按钮。
2. **hero band 的 items 与按钮不再被丢** —— `declaredContent` 过滤掉 hero band（它的标题替换页面自己的，这是对的），items 跟着一起没了；语料里 130 个 hero band 的 items 就是那份要约本身。现在 `heroCopy` 带上 items 与 actionLabels，hero 主/次按钮优先用 pack 写的文案。
3. **窄屏防御** —— hero items 用 `min-w-0 max-w-full break-words`，hero 标题加 `break-words`。

`tests/declared-band-action-labels.test.mjs` 四条源码断言，含「输入类型是 `ViewContract['sections']` 的结构副本，键要两边一起加」这条（漏了会让每个生成的 app 在 `tsc` 上红）。

## 四道门（最终，第 12 轮）

verify ok（42 proved / 7 needs-ai：配色、视觉元素、动效这类没有契约键的散文）· smoke ok 6/7 · judge --url 90（3 findings：320px 9px 溢出 major、两条移动端 CTA 竞争 minor）· judge --business 75 disqualified。

## 评分（rubric `product-ui-score 1.2.0`，21 条 D1 等权）

D0 = 1.0。D1 = 16.65/21 = 0.793：11 条 1.0（hero 标签/标题/副标题/bullets/两个按钮、三徽章、紧迫四卡、六利益卡、稀缺横幅、FAQ、最终 CTA、黄金流程）；0.85 ×3（hero 汽车背景与红光、四步时间线、三条证言）；0.6 ×2（logo 是首字母徽标、表单页字段多两个且提交按钮是 Salvar）；0.3 ×3（头部不透明变化、头部按钮文案、无 footer）；0（无倒计时）。
D2 0.721（无滚动动效/视差/倒计时动画，320px 溢出）· D3 0.85 · D4 0.925 · D5 1.0 · D6 0.65（主 CTA 指向站内表单而非 WhatsApp 群组外链）· D8 0.90 → Quality 0.823。
**Final = 0.793 × 0.823 = 0.653 → 6.5/10。**

## 天花板

倒计时、footer、滚动入场/视差、头部透明→实心切换都是落地页专属渲染，`toc-landing-view.tsx` 不画；主 CTA 指向外部 WhatsApp 群组也被渲染器的「CTA 目的地由授权解析」规则挡住（`support.feedback` 的 `url` 是唯一的外链出口，已用在浮动按钮上）。
