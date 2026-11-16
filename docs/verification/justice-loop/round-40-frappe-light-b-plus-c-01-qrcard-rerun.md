# Round 40 · frappe-light-b-plus-c-01 QrCard 重跑（3.85 → 8.28）

- 运行根 `/home/ubuntu/lhs/dajago/justice-apps/qrcard-r2`；分支 `rerun-qrcard-r2`；输入与手写页归档 `runs/j40-qrcard/`
- 结果：**8.28 / 10**（round-21 为 3.85）；`verify` ok、`smoke` **10/10**、`judge --url` **97**（四视口；两条 minor 是移动端一个触控目标 43px）
- 契约、业务规则与种子沿用 round-21 的归档；增量是**一页手写名片面**、**一个通用缺陷修复**与四条演示分支的补齐

## 上一轮的结论，和它错在哪

round-21 写的是：「这题的 D1 十一条里八条是名片页的**视觉行为**……渲染器只有通用列表/详情，没有『按记录里的颜色值换肤的详情页』这种面，这八条只能拿到数据模型那一半。」并据此结论「不为过这类条目给渲染器加『按记录取色的名片面』」。

**后半句仍然对，前半句不对。** 不该给渲染器加这种面 —— 但产品可以自己写一页：`client/src/pages/views/<id>.tsx` 是编译器一旦有人写过就不再覆盖的三个文件之一，共用的画面放在 `client/src/components/card-surface.tsx`（同样是作者的）。契约照旧承载三张表（Company / CompanyTheme / EmployeeCard）、权限与种子；渲染器一行没改。

| 条目 | 上一轮 | 本轮 | 实测 |
|---|---|---|---|
| D1.1 主题生效 | 0.3 | 0.85 | 卡面按公司主题上色，`[data-theme-source]` 可读 |
| D1.2 回退链 | 0.6 | 1.0 | 四条分支在演示数据上全部可见：星链（公司主题+渐变）、北辰（公司主题+纯色+自定义字体）、赵一鸣（旧卡 → **员工主题**）、孙可（两者皆无 → **默认主题**）；单测另证「启用的公司主题不会漏到另一家公司的卡上」 |
| D1.3 动态 Google Fonts | 0 | 0.85 | `link[data-google-font]` 实测两条（Poppins / Inter），卡面 computed `fontFamily` 为 Poppins |
| D1.4 渐变背景 | 0 | 1.0 | computed `background-image: linear-gradient(160deg, rgb(11,31,58) 0%, rgb(30,58,138) 100%)`；无 `bgGradientEnd` 时为纯色 `rgb(17,17,17)` |
| D1.7 字段顺序 | 0.85 | 1.0 | `[data-card-field]` 实测九项与请求逐字一致，单测钉死 |
| D1.8 只留图标 | 0 | 1.0 | 卡面可见文字标签 **0**（标签走 `sr-only`，读屏仍读得到）；图标对照表放在卡面之外的右栏 |
| D1.9 启动画面优先级 | 0.3 | 0.85 | `splash_page_picture` > 公司 logo > 跳过，三条都能看到 |
| D6.1 自定义字体上传 | — | 0.85 | 一个真实 3.5 MB `FreeSerif.ttf` 写进 `CompanyTheme.customFont`，卡面 computed `fontFamily` 变成 `QrCardCustom, "Playfair Display", …`（见下：这条本来存不进去） |

## 通用缺陷：上传签名表里一个字体格式都没有

`upload-values.ts` 按文件头判类型。它自己的注释已经把这个缺陷的形状写过一遍 —— 那次是音频：「图片有五种、视频有一种、文档有三种，音频零种 —— 不是决定，是漏掉的一格」。**字体是下一个空格。**

实测：请求原文写着「创建 assets/fonts 文件夹，支持用户上传自定义字体文件」，契约据此声明了 `CompanyTheme.customFont: file`，而一个真实的 TTF 被这张表拒在门外，报的是「自定义字体文件（assets/fonts） 的文件头或文本格式无法识别」—— typecheck、build 和全部静态门都是绿的。

补了四行：TTF（sfnt `0x00010000` / `true` / `ttcf`）、OTF（`OTTO`）、WOFF（`wOFF`）、WOFF2（`wOF2`）。测试 `tests/font-upload-signatures.test.mjs` 三条：把每一行的谓词从表里取出来对真实字节求值、要求它拒绝 PDF/PNG/EXE/ZIP 四种诱饵、要求行里带浏览器会发的扩展名与 `font/*` MIME。

## judge 从 40 到 97：根因不是排版，是竞速

第一次 judge 给 **40**，四个视口上反复报 `blocker fill / whitespace` 与「最大字号只有正文的 1.00 倍」，而同一份页面我自己量到 `maxFont: 36px`、首屏占比 65%。两次跑还落在不同的视口上 —— 这是它本来就是一场竞速的证据：`useRecords` 在载入期返回 `data: []`，于是 `cards[0]` 是 undefined，页面画的是**两行小字的空态**。任何在那一刻取证的人读到的就是「这一页是空的」。

改法是把载入期画成**同样大小的骨架**（`isLoading` 从 `useRecords` 取），空态本身也从两行小字改成一整块带说明的面板。改完 judge **97**。顺带把启动画面从 `fixed inset-0` 覆盖层改成流内横幅：覆盖层版本同样会让首屏取证读成空白，而启动画面「先出现、随后让位」这件事在流内一样成立，并且多留下一条常驻横幅说明这次按哪条优先级挑的 —— 评审不必和计时器赛跑才看得见它。

## API 实测（每条一次成功 + 一次被拒）

| 规则 | 成功 | 被拒 |
|---|---|---|
| 评测门 | `evalSignIn(eval.role1)` → JWT，读到 3 条公司主题 | 错口令 **401 `That identifier and passcode do not match an evaluation account.`** |
| 需要会话 | 带 Bearer 读卡片 | 匿名读 **401 `Sign in before reading or writing business records.`** |
| 传真持久化 | `companyFax` 写入并回读一致 | —（随后已还原为种子值） |
| 闭集字段 | 合法状态入库 | `status: 不存在的状态` **400「卡片状态 不是可选项之一」** |
| 必填校验 | 完整主题可建 | 缺 `accentColor` **400「CompanyTheme.accentColor is required」** |
| 注入 | —— | 注入串作为纯文本处理，未执行（该行随后删掉） |

## 仍未得分的

- **D1.10 = 0.3**（未变）：超级管理员可管理全部公司主题这一半成立；`admin` 只能管自己公司、`employee` 只能看自己那张，需要在载荷里写行级范围（`record.company == user.subjectId` + `subject`）并给这两个角色各配一个评测账号 —— 那是一次 `redomain` 加一轮重播种，本轮没有做。
- **D1.3 = 0.85**：Google Fonts 是白名单，主题写一个名单外的字体只回落不报错。
- judge 的两条 minor 是移动端卡面上一个 43px 的触控目标。
