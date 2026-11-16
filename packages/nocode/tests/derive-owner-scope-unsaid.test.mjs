// 「PRD 说了每人只看自己的，推导出的契约里没有一处 `scope`，而 `derive` 一声不吭。」
//
// 上一条 lane 把 `scope: "own"` 的**编译与执行**做通了：契约里写了 `scope`，行级收窄就真的生效
// （读侧、写侧、create、delete、transition 全路径）。但被判 major 的那道题的契约里
// **压根没有 `scope: "own"` 这个声明**，于是两个不同角色读到同一 12 行报价存档，
// `identicalSets: true` —— 上一轮已经刻意把种子 `ownerId` 写成两个不同账号，仍读到同一 12 行，
// 所以「种子没区分所有者」这个解释被排除掉了。缺的是**声明**。
//
// 那道题的形状（`/tmp/nocode-r8-frappe-complex-03` 的 `final-app-definition.json`，逐字核对）：
//
//   实体 QuoteArchive：`ownerId` 是普通 `text`，**零个 relation 字段**
//   PRD 第 3 节：「报价存档仅属于创建者」
//   PRD 第 4 节：「**报价存档（Teklif Arşivim）**：仅Kurucu和Developer可见，个人报价存档」
//   角色 Kurucu / Developer：`access: "*"`，两个角色都没有显式的 QuoteArchive 授权
//
// 现有那条判据 `NOCODE_OWNERSHIP_SCOPE_MISSING`（`row-scope.mjs` + `derive-precheck.mjs`）
// 在这个形状上有**两处结构性盲区**，缺一处都足以让它沉默：
//
//  1. `unscopedReaders` 一开头就 `definition.access !== '*'` —— 把 `access: "*"` 的角色整个跳过。
//     注释写的理由是「一个身为管理员的角色不是在读别人的记录，是在读自己产品的记录」，
//     对**共享目录**是对的；对一条 PRD 明说「仅属于创建者」的实体是错的 ——
//     `access: "*"` 说的是「这个角色在每个实体上都有全部动词」，不是「这个角色可以看别人的私档」。
//     实测：那份真契约上 `unscopedReaders` 返回 Yönetici / Personel 两条，
//     **`QuoteArchive` 一次都没出现**（它只被那两个 `access:"*"` 的角色持有）。
//  2. `ownershipSentences` 的 `RESTRICTED` 要一个动词（查看/看到/浏览/访问/读取），
//     `PERSONAL_AREA` 要一个「个人区域/个人中心/我的X」的固定词。
//     「报价存档仅属于创建者」是**归属**句而不是**动作**句，两半都不命中。
//     实测：整份 PRD 跑下来只命中 1 句，是 `Bayi Müdürü和Çalışan仅可查看自己branch_id的活动`
//     —— 一条 branch 维度的句子，**不是**报价存档那条。
//
// 于是两个半判据同时沉默，一个「人人可见所有人报价」的应用被静默交付。
//
// 这一条修的是**可见性**，不是自动注入。三条理由，写在这里而不是汇报里，因为它是这个测试
// 断言什么的依据：
//
//   a. 这道题上自动注入**在形状上做不到**。`QuoteArchive` 零个 relation，`ownerId` 是
//      `text` —— 契约里没有任何一处形状说「这个文本列是个人」。要认出它只能靠
//      `ownerId|userId|createdBy` 这种字段名词表，而那正是被禁的东西，也正是这个仓库
//      翻过四次车的那种病（同一语义两份词表）。
//   b. 自动注入会把「读太多」换成「读不到」，那更惨。`scope: "own"` 比的是服务端 create 时
//      盖的 `_ownerId`；种子行的 `ownerId` 是 `system-initial-data`，注入之后列表**整个空掉**
//      —— 和 `read: "own"` 那个已知陷阱一模一样的失败形状，而且每一道静态门都是绿的。
//   c. 判据必须宁可漏报不可误报，所以下面第三个测试钉的是**共享目录类实体不得被误标**。

import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { scratchDir } from './paths.mjs';
import { entitiesRequestedPerPerson, ownershipSentences, unscopedReaders } from '../scripts/row-scope.mjs';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';

