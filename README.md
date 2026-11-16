# dajgo-nocode

从业务需求生成可运行的 Web 应用。这个仓库包含 No-Code CLI、Forge 编译器和两者共用的运行时素材。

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
