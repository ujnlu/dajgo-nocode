# dajgo-nocode

**用于快速生成复杂业务应用的 Agent Skill。** `dajgo-nocode` 面向多角色、多实体和多阶段流程。把业务规则写进同一份契约，即可生成界面、API 和持久化运行时，并用验收结果核对规则是否落地。

同一份安装包可在 Codex、Claude Code 和 Verdent 中作为 Skill 使用，也可通过 Node.js 独立运行。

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

## 安装与调用

### 准备安装包

从 GitHub Releases 下载 [dajgo-nocode.zip](https://github.com/ujnlu/dajgo-nocode/releases/latest/download/dajgo-nocode.zip) 和 [SHA-256 校验文件](https://github.com/ujnlu/dajgo-nocode/releases/latest/download/dajgo-nocode.zip.sha256)。使用有仓库访问权限的 GitHub 账号登录后下载。

把两个文件放在同一目录，在解压前运行 `shasum -a 256 -c dajgo-nocode.zip.sha256` 校验。也可以按下方步骤从源码构建。解压后保留整个 `dajgo-nocode/` 目录，其中包含 Skill 定义、CLI、Forge 和运行所需的共享资源。

### 在 Codex、Claude Code 或 Verdent 中使用

| 环境 | 用户级安装目录 | 调用方式 |
| --- | --- | --- |
| Codex | `~/.agents/skills/` | 在输入框中用 `$` 选择 `dajgo-nocode`，或者在 Codex CLI 运行 `/skills` 后选中它，再输入需求。 |
| Claude Code | `~/.claude/skills/` | 在本地会话输入 `/dajgo-nocode`，后面可接需求。 |
| Verdent | `~/.verdent/skills/` | 在对话中输入 `@dajgo-nocode`，后面接需求。也可打开「Settings → Skills → Import Skill」导入整个目录或 ZIP。 |

安装时选择一行对应的目录，然后将完整安装包解压进去。下面的安装命令默认使用 Codex 的目录。请把 `archive` 改成实际的 ZIP 路径。升级时，先将旧版目录移出 Skill 搜索路径作为备份，再解压新版。

```sh
archive="/path/to/dajgo-nocode.zip"
install_parent="$HOME/.agents/skills"

mkdir -p "$install_parent"
unzip -q "$archive" -d "$install_parent"
node "$install_parent/dajgo-nocode/nocode.mjs" doctor
```

Codex 使用 `~/.agents/skills/` 时，请在调用提示中同时指定 `SKILL_ROOT=$HOME/.agents/skills/dajgo-nocode`，让当前安装包定位到自己的 CLI。通过终端启动 Codex 时，也可执行 `SKILL_ROOT="$HOME/.agents/skills/dajgo-nocode" codex`。当前安装包会自动检查 `~/.codex/skills/dajgo-nocode/`，已有可用安装可以继续沿用该目录。

选中 Skill 后，用一句话说明需求即可开始。

> 使用 dajgo-nocode 帮我生成一个餐饮系统。

平台细节见 [Codex Skills 指南](https://learn.chatgpt.com/docs/build-skills)、[Claude Code Skills 指南](https://code.claude.com/docs/en/skills)和 [Verdent Skills 指南](https://www.verdent.ai/docs/verdent-manager/core-features/skills)。

### 独立命令行

将 ZIP 解压到自选目录，通过 Node.js 调用。例如将工具安装到 `~/.local/share/dajgo/`，然后运行自检并查看命令列表。

```sh
archive="/path/to/dajgo-nocode.zip"
install_parent="$HOME/.local/share/dajgo"

mkdir -p "$install_parent"
unzip -q "$archive" -d "$install_parent"
NOCODE="$install_parent/dajgo-nocode/nocode.mjs"
node "$NOCODE" doctor
node "$NOCODE" --help
```

将需求写入文件，指定输出目录，再运行 `brief` 和 `delivery`。

```sh
APP="$PWD/generated-run"
REQUEST="$PWD/requirements.md"

node "$NOCODE" brief "$APP" --prompt-stdin < "$REQUEST"
node "$NOCODE" delivery "$APP" --accept-draft
```

上面的 `--accept-draft` 适用于默认服务端交付。需要自主确认交付方式时，先运行 `delivery "$APP"` 获取草稿，再用 `delivery "$APP" --file decision.json` 保存声明。行业包覆盖不足时，通过 `payload derive` 查看契约格式，再运行 `node "$NOCODE" derive "$APP" --stdin < domain.json`。生成交付流程依次使用 `scaffold`、`fixtures --apply`、`preview`、`verify`、`smoke --url` 和 `handover`。命令参数可通过 `node "$NOCODE" <命令> --help` 查看。完整步骤见 [SKILL.md](packages/nocode/SKILL.md)。

## 仓库结构

| 目录 | 职责 |
| --- | --- |
| [packages/nocode](packages/nocode) | 生成流程、页面渲染、种子数据和验收 |
| [packages/forge](packages/forge) | 业务契约编译、应用脚手架和应用模板 |
| [packages/shared](packages/shared) | 行业包、组件、数据库适配器和生成脚本 |
| [tests](tests) 和 [bench](bench) | 跨模块回归测试和评测 |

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
