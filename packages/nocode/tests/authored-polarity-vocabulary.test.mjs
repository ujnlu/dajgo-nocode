// 授权域发的是第二套极性词汇,而渲染器只认第一套。
//
// R13 实测:`internal-admin` 的契约带出 6 组 `optionCategories`、27 个值,极性完全正确,
// 渲染出来却逐字节相同 —— `budget-variance.desktop.png` 一模一样,「在用」照旧粉红、
// 「已报废」照旧淡绿。投影对了、消费端的读法对了、声明也写了,断在最后一格:
// `DECLARED_CATEGORY_TONE` 只有 `{done, cancelled}` 两个键,而授权域一个都不发。
//
// 两套词汇的来源和闭合性(本轮实测,见报告):
//
//   出厂 pack (assets/manus-web-dev/IndustryPacks/**, 417 个):
//     active 1403 / done 845 / open 842 / cancelled 530   —— 3620 个,4 个值,闭合
//   授权域 (local-packs/**/authored-domain/app-definition.json):
//     positive 14 / negative 12 / pending 8 / info 8 / warning 6 / neutral 2
//                                                        —— 50 个,6 个值,闭合
//   交集:空
//
// 这不是第 12 个猜测器:两套都是**声明里写下来的枚举值**,不是从中文业务词里猜的。
// 「已报废」拿到 danger 是因为它的 pack 在自己的契约里写了 `category: negative`,
// 和「已超支」拿到 danger 是因为写了 `category: cancelled`,是同一个动作。
//
// 第二套的映射:
//   positive → success   negative → danger   warning → warning
//   pending / info / neutral → 无极性色(位置不是结果,和第一套的 open / active 同一条纪律)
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

const tone = () => load('./status-tone');

function toneOf(style) {
  const matched = /--business-status-([a-z]+)-background/u.exec(String(style?.backgroundColor ?? ''));
  return matched ? matched[1] : null;
}
const isCategorical = style => String(style?.backgroundColor ?? '').includes('--chart-');

// 三组真实样本,逐字来自 `/tmp/r13-B-internal-admin-system-base` 的授权域产物与生成契约。
// 选这三组是因为它们覆盖了第二套词汇的全部六个值,而且每一组里都有一个「下标色与极性色
// 相反」的值 —— 那正是 R13 的像素证据拍到的东西。
const ASSET_STATES = ['在用', '维修中', '已归还', '已报废'];
const ASSET_CATEGORIES = {
  在用: 'positive', 维修中: 'warning', 已归还: 'neutral', 已报废: 'negative',
};
const BUDGET_STATES = ['结余', '接近上限', '超支'];
const BUDGET_CATEGORIES = { 结余: 'positive', 接近上限: 'warning', 超支: 'negative' };
const IMPORT_STATES = ['待解析', '解析预览', '校验通过', '已写入'];
const IMPORT_CATEGORIES = {
  待解析: 'pending', 解析预览: 'info', 校验通过: 'positive', 已写入: 'positive',
};

test('声明为 negative 的值拿到 danger 调', needsRuntime, () => {
  const { statusAppearance } = tone();
  // 「已报废」是资产状态的第四个值,而第四个 chart 色是绿色 —— R13 的像素证据里它就是
  // 淡绿。声明说 negative,唯一的读法是坏消息。
  const scrapped = statusAppearance(ASSET_STATES, '已报废', undefined, ASSET_CATEGORIES);
  assert.ok(!isCategorical(scrapped),
    '授权域声明 `category: negative`,而 `DECLARED_CATEGORY_TONE` 只认 {done, cancelled},'
    + `于是「已报废」落回下标色 —— 第四个 chart 色是绿的。得到 ${JSON.stringify(scrapped)}`);
  assert.equal(toneOf(scrapped), 'danger', '声明说 negative,唯一读法是坏消息');
  assert.equal(toneOf(statusAppearance(BUDGET_STATES, '超支', undefined, BUDGET_CATEGORIES)),
    'danger', '「超支」声明 negative —— 一个预算台账里读的人就是在找这一行');
});

