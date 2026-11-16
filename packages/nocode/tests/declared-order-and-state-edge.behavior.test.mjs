// 两件已声明却没人读的事:表单的字段顺序,和卡片上的状态色。
//
// 这两条都属于同一族缺陷 —— 声明写下了、编译进了合同、渲染器却没有消费它,而每一道
// 静态门依然全绿:门量的是产品对不对得上载荷,不是产品对不对得上请求。
//
// 实测来源(产品管理系统,zh-CN,11 个字段):
//   - `views[].columns` 声明了 图片→库存代码→产品名称→产品描述→进货价格→…,表单画出来的
//     却是 库存代码 第一、图片 第十,因为 `groupFormFields` 按字段*类型*把 image 归进
//     「附件与图片」、把 longText 归进「备注」。类型启发式覆盖掉了作者的陈述。
//   - `{on: success, off: danger, soldout: warning}` 三个声明里只有 warning 有颜色:
//     `DECLARED_CATEGORY_TONE` 没有 success/danger 这两个键,而它们正是本文件给自己的
//     色板起的名字(`--business-status-success-*`)。另外两个掉进按索引发色的图表色板。
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';

const structures = fileURLToPath(new URL('../template-fragment/structures/', import.meta.url));

const ts = tsxRuntimeTypeScript();
const needsRuntime = ts
  ? {}
  : { skip: 'TSX behaviour not verified: set NOCODE_TSX_RUNTIME to an installed app (typescript required).' };

const jsx = (type, props) => ({ type, props: props ?? {} });

function load(name, { optionLabels = {} } = {}) {
  const modules = new Map();
  const externals = {
    react: { useMemo: work => work() },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    '@/business': {
      optionLabel: (_entity, _field, value) => optionLabels[value] ?? value,
      stateLabel: value => optionLabels[value] ?? value,
    },
    '@/lib/utils': { cn: (...classes) => classes.filter(Boolean).join(' ') },
  };
  const context = vm.createContext({ console, Intl, Date });
  function require_(request) {
    if (Object.hasOwn(externals, request)) return externals[request];
    if (request.endsWith('.css')) return {};
    assert.ok(request.startsWith('./'), `Unsubstituted external: ${request}`);
    const stem = path.join(structures, request);
    const filename = ['.tsx', '.ts'].map(ext => stem + ext).find(existsSync);
    assert.ok(filename, `Missing source ${request}`);
    if (modules.has(filename)) return modules.get(filename);
    const result = ts.transpileModule(readFileSync(filename, 'utf8'), {
      fileName: filename,
      reportDiagnostics: true,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
      },
    });
    assert.deepEqual(
      result.diagnostics.filter(diagnostic => diagnostic.category === ts.DiagnosticCategory.Error),
      [], filename,
    );
    const module = { exports: {} };
    modules.set(filename, module.exports);
    vm.runInContext(`(function(require,module,exports){${result.outputText}\n})`, context, { filename })(
      require_, module, module.exports,
    );
    return module.exports;
  }
  return require_(name);
}

// The measured product, field for field: eleven columns whose order the request states
// outright, two of which the type heuristic moves (`images` is media, `description` is
// long text).
const DECLARED = [
  'images', 'stockCode', 'productName', 'description', 'purchasePrice',
  'totalQuantity', 'remainingQuantity', 'soldQuantity', 'lossQuantity',
  'hepsiburada', 'trendyol',
];
const FIELDS = [
  { name: 'stockCode', label: '库存代码', type: 'text' },
  { name: 'productName', label: '产品名称', type: 'text' },
  { name: 'purchasePrice', label: '进货价格', type: 'currency' },
  { name: 'totalQuantity', label: '总数量', type: 'number' },
  { name: 'remainingQuantity', label: '剩余', type: 'number' },
  { name: 'soldQuantity', label: '已售', type: 'number' },
  { name: 'lossQuantity', label: '损耗', type: 'number' },
  { name: 'hepsiburada', label: 'Hepsiburada', type: 'text' },
  { name: 'trendyol', label: 'Trendyol', type: 'text' },
  { name: 'images', label: '图片', type: 'image' },
  { name: 'description', label: '产品描述', type: 'longText' },
];
// `Array.from` rather than `.map`: the module runs inside a `vm` context, so an array it
// creates carries that realm's `Array.prototype` and `deepStrictEqual` reports two
// identical lists as different. Rebuilt here, the comparison is about the names.
const names = rendered => Array.from(rendered, field => field.name);

test('a declared column order is the form’s order, not the type heuristic’s', needsRuntime, () => {
  const { withSectionHeadings } = load('./form-sections');
  const rendered = withSectionHeadings(FIELDS, DECLARED);
  assert.deepEqual(names(rendered), DECLARED,
    'the View states the sequence; a grouping rule over field types must not restate it');
  // 分节标题是合成字段,名字以 `--section:` 开头。声明了顺序就不该再出现它们:一个
  // 「附件与图片」标题的唯一作用就是把 image 挪到那一节去,而那正是要撤销的动作。
  assert.equal(names(rendered).filter(name => name.startsWith('--section:')).length, 0,
    'no synthetic section heading may survive a declared order');
});

test('no declared order leaves the existing grouping byte-for-byte', needsRuntime, () => {
  const { withSectionHeadings } = load('./form-sections');
  const before = withSectionHeadings(FIELDS);
  assert.deepEqual(names(withSectionHeadings(FIELDS, undefined)), names(before));
  assert.deepEqual(names(withSectionHeadings(FIELDS, [])), names(before));
  // 这是每一个没写 `columns` 的产品走的那条路,它必须还带着分节标题。
  assert.ok(Array.from(before).some(field => field.name.startsWith('--section:')),
    'the eleven-field form still groups when nothing was declared');
});

