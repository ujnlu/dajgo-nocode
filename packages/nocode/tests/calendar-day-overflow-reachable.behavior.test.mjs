// 日历格里溢出的那几条记录必须有一条出路。
//
// R16 在 frappe-light-c-only-02 上实测:造密集夹具(day 1 放 9 条、day 9 放 6 条、
// day 16 放 6 条),量 DOM 得到
//
//   day=1  txt="1|密度01-9|密度01-8|密度01-7|密度01-6||还有 5 条"
//   day=9  txt="9|密度09-6|密度09-5|密度09-4|密度09-3||还有 2 条"
//
// 三个格子**都只直显 4 条**。那个 4 是 `schedule-calendar.tsx` 的 `DAY_CAP`,而它的论证是
// 对的:没有上限时,一天 20 条会把那一整周七格全撑成 20 条高,其余六格空着。
//
// 问题不在阈值,在**那行「还有 N 条」是一段静态 `<p>`**。逐层查过它的出路:
//
//   - 格子自己的 `onClick` 挂在 `onSelectDay` 上,而 `entity-view-adapters.tsx` 只传
//     `renderRecord`,并且在注释里写明了为什么不传 `onSelectDay`(「a day is not a record」)。
//     全仓库 `rg onSelectDay` 只有三处命中,全是注释与形参,**没有一个调用方**。
//   - 那行字不是 `<button>`,没有 `onClick`,键盘到不了,读屏读不成控件。
//
// 于是第 5 条往后的记录在这个页面上**静默不可达** —— 一天 9 条只有 4 条存在过。那不是密度
// 取舍,是数据不可见。
//
// 这条测试量的是**行为**:按下那个溢出指示,同一格里渲染出的记录条数必须从 4 变成 9;再按
// 一次必须回到 4。不是快照、不是 className、不是「文件里有 button 这个词」——是按下去真的
// 改了渲染出来的东西。
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import { templateFile, tsxRuntimeTypeScript } from './paths.mjs';

const ts = tsxRuntimeTypeScript();
const needsRuntime = ts
  ? {}
  : { skip: 'TSX behavior not verified: set NOCODE_TSX_RUNTIME to an installed app (typescript required).' };

const jsx = (type, props) => ({ type, props: props ?? {} });

// R16 那次密集测量的同一天与同一个条数:day 1 放 9 条。4 直显 + 5 条溢出,「还有 5 条」
// 就是它印在页面上的那句话。
const DAY = new Date(2026, 9, 1);
const RECORDS = Array.from({ length: 9 }, (_, index) => ({
  id: `dense-${index + 1}`,
  date: DAY,
  label: `密度01-${9 - index}`,
}));

// 同一个 harness 形状抄 `interaction-feedback.behavior.test.mjs`:真模块进 vm,只替掉
// hook 与 UI 边界。`useState` 必须是**有记忆**的那一版 —— 这条测试量的就是按下去之后状态
// 变了没有,一个每次返回初值的替身会让它永远绿。
function harness(file, name) {
  const state = [], modules = new Map();
  let cursor = 0;
  const externals = {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
        return [state[index], next => { state[index] = typeof next === 'function' ? next(state[index]) : next; }];
      },
      useMemo: work => work(),
    },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: props => props.children },
    '@/lib/utils': { cn: (...classes) => classes.filter(Boolean).join(' ') },
    // 语言不是这条测试的判据,但它必须是一门 `MORE_COPY` 认得的语言:落到英文兜底也一样
    // 能量出条数,只是断言里那句中文会读不出来。
    '@/business/localized-contract': { CONTRACT: { locale: 'zh-CN' } },
  };
  const context = vm.createContext({ console, Intl, Date });
  function load(request) {
    if (Object.hasOwn(externals, request)) return externals[request];
    if (request.endsWith('.css')) return {};
    assert.ok(request.startsWith('./') || request.startsWith('../'), `Unsubstituted external: ${request}`);
    const stem = path.join(path.dirname(file), request);
    const filename = ['.tsx', '.ts'].map(ext => stem + ext).find(existsSync);
    assert.ok(filename, `Missing source ${request}`);
    if (modules.has(filename)) return modules.get(filename);
    const result = ts.transpileModule(readFileSync(filename, 'utf8'), {
      fileName: filename,
      reportDiagnostics: true,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    });
    assert.deepEqual(
      result.diagnostics.filter(diagnostic => diagnostic.category === ts.DiagnosticCategory.Error), [], filename,
    );
    const module = { exports: {} };
    modules.set(filename, module.exports);
    vm.runInContext(`(function(require,module,exports){${result.outputText}\n})`, context, { filename })(
      load, module, module.exports,
    );
    return module.exports;
  }
  function expand(node) {
    if (Array.isArray(node)) return node.flatMap(item => expand(item));
    if (node == null || typeof node === 'boolean') return [];
    if (typeof node !== 'object') return [node];
    if (typeof node.type === 'function') return expand(node.type(node.props));
    return [{ ...node, props: { ...node.props, children: expand(node.props.children) } }];
  }
  const source = load(`./${path.basename(file).replace(/\.tsx$/u, '')}`);
  return props => { cursor = 0; return expand(source[name](props)); };
}