test('声明为 positive 的值拿到 success 调', needsRuntime, () => {
  const { statusAppearance } = tone();
  // 「在用」是第一个值,第一个 chart 色在 R13 的证据里是粉红 —— 一个正常在用的资产
  // 渲染成告警色,和「已报废」渲染成绿色是同一个错的两面。
  const inUse = statusAppearance(ASSET_STATES, '在用', undefined, ASSET_CATEGORIES);
  assert.equal(toneOf(inUse), 'success',
    `声明说 positive,而下标色把它画成粉红。得到 ${JSON.stringify(inUse)}`);
  assert.equal(toneOf(statusAppearance(BUDGET_STATES, '结余', undefined, BUDGET_CATEGORIES)),
    'success');
  // 一个字段声明两个 positive 是合法的,而且两个都得拿到绿色:声明不是词表,
  // 「校验通过」和「已写入」都被它自己的契约说成好结果,没有哪一个该被挤掉。
  // 这是 `statusAppearance` 里那条 claimant 规则**不适用于声明**的原因。
  for (const good of ['校验通过', '已写入']) {
    assert.equal(toneOf(statusAppearance(IMPORT_STATES, good, undefined, IMPORT_CATEGORIES)),
      'success', `${good} 声明为 positive;声明里的同义词不互相挤掉颜色`);
  }
});

test('声明为 warning 的值拿到 warning 调', needsRuntime, () => {
  const { statusAppearance } = tone();
  for (const [states, categories, value] of [
    [ASSET_STATES, ASSET_CATEGORIES, '维修中'],
    [BUDGET_STATES, BUDGET_CATEGORIES, '接近上限'],
  ]) {
    const style = statusAppearance(states, value, undefined, categories);
    assert.equal(toneOf(style), 'warning',
      `${value} 声明为 warning —— 这是运营台上「要有人管一下」的那一档,`
      + `既不是失败也不是正常。得到 ${JSON.stringify(style)}`);
  }
});

test('pending / info / neutral 是位置不是结果，不拿极性色', needsRuntime, () => {
  const { statusAppearance } = tone();
  // 和第一套里 `open` / `active` 完全同一条纪律:一条记录停在「待解析」不代表出了事,
  // 停在「已归还」也不代表成功。这三个值只能落到既有的词表/分类色那条路上。
  for (const [states, categories, value] of [
    [IMPORT_STATES, IMPORT_CATEGORIES, '待解析'],
    [IMPORT_STATES, IMPORT_CATEGORIES, '解析预览'],
    [ASSET_STATES, ASSET_CATEGORIES, '已归还'],
  ]) {
    const style = statusAppearance(states, value, undefined, categories);
    assert.ok(!['success', 'danger'].includes(String(toneOf(style))),
      `${value} 声明的是位置而不是结果,不能拿极性色;得到 ${JSON.stringify(style)}`);
  }
});

test('两套词汇共存，互不干扰', needsRuntime, () => {
  const { statusAppearance } = tone();
  // 出厂 pack 的四值域必须逐位不变 —— 这一轮加的是第二套,不是改第一套。
  const lifecycle = ['未开始', '执行中', '已结项', '已超支'];
  const factory = {
    未开始: 'open', 执行中: 'active', 已结项: 'done', 已超支: 'cancelled',
  };
  assert.equal(toneOf(statusAppearance(lifecycle, '已结项', undefined, factory)), 'success');
  assert.equal(toneOf(statusAppearance(lifecycle, '已超支', undefined, factory)), 'danger');
  for (const position of ['未开始', '执行中']) {
    assert.ok(!['success', 'danger'].includes(
      String(toneOf(statusAppearance(lifecycle, position, undefined, factory)))));
  }
  // 两套词汇的交集是空的,所以一个值域里的键不会意外命中另一个的映射。
  // 这条断言钉的是「没有第三套」:一个两边都没声明过的值,一个字都不许被猜。
  const unknown = statusAppearance(['甲', '乙'], '甲', undefined, { 甲: 'somethingElse' });
  assert.ok(!['success', 'danger', 'warning'].includes(String(toneOf(unknown))),
    '一个两套词汇都没有的 category 值,解析成什么都不算 —— 而不是解析成一个猜测');
});