// 那道题的契约形状，逐字取自 `final-app-definition.json`（只留下与这条判据有关的部分）。
// 没有写死实体名/字段名到实现里 —— 这里是**测试数据**，实现读的是契约形状。
const DEALER_PAYLOAD = Object.freeze({
  entities: [
    // 共享目录：谁都该看得见每一行。它必须**不**被报出来。
    { name: 'Product', label: '商品', fields: [{ name: 'title', type: 'text' }] },
    { name: 'Bayi', label: '经销商', fields: [{ name: 'title', type: 'text' }] },
    // 人/账号表：四个角色的 `subject.entity`。
    {
      name: 'Personnel',
      label: '员工',
      fields: [
        { name: 'fullName', type: 'text' },
        { name: 'role', type: 'text' },
        { name: 'branch', type: 'relation', relation: 'Bayi', required: true },
      ],
    },
    // 出事的那一个：PRD 说「仅属于创建者」，契约把归属写成普通 text，零个 relation。
    {
      name: 'QuoteArchive',
      label: '报价存档',
      fields: [
        { name: 'quoteNumber', type: 'text', required: true },
        { name: 'quotedAmount', type: 'currency', required: true },
        { name: 'ownerId', label: '创建者', type: 'text', required: true },
      ],
    },
  ],
  roles: {
    defaultRole: 'Developer',
    roles: {
      // 两个 `access: "*"` 的角色，都没有显式的 QuoteArchive 授权 —— 这是第 1 处盲区。
      Developer: { label: 'Developer', access: '*', subject: { entity: 'Personnel', roleField: 'role', tenantField: 'branch' } },
      Kurucu: { label: 'Kurucu', access: '*', subject: { entity: 'Personnel', roleField: 'role', tenantField: 'branch' } },
      Yonetici: {
        label: 'Yönetici',
        subject: { entity: 'Personnel', roleField: 'role', tenantField: 'branch' },
        entities: { Product: { read: true }, Bayi: { read: true } },
      },
    },
  },
});

// PRD 的原话，两句都取自那份 `user-prompt.md`。
const DEALER_REQUEST = [
  '核心对象包括：用户、经销商（Bayi）、产品（Ürün）、销售（Satış）、报价存档（Teklif Arşivi）。',
  '用户属于某个经销商（branch_id），销售记录关联客户、产品和支付信息，报价存档仅属于创建者。',
  '- **报价存档（Teklif Arşivim）**：仅Kurucu和Developer可见，个人报价存档，包含新报价表单和报价列表。',
].join('\n');

