// 视图自己声明的 CRUD 动词也是一次交互，也该有一个契约键。
//
// `REQUIREMENT_INTERACTION_GAP` 要的是一个 `action:` 或 `workflow:` 键。而 `action:` 键
// 从前只从 `app.actions` 里出，视图的 `actions: ["create"]` 不产生任何键。于是一句最普通的
//
//   「添加产品：用户进入产品添加页面，按顺序填写表单各字段，上传多张图片，点击添加图标按钮保存产品」
//
// —— 分类为 `action-workflow`、绑到 `view:product-form` 和 `entity:Product` 上 ——
// 找不到任何可映射的键，**直接阻断 scaffold**（实测原话：
// `REQUIREMENT_INTERACTION_GAP: explicit PRD leaf prompt-bf5359f9cb72 needs an
// action:* or workflow:* contract mapping`），而那个视图明明写着 `actions: ["create"]`，
// 服务端实现了它，页面上真的有那个按钮。
//
// 唯一的出路曾经是去 payload 顶层补一个 `{id, entity, type:"create_record"}`，而
// `customActionsFor` 用 `!CRUD_VERB_ACTION_TYPES.has(action.type)` **有意不画它**
// —— 视图自己的 create 控件就是它的界面。作者于是被逼着声明一个渲染器保证不会画的东西，
// 换来一条「named action X is not offered by a related view」，再由 `judge --business`
// 判 disqualified。一条闸门制造出来的死声明。
//
// 加一族契约键要改三处（[[contract-projection-is-an-allowlist]]）：
//   1. `sync-implementation-coverage.mjs` —— manifest，门读的 `known` 来自它；
//   2. `selection-draft.mjs` —— 候选表，映射器只能从这里挑；
//   3. 这里 `contractIndex.exists` —— 结构存在性。
// 少了第三处的代价实测过：键映射得上、却被判「contract keys are missing」，
// 同一个产品 needs-ai 从 1 涨到 30，30 条全是 `contract keys are missing: action:Product.create`。
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSemanticProofLedger } from '../scripts/lib/semantic-proof.mjs';
import { pathToFileURL } from 'node:url';
import { sharedFile } from './paths.mjs';

// 按技能自己的解析层取，不按开发检出的相对路径拼 —— `paths.mjs` 顶上写了理由：
// `../../assets/...` 在仓库里对，在装好的包里全错（那份文件在 `vendor/dajgo-forge/` 下面）。
const { createImplementationCoverageManifest } = await import(
  pathToFileURL(await sharedFile('scripts', 'sync-implementation-coverage.mjs')).href);

const CONTRACT = {
  app: {
    entities: [{
      name: 'Product', label: '产品',
      fields: [{ name: 'name', label: '产品名称', type: 'text' }],
    }],
    views: [
      { id: 'product-form', type: 'EntityForm', entity: 'Product', actions: ['create'] },
      { id: 'dashboard', type: 'EntityList', entity: 'Product', columns: ['name'], actions: ['update', 'delete'] },
    ],
    roles: { operator: { entities: { Product: { read: true, create: true, update: true, delete: true } } } },
  },
};

test('manifest 为视图声明的每个 CRUD 动词发一个 action: 键', () => {
  const keys = createImplementationCoverageManifest(CONTRACT).requirements.map(row => row.key);
  assert.ok(keys.includes('action:Product.create'), keys.filter(k => k.startsWith('action:')).join(','));
  assert.ok(keys.includes('action:Product.update'));
  assert.ok(keys.includes('action:Product.delete'));
});

test('没声明的动词不发键 —— 这不是给每个实体发全套 CRUD', () => {
  const readOnly = {
    app: {
      ...CONTRACT.app,
      views: [{ id: 'chart', type: 'ChartView', entity: 'Product', columns: ['name'] }],
    },
  };
  const keys = createImplementationCoverageManifest(readOnly).requirements.map(row => row.key);
  assert.equal(keys.filter(key => key.startsWith('action:Product.')).length, 0,
    '一个只读的 ChartView 不该长出 create 键');
});