// 端到端:拿一个真实生成的产品的 `contract.ts`,把它自己声明的每一个 `optionCategories`
// 喂给渲染器,断言极性值真的换了颜色。
//
// 这一条存在的理由是 R12-E 的教训:那一轮把 `category` 投进了契约,报告写「契约带了」,
// 而像素一个都没变 —— 契约里有键不等于屏幕上有颜色。所以这里断言的不是「契约里有
// optionCategories」,而是「读出来的 backgroundColor 不再是 chart 色」。
//
// 产物路径由环境变量给出,没有就跳过:测试不该硬依赖某个 /tmp 目录存在,但只要它在,
// 这一条就是唯一能挡住「契约带了、像素没变」再来一次的断言。
const contractFixture = process.env.NOCODE_CONTRACT_FIXTURE;
const needsContract = ts && contractFixture && existsSync(contractFixture)
  ? {}
  : { skip: 'set NOCODE_CONTRACT_FIXTURE to a generated client/src/contract.ts' };

test('端到端：真实契约里声明的极性值，渲染出来不再是下标色', needsContract, () => {
  const { statusAppearance } = tone();
  const source = readFileSync(contractFixture, 'utf8');
  // 取每一个 `optionCategories` 块,连同它前面最近的 `options` 数组 —— 下标色是按 options
  // 的顺序算的,所以必须拿真实顺序,才能证明「本来会是 chart 色」而不是恰好没色。
  const groups = [...source.matchAll(
    /"options":\s*\[([^\]]*)\][\s\S]{0,400}?"optionCategories":\s*\{([^}]*)\}/gu)];
  assert.ok(groups.length > 0,
    `${contractFixture} 里没有 optionCategories —— 这个产物不是授权域产的,换一个`);
  const POLAR = { positive: 'success', negative: 'danger', warning: 'warning' };
  let declaredCount = 0; let tonedCount = 0;
  for (const [, rawOptions, rawCategories] of groups) {
    const states = [...rawOptions.matchAll(/"([^"]+)"/gu)].map(match => match[1]);
    const categories = Object.fromEntries(
      [...rawCategories.matchAll(/"([^"]+)"\s*:\s*"([^"]+)"/gu)].map(m => [m[1], m[2]]));
    for (const [value, category] of Object.entries(categories)) {
      declaredCount += 1;
      if (!POLAR[category]) continue;
      tonedCount += 1;
      const style = statusAppearance(states, value, undefined, categories);
      assert.ok(!isCategorical(style),
        `「${value}」在契约里声明 category: ${category},渲染出来仍是下标色 —— `
        + `这正是 R12-E「契约带了而像素没变」的复现。得到 ${JSON.stringify(style)}`);
      assert.equal(toneOf(style), POLAR[category],
        `「${value}」声明 ${category},应当拿到 ${POLAR[category]} 调`);
    }
  }
  assert.ok(tonedCount > 0,
    `契约声明了 ${declaredCount} 个 category,却没有一个是极性值 —— 这条断言什么都没验到`);
  console.log(`  ${groups.length} 组 / ${declaredCount} 个声明值 / ${tonedCount} 个拿到语义色`);
});

test('StatusChip 在授权域产品上也自己读到声明', needsRuntime, () => {
  // 端到端的那一格:契约形状 → `fieldContract` → `declaredPolarity` → `DECLARED_CATEGORY_TONE`。
  // 调用点只给 state / states / entity / field,和仓库里 8 个调用点当前的写法一致。
  const { StatusChip } = load('./status-tone', {
    optionLabels: { 已报废: '已报废' },
    fields: {
      'EmployeeAsset.assetStatus': {
        name: 'assetStatus', options: ASSET_STATES, optionCategories: ASSET_CATEGORIES,
      },
    },
  });
  const chip = StatusChip({
    state: '已报废', states: ASSET_STATES, entity: 'EmployeeAsset', field: 'assetStatus',
  });
  assert.equal(toneOf(chip.props.style), 'danger',
    '授权域的契约里 `optionCategories` 就在那儿,chip 也已经会自己去读 —— '
    + `唯一缺的是这套词汇的对照表。得到 ${JSON.stringify(chip.props.style)}`);
});
