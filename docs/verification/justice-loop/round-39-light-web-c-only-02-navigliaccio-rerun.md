# Round 39 · light-web-c-only-02 Il Navigliaccio 重跑（3.59 → 4.6）

- 运行根：`/home/ubuntu/lhs/dajago/justice-apps/jt-navig2`；分支 `justice-navigliaccio`
- 结果：**4.6 / 10**（原 round-30 为 3.59）；judge --url 99；smoke 11/11
- 重跑原因：这道题同伴在 round-22 跑过（≈6.8），我 round-30 又跑了一次只得 3.59。同一渲染器差这么多，说明不是天花板，是我的做法。

## 我 round-30 漏了什么

| 条目 | round-30 | 本轮 | 差在哪 |
|---|---|---|---|
| 体验三列（D1.5） | 0 | 0.85 | 没建 `Esperienza` 实体。rubric 里的「三列体验」就是三条记录，建实体就有；我当时判成「渲染器没有这个结构件」 |
| 联系 + 地图（D1.10） | 0.3 | 0.85 | **不知道渲染器有 `Map` 视图**（MapLibre + `styleUrl` 底图 + GeoJSON）。建 `Sede` 实体、`geometry` 用 `valueTemplate` 从经纬度算出，地图就出来了 |
| 特色卡 / 画廊 / 转化路径 | 0.7 / 0.6 / 0.6 | 0.85 / 0.7 / 0.7 | 落地页按实体展开区块，多两个实体就多两段内容 |

教训：**rubric 里的「区块」在 nocode 里几乎都是「实体」**。落地页的区块是从实体推导的（`landing-plan.ts` 的 `LandingSection`），不是配置项——所以把请求里的每一类内容都建成实体，页面自然长出来。判「渲染器没有这个原语」之前先查一遍已有的视图类型。

## 本轮修的通用缺陷：地图首屏不框数据

`geographic-map-view.tsx`：建图的 effect 不依赖 `data`，`map.on('load')` 里那次 `fitBounds` 只在数据已经到达时有东西可框；数据晚一步到，`latest.current` 还是 null，`return` 之后没有任何地方再框一次，而数据到达的 effect 只换图层。结果是**首屏停在初始 center 的世界视图**，两个在 Binasco 的点根本看不见。

改法：数据到达的 effect 里补一次 `fitBounds`，用 `fitted` ref 保证只框第一次——否则轮询刷新会把读者自己缩放的视角抢回去。测试 `map-fits-late-data.test.mjs`（3/3）。

**A/B（同一 URL、同一份数据）**：改前 judge 96，`contatti` mobile 94（触控目标/小字都是地图控件在世界视图下的密度）；改后 judge **99**，contatti 全视口满分。

## 仍未得分

- 关于我们独立区块（D1.3 = 0）、页脚快速链接/营业时间/社交/法律（D1.11 = 0.3）、动画与滚动变色导航（D1.12 = 0.3）：这些确实是落地页结构件，渲染器没有。
- judge 截地图页时矢量瓦片常没渲染完，截图看着像空白——底图 URL 实测 200 可达，是取证时机问题，归 judge 车道。
