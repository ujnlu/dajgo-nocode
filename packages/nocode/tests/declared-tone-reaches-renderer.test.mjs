// 声明式极性有没有真的走到渲染器手上。
//
// 上一轮把两半都写了,但没接上:`statusAppearance` 长出了第四个参数 `options`,
// `projectContract` 也终于把 `category` 带进客户端契约 —— 可是两者形状不同,而且
// **没有任何一个调用点传这个参数**。于是「已超支」在浏览器里依然是 `--chart-4` 的绿色:
// 能力齐了,判断权威齐了,中间那一段是断的。
//
// 这个套件钉住的就是那一段,分三条:
//
// 1. 客户端契约里的形状是 `optionCategories: Record<value, category>`(一个平行映射,
//    因为 `options` 已经被 `projectContract` 拍平成 `string[]` 且有一批消费者按
//    `readonly string[]` 读)。`statusAppearance` 必须认得这个形状 —— 不认它,声明就到不了
//    它眼前。两种写法都要认,和这个栈里 rollup 的 `where` 同一条纪律。
// 2. `StatusChip` 不能要求调用点传。它已经拿着 `entity` 和 `field`,而 `fieldContract`
//    是导出的 —— 它自己就能读到声明。要求 8 个调用点各传一次,等于给「以后新增第 9 个
//    调用点会忘」留了位置,而这正是这个文件的邻居们反复记录的漂移模式。
// 3. 看板和 chip 必须给出同一个答案。`entity-view-adapters.tsx:332` 的注释把这条写成了
//    产品要求:同一个状态在同一块屏幕上,列头的大块颜色和卡片上的小块颜色不能相反。
//    只给 chip 接上声明、不给看板接,就是把那次翻车按原样复现一遍。
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';
import { tsxRuntimeTypeScript } from './paths.mjs';

const structures = fileURLToPath(new URL('../template-fragment/structures/', import.meta.url));

const ts = tsxRuntimeTypeScript();
const needsRuntime = ts
  ? {}
  : { skip: 'TSX behaviour not verified: set NOCODE_TSX_RUNTIME to an installed app (typescript required).' };

const jsx = (type, props) => ({ type, props: props ?? {} });

