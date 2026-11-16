# Record PDF Pagination Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复记录 PDF 的静默截断、长文本重叠和 Unicode 画布缩成单页的问题。

**Architecture:** 在现有 `record-pdf.ts` 内按实际字宽换行、按行高分页；嵌入字体与浏览器画布使用同一布局规则。画布尺寸固定为 A4 比例，每页单独嵌入，不缩小整份记录。

**Tech Stack:** TypeScript、现有 pdf-lib/fontkit、浏览器 Canvas、Node 内置测试。

## Global Constraints

- 用户已同意方案；短记录保持单页，长记录完整分页，字段之间不得重叠。
- 保留中文导出、字体子集嵌入、现有下载命名与能力开关；不增加生产依赖或模型调用。
- 不包含题号、行业答案或评分阈值；不执行正式评测、不自评分。
- 只做本地工程验证，保留工作区已有修改，不提交、不推送。

## Task 1: 修复与工程回归（紧密耦合，本地顺序执行）

- [x] 在 `tests/record-pdf.test.mjs` 补充短记录、100 字段、跨页长段落、长连续字符串、显式换行、Unicode 字体及画布分页的失败回归。
- [x] 运行定向测试，记录修复前失败；替身测试明确只验证布局调用，不冒充真实 PDF。
- [x] 在 `template-fragment/structures/record-pdf.ts` 实现共享测量换行/分页，保留 API 与下载入口。
- [x] 重跑定向测试；真实 pdf-lib 生成短记录、长记录、长段落 PDF，核对文本、页数、页面边界并渲染检查。
- [x] 用本地浏览器夹具验证真实 Unicode Canvas 路径与输出 PDF，保留可重复的工程检查入口。
- [x] 代码复核、相关类型检查、根目录与 nocode 全量回归；构建独立 ZIP，核对包内源码与摘要。
- [x] 更新 `docs/nocode-evaluation-evidence-2026-09-03.md`，区分已修复、历史证据和未验证范围。

结果：10 项 PDF 定向回归通过；8 份真实 PDF 共 18 页通过相应内容/边界与图片检查。
根测试 1374 通过，nocode 1710 通过、4 跳过；严格 TypeScript 检查 0 diagnostics。
复核中发现的控制字符兼容与标准字体 kerning 测量差异均已补反例并修正。
最终安装包摘要与边界说明记录于交接文档；没有正式评测、评分或提交推送。
