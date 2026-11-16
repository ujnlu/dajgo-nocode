# Readable Field Boundary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 所有公共记录响应过滤敏感及无读取权限字段，登录口令的读取保护与空白编辑行为保持一致。

**Architecture:** 保留当前权限、账号识别和汇总能力，修复 `withRollups` 的无汇总返回分支。公共读取与输入归一化共用有效敏感字段集合：显式敏感字段，加上账号实体实际用于登录的口令字段。PRD 解析补齐现有登录识别词汇，不增加模型调用。

**Tech Stack:** Node.js built-in test runner / SQLite, TypeScript provider adapter, JavaScript PRD compiler.

## Global Constraints

- 用户已于本轮明确回复“修”，批准此前“统一读取过滤＋统一口令保护”方案。
- 延续当前 `use-no-code` 工作区，不覆盖已有 Dialog/PDF 或另一任务的通知权限修改；不新建分支，不提交或推送。
- 只做本地工程验证；不上传或运行正式评测，不改评分标准，不宣称分数达标。
- 保留创建时一次性口令交付、重置、登录、行级权限和汇总后公式；不强制添加汇总，不删除功能。
- 无新增生产依赖或模型调用；测试使用独立临时数据目录。

## Task 1: 真实读取路径与口令编辑回归

**Files:** Create `new-sKills/tests/read-field-boundary-behaviour.test.mjs`.

**Interfaces:** 使用现有 `adapter-resolver.mjs`、`compileDomainPlan`、可替换的源码 fixture `domainPlan`、真实 `domainRepository.create/list/get/update/runQuery` 和 SQLite。本测试进程使用独立 fixture，每个测试清空自己的数据库；不替换权限或过滤函数。

- [x] 创建合成契约，覆盖普通实体与汇总实体、显式敏感字段、禁读字段、公开字段、账号 subject；使用真实数据库创建记录。
- [x] 对 create/list/get/update 返回执行 `assert.equal(Object.hasOwn(row, secret), false)`，对成员禁读字段执行同样断言；确认管理员仍可读非敏感金额，成员仍可读已授权字段。
- [x] 有汇总案例创建子记录，断言结果为真实计数，汇总后的公式仍正确；无汇总案例与它共用权限断言。
- [x] 未声明 sensitive 的账号口令仍不可读回；创建 `_initialPassword` 正确，仅出现一次；通过真实存储值验证登录与重置。
- [x] 空字符串、null、undefined 编辑不覆盖已有口令；非账号同名普通字段保持契约语义。
- [x] 运行 `node --test new-sKills/tests/read-field-boundary-behaviour.test.mjs`，记录失败断言，排除夹具错误。

## Task 2: 修复公共读取出口及有效敏感字段集合

**Files:** Modify `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts`.

**Interfaces:** 新增私有 `sensitiveFieldNamesFor(entity: DomainEntity): string[]`，由 `projectReadableRecord` 与 `normalizeData` 共用，复用现有 `passcodeFieldOf`。

- [x] 增加以下私有函数，并替换两个显式敏感集合的构造：

```ts
function sensitiveFieldNamesFor(entity: DomainEntity): string[] {
  const passcode = accountSubjectEntityNames(domainPlan).has(entity.name)
    ? passcodeFieldOf(entity) : null;
  return entity.fields
    .filter(field => field.sensitive === true || field.name === passcode)
    .map(field => field.name);
}
```

- [x] 将内部计算移入私有 `calculateRollups(entityName, stored, published)`，`withRollups` 统一执行 `calculateRollups(...).map(record => projectReadableRecord(record, entityName, actor))`；无汇总时不重算公式。该拆分同时保留声明查询所需内部操作数。
- [x] 重跑 Task 1；再运行现有字段权限、账号、适配器行为、原子写入测试。

## Task 3: PRD 口令标记一致性

**Files:** Create `no-code/dajgo-nocode/tests/prd-credential-fields.test.mjs`; modify `no-code/dajgo-nocode/scripts/prd-payload.mjs`.

**Interfaces:** `prdEntities(text)` 产生字段；使用现有 `passcodeFieldOf` 对照登录识别，仍以源字段名称及标签判断。

- [x] 覆盖 password、initialPassword、loginPasscode、passwd、pwd、密码、密碼、登录口令，以及 phone、postalCode、description 等非口令反例。
- [x] 对敏感例执行 `assert.equal(field.sensitive, true)`，反例执行 `assert.notEqual(field.sensitive, true)`；先运行并确认缺失词汇导致失败。
- [x] 现有 credential 正则补充 `passcode|pwd|密碼|口令`，不扩大登录识别范围。
- [x] 重跑新测试和 PRD 回归。

## Task 4: 集成、复核与交付

- [x] 将既有临时 HTTP 夹具的缺陷诊断断言改为正确授权断言，再检查生产模式账号创建、登录、读取、停用、重置和退出，以及普通/汇总表过滤。
- [x] 运行根目录、forge、nocode 的完整工程测试；若其他任务并发修改，记录验证基准和未覆盖限制。
- [x] 检查 diff，只保留通用修复，无行业名、题号或评分阈值进入实现。
- [x] 重建 nocode 包，确认归档包含新实现，记录 SHA-256 和测试结果，更新交接证据。
- [x] 长期任务无增量即停止；本任务原 goal 仍为 blocked，不用虚假的“分数达标”把它标为完成。

## 复核补充：固定查询与最终过滤的顺序（已完成）

- [x] 新增普通 / 汇总表的固定内部字段 where/sort 回归，先观察两项失败。
- [x] `repository.ts` 中 `readableStoredRecords(entityName, actor)` 共用行权限和列表排序；`runQuery` 在已授权内部记录上执行固定查询，自由搜索仍先投影。
- [x] `contract-runtime.ts` 的 `executeDeclaredQuery(plan, queryId, records, projectRecord?)` 新增可选投影回调，固定筛选和排序之后、返回记录及聚合计算之前执行；旧三参数调用保持原行为。
- [x] 覆盖隐藏字段自由搜索、禁读金额聚合、可读金额聚合、管理员授权金额、无权限角色；最终新增 41/41 通过，独立复核 P2 关闭。
- [x] 最终根目录 1374、forge 1043、nocode 1723 通过；nocode 原有 4 跳过。最终包及 SHA-256 见 `docs/nocode-evaluation-evidence-2026-09-03.md`。

本轮修复已收尾。保持当前分支和未提交修改，不新建正式评测、PR 或重复长期任务。