function nodes(tree, predicate) {
  return tree.flatMap(node => (typeof node !== 'object' ? [] : [
    ...(predicate(node) ? [node] : []),
    ...nodes(node.props.children ?? [], predicate),
  ]));
}
const one = (tree, predicate, what) => {
  const found = nodes(tree, predicate);
  assert.equal(found.length, 1, `expected exactly one ${what}, found ${found.length}`);
  return found[0];
};
// 被按的那一格。`data-calendar-day` 是 `dayKey` 的产出,与组件内部同一个式子。
const cellOf = tree => one(
  tree,
  node => node.props['data-calendar-day'] === `${DAY.getFullYear()}-${DAY.getMonth()}-${DAY.getDate()}`,
  'day cell for the dense day',
);
// 那一格里真的画出来的记录条数。`data-record-id` 是每条记录的载体,数它就是数「这一格
// 现在让读者看到几条」。
const drawnIn = cell => nodes([cell], node => node.props['data-record-id'] !== undefined).length;
const overflowIn = cell => one(
  [cell], node => node.props['data-day-overflow'] !== undefined, 'overflow indicator',
);

test('日历格溢出的记录必须打得开：按下溢出指示，同一格从 4 条变成全部 9 条', needsRuntime, async () => {
  const file = await templateFile('client/src/components/structures/schedule-calendar.tsx');
  const render = harness(file, 'ScheduleCalendar');
  const props = { month: DAY, records: RECORDS };

  // 折起来的样子:9 条只画 4 条,溢出指示说还有 5 条。这就是 R16 量到的那个数。
  let cell = cellOf(render(props));
  assert.equal(drawnIn(cell), 4, '折叠时这一格应当只直显 DAY_CAP 条');
  const indicator = overflowIn(cell);
  assert.equal(indicator.props['data-day-overflow'], 5, '溢出指示要说清还有几条');

  // 溢出指示必须是一个**控件**,不是一段字。键盘到不了的出路等于没有出路。
  assert.equal(indicator.type, 'button', '溢出指示必须是 button —— 一段静态文字点不开，那就不是出路');
  assert.equal(typeof indicator.props.onClick, 'function', '溢出指示必须真的能被按下');
  assert.equal(indicator.props['aria-expanded'], false, '折叠时 aria-expanded 应当是 false');

  // 按下去。这一条是整条测试的全部:同一格渲染出的记录条数必须从 4 变成 9。
  indicator.props.onClick({ stopPropagation() {} });
  cell = cellOf(render(props));
  assert.equal(
    drawnIn(cell), RECORDS.length,
    '按下溢出指示之后这一格必须画出全部记录 —— 打不开的折叠就是静默丢弃',
  );
  assert.equal(overflowIn(cell).props['aria-expanded'], true, '展开后 aria-expanded 应当是 true');

  // 再按一次收回。展开是可逆的,否则一天 40 条的格子把整周永久撑高,正是 `DAY_CAP` 要避免
  // 的那件事。
  overflowIn(cell).props.onClick({ stopPropagation() {} });
  cell = cellOf(render(props));
  assert.equal(drawnIn(cell), 4, '再按一次必须收回到折叠态');
});

test('展开只影响被按的那一格，其余格子不跟着变高', needsRuntime, async () => {
  const file = await templateFile('client/src/components/structures/schedule-calendar.tsx');
  const render = harness(file, 'ScheduleCalendar');
  // 同一个月里的第二个密集日:day 9 放 6 条,与 R16 那次测量同形。
  const other = new Date(2026, 9, 9);
  const records = [
    ...RECORDS,
    ...Array.from({ length: 6 }, (_, index) => ({ id: `dense09-${index}`, date: other, label: `密度09-${index}` })),
  ];
  const props = { month: DAY, records };
  const otherKey = `${other.getFullYear()}-${other.getMonth()}-${other.getDate()}`;
  const otherCell = tree => one(tree, node => node.props['data-calendar-day'] === otherKey, 'the other dense cell');

  let tree = render(props);
  assert.equal(drawnIn(cellOf(tree)), 4);
  assert.equal(drawnIn(otherCell(tree)), 4);

  overflowIn(cellOf(tree)).props.onClick({ stopPropagation() {} });
  tree = render(props);
  assert.equal(drawnIn(cellOf(tree)), 9, '被按的那一格展开');
  assert.equal(
    drawnIn(otherCell(tree)), 4,
    '没被按的格子必须保持折叠 —— 一个「全部展开」的开关会让整月跟着最满的一天长高',
  );
});
