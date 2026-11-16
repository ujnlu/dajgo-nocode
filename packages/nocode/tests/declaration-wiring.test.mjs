// 四处**接线**，不是四个新能力。
//
// 上一轮四条 lane 各自把能力落地了，而其中两条在端到端是惰性的：函数导出了、单测绿了、
// 生产路径上没有任何调用方。这个文件钉的就是那四条接线，一条一条：
//
//   (A) `withPinnedNow` —— `formula-fields.ts` 导出了它，`repository.ts` 的 list-read
//       循环没有包。跨行 `$now` 一致性因此降级为逐行一致：一份列表在跨午夜的那一刻可以
//       出现前几行算今天、后几行算明天。
//   (B) `lookupValuesFor` —— `rollup-fields.ts` 导出了它，没人把结果合并进 `publicRecord`。
//       接线位置在 `calculateRollups` 里，rollup 之后、补算 formula 之前：查来的值要能
//       当 formula 的操作数（「金额 × 汇率」里的汇率住在另一张表上）。
//   (C) `DomainField` 的声明键 —— 运行时已支持 `where.gt/gte/lt/lte` 与 `lookupField`，
//       `types.ts` 没声明。缺声明的后果不是运行时报错，是**生成出来的产品在自己的 tsc 上
//       报 TS2353** —— 这个文件的注释里记过 `assignedOnCreate` 正是这么炸过一次。
//   (D) `projectContract` 的白名单 —— 声明在到达客户端之前就被它吞掉。`option.category`
//       被拍平成 `string[]` 时丢掉，`colorField` 整个键没投。两个消费者
//       (`statusAppearance` 的第 4 参、`chipColumnStates` 读 `colorField`) 已经写好了，
//       缺的只是让声明流到它们手上。
//
// 语料量：`option.category` 是闭合四值域（active 1403 / done 845 / open 842 /
// cancelled 530 = 3620 实例），`colorField` 87 实例、66 次指向 `status`。两个都是
// 从声明里读，不是从词表里猜 —— 这是这批修复能通用的全部理由。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { forgeFile, sharedFile, scratchDir, tsxRuntimeTypeScript } from './paths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOMAIN = ['ProviderAdapters', 'local-sqlite', 'server', 'manus-domain'];
const domainFile = async name => readFile(await sharedFile(...DOMAIN, name), 'utf8');

const openShell = async () => import(pathToFileURL(await forgeFile('scripts', 'open-shell.mjs')));

// ── (A) 列表读那一趟的 `$now` ────────────────────────────────────────────────