test('a projection narrower than the form keeps the fields it does not name', needsRuntime, () => {
  const { withSectionHeadings } = load('./form-sections');
  // `columns` 是*列表*的投影,可以比表单窄。丢掉它没点名的字段,会把一条装饰性的声明
  // 变成必填列上的一个 400。
  const rendered = names(withSectionHeadings(FIELDS, ['images', 'stockCode']));
  assert.deepEqual(rendered.slice(0, 2), ['images', 'stockCode']);
  assert.equal(rendered.length, FIELDS.length, 'every form field survives');
  assert.ok(rendered.includes('trendyol') && rendered.includes('description'));
});

test('the palette’s own words for polarity are readable declarations', needsRuntime, () => {
  const { statusAppearance } = load('./status-tone');
  const options = [
    { value: 'on', label: '销售开启', category: 'success' },
    { value: 'off', label: '销售关闭', category: 'danger' },
    { value: 'soldout', label: '售罄', category: 'warning' },
  ];
  const states = options.map(option => option.value);
  const toneOf = style => {
    const matched = /--business-status-([a-z]+)-background/u.exec(String(style?.backgroundColor ?? ''));
    return matched ? matched[1] : null;
  };
  const isCategorical = style => String(style?.backgroundColor ?? '').includes('--chart-');
  for (const [value, expected] of [['on', 'success'], ['off', 'danger'], ['soldout', 'warning']]) {
    const style = statusAppearance(states, value, undefined, options);
    assert.ok(!isCategorical(style),
      `${value} declares a polarity; falling through to the index palette says nothing`);
    assert.equal(toneOf(style), expected,
      `the declaration says ${expected} and it is the only statement there is`);
  }
});

test('a category this file has never seen still resolves to nothing rather than a guess', needsRuntime, () => {
  const { statusAppearance } = load('./status-tone');
  // 加宽只加了色板自己的两个词。没见过的词仍旧不被猜:这是那条「没颜色好过错颜色」
  // 的规则,widening 不该把它一起改掉。
  const options = [{ value: 'x', label: 'x', category: 'chartreuse' }];
  const style = statusAppearance(['x'], 'x', undefined, options);
  assert.ok(!/--business-status-(success|danger|warning)-background/u.test(String(style.backgroundColor)),
    'an unknown category must not be routed into a semantic tone');
});

// —— 第三条:窄列的那一步只该窄列表 ——
//
// `narrowEmptyColumns` 的注释写了两遍「字段在创建/编辑表单和记录自己的详情上原样保留」,
// 而它的循环跑遍每一个 View。一次全新生成里 `product-form` 的 11 条 columns 被削成 8 条,
// 理由是「没有种子记录带 description」—— 对一张等着人往里输入的表单,这不是理由。
import { canonicalKindFor } from '../scripts/archetype-map.mjs';
import { tsxRuntimeTypeScript } from './paths.mjs';

const DEFINITION = {
  app: {
    entities: [{
      name: 'Product',
      fields: [
        { name: 'images', type: 'image' }, { name: 'stockCode', type: 'text' },
        { name: 'productName', type: 'text' }, { name: 'description', type: 'longText' },
        { name: 'purchasePrice', type: 'currency' }, { name: 'hepsiburada', type: 'text' },
      ],
    }],
    views: [
      { id: 'product-list', type: 'EntityList', entity: 'Product' },
      { id: 'product-form', type: 'EntityForm', entity: 'Product' },
      { id: 'product-detail', type: 'EntityDetail', entity: 'Product' },
    ],
  },
};

test('表单与详情不是列表，窄列的规则不该落到它们身上', () => {
  // 断言的是这一步用来分流的那个判据本身:窄列只发生在 List 上。实测的两个受害面
  // 在这里必须分别答出 Form 与 Detail,否则 `narrowEmptyColumns` 的 `continue` 拦不住。
  const kindOf = id => canonicalKindFor(
    DEFINITION.app.views.find(view => view.id === id), DEFINITION,
  );
  assert.equal(kindOf('product-form'), 'Form',
    '一个 EntityForm 必须被认成 Form —— 认错就等于把窄列规则放进表单');
  assert.equal(kindOf('product-detail'), 'Detail');
  assert.equal(kindOf('product-list'), 'List', '列表仍旧要被窄列规则覆盖');
});

test('窄列这一步在源码里确实按形状分流', () => {
  // 这一条读源码,因为 `narrowEmptyColumns` 要一个 appRoot 和落盘的计划才跑得起来,
  // 而要防的回归是那一行 `continue` 被删掉。判据钉在「Form 和 Detail 都被排除」这件事上,
  // 不钉在写法上。
  const source = readFileSync(
    fileURLToPath(new URL('../scripts/fixtures.mjs', import.meta.url)), 'utf8',
  );
  const body = source.slice(source.indexOf('export async function narrowEmptyColumns'));
  const loop = body.slice(0, body.indexOf('surfaces[view.id] = {'));
  assert.match(loop, /canonicalKindFor\(view, definition\)/u,
    '形状要问既有的分类器,不要在这里重新判');
  assert.match(loop, /kind === 'Form' \|\| kind === 'Detail'/u,
    '表单和详情两种形状都要被跳过 —— 注释承诺的就是这两个');
});
