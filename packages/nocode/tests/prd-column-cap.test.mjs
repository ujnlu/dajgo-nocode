// A column the server will not answer for.
//
// `manus-domain/router.ts` bounds the list query's search scope at `LIST_FIELD_LIMIT`
// columns. That bound used to be a zod `.max(16)`, so a View declaring a seventeenth
// column got a 400 on every list request it made: the page rendered no rows, no columns
// and no create control — and every static gate passed, because the contract is
// well-formed and the refusal happened at a layer none of them run.
//
// Measured on a real run: `Tenant` is a settings record with forty switch fields, its
// fallback View declared 39 columns, and browser QA reported that single mistake as 38
// `did not bind declared field` findings plus a missing mutation surface. Thirty-nine
// faces, one cause.
//
// Two things are pinned here, and the second is the one that outlives the first. The
// generators still cap their own column lists at the router's number rather than writing
// it down twice — that keeps a produced page searching every column it draws. And the
// router now *truncates* an over-long scope instead of refusing it, because the caps only
// bind the generators: a hand-written contract, or a surface that prepends the record's
// identity to a full column list (`agendaFieldsFor` + `primary`, on every calendar and
// timeline), reaches the limit with nothing in this file having a say. Losing the tail of
// a search scope costs a reader nothing they can see; refusing the read costs the page.

import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { prdEntities, prdStateMachines, prdSurfaces } from '../scripts/prd-payload.mjs';
import { sharedFile } from './paths.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

async function routerListFieldCap() {
  const candidates = [
    await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/router.ts'),
    path.resolve(here, '../dist/dajgo-nocode/vendor/dajgo-forge/assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/router.ts'),
  ];
  for (const candidate of candidates) {
    const source = await readFile(candidate, 'utf8').catch(() => null);
    if (source === null) continue;
    // Read off the constant rather than off the schema: the schema now carries two
    // numbers — the limit the scope is truncated to, and a payload guard an order of
    // magnitude above it — and a regex over `z.array(...).max(...)` would happily hand
    // back the wrong one. The failure stays silent in the useful direction: the test says
    // "no limit I can read" rather than agreeing with a number it never found.
    const match = /const LIST_FIELD_LIMIT = (\d+);/u.exec(source);
    assert.ok(match, `${candidate} no longer declares LIST_FIELD_LIMIT`);
    // And the mechanism, not just the number: over the limit the scope is cut down to it,
    // never refused. A `.max(LIST_FIELD_LIMIT)` here would satisfy every other assertion
    // in this file and put the 400 straight back.
    assert.match(source, /\.slice\(0, LIST_FIELD_LIMIT\)/u,
      `${candidate} bounds the list search scope without truncating it; a contract over `
        + 'the limit gets a 400 on every list request instead of a shorter search');
    assert.doesNotMatch(source, /fields:\s*z\.array\([^;]*?\)\.max\(LIST_FIELD_LIMIT\)/u,
      `${candidate} turned the truncation back into a refusal`);
    return Number(match[1]);
  }
  return null;
}

test('the declared cap is the number the server actually searches', async () => {
  const cap = await routerListFieldCap();
  if (cap === null) {
    // A shared-assets install without the adapter source. Skipping is right; asserting a
    // number nothing was read from would be worse than saying nothing.
    return;
  }
  const source = await readFile(path.resolve(here, '../scripts/prd-payload.mjs'), 'utf8');
  const declared = /const LIST_FIELDS_REQUEST_CAP = (\d+);/u.exec(source);
  assert.ok(declared, 'prd-payload no longer declares LIST_FIELDS_REQUEST_CAP');
  assert.equal(
    Number(declared[1]),
    cap,
    'the payload caps columns at a number the router does not search; a page over the '
      + "router's limit is searched on the first columns only, and the rest of what it "
      + 'draws cannot be found by typing into its own search box',
  );
});

// A settings entity: forty fields, no state machine, and no module page describing it, so
// it takes the synthesized path.
const PRD = `# 某系统 产品需求文档

## 4. 角色、职责与权限

| 角色 | 目标 | 职责 | 数据范围 |
|---|---|---|---|
| \`persona-admin\` · 管理员 | 配置 | 维护参数 | 全部 |

## 7. 核心实体与字段

### 租户业务参数 · \`entity-tenant-policy\`

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`门店名称\` | string | 是 | 否 | internal | 门店名称。 |
${Array.from({ length: 30 }, (_, index) => `| \`启用开关${index + 1}\` | string | 否 | 否 | internal | 开关。 |`).join('\n')}
`;

test('a View nobody described is capped where derive would have capped it', () => {
  const entities = prdEntities(PRD);
  const { views } = prdSurfaces(PRD, entities, new Set(['admin']), prdStateMachines(PRD));
  const view = views.find(candidate => candidate.entity === 'TenantPolicy');
  assert.ok(view, 'the entity still gets a surface');
  assert.equal(view.columns.length, 6, 'six, the same number `derive`\'s synthesizedColumns takes');
  // The identity leads, wherever it sat among the fields.
  assert.equal(view.columns[0], 'storeName');
});

test('no View may declare more columns than the server will answer for', () => {
  const entities = prdEntities(PRD);
  const { views } = prdSurfaces(PRD, entities, new Set(['admin']), prdStateMachines(PRD));
  for (const view of views) {
    assert.ok(
      (view.columns ?? []).length <= 16,
      `${view.id} declares ${(view.columns ?? []).length} columns; the router searches at most 16`,
    );
  }
});
