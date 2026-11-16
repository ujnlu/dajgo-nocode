# Round 30 · light-web-c-only-02 Il Navigliaccio 餐厅网站

- 运行根：`/home/ubuntu/lhs/dajago/justice-apps/jt-navigliaccio`；分支 `justice-navigliaccio`；盲测；it-IT
- 结果：**3.59 / 10**；judge --url 97；smoke 10/11
- 墙钟：brief 05:28:26 → URL_READY 05:32:45（**4.3 min**，含一次字体栈重跑）

## 扣分项与归因

营销落地站的条目几乎全是结构件：全屏 hero 背景照 + 暗色叠层、滚动变色导航、关于我们段、体验三列、瀑布流+灯箱、评论滑块、CTA 区块、Google Maps、页脚、动画。nocode 的 toc 落地页只有「标题 + 副标题 + 两个按钮 + 实体卡片区」，其余每条 0–0.6。可表达的部分（菜单分类无价格、指定菜品、评论、预订表单、联系信息）都到位。

## 本轮修的通用缺陷

1. **生成的公开提交表单在非英文语言下印中文「提交X」**（`create-vite-app.mjs` `ensurePublicSubmissionSurfaces`）。it-IT 站首屏主按钮、顶部导航、页面标题都是「提交Recensione」。改为按 locale 查表（it/pt/es/fr/de/nl/da/ja/ko/tr/ru/ar + zh/zh-TW），未知语言回落英文、永远不回落中文；描述文案同表。测试 `public-submission-form-locale.test.mjs`（2/2）。实测：重渲染后标题「Invia Recensione」。
2. **`STRICTLY_PRIVATE_ENTITY` 的 `cart` 吃掉 carta/cartera**：下一题（葡语纪念站）的「Carta para Jupter」被当作购物车拒绝播种；意大利/西班牙餐厅的 `La Carta`（菜单）同理。改 `cart(?![ae])`，ShoppingCart/CartItem 不受影响；两处副本（governance + demo-fixtures）同改，测试补在 public-catalogue-literal-read.test.mjs。

## 载荷要点

- `visualSystem.typography` 的 family 必须是完整字体栈（`"Inter"` 裸名在 verify 的 visual-theme 门被拒，derive 不拦）。
- Reservation 按规则 empty-state（访客提交的交易记录），staff 列表开局为空，靠 smoke/探针的匿名创建填。
