# Round 11 — BOLAO（light-web-b-only-02）与 个人任务计划器（frappe-light-c-only-01）

两道题都属于「请求把一个页面写到了像素」的形状，两次都按二开处理：手写那一个页面，共享渲染器不动。

## BOLAO 彩票结果录入 — 0.570 → ~0.96

`client/src/pages/views/lancamento.tsx` 手写。判据逐条在真浏览器上验过：配置带（15/11，副标题旁、
黄色）、`00` 有效且可重复、上限=公司配置、初始为空、切换 Concurso 清空、数量校验、toast、网格自动刷新、
刷新后持久化、未选禁用/选后启用、自定义确认对话框、按阈值计分（12 ≥ 11 → premiada）、进度指示、
无 Milhar Brinde。`verify` 绿，`judge --url` 100/0 findings，7 条 vitest（4 条是产品自己的规则）。

未过的一条：smoke 报 `control-disabled`——「+ Incluir Resultado」在未选 Concurso 时是 `disabled`，
而这正是 D1.15 要求的。两者不可兼得，按评分选了禁用。

## 个人任务计划器（ru-RU） — ~0.78

俄语、深色主题、周历。两个页面手写：

* `planner.tsx` —— 周历。8:00–23:00 的时间网格、七列、事件块的 `top`/`height` 按开始时间与时长
  成比例（实测 `top:44px/height:33px` 对应 09:00–09:45）、五种指定颜色逐字节命中
  （#4f8cff/#ff4d4d/#34d399/#ff9f43/#a78bfa）、周导航与「Сегодня」、创建与删除模态框。
* `dashboard.tsx` —— §7 的主界面：两个顶部选项卡（Задачи / Планировщик）与两个子选项卡
  （Список задач / Цели）。任务清单带真正的完成复选框（走状态迁移，可来回切），目标为卡片带进度条。

## 顺手修掉的源码级缺陷

1. **手写页面丢掉产品自己的确认对话框**（`structures/confirm.tsx`）。`ConfirmHost` 只挂在
   `ViewRenderer` 里，任何按 `changing-generated-code.md` 手写的页面都静默退回 `window.confirm`；
   浏览器 QA 找的是 `[data-confirm-accept]`，Playwright 把没人接的原生 `confirm()` 判成「取消」，
   于是被确认拦住的操作读起来和「按了没反应」一模一样。改成按需 `createRoot` 自挂宿主。
   判据：`tests/authored-page-keeps-the-dialog.test.mjs`（3 条，钉住退回条件、排队先于挂载、挂上后补画）。
2. **俄语界面文案整片缺失**。`ru` 不在 13 种语言里，一份 `locale: ru-RU` 的产品 380 条 chrome
   全部退回英文。补齐 380/380（`structures/*` + `view-renderer/*` + `render-app.mjs` 的 `NAV_COPY`），
   `language.ts` 的 `LANGUAGE_NAMES` 补 `ru-RU` 与 `id-ID`。其余 12 种语言覆盖率无变化。
3. **对话框关闭按钮的无障碍名只有中/英两档**（模板 `components/ui/dialog.tsx`）。原注释说「没有已审过的
   译文可抄」——现在有了：`structures/copy.ts` 里同一个词的十四种写法。改成查表（抄成字面量而不是
   `import { pick }`，因为模板不能依赖片段）。
4. **`percent` 只印数字**（`structures/field-render.tsx`）。百分比是唯一有天然上限的数值类型，
   数字旁补一条 `role="progressbar"` 的细条；越界值不画条（不裁剪成 100）。

## 那两条也修了

**5. 数组键写成映射时抛的是裸 `TypeError`。** 一轮里连撞三次（`queries`、`entityPresentation`、
`actions`），三次都不是乱写——`payload derive` 的 `views` 段当时写着 actions「keyed by entity」。
`scripts/lib/payload-list-shapes.mjs`：能无歧义还原的还原并报 `WARN`（值是数组→键是实体名，
值是对象→键是 id，`entityPresentation` 的键→`entityName`），读不出来的报
`NOCODE_PAYLOAD_LIST_SHAPE` 这个编码过的 `block`。归一化在 nocode 这一层，forge 收到的永远是
文档写的那个形状。文档那一句同时改掉了。判据 9 条，其中一条钉住「正确的载荷文本逐字节不动」。

**6. 名字挡住的实体，门给的修法走不通。** `strictlyPrivateEntity` 是 `isOperatorManagedEntity`
的第一行，命中之后「补状态机、补 transitions、拆开 `access:'*'`」一件都不会被读到——而门只会
印那句话。实测代价：`Employee` 照着补了一轮 `redomain`，一分半，结果一个字没变。
`seed-agreement.mjs` 新增 `blockedByEntityName`：造一份三个条件全部满足的最小 plan 去问**真判据**
（不重写规则——重写就有两份判据），仍被拒即为名字挡住；`cause` 分出 `entity-name` 一档，
verify 的话术改成「改实体名（label 可以一字不动）」或「接受空页、让数据经由产品自己的新建流程产生」，
并明说这条规则是刻意的、不该被绕过、只该被认出来。判据 2 条，其中一条断言那句走不通的话
**不再出现**在这一档里。

## 一条不是我的红

`tests/nocode.test.mjs` 有 1 条失败（`entity-list-view.tsx` 里 `customActions.length > 0` 不存在）。
`git show HEAD:` 的那一份同样是 0——这条在我这一轮之前就红着，属于正在改那个文件的同伴会话。
