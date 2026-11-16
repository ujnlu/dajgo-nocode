// A search term the server will not answer for.
//
// The sibling of the column cap next door, and the same failure: `manusDomain.list` bounded
// its `query` with a zod `.max(200)`, so a term one character over took the rows, the
// columns and the create control off the page — a 400 on the only request the surface
// makes, reported to the reader as 「没有加载出来」. Nothing about the contract is wrong when
// this happens, so no static gate has anything to say about it.
//
// The two ends are pinned together here. The server truncates an over-long term instead of
// refusing it, and the boxes that reach the server carry the same bound as a `maxLength`,
// so the term a person can see and the term that was searched are the same string.
// Truncation is only honest while that holds: a term past the bound then comes from
// restored browser state or from a client that predates the cap, and a broader match beats
// a dead page.

import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { sharedFile } from './paths.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

// The fragments whose search box is answered by the server. `sidebar-nav.tsx` has one too,
// and it is deliberately absent: that box filters a list already in the browser and never
// reaches a procedure, so a bound on it would be an invention.
const SERVER_BACKED_SEARCH = [
  'structures/entity-list-view.tsx',
  'structures/entity-view-adapters.tsx',
  // 顶部工具层那个跨实体搜索框。它和上面两个一样把词发给 `manusDomain.list`，所以同一条
  // 上限对它同样是**服务端边界的声明**，而不是装饰 —— 少了它，读的人看着一个词、服务端搜的
  // 是被截断的另一个。这个名单是按文件枚举的，新文件不加进来就不会被量到。
  'structures/record-search.tsx',
];

async function routerSearchTermCap() {
  const candidates = [
    await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/router.ts'),
    path.resolve(here, '../dist/dajgo-nocode/vendor/dajgo-forge/assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/router.ts'),
  ];
  for (const candidate of candidates) {
    const source = await readFile(candidate, 'utf8').catch(() => null);
    if (source === null) continue;
    // Off the constant, not off the schema: the schema carries the payload guard as well,
    // and a regex over `z.string().max(...)` would hand back that one instead.
    const match = /const SEARCH_TERM_LIMIT = (\d+);/u.exec(source);
    assert.ok(match, `${candidate} no longer declares SEARCH_TERM_LIMIT`);
    // The mechanism rather than the number. `.max(SEARCH_TERM_LIMIT)` would satisfy every
    // other assertion in this file and put the 400 straight back.
    assert.match(source, /\.transform\(term => term\?\.slice\(0, SEARCH_TERM_LIMIT\)\)/u,
      `${candidate} bounds the search term without truncating it; a term over the limit `
        + 'gets a 400 on the whole list request instead of a shorter search');
    assert.doesNotMatch(source, /\.max\(SEARCH_TERM_LIMIT\)/u,
      `${candidate} turned the truncation back into a refusal`);
    // And that every procedure taking a term takes *this* one. The refusal lived in two
    // places — `list` and `query` — and fixing one of them leaves half the surfaces dead.
    assert.doesNotMatch(source, /query:\s*z\.string\(\)/u,
      `${candidate} still declares a search term inline; it bypasses SEARCH_TERM_LIMIT and `
        + 'refuses what the shared schema truncates');
    return Number(match[1]);
  }
  return null;
}

test('the server truncates an over-long search term instead of refusing the read', async () => {
  assert.notEqual(await routerSearchTermCap(), null,
    'no adapter source to read the search-term bound from');
});

test('every server-backed search box is bounded at the number the server searches', async () => {
  const cap = await routerSearchTermCap();
  if (cap === null) return;
  let boxes = 0;
  for (const fragment of SERVER_BACKED_SEARCH) {
    const file = path.resolve(here, '../template-fragment', fragment);
    const source = await readFile(file, 'utf8');
    // Every `<Input …>` in the file, so a box added later is measured rather than missed.
    for (const [index, chunk] of source.split('<Input').slice(1).entries()) {
      const props = chunk.split('/>')[0] ?? '';
      if (!/type="search"/u.test(props)) continue;
      boxes += 1;
      const bound = /maxLength=\{(\d+)\}/u.exec(props);
      assert.ok(bound,
        `${fragment}: search box #${index + 1} accepts a term longer than the server will `
          + 'answer for; over the bound the reader sees results for a term they cannot see');
      assert.equal(Number(bound[1]), cap,
        `${fragment}: search box #${index + 1} is bounded at ${bound[1]}, the server at ${cap}`);
    }
  }
  // The count itself: a refactor that renames the control would otherwise leave this test
  // green over zero boxes.
  assert.ok(boxes >= 5, `only ${boxes} server-backed search boxes found; the fragments had 5`);
});

// The other renderer draws its own search box, and it is server-backed for the same reason:
// `buildListQueryInput` hands the typed term to `manusDomain.list`. Its navigation search
// is not covered here and should not be — that one filters an array already in the browser.
test('the contract renderer bounds the search box it generates', async () => {
  const cap = await routerSearchTermCap();
  if (cap === null) return;
  const source = await readFile(await sharedFile('scripts/compile-contract-app.mjs'), 'utf8');
  const generated = source.split('<input data-search-target="view-results-')[1];
  assert.ok(generated, 'compile-contract-app no longer generates the view search input');
  const props = generated.split('/>')[0] ?? '';
  const bound = /maxLength=\{(\d+)\}/u.exec(props);
  assert.ok(bound,
    'the generated view search input accepts a term longer than the server will answer for');
  assert.equal(Number(bound[1]), cap,
    `the generated search box is bounded at ${bound[1]}, the server at ${cap}`);
  // The term is what reaches the procedure, so the box and the input builder have to agree
  // that it is the same string: a builder that padded or wrapped it would put the request
  // back over the bound with the box looking correct.
  assert.match(source, /const normalizedQuery = query\.trim\(\);/u,
    'buildListQueryInput no longer sends the typed term as-is; re-check it against the cap');
});
