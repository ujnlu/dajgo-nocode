// 「查询 id 会被改名」不等于「下游会拒」——两个引用点的解析规则不一样。
//
// 判据从前只看 `queries[].id` 是不是 kebab,于是把 `id: "open_tickets"` + 视图
// `query: "open_tickets"` 报成 block。实跑下游(复刻 `derive-domain.mjs:3620` 的顺序:
// `normalizeContractEntries` → `assertQueryReferences`)证实它**不 throw** ——
// `assertQueryReferences` 对引用侧也补一次 `asciiSlug`,两边因此对得上,它还就地把
// `view.query` 改写成解析后的 id。一次假拒绝就是作者一次重来。
//
// 度量那一侧是另一回事,而且是真的:`open-shell.mjs` 的 `declaredMetricQuery` 只按字面比
// 编译后的名单,一次 slug 都不补。实测投影出来的 metric 是
// `{"label":…,"entity":…,"aggregate":"count"}` —— `query` 键整个消失,瓦片改数全表。
// 所以同一份载荷上:视图那一处不报,度量那一处照报。
//
// 下面两条「下游真实行为」的用例直接跑真函数,不读源码断言 —— 判据的正当性全压在它们身上。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { scratchDir } from './paths.mjs';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';
import { forgeRoot } from '../scripts/lib/assets.mjs';

// `forgeRoot()` 是 async 的 —— 装好的技能和仓库里的位置不一样,所以路径要问它,不能写死。
const contractCommands = async () =>
  import(pathToFileURL(path.join(await forgeRoot(), 'scripts/lib/contract-commands.mjs')).href);

async function root() {
  const dir = await scratchDir('nocode-queryid-resolves-');
  await mkdir(path.join(dir, 'forge'), { recursive: true });
  await writeFile(path.join(dir, 'forge/user-prompt.md'), '工单台，未处理工单要单独一页。');
  return dir;
}
const find = f => f.find(row => row.code === 'NOCODE_QUERY_ID_RENAMED_REFERENCE');

const base = {
  name: '工单台',
  entities: [{
    name: 'Ticket', label: '工单', primaryField: 'title',
    fields: [{ name: 'title', label: '标题', type: 'text', required: true }],
  }],
};

test('下游对「snake id + 同拼引用」不 throw，并就地把引用改写成解析后的 id', async () => {
  const { normalizeContractEntries, assertQueryReferences } = await contractCommands();
  const queries = normalizeContractEntries(
    'query', [{ id: 'open_tickets', label: '未处理', source: 'Ticket' }], new Set(['Ticket']), [],
  );
  assert.deepEqual(queries.map(query => query.id), ['open-tickets']);
  const views = [{ id: 'tickets', query: 'open_tickets' }];
  assert.doesNotThrow(() => assertQueryReferences(views, queries));
  assert.equal(views[0].query, 'open-tickets');
});

test('下游对「中文 id + 同拼引用」确实 throw —— 这一条必须留着', async () => {
  const { normalizeContractEntries, assertQueryReferences } = await contractCommands();
  const queries = normalizeContractEntries(
    'query', [{ id: '未处理工单', label: '未处理工单', source: 'Ticket' }], new Set(['Ticket']), [],
  );
  assert.throws(
    () => assertQueryReferences([{ id: 'tickets', query: '未处理工单' }], queries),
    /DERIVE_INVALID/u,
  );
});

test('snake_case 的查询 id 被同拼引用时不再报 —— 从前这是一次假拒绝', async () => {
  const payload = {
    ...base,
    queries: [{ id: 'open_tickets', label: '未处理', source: 'Ticket', where: 'record.title == "x"' }],
    views: [{ id: 'open', type: 'EntityList', entity: 'Ticket', query: 'open_tickets' }],
  };
  assert.equal(find(await derivePrecheck(await root(), JSON.stringify(payload))), undefined);
});

test('camelCase 的查询 id 被同拼引用时也不报', async () => {
  const payload = {
    ...base,
    queries: [{ id: 'openTickets', label: '未处理', source: 'Ticket', where: 'record.title == "x"' }],
    views: [{ id: 'open', type: 'EntityList', entity: 'Ticket', query: 'openTickets' }],
  };
  assert.equal(find(await derivePrecheck(await root(), JSON.stringify(payload))), undefined);
});

test('同一份载荷上，度量那一处照报 —— 它按字面比，slug 补不到它头上', async () => {
  const payload = {
    ...base,
    queries: [{ id: 'open_tickets', label: '未处理', source: 'Ticket', where: 'record.title == "x"' }],
    views: [
      { id: 'open', type: 'EntityList', entity: 'Ticket', query: 'open_tickets' },
      {
        id: 'dash', type: 'Dashboard', entities: ['Ticket'],
        metrics: [{ id: 'm1', label: '未处理数', entity: 'Ticket', aggregate: 'count', query: 'open_tickets' }],
      },
    ],
  };
  const finding = find(await derivePrecheck(await root(), JSON.stringify(payload)));
  assert.ok(finding, '度量侧的引用要报');
  assert.equal(finding.severity, 'block');
  assert.deepEqual(finding.queries[0].referencedBy, ['dash (metric m1)'],
    '只点名度量那一处；视图那一处已经解析得到，不该出现在名单里');
});

test('中文 id 的两处引用照旧都报 —— 视图侧 slug 之后仍然落不到', async () => {
  const payload = {
    ...base,
    queries: [{ id: '未处理工单', label: '未处理工单', source: 'Ticket', where: 'record.title == "x"' }],
    views: [
      { id: 'open', type: 'EntityList', entity: 'Ticket', query: '未处理工单' },
      {
        id: 'dash', type: 'Dashboard', entities: ['Ticket'],
        metrics: [{ id: 'm1', label: '未处理', entity: 'Ticket', aggregate: 'count', query: '未处理工单' }],
      },
    ],
  };
  const finding = find(await derivePrecheck(await root(), JSON.stringify(payload)));
  assert.ok(finding);
  assert.deepEqual(finding.queries[0].referencedBy, ['open', 'dash (metric m1)']);
});

test('引用谁都命不中（纯手误）不是这一条 —— 由 payload-shape 与 derive 各自说', async () => {
  const payload = {
    ...base,
    queries: [{ id: 'open_tickets', label: '未处理', source: 'Ticket', where: 'record.title == "x"' }],
    views: [{ id: 'open', type: 'EntityList', entity: 'Ticket', query: 'closed_tickets' }],
  };
  assert.equal(find(await derivePrecheck(await root(), JSON.stringify(payload))), undefined);
});

test('两个 id 编成同一个 slug 时，被挤到 `-2` 的那一个的引用要报', async () => {
  const payload = {
    ...base,
    queries: [
      { id: 'open-tickets', label: '未处理', source: 'Ticket', where: 'record.title == "x"' },
      { id: 'open_tickets', label: '未处理（旧）', source: 'Ticket', where: 'record.title == "y"' },
    ],
    // 引用写的是第二个查询的原名，而它编译后叫 `open-tickets-2`：`asciiSlug` 把它解析到
    // **第一个**查询上，指向的行从此是别人的。这一种只有复刻撞名规则才看得见。
    views: [{ id: 'legacy', type: 'EntityList', entity: 'Ticket',
      metrics: [{ id: 'm1', label: '旧数', entity: 'Ticket', aggregate: 'count', query: 'open_tickets' }] }],
  };
  const finding = find(await derivePrecheck(await root(), JSON.stringify(payload)));
  assert.ok(finding);
  assert.equal(finding.queries[0].query, 'open_tickets');
});