test('(A) list-read 的那一趟把 formula 求值包进 withPinnedNow，跨行共用一个「现在」', async () => {
  const source = await domainFile('repository.ts');

  assert.match(source, /withPinnedNow/u,
    'repository.ts 一次也没提到 withPinnedNow：`formula-fields.ts` 导出了它、'
    + '列表读那一侧从没调用，于是跨行 `$now` 一致性是一个没有调用方的承诺');

  // 接的是 `calculateRollups` 那一趟 —— 那是列表读上唯一按行循环调 `formulaValuesFor` 的地方。
  const start = source.indexOf('function calculateRollups');
  assert.ok(start > 0, 'calculateRollups 不见了');
  const body = source.slice(start, source.indexOf('\nfunction withRollups', start));
  assert.match(body, /withPinnedNow\(/u,
    'calculateRollups 里那个对 published 的循环没有被包起来：一份 200 行的列表在跨午夜的'
    + '那一刻前后半段算的不是同一天');

  // **同步**回调，不是 async。钉子是模块级变量，跨不过 `await`：一个 async 回调会在第一次
  // `await` 时解钉，于是「看起来包了、实际没包」—— 比不包更糟，因为读者以为有一致性。
  const wrapped = /withPinnedNow\(\s*(async\s*)?\(\)\s*=>/u.exec(body);
  assert.ok(wrapped, 'withPinnedNow 的回调读不出来');
  assert.equal(wrapped[1], undefined,
    'withPinnedNow 只对同步回调有效（模块级变量活不过 await）。一个 async 回调是一个'
    + '假的保证');
});

// ── (B) 出向查找并进 publicRecord ───────────────────────────────────────────

test('(B) calculateRollups 在 rollup 之后、补算 formula 之前合并 lookupValuesFor', async () => {
  const source = await domainFile('repository.ts');

  assert.match(source, /lookupValuesFor/u,
    'repository.ts 一次也没提到 lookupValuesFor：`rollup-fields.ts` 导出了它、单测可用，'
    + '而端到端没有任何调用方把结果合并进 publicRecord');

  const start = source.indexOf('function calculateRollups');
  const body = source.slice(start, source.indexOf('\nfunction withRollups', start));
  // 三趟都取**最后一次**出现。`indexOf` 会撞上 rollup 循环里那一次内层 lookup:子行的
  // `where` 可以问它自己单据上的列(「只统计已批准单据下的行项」),那一列长在子行指向的
  // 那一行上,所以子行在参与合计**之前**必须先补一次 lookup —— 它按定义排在
  // `rollupValuesFor` 前面,`indexOf` 一取就把顺序读反,而真正要钉的是顶层那三趟。
  const atRollup = body.lastIndexOf('rollupValuesFor(');
  const atLookup = body.lastIndexOf('lookupValuesFor(');
  const atFormula = body.lastIndexOf('formulaValuesFor(');
  assert.ok(atRollup > 0 && atLookup > 0 && atFormula > 0,
    `三个都要在 calculateRollups 里：rollup=${atRollup} lookup=${atLookup} formula=${atFormula}`);
  assert.ok(atRollup < atLookup && atLookup < atFormula,
    'rollup → lookup → formula 的顺序是硬要求：查来的值要能当 formula 的操作数，'
    + `实际顺序 rollup=${atRollup} lookup=${atLookup} formula=${atFormula}`);

  // 批量纪律：目标表索引一次，之后每行一次 Map 命中。每行一次查询是这个文件反复写下的
  // 那个禁忌 —— 一份 200 行的列表不能变成 200 次读。
  const perDeclaration = /for \(const lookup of lookups\)/u.test(body)
    || /for \(const lookup of lookupsOf\(/u.test(body);
  assert.ok(perDeclaration,
    '按声明循环、每条声明把目标表读一次；按行循环再逐行查库就是 rollup 那一侧'
    + '专门避开的形状');
});

test('(B) 补算 formula 的那一趟在只有 lookup、没有 rollup 时也要跑', async () => {
  const source = await domainFile('repository.ts');
  const start = source.indexOf('function calculateRollups');
  const body = source.slice(start, source.indexOf('\nfunction withRollups', start));

  // 原来的门是 `rollups.length > 0`。只声明了 lookup、没声明 rollup 的实体
  // （汇率表那一类：一列引用 + 一句 `金额 × 汇率`）会被这道门挡在外面，
  // 于是查来的汇率进不了任何算式。
  assert.doesNotMatch(body, /if \(rollups\.length > 0\) \{/u,
    '补算 formula 的门只看 rollups：只声明 lookup 的实体拿不到那一趟，'
    + '于是查来的值永远不是任何算式的操作数');
});

// ── (C) 声明键 ─────────────────────────────────────────────────────────────

test('(C) DomainField 声明了运行时已支持的 where 范围键与 lookupField', async () => {
  const source = await domainFile('types.ts');
  const start = source.indexOf('export type DomainField');
  const field = source.slice(start, source.indexOf('\nexport type DomainEntity', start));

  const where = /where\?: \{[^}]*\}/u.exec(field)?.[0] ?? '';
  for (const bound of ['gt', 'gte', 'lt', 'lte']) {
    assert.match(where, new RegExp(`\\b${bound}\\?:`, 'u'),
      `rollup.where.${bound} 运行时已支持（rollup-fields.ts 的 rollupWhere/counted 都读它），`
      + '类型没声明 —— 一份写了它的契约会让生成出来的产品在自己的 tsc 上报 TS2353');
  }
  assert.match(where, /\bin\?:/u,
    'rollup.where.in 同理：运行时读，类型没声明');

  assert.match(field, /lookupField\?:/u,
    'lookupField 整个键没声明。名字是刻意的 —— `DomainEntity.lookup` 已被 record-lookup.ts '
    + '的检索/排序策略占用，不要合并同名');
  const lookup = /lookupField\?: \{[^}]*\}/u.exec(field)?.[0] ?? '';
  for (const key of ['entity', 'via', 'field']) {
    assert.match(lookup, new RegExp(`\\b${key}:`, 'u'),
      `lookupField.${key} 是 lookupsOf 要求的三个键之一`);
  }
});

// ── (D) projectContract 的白名单 ────────────────────────────────────────────

// 一个既声明了 option.category、又声明了 colorField 的最小载荷。两个键在语料里
// 都是常态：category 3620 实例、colorField 87 实例。
const PAYLOAD = {
  app: {
    entities: [{
      name: 'Surgery',
      label: '手术',
      primaryField: 'code',
      fields: [
        { name: 'code', label: '编号', type: 'text' },
        {
          name: 'status',
          label: '状态',
          type: 'select',
          options: [
            { value: 'scheduled', label: '已排期', category: 'open' },
            { value: 'inRoom', label: '手术中', category: 'active' },
            { value: 'completed', label: '已完成', category: 'done' },
            { value: 'cancelled', label: '已取消', category: 'cancelled' },
          ],
        },
        {
          name: 'health',
          label: '健康度',
          type: 'select',
          options: [
            { value: 'stable', label: '平稳', category: 'active' },
            { value: 'critical', label: '危重', category: 'cancelled' },
          ],
        },
      ],
    }],
    roles: { roles: { admin: { access: '*' } } },
    views: [{
      id: 'surgery-calendar',
      type: 'calendar',
      entity: 'Surgery',
      title: '手术日历',
      colorField: 'health',
      actions: [],
    }],
  },
};

test('(D) option 的 category 到得了客户端 —— 语义色调的极性只从它读', async () => {
  const { projectContract } = await openShell();
  const projected = projectContract(PAYLOAD);
  const status = projected.entities[0].fields.find(field => field.name === 'status');

  // 向后兼容：`options` 仍然是 `string[]`。拍平是刻意的（`types.ts` 注释写了
  // "Always plain strings… `projectContract` flattens that to the values"），
  // 现有消费者数量未知，所以极性走一个**平行**的新键，不改既有读法。
  assert.deepEqual(status.options, ['scheduled', 'inRoom', 'completed', 'cancelled'],
    '`options` 必须仍然是拍平的 string[]：每一个现有消费者都这么读它');

  assert.deepEqual(status.optionCategories, {
    scheduled: 'open', inRoom: 'active', completed: 'done', cancelled: 'cancelled',
  }, 'option.category 被 projectContract 的白名单吞掉了：`statusAppearance` 的第 4 参'
    + '（已经写好了）永远收不到声明，于是「已超支」那一类值只能拿到按序号分配的图表色');
});

test('(D) 只有 category 值的 option 才进 optionCategories —— 没声明就是没声明', async () => {
  const { projectContract } = await openShell();
  const projected = projectContract({
    app: {
      entities: [{
        name: 'Bare',
        primaryField: 'name',
        fields: [
          { name: 'name', type: 'text' },
          // `derive` 与 `prd-payload` 写的是裸字符串 —— 四份被量过的契约里有四份是这样。
          { name: 'plain', type: 'select', options: ['a', 'b'] },
          { name: 'mixed', type: 'select', options: [{ value: 'x' }, { value: 'y', category: 'done' }] },
        ],
      }],
      roles: { roles: { admin: { access: '*' } } },
      views: [],
    },
  });
  const fields = projected.entities[0].fields;
  assert.equal(fields.find(field => field.name === 'plain').optionCategories, undefined,
    '一个 option 都没声明 category 时，这个键该整个缺席，而不是一个空对象 —— '
    + '「这个 pack 说了极性」和「这些是 id」是两件事');
  assert.deepEqual(fields.find(field => field.name === 'mixed').optionCategories, { y: 'done' },
    '声明了的进来，没声明的不补一个猜出来的值');
});

test('(D) 视图投影带上 colorField —— 哪一列该渲染成 chip 的唯一权威', async () => {
  const { projectContract } = await openShell();
  const projected = projectContract(PAYLOAD);
  const view = projected.views.find(item => item.id === 'surgery-calendar');
  assert.ok(view, 'surgery-calendar 没投出来');

  assert.equal(view.colorField, 'health',
    'projectContract 的视图投影带了 stateField 却没带 colorField（全库 87 实例、'
    + '66 次指向 status）。没有它，`chipColumnStates` 只能回退到内联的名字正则，'
    + '认不出 `健康度` 这样的列');
});

test('(D) 没声明 colorField 的视图不凭空多一个键', async () => {
  const { projectContract } = await openShell();
  const projected = projectContract({
    app: {
      entities: [{ name: 'A', primaryField: 'name', fields: [{ name: 'name', type: 'text' }] }],
      roles: { roles: { admin: { access: '*' } } },
      views: [{ id: 'plain', type: 'list', entity: 'A', title: 'A', actions: [] }],
    },
  });
  assert.equal(projected.views[0].colorField, undefined,
    '没声明就该缺席：`chipColumnStates` 在没有 colorField 时走的是它原来那条路，'
    + '一个 null 会变成第二种「没有」');
});

test('(D) 客户端契约类型声明了这两个键，否则生成的产品自己 tsc 报 TS2353', async () => {
  const types = await readFile(
    await forgeFile('templates', 'web-db-user', 'client', 'src', 'business', 'types.ts'), 'utf8');

  const fieldStart = types.indexOf('export type FieldContract');
  const fieldBlock = types.slice(fieldStart, types.indexOf('\nexport type EntityContract', fieldStart));
  assert.match(fieldBlock, /readonly optionCategories\?:/u,
    'FieldContract 没声明 optionCategories：`projectContract` 投出来的键在客户端类型上'
    + '不存在，于是生成的产品在自己的 tsc 上报 TS2353 —— 这个仓库已经被 '
    + '`assignedOnCreate` 和 `filledBy` 这么炸过两次');

  const viewStart = types.indexOf('export type ViewContract');
  const viewBlock = types.slice(viewStart, types.indexOf('\nexport type', viewStart + 10));
  assert.match(viewBlock, /readonly colorField\?:/u,
    'ViewContract 没声明 colorField。`chipColumnStates` 现在是结构化读（索引签名）'
    + '正是因为这个 —— 类型补上以后那个绕道才有理由消失');
});

// ── 端到端：真实 pack 生成的 contract.ts ────────────────────────────────────

// 一个既声明了 `colorField`、又在 option 上声明了 `category` 的真实 pack。
// 36 个 category 实例里 16 个是 done/cancelled，也就是真正带极性的那一半。
const PACK = ['IndustryPacks', 'tob', 'hospital-inpatient-surgery-operations', 'app-definition.json'];

test('端到端：真实 pack 生成的 contract.ts 里出现 category 与 colorField', async () => {
  const { projectContract, renderContractModule } = await openShell();
  const contract = JSON.parse(await readFile(await sharedFile(...PACK), 'utf8'));
  const app = contract.app ?? contract;

  // 先确认这个 pack 真的声明了这两个东西 —— 否则下面的 0 命中什么也不证明。
  const declaredColorFields = (app.views ?? []).filter(view => typeof view.colorField === 'string');
  assert.ok(declaredColorFields.length > 0, '这个 pack 没声明 colorField，换一个');
  const declaredCategories = (app.entities ?? []).flatMap(entity => (entity.fields ?? [])
    .flatMap(field => (field.options ?? []).filter(option => option && option.category)));
  assert.ok(declaredCategories.length > 0, '这个 pack 没声明 option.category，换一个');

  const source = renderContractModule(projectContract({ app }));

  const categoryHits = (source.match(/"optionCategories"/gu) ?? []).length;
  const colorHits = (source.match(/"colorField"/gu) ?? []).length;
  assert.ok(categoryHits > 0,
    `生成的 contract.ts 里 optionCategories 命中 ${categoryHits} 次，而这个 pack 声明了 `
    + `${declaredCategories.length} 个带 category 的 option —— 白名单在到达客户端之前`
    + '把它们全吞了');
  assert.ok(colorHits > 0,
    `生成的 contract.ts 里 colorField 命中 ${colorHits} 次，而这个 pack 声明了 `
    + `${declaredColorFields.length} 个 —— 同一条白名单，同一种吞法`);
});

test('端到端：白名单吞掉的第 4 个投影 compactFields 仍然在（R12-D 补的那一处不许回退）', async () => {
  const { projectContract, renderContractModule } = await openShell();
  const source = renderContractModule(projectContract({
    app: {
      entities: [{
        name: 'Deceased',
        primaryField: 'fullName',
        ui: { compactFields: ['fullName', 'graveNumber'] },
        fields: [{ name: 'fullName', type: 'text' }, { name: 'graveNumber', type: 'text' }],
      }],
      roles: { roles: { admin: { access: '*' } } },
      views: [],
    },
  }));
  assert.match(source, /"compactFields"/u,
    'compactFields 又被吞了 —— 这是同一条白名单的第 4 个投影，R12-D 已经补过');
});

// ── 真跑一趟：(A) 与 (B) 在运行中的仓库上 ───────────────────────────────────
//
// 上面那些断言读的是**源码形状**，而这两条接线的缺陷恰好在形状之外：一个 `lookupValuesFor`
// 出现在文件里不等于它的结果到得了客户端拿到的那个对象。所以这一段真的建库、真的写行、
// 真的 `repo.list`。
//
// 声明用的是汇率表那个形状（一张两行的参照表 + 一列引用 + 一句 `金额 × 汇率`），全部由
// 契约声明，实现里没有一个业务词。

// 和其它 behaviour 套件同一个运行时发现法：这些是 `.ts`，仓库不 vendor 转译器。
const ts = tsxRuntimeTypeScript();
const sqlite = process.getBuiltinModule?.('node:sqlite');
const needsRuntime = ts && sqlite
  ? {}
  : { skip: '仓库行为未验证：把 NOCODE_TSX_RUNTIME 指到一个装好的 app（需要 typescript 与 node:sqlite）。' };

// 一趟真的读。`repository.ts` 连着十几个同目录模块，所以按需从源码加载，只替掉不在
// 测试范围里的两处外部依赖。
async function repository(dataDir) {
  const base = path.dirname(await sharedFile(...DOMAIN, 'repository.ts'));
  // `../../shared/…` 在生成的 app 里是同一棵树上的邻居，在仓库里是模板那一侧。
  const shared = path.dirname(await forgeFile('templates', 'web-db-user', 'shared', 'const.ts'));
  const modules = new Map();
  const context = vm.createContext({
    console, Intl, Date, Math, JSON, process, Buffer, URL, URLSearchParams,
    TextEncoder, TextDecoder, performance, fetch, AbortController, structuredClone,
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
  });
  function require_(request, fromDir) {
    if (!request.startsWith('.')) return createRequireExternal(request);
    const marker = request.indexOf('shared/');
    const stem = marker >= 0 && request.startsWith('../')
      ? path.join(shared, request.slice(marker + 'shared/'.length))
      : path.resolve(fromDir, request);
    const filename = ['', '.ts', '.tsx', '/index.ts'].map(ext => stem + ext).find(existsSync);
    assert.ok(filename, `读不到 ${request}（从 ${fromDir}）`);
    if (modules.has(filename)) return modules.get(filename);
    const result = ts.transpileModule(readFileSync(filename, 'utf8'), {
      fileName: filename,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
        // `import path from 'node:path'` 在 CJS 下要靠 interop 才拿到 default。
        esModuleInterop: true,
      },
    });
    const module = { exports: {} };
    modules.set(filename, module.exports);
    vm.runInContext(`(function(require,module,exports,__dirname){${result.outputText}\n})`, context,
      { filename })(
      request_ => require_(request_, path.dirname(filename)), module, module.exports,
      path.dirname(filename));
    modules.set(filename, module.exports);
    return module.exports;
  }
  function createRequireExternal(request) {
    // node 自带模块直接放过去 —— 这一段测的是仓库的行为，不是它的 I/O。
    const builtin = process.getBuiltinModule?.(request.startsWith('node:') ? request : `node:${request}`);
    assert.ok(builtin, `未替换的外部依赖：${request}`);
    return builtin;
  }
  process.env.APP_DATA_DIR = dataDir;
  process.env.MANUS_INITIAL_DATA = '0';
  return {
    plan: require_('./plan', base).domainPlan,
    repo: require_('./repository', base).domainRepository,
    db: require_('./database', base).domainDatabase,
  };
}

test('(A)(B) 真跑：查来的值到达客户端、能当算式操作数，且一趟里只有一个「现在」',
  needsRuntime, async () => {
    const dir = await scratchDir('declaration-wiring-');
    const { plan, repo, db } = await repository(path.join(dir, 'data'));

    // 一张参照表、一列指向它的引用、一句用查来的值做的算术。都是声明。
    plan.entities.push({
      name: 'RefTable', label: '参照表', primaryField: 'code',
      fields: [
        { name: 'code', label: '键', sourceType: 'text', logicalType: 'string', nullable: false },
        { name: 'factor', label: '系数', sourceType: 'number', logicalType: 'number', nullable: false },
      ],
    }, {
      name: 'LineItem', label: '行项', primaryField: 'no',
      fields: [
        { name: 'no', label: '编号', sourceType: 'text', logicalType: 'string', nullable: false },
        { name: 'amount', label: '金额', sourceType: 'currency', logicalType: 'number', nullable: false },
        { name: 'ref', label: '引用', sourceType: 'relation', logicalType: 'string', nullable: true, relation: 'RefTable' },
        // 出向单值查找：本行的 `ref` 指向 RefTable，取那一行的 `factor`。
        {
          name: 'factor', label: '取到的系数', sourceType: 'number', logicalType: 'number',
          nullable: true, lookupField: { entity: 'RefTable', via: 'ref', field: 'factor' },
        },
        // 查来的值当操作数 —— 「rollup → lookup → formula」那个顺序要求的全部理由。
        {
          name: 'converted', label: '换算后', sourceType: 'currency', logicalType: 'number',
          nullable: true, formula: 'amount * factor',
        },
        // 跨行 `$now` 的探针：每一行各读一次「现在」。
        {
          name: 'stamp', label: '现在', sourceType: 'number', logicalType: 'number',
          nullable: true, formula: { op: 'add', left: '$now', right: 0 },
        },
      ],
    });
    const grants = { read: true, create: true, update: true, delete: true };
    plan.policies.push({
      kind: 'role', id: 'wiring-admin',
      definition: { entities: { RefTable: grants, LineItem: grants } },
    });
    plan.authorization.defaultRole = 'wiring-admin';
    const actor = { id: 'wiring-check', role: 'wiring-admin' };
    db.exec('DELETE FROM manus_records');

    const first = repo.create('RefTable', { code: 'A', factor: 7.1 }, actor);
    repo.create('RefTable', { code: 'B', factor: 7.8 }, actor);
    // 两种关系写法都要认，和 rollup 那一侧同一条：表单存目标行 id，播种器存标识串。
    repo.create('LineItem', { no: 'L-1', amount: 100, ref: first.id }, actor);
    repo.create('LineItem', { no: 'L-2', amount: 200, ref: 'B' }, actor);
    repo.create('LineItem', { no: 'L-3', amount: 300 }, actor);

    const rows = repo.list('LineItem', actor);
    const of = no => rows.find(row => row.no === no);

    assert.equal(of('L-1').factor, 7.1,
      `按行 id 的引用没查到，说明 lookupValuesFor 的结果没进 publicRecord：${JSON.stringify(of('L-1'))}`);
    assert.equal(of('L-2').factor, 7.8, '按标识串的引用没查到');
    assert.equal(of('L-3').factor, null, '引用为空是「没有值」，不是 0 —— 一个没人算过的 0 会一路参与算术');

    assert.equal(Math.round(of('L-1').converted * 100) / 100, 710,
      '查来的值没能当 formula 的操作数：顺序错了（lookup 必须在补算 formula 之前）');
    assert.equal(Math.round(of('L-2').converted * 100) / 100, 1560, 'L-2 的算式没算对');
    assert.equal(of('L-3').converted, null, '没有系数就没有换算结果');

    // 这个实体一条 rollup 都没声明。老那道 `rollups.length > 0` 的门会把它整个挡在外面。
    assert.equal(rows.some(row => row.converted !== null), true,
      '只声明了 lookup、没声明 rollup 的实体拿不到补算那一趟');

    const stamps = new Set(rows.map(row => row.stamp));
    assert.equal(stamps.size, 1,
      `一趟列表读里出现了 ${stamps.size} 个不同的「现在」：${[...stamps]} —— `
      + 'withPinnedNow 没有把这一趟包住，于是跨午夜的那一份列表前后半段算的不是同一天');

    // 单行读走同一条路，接线不能把它改坏。
    assert.equal(repo.get('LineItem', of('L-1').id, actor).factor, 7.1);
    db.close?.();
  });