test('结构存在性认得这族键 —— 第三处', () => {
  const row = buildSemanticProofLedger([{
    id: 'prompt-aaaaaaaaaaaa', source: 'user',
    text: '添加产品：用户进入产品添加页面，点击添加图标按钮保存产品',
    contractKeys: ['view:product-form', 'entity:Product', 'action:Product.create'],
  }], CONTRACT, {}).requirements[0];
  assert.doesNotMatch(String(row.reason ?? ''), /contract keys are missing/u, row.reason);
});

test('实体或动词对不上时仍然报缺失 —— 不能变成一律放行', () => {
  const row = buildSemanticProofLedger([{
    id: 'prompt-bbbbbbbbbbbb', source: 'user',
    text: '归档产品',
    contractKeys: ['view:dashboard', 'entity:Product', 'action:Product.archive'],
  }], CONTRACT, {}).requirements[0];
  assert.match(String(row.reason ?? ''), /contract keys are missing/u);
  const wrongEntity = buildSemanticProofLedger([{
    id: 'prompt-cccccccccccc', source: 'user',
    text: '新建订单',
    contractKeys: ['view:dashboard', 'entity:Product', 'action:Order.create'],
  }], CONTRACT, {}).requirements[0];
  assert.match(String(wrongEntity.reason ?? ''), /contract keys are missing/u);
});

// 断言型的键不能拿来凑唯一性。
//
// `diversifyRequirementMappings` 是为「两条叶子映射塌成同一个签名」准备的
// （REQUIREMENT_SOURCE_COLLAPSE），它拿池子里第一个没用过的键去补位。对一个 `field:` 或
// `navigation:` 键来说这是无害的冗余 —— 但 `action:<Entity>.create` 说的是「这条需求是关于
// 新建 Product 的」。当填充用它，需求追踪里就多出一条**假的**证据。
//
// 实测（产品管理系统，63 条需求，用管线自己的动词表判对错）：
//   这族键加进来之前     23 条带 action 键，**0** 条动词对不上
//   加进来、没有这道防护  31 条带 action 键，**24** 条对不上
//     （「页面不包含搜索框」被标成 create，「页面不显示…标题文字」被标成 delete）
//   加上这道防护后        9 条带 action 键，**0** 条对不上
// 证明数字变好而证据变假，是比不改更坏的结果。
test('视图 CRUD 键不会被当成唯一性填充塞给无关需求', async () => {
  const { suggestRequirementContractKeys } = await import(
    pathToFileURL(await sharedFile('scripts', 'selection-draft.mjs')).href);
  // 两条文本几乎一样的叶子会塌成同一个签名，逼消歧循环去补键。
  const leaves = [
    { id: 'prompt-dddddddddddd', kind: 'surface-capability', decision: 'accepted', text: '页面不包含搜索框' },
    { id: 'prompt-eeeeeeeeeeee', kind: 'surface-capability', decision: 'accepted', text: '页面不包含搜索框与筛选' },
    { id: 'prompt-ffffffffffff', kind: 'surface-capability', decision: 'accepted', text: '页面不包含搜索框与排序' },
  ];
  const mapped = suggestRequirementContractKeys(leaves, CONTRACT);
  for (const row of mapped) {
    const crud = (row.contractKeys ?? []).filter(key => /^action:Product\.(?:create|update|delete)$/u.test(key));
    assert.deepEqual(crud, [], `「${row.text}」不该被标成 ${crud.join(',')}：${JSON.stringify(row.contractKeys)}`);
  }
});

test('真正说了这个动词的需求照旧拿得到键 —— 防护不能把它也挡掉', async () => {
  const { suggestRequirementContractKeys } = await import(
    pathToFileURL(await sharedFile('scripts', 'selection-draft.mjs')).href);
  const [row] = suggestRequirementContractKeys([{
    id: 'prompt-111111111111', kind: 'action-workflow', decision: 'accepted',
    text: '添加产品：用户进入产品添加页面，按顺序填写表单各字段，点击添加图标按钮保存产品',
  }], CONTRACT);
  assert.ok((row.contractKeys ?? []).includes('action:Product.create'),
    JSON.stringify(row.contractKeys));
});
