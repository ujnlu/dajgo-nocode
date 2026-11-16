# dajgo-nocode

**用于快速生成复杂业务应用的 Agent Skill。** `dajgo-nocode` 面向多角色、多实体和多阶段流程。把业务规则写进同一份契约，即可生成界面、API 和持久化运行时，并用验收结果核对规则是否落地。

在支持 Skill 的环境中，可加载 [SKILL.md](packages/nocode/SKILL.md) 调用生成流程。项目预置了 Codex、Claude Code、Verdent 和 Dajgo 的安装路径，也可直接通过 Node.js 命令行运行 `nocode.mjs`。

## 内置的复杂业务能力

- **状态机。** 声明每次流转的源状态、目标状态、可执行角色和必填字段。界面展示当前可用的操作，服务端在写入前校验这一步是否合法，并保存流转历史。
- **多实体事务与计算。** 支持主记录和多条明细一起提交，可在同一事务中执行契约声明的明细数量和金额一致性校验。公式和跨记录汇总由运行时计算。
- **细粒度权限。** 按角色限制可执行的操作、可读写的字段和可访问的数据范围。页面消费同一份授权声明，服务端独立校验每次请求。
- **交付验收。** 静态检查覆盖构建、路由和数据，浏览器冒烟可抽样验证授权、表单操作与跨会话读回。交付报告记录通过、失败及未覆盖的范围。

## 技术原理

```mermaid
flowchart LR
    A["业务需求"] --> B["Skill 分析范围与交付方式"]
    B --> C["行业包或自定义业务契约"]
    C --> D["Forge 编译运行时、API 与客户端契约"]
    D --> E["ViewRenderer 渲染页面和操作"]
    E --> F["演示数据、预览与验收"]
```

1. **Skill 编排生成流程。** `brief` 分析需求范围并匹配行业包，`delivery` 记录交付方式。行业包覆盖不足时，`derive` 接收自定义契约，描述实体、字段、关系、角色、状态流转、页面和导航。
2. **Forge 编译业务契约。** 在服务端交付流程中，`scaffold` 将契约编译为服务端数据计划、tRPC API 和客户端契约。服务端运行时负责持久化、字段校验、授权和状态流转，默认本地预览使用 SQLite。
3. **通用渲染器生成界面。** `ViewRenderer` 根据客户端契约选择列表、表单、看板或日历等页面结构，并绑定字段、数据和操作。视图共用业务组件和交互逻辑，由契约决定各页面展示哪些数据、允许哪些操作。
4. **生成后验收。** `fixtures` 创建并校验演示记录，`verify` 检查类型、构建、路由和数据，`smoke` 抽样执行实际浏览器操作。交付说明会记录已验证的行为及其范围。

复杂度主要体现在业务契约中。新增实体、角色或状态时，表单、鉴权和数据读写沿用既有实现。模型集中处理业务建模，Forge 与通用渲染器复用已实现的运行时和组件，因此复杂流程也能快速生成，并沿同一份契约追查问题。

## 仓库结构

| 目录 | 职责 |
| --- | --- |
| [packages/nocode](packages/nocode) | 生成流程、页面渲染、种子数据和验收 |
| [packages/forge](packages/forge) | 业务契约编译、应用脚手架和应用模板 |
| [packages/shared](packages/shared) | 行业包、组件、数据库适配器和生成脚本 |
| [tests](tests) 和 [bench](bench) | 跨模块回归测试和评测 |

源码来自 `dajgo-app-template` 的 `use-no-code` 分支，基准提交为 `a11facddf1b49bfd966b5635b140049157a2066e`。

## 开发和打包

需要 Node.js 22.13 及以上版本、npm、`zip` 和 `unzip`。生成应用时可以使用 pnpm 安装其依赖。走浏览器验收时，机器上需要 Chrome 或 Chromium。

```sh
npm ci
npm ci --prefix packages/shared
npm test
npm run build
```

`npm run build` 生成 `packages/nocode/dist/dajgo-nocode.zip` 和对应的 SHA-256 校验文件。ZIP 内含 Forge、所需共享文件及锁定版本的 Playwright。解压后运行 `node dajgo-nocode/nocode.mjs doctor` 检查环境，再按 [生成流程](packages/nocode/SKILL.md) 试用。

如需运行依赖实际应用的 No-Code 行为测试，将 `NOCODE_TSX_RUNTIME` 指向一个已生成且已安装依赖的应用目录。
