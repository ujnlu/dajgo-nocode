import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSemanticProofLedger } from '../scripts/lib/semantic-proof.mjs';

// 契约里过滤器那一列叫 `filterFields`(`shipped-contract.mjs` 与 `open-shell.mjs` 都只写这个
// 拼法),而这条判据从前只读 `view.filters` —— 一个没有任何编译器会写出来的键。后果不是漏判
// 少数视图,而是「按 X 筛选」这一族需求**永远**无法被证明:作者把 filterFields 声明得再全,
// 判据照旧落到 needs-ai,`judge --business` 再把整份交付判成 disqualified。
const requirements = [{
  id: 'r-filter',
  source: 'user',
  text: '招标机会列表支持按关键词过滤',
  contractKeys: ['entity:Opportunity', 'view:opportunities', 'field:Opportunity.keywords'],
}];

const app = filterKey => ({
  app: {
    entities: [{
      name: 'Opportunity',
      label: '招标机会',
      fields: [{ name: 'keywords', label: '关键词', type: 'text' }],
    }],
    views: [{
      id: 'opportunities', type: 'EntityList', entity: 'Opportunity',
      columns: ['keywords'], ...(filterKey ? { [filterKey]: ['keywords'] } : {}),
    }],
  },
});

// 反例换了一条：原来的反例是「同一个视图、`keywords` 在 columns 里、只是没声明
// filterFields」——而渲染器在那种情况下**确实**会过滤它。`entity-list-view.tsx` 里
// `const searchable = true`，`const searchFields = lookup?.fields ?? columnFields.map(f => f.name)`，
// 搜索框的占位符自己写着「在本页字段中搜索」。实测（产品管理系统，声明列含 stockCode/name/
// purchasePrice/saleStatus）：输入 `XLRP` 命中 1 条、`产品3` 1 条、`2830` 1 条、`在售` 1 条、
// `ZZZNOPE` 0 条并出空态 —— 四个列都在过滤。
//
// 所以「没声明 filterFields」不是这条判据的反例，「这一列压根不在这个面上」才是。
// 上面两条正向断言（声明了 filterFields 算数、旧拼法 filters 也算数）原样保留。
const appWithoutColumn = () => ({
  app: {
    entities: [{
      name: 'Opportunity',
      label: '招标机会',
      fields: [
        { name: 'keywords', label: '关键词', type: 'text' },
        { name: 'title', label: '标题', type: 'text' },
      ],
    }],
    views: [{ id: 'opportunities', type: 'EntityList', entity: 'Opportunity', columns: ['title'] }],
  },
});

test('a declared filterFields column satisfies the filter proof the contract actually compiles', () => {
  const undeclared = buildSemanticProofLedger(requirements, appWithoutColumn(), {});
  assert.match(undeclared.requirements[0].reason ?? '', /is not a filter on a related view/u);

  const declared = buildSemanticProofLedger(requirements, app('filterFields'), {});
  assert.ok(!/is not a filter on a related view/u.test(declared.requirements[0].reason ?? ''), declared.requirements[0].reason);
});

test('the legacy `filters` spelling on an older run root still counts', () => {
  const legacy = buildSemanticProofLedger(requirements, app('filters'), {});
  assert.ok(!/is not a filter on a related view/u.test(legacy.requirements[0].reason ?? ''), legacy.requirements[0].reason);
});

// 中文没有词边界:锚点可选时,`{2,24}` 会从「筛选」往左吞掉整句散文,抽出来的「字段短语」
// 是一句话,对不上任何字段,于是这条需求进 needs-ai,`judge --business` 判 disqualified。
test('an unanchored Chinese sentence is not read as a field phrase', () => {
  const requirements = [{
    id: 'r-prose', source: 'user',
    text: '管理员（Admin）：负责为每个客户配置招标搜索过滤规则，包括关键词、州、模态等',
    contractKeys: ['entity:Region', 'view:regions'],
  }];
  const definition = { app: {
    entities: [{ name: 'Region', label: '公司配置', fields: [{ name: 'keywords', label: '关键词', type: 'text' }] }],
    views: [{ id: 'regions', type: 'EntityList', entity: 'Region', columns: ['keywords'], filterFields: ['keywords'] }],
  } };
  const ledger = buildSemanticProofLedger(requirements, definition, {});
  assert.ok(
    !/does not map to a declared field/u.test(ledger.requirements[0].reason ?? ''),
    ledger.requirements[0].reason,
  );
});

// 锚点在后的语序 ——「过滤（按州、关键词）」—— 是中文请求里同样常见的写法,必须仍然抽得出来。
test('a trailing 按 anchor still yields the field phrases it names', () => {
  const requirements = [{
    id: 'r-anchor', source: 'user',
    text: '招标机会展示：搜索过滤（按州、关键词、模态）',
    contractKeys: ['entity:Opportunity', 'view:opportunities'],
  }];
  const definition = { app: {
    entities: [{ name: 'Opportunity', label: '招标机会', fields: [{ name: 'uf', label: '州', type: 'text' }] }],
    views: [{ id: 'opportunities', type: 'EntityList', entity: 'Opportunity', columns: ['uf'] }],
  } };
  const ledger = buildSemanticProofLedger(requirements, definition, {});
  assert.match(ledger.requirements[0].reason ?? '', /"关键词"|"模态"/u);
});

// 「包含市镇、水道、年份、观测者、描述、附件等字段，数据继续丰富地图字段和可筛选数据」——
// 字段清单和「可筛选」写在同一句里,判据便要求每个被点名的字段都是筛选器,而附件是一个
// data URL,没有渲染器会把它画成下拉筛选。这类列跳过筛选判据;文本列照旧要求。
test('a media-typed field named beside 可筛选 is not required to be a filter, a text field still is', () => {
  const requirements = [{
    id: 'r-media', source: 'user',
    text: '观测记录包含市镇、附件等字段，数据继续丰富可筛选数据',
    contractKeys: ['entity:Observation', 'view:observations', 'field:Observation.attachment', 'field:Observation.commune'],
  }];
  const definition = (filters, columns) => ({ app: {
    entities: [{ name: 'Observation', label: '观测记录', fields: [
      { name: 'commune', label: '市镇', type: 'text' },
      { name: 'title', label: '标题', type: 'text' },
      { name: 'attachment', label: '附件', type: 'file' } ] }],
    views: [{ id: 'observations', type: 'EntityList', entity: 'Observation', columns, filterFields: filters }],
  } });
  const withCommune = buildSemanticProofLedger(requirements, definition(['commune'], ['commune']), {});
  assert.ok(!/attachment is not a filter/u.test(withCommune.requirements[0].reason ?? ''), withCommune.requirements[0].reason);
  // 市镇既不是声明的筛选器也不在列里(列里只有标题):文本列照旧被要求。
  const withoutCommune = buildSemanticProofLedger(requirements, definition([], ['title']), {});
  assert.match(withoutCommune.requirements[0].reason ?? '', /Observation\.commune is not a filter on a related view/u);
});