// `fieldContract` 是这一条的关键替身:它就是 `StatusChip` 该自己走的那条路。
// 这里让它按 entity+field 返回一个带 `optionCategories` 的字段契约 —— 形状与
// `new-sKills/templates/web-db-user/client/src/business/types.ts` 里声明的一致。
function load(name, { modules = new Map(), optionLabels = {}, fields = {} } = {}) {
  const externals = {
    react: { useMemo: work => work() },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    '@/business': {
      optionLabel: (_entity, _field, value) => optionLabels[value] ?? value,
      stateLabel: value => optionLabels[value] ?? value,
      fieldContract: (entity, field) => fields[`${entity}.${field}`] ?? null,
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
    modules.set(filename, module.exports);
    return module.exports;
  }
  return require_(name);
}

// 同一个预算台账,两种写法:pack 声明的对象数组,和到达浏览器的平行映射。
// 「已超支」是第四个值,而第四个 chart 色就是绿色 —— 读声明和读下标在这里给出的答案
// 肉眼可辨,这是这组样本被选中的原因。
const BUDGET_STATES = ['未开始', '执行中', '已结项', '已超支'];
const BUDGET_OPTIONS = [
  { value: '未开始', label: '未开始', category: 'open' },
  { value: '执行中', label: '执行中', category: 'active' },
  { value: '已结项', label: '已结项', category: 'done' },
  { value: '已超支', label: '已超支', category: 'cancelled' },
];
// `projectContract` 实际写进 `contract.ts` 的那个形状。
const BUDGET_CATEGORIES = {
  未开始: 'open', 执行中: 'active', 已结项: 'done', 已超支: 'cancelled',
};

function toneOf(style) {
  const matched = /--business-status-([a-z]+)-background/u.exec(String(style?.backgroundColor ?? ''));
  return matched ? matched[1] : null;
}
const isCategorical = style => String(style?.backgroundColor ?? '').includes('--chart-');

test('契约里的 optionCategories 形状本身就能被读懂', needsRuntime, () => {
  const { statusAppearance } = tone();
  // 传映射,不传对象数组 —— 因为映射才是浏览器里真实存在的那个。
  const bad = statusAppearance(BUDGET_STATES, '已超支', undefined, BUDGET_CATEGORIES);
  assert.ok(!isCategorical(bad),
    '客户端契约把极性放在 `optionCategories` 映射里;读不懂这个形状,声明就等于没到'
    + `。得到 ${JSON.stringify(bad)}`);
  assert.equal(toneOf(bad), 'danger', '声明说 cancelled,唯一读法是坏消息');
  assert.equal(toneOf(statusAppearance(BUDGET_STATES, '已结项', undefined, BUDGET_CATEGORIES)), 'success');
  // 生命周期位置仍然不许拿极性色 —— 换个形状不等于换一套判断。
  // 钉的是「不许是 success/danger」而不是「不许有颜色」:`open`/`active` 不带极性,于是
  // 它们照旧落到既有的词表/分类色那条路上(`执行中` 在词表里是 `info`,那是这一轮之前
  // 就有的行为)。这条断言要挡住的是声明式极性把生命周期位置也一起染色。
  for (const position of ['未开始', '执行中']) {
    const style = statusAppearance(BUDGET_STATES, position, undefined, BUDGET_CATEGORIES);
    assert.ok(!['success', 'danger'].includes(String(toneOf(style))),
      `${position} 声明为生命周期位置而不是结果,不能拿极性色;得到 ${JSON.stringify(style)}`);
  }
});

test('两种写法给出同一个答案', needsRuntime, () => {
  const { statusAppearance } = tone();
  for (const state of BUDGET_STATES) {
    assert.deepEqual(
      statusAppearance(BUDGET_STATES, state, undefined, BUDGET_CATEGORIES),
      statusAppearance(BUDGET_STATES, state, undefined, BUDGET_OPTIONS),
      `${state}:对象数组与映射是同一份声明的两种写法,读出两个颜色就是两份实现`,
    );
  }
});

test('StatusChip 自己去读声明，不要求调用点传', needsRuntime, () => {
  const { StatusChip } = load('./status-tone', {
    optionLabels: { 已超支: '已超支' },
    fields: { 'Budget.status': { name: 'status', options: BUDGET_STATES, optionCategories: BUDGET_CATEGORIES } },
  });
  // 这就是仓库里 8 个调用点当前的写法:给 state / states / entity / field,不给 options。
  const chip = StatusChip({ state: '已超支', states: BUDGET_STATES, entity: 'Budget', field: 'status' });
  const style = chip.props.style;
  assert.ok(!isCategorical(style),
    '`StatusChip` 拿着 entity 和 field,而 `fieldContract` 是导出的 —— 它自己就能读到极性。'
    + `要求每个调用点各传一次,只是给第 9 个调用点忘记留位置。得到 ${JSON.stringify(style)}`);
  assert.equal(toneOf(style), 'danger');
  // 没有声明的产品(derive / prd-payload 把选项写成裸串)一个字都不许被猜。
  const bare = load('./status-tone', {
    fields: { 'Budget.status': { name: 'status', options: BUDGET_STATES } },
  }).StatusChip({ state: '已超支', states: BUDGET_STATES, entity: 'Budget', field: 'status' });
  assert.equal(toneOf(bare.props.style), null,
    '没有声明就不许有语义色 —— 这一半是「宁可无色不可反色」里的「无色」');
});

test('看板列头和卡片上的 chip 不能给出相反的颜色', needsRuntime, () => {
  // 看板走 `statusAppearance`,chip 走 `StatusChip`,同一块屏幕上同一个状态。
  // 只给一边接上声明,就是把 `entity-view-adapters.tsx:332` 记录的那次翻车按原样复现。
  //
  // 钉的是「读同一个 reader」而不是「都提到 optionCategories」:两边各自 `fieldContract(...)
  // ?.optionCategories` 也能让这条过,但那就是同一个问题的两份实现 —— 这个栈里翻过四次的
  // 正是这个形状。所以要求两边都经过 `declaredPolarity`,而 `declaredPolarity` 只有一处。
  const source = readFileSync(path.join(structures, 'entity-view-adapters.tsx'), 'utf8');
  const call = /accentStyle:\s*statusAppearance\(([\s\S]*?)\),\n/u.exec(source);
  assert.ok(call, '看板列头的 accentStyle 仍然由 statusAppearance 给出');
  const passed = call[1].replace(/\s+/gu, ' ').trim();
  assert.match(passed, /\bpolarity\b|declaredPolarity\(/u,
    '看板列头必须和 chip 读同一份声明,否则「已结项」的列头是灰的、卡片是绿的'
    + `。当前:statusAppearance(${passed})`);
  const tonePath = path.join(structures, 'status-tone.tsx');
  assert.match(readFileSync(tonePath, 'utf8'), /export function declaredPolarity\(/u,
    '声明的读法只能有一处 —— 两边各写一遍 `fieldContract(...)?.optionCategories`,'
    + '就是同一个问题的两份实现,这个栈里已经翻过四次');
  assert.match(source, /declaredPolarity/u, '看板经由那一处读,而不是自己再读一遍契约');
});

const tone = () => load('./status-tone');
