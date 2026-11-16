// 公共角色按**字面量**过滤读一个实体(`record.status == "已开放"`),它读的仍是一份公共目录。
//
// 实测(数字纪念馆):访客对逝者的 read 从 `true` 收窄成 `record.status == "已开放"`,
// 好让已隐藏的纪念馆别出现在公共墙上;下一次 `fixtures --apply` 就回了
// `MemorialDeceased: mode must be "empty-state" —— it holds submitted personal or
// transactional records`,而运行时播种器(`isPublicCatalogEntity`)会把同一实体的每一行丢掉。
// 表达式本身运行时一直是执行的(`scopedGrantAllows`),只有两道种子门把它读成了「私人记录」。
// 分界是 `user.*`:每个子句都是「一列 == 一个常量」才算公共;引用到提问者的一律照旧不算。
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain');
const unsupported = process.features.typescript ? false : 'this Node has no built-in TypeScript stripping';

const LITERAL = 'record.status == "已开放"';
const PERSONAL = 'record.owner == user.id';

async function governance() {
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { scripts } = await assetPaths();
  return import(path.join(scripts, 'generation-governance.mjs'));
}

async function memorialDefinition(read) {
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { packs } = await assetPaths();
  const definition = JSON.parse(await readFile(path.join(packs, 'toc/digital-memorial-portal/app-definition.json'), 'utf8'));
  definition.app.roles.roles.visitor.entities.MemorialDeceased.read = read;
  return definition;
}

test('literalOnlyRead admits column-constant clauses and refuses anything naming the reader', async () => {
  const { literalOnlyRead } = await governance();
  assert.equal(literalOnlyRead(LITERAL), true);
  assert.equal(literalOnlyRead('record.state == "在售" || record.state == "预售"'), true);
  assert.equal(literalOnlyRead('record.published == true && record.tier != 3'), true);
  assert.equal(literalOnlyRead(PERSONAL), false);
  assert.equal(literalOnlyRead('record.status == "已开放" || record.owner == user.id'), false, 'one personal clause makes the whole read personal');
  assert.equal(literalOnlyRead(true), false, 'the bare boolean is admitted by the caller, not by this predicate');
  assert.equal(literalOnlyRead(''), false);
  assert.equal(literalOnlyRead('owner'), false);
});

test('the plan side keeps a literal-filtered public catalogue on initial-data', async () => {
  const { fixtureModeConstraint } = await governance();
  const open = await memorialDefinition(LITERAL);
  const deceased = open.app.entities.find(entity => entity.name === 'MemorialDeceased');
  const constraint = fixtureModeConstraint(open, deceased);
  assert.notEqual(constraint?.mode, 'empty-state', `a published-flag filter is not a personal record: ${JSON.stringify(constraint)}`);

  const personal = await memorialDefinition(PERSONAL);
  const personalConstraint = fixtureModeConstraint(personal, personal.app.entities.find(entity => entity.name === 'MemorialDeceased'));
  assert.notEqual(personalConstraint?.mode, 'initial-data', 'a read resolved through the reader stays off the public-catalogue path');
});

let fixtures = null;
test.before(async () => {
  if (unsupported) return;
  register('./adapter-resolver.mjs', import.meta.url);
  fixtures = await import(path.join(ADAPTER, 'demo-fixtures.ts'));
});

const status = { name: 'status', label: '纪念馆状态', sourceType: 'status', logicalType: 'string', nullable: false,
  options: [{ value: '已开放' }, { value: '筹备中' }, { value: '已隐藏' }] };
const plan = read => ({
  audience: 'toc',
  entities: [
    { name: 'MemorialDeceased', label: '逝者', primaryField: 'fullName', stateField: 'status', fields: [
      { name: 'fullName', label: '逝者全名', sourceType: 'text', logicalType: 'string', nullable: false },
      status,
    ] },
  ],
  stateMachines: [{ entity: 'MemorialDeceased', field: 'status', states: status.options, transitions: [{ from: ['筹备中'], to: '已开放' }] }],
  policies: [
    { kind: 'role', id: 'visitor', definition: { entities: { MemorialDeceased: { read } } } },
    { kind: 'role', id: 'admin', definition: { access: '*' } },
  ],
  workflows: [],
  authentication: { enabled: false, loginRequired: false },
  authorization: { defaultRole: 'visitor', localDemoRole: 'visitor', accessPolicy: 'owner' },
});
const planned = { entities: [
  { entity: 'MemorialDeceased', mode: 'initial-data', records: [
    { fullName: 'João Batista da Silva', status: '已开放' },
    { fullName: 'Ana Lúcia Ferreira', status: '已隐藏' },
  ] },
] };

test('the runtime seeder seeds every row of a literal-filtered public catalogue', { skip: unsupported }, () => {
  const built = fixtures.buildDemoFixtures(plan(LITERAL), undefined, planned);
  assert.equal(built.filter(row => row.entity === 'MemorialDeceased').length, 2,
    `hidden rows are seeded too — the grant hides them at read time: ${JSON.stringify(built.map(row => row.entity))}`);
  assert.equal(fixtures.buildDemoFixtures(plan(true), undefined, planned).filter(row => row.entity === 'MemorialDeceased').length, 2, 'the bare grant is unchanged');
  assert.equal(fixtures.buildDemoFixtures(plan(PERSONAL), undefined, planned).filter(row => row.entity === 'MemorialDeceased').length, 0, 'a personal read still seeds nothing');
});

test('a Romance-language "carta" is not a shopping cart', { skip: unsupported }, () => {
  assert.equal(fixtures.isPrivateOrTransactionalEntity('LoveLetter', 'Carta'), false, 'carta = letter');
  assert.equal(fixtures.isPrivateOrTransactionalEntity('MenuCard', 'La Carta'), false, 'carta = menu');
  assert.equal(fixtures.isPrivateOrTransactionalEntity('ShoppingCart', '购物车'), true);
  assert.equal(fixtures.isPrivateOrTransactionalEntity('CartItem', 'Cart line'), true);
});
