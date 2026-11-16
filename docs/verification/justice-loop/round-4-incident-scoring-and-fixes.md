# Round-4 · 事件管理系统（ar-SA）实测评分与泛化修复

> 与同目录 `round-4-frappe-light-b-only-01-incident.md` 是并行的两份记录（同伴会话在跑同一题）。
> 本文只记**我这一次运行的打点、评分与由它引出的源码修复**。

## 打点：瓶颈是模型回合，不是命令

| 阶段 | 耗时 |
|---|---:|
| 命令合计 | **3 分 31 秒** |
| `verify` | 57.6s（命令里最慢） |
| `smoke` | 58.1s |
| `scaffold` / `redomain` | 14–19s |
| `brief` / `derive` / `fixtures` / `preview` | 均 < 15s |
| **模型回合** | **32 分 49 秒（91%）** |

`derive` 被门拦了 5 次（交付决定、状态极性、§7 视图、译文键名、BCP-47 标签），每次都要我重写 payload。
**超出 30 分钟预算的部分全在这里，不在命令。**

## 评分（inspector 的 `Final = D1 × Quality × D0`）

| | 修复前 | 修复后 |
|---|---:|---:|
| D1（16 条等权） | 0.784 | 0.784 |
| Quality | 0.730 | 0.765 |
| D0 | 0.95 | **1.00** |
| **Final** | **0.544** | **0.599** |

未达 0.75。缺口在 D1 的附件/处理证明/实时通知（各 0.6）与 D3 的「无 app 级关键路径测试」（0.6）。

## 由这一跑引出的两条泛化修复

### 1. 自动补出的视图标题只会说中英两种语言

`generic-surface-completion.mjs` 的 `managementTitle` 只有两条分支：标签含汉字后缀「管理」，
其余一律拼英文 `Management`。一个 `locale: ar-SA` 的产品因此在导航上印出
**「المواقع Management」**——阿拉伯语产品名里嵌英文词，而没有任何门读导航标题的语言。

改为按 `contract.app.locale` 取词，位置也跟着语言走（阿语/罗曼语族前置、中日韩土后置），
词表对齐渲染器 `pick()` 的 13 个 locale。

**修的过程本身有一条教训**：第一版把「locale 缺席」也退成英文，于是一个不带 locale 的
中文契约从「服务请求管理」变成「服务请求 Management」——**破坏了既有行为**。
我自己那条「老路径一字不变」的守门测试传了 locale，恰好绕过这一格。
现在 locale 认不出时把判断交还给标签的字符集，并补了三条覆盖 locale 缺席的断言。

### 2. 行级收窄声明了，而没有任何身份能满足它

新增 `NOCODE_SUBJECT_BINDING_MISSING`（`scripts/lib/subject-binding.mjs`）。

`record.<字段> == user.subjectId` 按 `actor.subjectId` / `actor.subjectIdentity` 比对
（`actor-subject.ts` 两个键都认，这一层是对的）。但这两个值只在**登录身份绑定到一条主体记录**
时才存在。缺了这一环，表达式对每一行都为假 —— **不是拒绝，是空列表**。

实测：四角色产品的三个评测账号登进去各看到 **0 条记录**，而授权写得完全正确，每一道静态门都绿着。

门只问一件事：声明了按主体收窄的角色，有没有一条路把身份绑上主体（角色的 `subject`，
或 `evalAccess.accounts[].subject`）。`fix` 里写死了**不许靠删收窄来让页面有内容** ——
那是把「只看自己的」换成「看所有人的」。

## 记录但未修的平台缺陷

- **`email` 类型的登录标识永远播不出值**：运行时侧已有兜底，`fixtures --apply` 走的计划侧
  （`fixtures.mjs` 的 `unconstrainedValueForField`）没有，且它拿不到 entity 上下文，
  要改签名链。当前只能让作者把列写成 `text`——那是绕过。
- **非拉丁语区没有种子词表**：生成器只有 zh/en，阿语产品的 fixture-quality 门直接 blocked，
  种子必须人工写。
- **`subject.roleField` 强制角色 id 等于该列的 option 值**：于是阿语产品的角色列
  存的是 `admin`/`security` 这类英文 slug，并直接印给读者。
- **端口段被 59 个两天前的残留 dev server 占满**，`preview` 直接失败。
  MASTER-TODO 的「清理已结束 App 的残留 dev server」从未实现。