// `derive` 读的是 `forge/user-prompt.md`（`brief` 写下的那份），所以这里造一个真根目录，
// 走的是与生产逐字相同的那条读取路径，而不是给 `derivePrecheck` 开一个测试专用入参。
async function rootWith(request) {
  const root = await scratchDir('nocode-owner-scope-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), request, 'utf8');
  return root;
}

const findingsFor = async (payload, request) => derivePrecheck(
  await rootWith(request),
  JSON.stringify(payload),
  { allowFieldLoss: true },
);

test('归属句：「报价存档仅属于创建者」必须被认成「每人只看自己的」', () => {
  // 旧判据在这一句上返回 0：`RESTRICTED` 要一个查看类动词，这一句只说归属。
  assert.ok(
    ownershipSentences('报价存档仅属于创建者').length > 0,
    '「X 仅属于创建者」是请求说「每人只看自己的」最直白的一种写法，'
    + '判成 0 句意味着判据只认动作句、不认归属句',
  );
  // 「个人报价存档」这种「个人 + 名词」的写法同样是这个意思。
  assert.ok(
    ownershipSentences('仅Kurucu和Developer可见，个人报价存档，包含新报价表单和报价列表').length > 0,
    '「个人X存档」与既有的「个人中心」是同一族写法',
  );
});

test('`access: "*"` 的角色不再让一条 PRD 明说「仅属于创建者」的实体从判据里消失', () => {
  const named = unscopedReaders(DEALER_PAYLOAD, DEALER_REQUEST);
  const entities = new Set(named.flatMap(entry => entry.entities));
  assert.ok(
    entities.has('QuoteArchive'),
    '这个实体被 PRD 点名「仅属于创建者」，而契约里没有一处 `scope`，'
    + `所以它必须被报出来；实际报出的是 [${[...entities].join(', ')}]`,
  );
});

test('共享目录类实体不得被误标 —— 宁可漏报不可误报', () => {
  const named = entitiesRequestedPerPerson(DEALER_PAYLOAD, DEALER_REQUEST);
  // 这三个实体 PRD 从没说过「只看自己的」。把它们标上 `scope: "own"` 的后果是整张列表空掉
  // （`scope` 比的是服务端盖的 `_ownerId`，种子行是 `system-initial-data`），比没收窄更惨。
  for (const shared of ['Product', 'Bayi', 'Personnel']) {
    assert.ok(
      !named.has(shared),
      `${shared} 是共享目录/人员表，PRD 没有一句说它「只属于创建者」，不得被判为要收窄；`
      + `实际判出的是 [${[...named].join(', ')}]`,
    );
  }
  assert.deepEqual([...named], ['QuoteArchive'], '只该有那一个');
});

// 收窄到 span 这一步是被两个**真** PRD 句子逼出来的，各自在一种宽度上误命中。
// 钉死它们，否则下一次「顺手把口径放宽一点」会把同一个误报放回来。
test('归属判据认的是它真正匹配到的那一段，不是整句也不是整个子句', () => {
  const payload = {
    entities: [
      { name: 'Bayi', label: '经销商', fields: [] },
      { name: 'Sale', label: '销售', fields: [] },
      { name: 'QuoteArchive', label: '报价存档', fields: [] },
      { name: 'ActivityLog', label: '活动日志', fields: [] },
    ],
  };
  // 一句三个子句：只有第三个说「归谁私有」，第一个说的是组织归属（用户属于哪个经销商）。
  // 按整句匹配会把 `经销商` 一起带出来 —— 而它是每个角色都读的那一维，收窄它等于清空全产品。
  assert.deepEqual(
    [...entitiesRequestedPerPerson(payload, '用户属于某个经销商（branch_id），销售记录关联客户、产品和支付信息，报价存档仅属于创建者。')],
    ['QuoteArchive'],
  );
  // `Bayi` 在这里只是角色名 `Bayi Müdürü` 的前缀，而这一句讲的是 branch 维度不是个人维度。
  // 按整个子句匹配会把它带出来；按 RESTRICTED 真正匹配到的「仅可查看自己」这一段就不会。
  assert.deepEqual(
    [...entitiesRequestedPerPerson(payload, 'Developer和Kurucu可查看所有活动；Bayi Müdürü和Çalışan仅可查看自己branch_id的活动。')],
    [],
  );
  // 凭据表的一格，讲的是这个角色**跨门店**看到什么 —— 与「每人只看自己的」正相反。
  // 命中段是「个人报价档案」，而契约把这个实体的 label 写作「报价存档」（档案 ≠ 存档），
  // 于是这一格什么都不带出来。**这正是要的方向**：漏报（少提醒一次）安全，
  // 误报（把 `跨门店销售` 里的「销售」判成要按人收窄）会清空整张销售列表。
  assert.deepEqual(
    [...entitiesRequestedPerPerson(payload, '| Kurucu（老板） | `eval.kurucu@` | `老板全局仪表盘` | 跨门店销售、活动流和个人报价档案 |')],
    [],
    '这一格里的「销售」绝不能被带出来；「报价存档」这里没被逐字写出，漏报是安全的那一侧',
  );
  // 同一个实体在 PRD 里被逐字写到「个人X存档」里时才认它 —— 那是 PRD 第 4 节的原话。
  assert.deepEqual(
    [...entitiesRequestedPerPerson(payload, '仅Kurucu和Developer可见，个人报价存档，包含新报价表单和报价列表')],
    ['QuoteArchive'],
  );
});

test('`derive` 在这份契约上响亮地报出缺失，并点名那个实体', async () => {
  const findings = await findingsFor(DEALER_PAYLOAD, DEALER_REQUEST);
  const finding = findings.find(item => item.code === 'NOCODE_OWNERSHIP_SCOPE_MISSING');
  assert.ok(finding, 'PRD 说了「仅属于创建者」、契约一处 `scope` 都没有，这条必须发出来');
  assert.deepEqual(
    finding.entitiesRequestNamesAsOnePersons,
    ['QuoteArchive'],
    '报了但不点名等于没报 —— 作者要知道是哪个实体缺声明',
  );
  // 「没有任何角色在它上面声明过 scope」是这条的最响一档：不是拼错一个词，是一条都没有。
  assert.deepEqual(finding.andNoRoleScopesThese, ['QuoteArchive']);
  assert.match(String(finding.headline ?? ''), /没有任何角色/u);
  // 并且要说清「别为了让它闭嘴就给共享目录加 scope」——那会把列表整个清空。
  assert.match(String(finding.doNot ?? ''), /empty/iu);
});

// 那份真契约里同时还有 `record.branch == user.tenantId` 这类按行授权。
// 所以「有没有声明 scope」必须**按实体**问：按整份契约问会答「有啊」，
// 然后对那个一条都没有的实体一个字都不说 —— 那正是这条 major 溜过去的方式。
test('问的是这个实体有没有 scope，不是这份契约有没有 scope', async () => {
  const scopedElsewhere = structuredClone(DEALER_PAYLOAD);
  scopedElsewhere.roles.roles.Yonetici.entities.Bayi = { read: 'record.branch == user.tenantId' };
  const findings = await findingsFor(scopedElsewhere, DEALER_REQUEST);
  const finding = findings.find(item => item.code === 'NOCODE_OWNERSHIP_SCOPE_MISSING');
  assert.deepEqual(
    finding.andNoRoleScopesThese,
    ['QuoteArchive'],
    '别的实体上有按行授权，不代表这个实体上有',
  );
  // 反过来：一旦这个实体自己被收窄了，最响那一档必须闭嘴。
  const scopedHere = structuredClone(DEALER_PAYLOAD);
  scopedHere.roles.roles.Kurucu.entities = { QuoteArchive: { read: true, scope: 'own' } };
  const quiet = (await findingsFor(scopedHere, DEALER_REQUEST))
    .find(item => item.code === 'NOCODE_OWNERSHIP_SCOPE_MISSING');
  assert.equal(quiet?.andNoRoleScopesThese, undefined, '声明过了就不该再被当成一条都没有');
});

test('无相关声明的产品行为一字不差：请求里没有归属句时保持沉默', async () => {
  const plain = '管理员可以创建、编辑、删除服务项目，并查看全部预约记录。平台需保持简洁、高效且实用。';
  assert.deepEqual(ownershipSentences(plain), []);
  const findings = await findingsFor(DEALER_PAYLOAD, plain);
  assert.equal(
    findings.filter(item => item.code === 'NOCODE_OWNERSHIP_SCOPE_MISSING').length,
    0,
    '请求没说「只看自己的」时，这条判据必须一个字都不说',
  );
});
