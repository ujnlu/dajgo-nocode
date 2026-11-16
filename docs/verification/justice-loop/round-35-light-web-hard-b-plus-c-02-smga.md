# Round 35 · light-web-hard-b-plus-c-02 SMGA 洪水观测互动地图（自评 ≈0.47；无技能改动）

> **结论**：地图闭环跑通 —— SMGA 边界多边形、观测点按状态/市镇上色并在 `clusterThreshold: 4` 下聚合、三张筛选清单（市镇 / 水道·区域 / 年份）各自带观测计数、访客提交入「À vérifier」由管理侧发布、匿名观测只写「Anonyme」。verify ok、smoke **9/10**（1 条 skip 是引用完整性拒绝删除，规则正确）、judge --url **97**（四视口）、judge --business 75（3 条 needs-ai）。按冻结标准自评 **≈0.47**。
>
> 本轮没有新的技能修复：上一轮（round-34）刚修的地图控件与图表格式化在这道题上直接受益，两张地图页只剩「字号档位」一条 minor。

## 时间线（T0 = brief）

| 环节 | 时刻 | 结果 |
|---|---|---|
| brief → delivery → 载荷（6 实体，fr-FR）→ derive → scaffold | T0+2m | scaffold 首次被 preflight 拦：`REQUIREMENT_INTERACTION_GAP`（载荷没有 actions），加「Publier sur la carte」动作后过 |
| 种子 → apply → verify | T0+9m | 四次返工：缺「Rejetée」态记录、两条水道除名字外全同、`observerLabel` 与 `observerName` 5/7 重复、`photo` 列全空 |
| 测试改为自建数据 → redomain | T0+9m | vitest 跑在空库上，验收测试不能依赖种子 |
| smoke / judge --url / judge --business / handover | 62s / 40s / 3s / 0s | 9/10 / 97 / 75（绑收据后 needs-ai 11 → 3）/ 2 账号 |

## 验收测试（4/4，全部自建数据）

1. **市镇合并**：`Saint-Béat` 与 `Saint-Béat Lez` 归一为 `Saint-Béat-Lez`，第二个名字被拒而不是生成重复项；大小写/变体（`saint beat`、`estenos`）同样去重。合并键去掉重音与非字母数字后比较。
2. **匿名**：匿名观测存的就是「Anonyme」——**不落**用户填的姓名。把名字存下来只在界面上藏起来，是一句假的匿名承诺；地图也只需读一列。
3. **访客提交**：表单说自己是「Publiée / Import historique」也没用，服务端把状态压回「À vérifier」、来源压成「Saisie visiteur」；访客读不到未发布的观测，也推不动状态；管理侧发布后访客立刻读得到。
4. **三张筛选清单与边界**：市镇/水道/年份各自的观测计数随新观测增长；边界是 5 个顶点的 Polygon，地图画得出。

## 按标准自评

- D1 ≈ 0.58（12.2/21）：全中 —— 边界显示、标记渲染、姓名/匿名、聚合（阈值 4）、提交表单、提交入库、标记出现、筛选清单更新、市镇归一无重复、三张下拉筛选、黄金流程；部分 —— 导入历史观测（0.5，有导入批次实体与状态机，没有真的 CSV/JSON 解析）、导入后标记出现（0.6）、附件可访问（0.4，存的是文件引用不是二进制）；缺 —— 从「Observatoire des crues」子页面抓取区域/市镇/洪水日期（两条）、区域下拉合并三类来源（0.3，只有预定义与访客两类）。
- Quality ≈ 0.82：D2 0.8、D3 0.8（提取容错无从谈起）、D4 0.9、D5 0.85、D6 0.7、D8 0.78。
- Final ≈ 0.58 × 0.82 × 1 ≈ **0.47**。天花板：抓取外部子页面与真实附件上传是这道题的另一半分。

## 契约层结论

- **载荷一个 `actions` 都没有时，scaffold 会被 forge 的 preflight 拦**（`REQUIREMENT_INTERACTION_GAP`）：请求里任何一句被判成命令的 leaf 都无处可绑。写一个产品真的要执行的动作即可，别放占位符。
- **验收测试跑在空库上**：`vitest` 起的是干净数据库，种子行一条都没有。断言必须自建数据；「种子里应该有 3 条」这种写法在 verify 里必红，而单独用 tsx 探针跑却通过 —— 两者不是同一个库。
- 夹具质量门会同时看「两条记录除标识外完全相同」和「一个值被抄进两列」。后者的正解常常不是改种子，而是**少一列**：`observerLabel` 与 `observerName` 本就是同一件事。
