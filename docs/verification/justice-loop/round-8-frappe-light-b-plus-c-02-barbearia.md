# Round-8 · frappe-light-b-plus-c-02 Barbearia Imperial 在线预约

选题：B+C 一体 —— 公开预约页（无需登录）+ 密码保护的管理面板。第一次压 `PUBLIC_SURFACE_GAP`。

## 结果

| 门 | 结果 |
|---|---|
| `verify` | **ok** |
| `smoke` | **ok，8 过 1 跳** |
| `judge --business` | 75（6 条 needs-ai） |
| `judge --url` | **97**（24/24，只剩 2 条 hierarchy/minor） |
| 一次成功路径命令耗时 | **192 秒** |

URL：`http://127.0.0.1:4321`

夹具走了一次审校（AI 杠杆）：服务改成请求写死的 **Corte R$45 / Barba R$35 / Corte+Barba R$70**，
理发师改成真实姓名与接单时段。

## 最重要的发现：公开面在架构上不存在，而每一道门都是绿的

请求 §5 原话「公开预约页面：客户无需登录」。`brief` 也正确地报了
`PUBLIC_SURFACE_GAP`。我按语料惯例（**417 个包里 209 个**用 `visitor`）声明了
`defaultRole: "visitor"` + 访客读服务/理发师、建预约的授权。

**实测：匿名访客访问 `/`、`/book`、`/services`、`/barbers` 全部被弹到 `/sign-in`。**
而同一时刻 `verify` ok、`judge --business` 75、`judge --url` 97 —— 三道门全绿，
产品的核心需求不存在。

根因是「声明了 `evalAccess` ⇒ 整个产品在门后」这个假定，而**评测协议要求必须声明 `evalAccess`**。
两条撞在一起，B+C 产品的公开那一半就没了。语料标定：**12/101** 份请求描述了公开/免登录面。

## 我试着修了，然后回退了 —— 这是这一轮更重要的部分

按「只认契约声明过的约定匿名角色 id（visitor/guest/anonymous/public）」这条窄判据，
我依次改了三处并逐处实测：

1. `render-app.mjs` 的整站重定向 → 公开路径豁免。**实测通过**：四条公开路由不再跳转，
   `/dashboard` 仍然跳转。
2. `router.ts` 的 `actorFor`：`doorScope()==='all'` 时陌生人拿契约声明的公开角色而不是
   `__unauthenticated__`。**实测通过**：`/book` 出现真表单，`/services` 3 条，
   `/dashboard` 变成诚实的「无权访问」页。
3. `smoke.mjs` 的 `gatedRolesOfPlan`：把约定匿名角色当地板。**实测通过**，85 条相关测试全绿。

然后第四处又亮了：`signed-out-read-leak` —— 「/book rendered 1 mutation control」。
公开预约页的**全部意义**就是让陌生人写一条记录，而这道 D0 判据的模型是「有门 ⇒ 陌生人不能写」。

**在这里停手回退。** 理由不是修不动，是我已经为一个产品形态连改三处安全相关的判据、
第四处还要松，而这是一条会静默放开真实越权的路。四处都改完再没人复核，比不改更危险。

### 回退时踩到的坑，值得记

`git checkout -- <file>` 是从**索引**恢复的，而同伴的 `git add -A` 已经把我的改动收进索引 ——
所以它一处都没退掉（记忆里正好有这条警告，我还是用了）。改用按行定点删除之后又发现
`smoke.mjs` 的未提交改动是 **256+/17-**，而我只写了约 15 行 —— 里面全是同伴的工作，
**整份还原会毁掉它**。最后逐文件精确切除，事后核对：同伴那 256 行安全（已随
`046b6f0a` 进入 HEAD），三份文件与出厂代码逐字节一致，交付产物也重新 `render` 回出厂状态。

顺带一提，`046b6f0a` 的标题就是「…以及公开面建议补完」—— 同伴正在做同一件事。
更不该由我在深夜横插一手。

## 正确的修法（留给下一轮）

不要在四个执行点各松一次。**上游一处**就够：
一个契约声明了约定匿名角色时，门的档位应当编译成 `evalAccess.scope: 'elevated'` 而不是 `'all'`。
`smoke` 的 elevated 分支原话已经写着「everything below them is the floor a stranger
legitimately stands on」—— 客户端重定向、服务端 `actorFor`、`gatedRolesOfPlan`、
公开写入检查，四处都会自动落到正确的一侧。

---

## 后续：公开面修好了，而且**一行代码都没改**

回退之后重读同伴那条 `046b6f0a`（标题「…以及公开面建议补完」），发现他们已经把这件事做完了，
而且用的就是这道题的 `/book` 做实测。缺的两条建议正是我漏的：

1. **`audience` 必须是 `toc`** —— `domain-plan.mjs` 的 `hasPublicReader` 第一行就是
   `if (audience !== 'toc') return false`。门挡多宽（`evalAccess.scope`）由契约形状推导，
   而一个 `tob` 受众加一个 visitor 角色，推出来仍然是 `scope: "all"`，公开半边整个消失。
2. **可提交的公开面要 `create: true` 且不要 `read`** —— 给了 read 等于公开每个提交者的姓名电话。

所以正解是**改载荷**，不是松四道闸门。我回退得对。

### 改完之后的实测

| 路由 | 匿名访客所见 |
|---|---|
| `/` | 公开外壳，角色显示「访客」 |
| `/dashboard` | **7 字段预约表单 + 保存**（正是协议要的落点） |
| `/services` | 3 条服务（Corte R$45 / Barba R$35 / Corte+Barba R$70） |
| `/barbers` | 3 位理发师 |
| `/appointments` | **无权访问** —— 边界守住 |

编译出来的门：`evalAccess.scope: "elevated"`（此前是 `all`）。

`judge --url` **80 → 100**（28/28，零发现）。那 80 分全来自 `appointment-detail` 对访客
渲染 0 条 —— 是「可提交、不可读」的直接后果：陌生人本来就不该浏览别人的预约摘要，
所以那条导航改成 `roles: ["owner"]`。

### 两处仍开着，都不是我该动的

- **`smoke` 的 `signed-out-elevated-role`**：`elevated` 档把「评测账号点名的角色」都算作门后，
  而协议要求 `eval.role1（客户）` 也有账号 —— 于是「公开角色有一个账号」这件事被读成提权。
  产品是对的（公开浏览开着、`/appointments` 拦着），judge 也给了 100；
  smoke 的模型里没有「给公开角色发账号」这一格。留给判据的主人。
- **`verify` 的 `actions` 门**：`entity-list-view.tsx:793` 有一个 `action="read"` 的游离标记，
  不在 HEAD、在同伴的未暂存 diff 里（他们正在做「联系方式列渲染成可点动作」）。
