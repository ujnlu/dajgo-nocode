// 把 nocode 的源码静态检查从「正则读文本」升级到「TypeScript AST 读结构」，
// 并且只回答一个问题：**有没有一个看起来能按、按下去什么都不会发生的东西**。
//
// 为什么值得单开一个模块：这个仓库已经有两道门在管「假控件」，它们的豁免正好错开，
// 中间留了一个谁都看不见的洞（memory: fake-nav-toggle-diagnosed-not-fixed）：
//
//   inert-controls.mjs 的 inertGate（静态）  —— 能抓没有 onClick 的裸 <button>，
//                                              但**明确不看**自定义组件和 {...spread}；
//   browser-qa-collector.mjs 的 pointerInertControls（动态，真浏览器）
//                                           —— 只扫 div/li/article/section/span/p，
//                                              **结构性豁免** button / a[href] / [role] / [tabindex]。
//
// 于是 `<NavGroupHeader>执行</NavGroupHeader>` —— 一个自定义组件，内部渲染一个真的
// <button>、没有任何 handler —— 同时躲过两道门：静态那道把它当自定义组件跳过，
// 动态那道把它当真 button 跳过。用户看到的是六个像标签页一样的分组标题，点下去没反应。
//
// 正则做不到这一步的原因不是「正则不够强」，是这个判据**跨文件**：调用点在一个文件里、
// 组件定义在另一个文件里，要把两者接上必须先把标签名解析成一个定义。这正是 AST 买到的东西。
//
// 参考实现：static-product-ui/scripts/static-ui-source-audit.mjs。照抄的是它的三条设计，
// 不是它的判据：
//   1. typescript 从**被测应用自己的 node_modules** 里 require（本仓库根目录没有 node_modules，
//      也不该为了跑一道门去装一个）；
//   2. 取不到 parser 时报一个**独立的失败码**，不是静默返回「没发现问题」；
//   3. 扫描文件数撞上限时同理 —— 一个没跑完的检查报「通过」，报的是它没有看过的东西。
//
// 第 2、3 条是这个模块的核心，不是边角料。`status` 只有 'ok' 才代表「查过了，是干净的」。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

export const PARSER_UNAVAILABLE = 'NOCODE_TSX_PARSER_UNAVAILABLE';
export const SCAN_TRUNCATED = 'NOCODE_TSX_SCAN_TRUNCATED';
// 「解析器在，但这个文件解析不了」——第三种「没跑成」，之前它伪装成第四种「跑过了、是干净的」。
// 实测：2026-08-29 给 record-table.tsx 的空态分支加失败态时，把一段 `{/* … */}` 注释写进了
// 三元的 `? (` 里面。JSX 注释本身就是一个表达式容器，于是文件在下一行就停止解析。括号仍然
// 配平，所以 fragment-syntax.mjs 的括号扫描（它自己就写明「never a type-checker」）无话可说；
// 550 条单测全绿；直到把整个应用 scaffold 出来跑 tsc 才看见 TS1005。而这道 AST 门当时**扫过**
// 这个文件——`ts.createSourceFile` 是容错的，它照样返回一棵树，只是树里没有那段 JSX，于是
// 「零发现」。一个把不能编译的文件读成干净的扫描，正是本仓 absence-of-evidence 那一课。
export const UNPARSABLE_SOURCE = 'NOCODE_TSX_UNPARSABLE_SOURCE';
export const NON_SEMANTIC_CLICK_TARGET = 'NOCODE_NON_SEMANTIC_CLICK_TARGET';

const SOURCE_EXTENSIONS = new Set(['.tsx', '.jsx']);
const IGNORED_DIRECTORIES = new Set([
  '.git', '.manus', '.next', 'build', 'coverage', 'dist', 'node_modules', 'out', 'precomputed',
]);

// 「按下去应该有反应」的原生标签。只取这两个是刻意的：报的是**按钮性质的死控件**。
// input/select/textarea 没有 handler 也仍然是能用的表单控件，summary 由 details 自己驱动。
const PRESSABLE = new Set(['button', 'a']);

// 声明了交互意图的 role。带了这些的元素，别的门（以及浏览器 QA 的 INTERACTIVE_CONTROL_SELECTOR）
// 看得见它，本模块存在的理由是那些**谁都看不见**的，所以这里让路。
const INTERACTIVE_ROLES = new Set([
  'button', 'link', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'switch', 'checkbox', 'radio', 'option',
]);

/**
 * 从被测应用自己的依赖树里取 typescript。
 *
 * 不 fallback 到本进程的 require：本仓库根目录没有 typescript，而「悄悄换一个版本的 parser」
 * 和「悄悄不检查」是同一类问题的两种表现。取不到就是取不到，由调用方报成一等公民的失败。
 */
export function loadTypeScript(runtimeCwd) {
  try {
    return createRequire(path.join(runtimeCwd, 'package.json'))('typescript');
  } catch {
    return null;
  }
}

/**
 * 收集待扫描的 .tsx / .jsx。`roots` 可以是目录也可以是单个文件。
 *
 * `truncated` 是撞上限、不是「刚好等于上限」：files.length 先收到 limit + 1 再切，
 * 这样「正好 limit 个文件」不会被误报成没扫完。
 */
export function collectSourceFiles(roots, { limit = 600 } = {}) {
  const files = [];
  const visit = (entryPath) => {
    if (files.length > limit) return;
    let stat;
    try { stat = fs.lstatSync(entryPath); } catch { return; }
    if (stat.isSymbolicLink()) return;
    if (stat.isFile()) {
      const name = path.basename(entryPath);
      if (!SOURCE_EXTENSIONS.has(path.extname(name))) return;
      if (/\.(?:spec|test)\.[jt]sx$/u.test(name)) return;
      files.push(entryPath);
      return;
    }
    if (!stat.isDirectory()) return;
    let entries = [];
    try { entries = fs.readdirSync(entryPath, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (files.length > limit) return;
      if (entry.isDirectory() && IGNORED_DIRECTORIES.has(entry.name)) continue;
      visit(path.join(entryPath, entry.name));
    }
  };
  for (const root of [roots].flat()) visit(root);
  files.sort();
  return { files: files.slice(0, limit), truncated: files.length > limit, limit };
}

// ---------------------------------------------------------------------------
// JSX 遍历
// ---------------------------------------------------------------------------

function attributesOf(ts, sourceFile, element) {
  const names = new Set();
  const literals = new Map();
  let spread = false;
  for (const property of element.attributes.properties) {
    if (ts.isJsxSpreadAttribute(property)) { spread = true; continue; }
    if (!ts.isJsxAttribute(property)) continue;
    const name = property.name.getText(sourceFile);
    names.add(name);
    const init = property.initializer;
    if (init && ts.isStringLiteral(init)) literals.set(name, init.text);
    else if (init && ts.isJsxExpression(init) && init.expression) {
      if (ts.isStringLiteral(init.expression) || ts.isNoSubstitutionTemplateLiteral(init.expression)) {
        literals.set(name, init.expression.text);
      }
    }
  }
  return { names, literals, spread };
}

function describe(ts, sourceFile, element) {
  return {
    tag: element.tagName.getText(sourceFile),
    ...attributesOf(ts, sourceFile, element),
    line: sourceFile.getLineAndCharacterOfPosition(element.getStart(sourceFile)).line + 1,
  };
}

/**
 * 走一遍 JSX，对每个开标签调用 `visit(shape, ancestors)`。
 *
 * `ancestors` 只包含**真正的 JSX 祖先**：写在 prop 里的元素（`icon={<Foo/>}`）单独遍历，
 * 不继承外层祖先 —— 否则一个 `<Tooltip content={<button/>}>` 会被算成 button 在 Tooltip 里面。
 */
export function walkJsx(ts, sourceFile, root, visit) {
  const ancestors = [];
  const recurse = (node) => {
    if (!node) return;
    if (ts.isJsxElement(node)) {
      const open = node.openingElement;
      const shape = describe(ts, sourceFile, open);
      visit(shape, ancestors, open);
      ts.forEachChild(open.attributes, recurse);
      ancestors.push(shape);
      for (const child of node.children) recurse(child);
      ancestors.pop();
      return;
    }
    if (ts.isJsxSelfClosingElement(node)) {
      const shape = describe(ts, sourceFile, node);
      visit(shape, ancestors, node);
      ts.forEachChild(node.attributes, recurse);
      return;
    }
    ts.forEachChild(node, recurse);
  };
  recurse(root);
}

const isComponentName = name => /^[A-Z][A-Za-z0-9_]*$/u.test(name);

/**
 * 一个元素上「有可能被激活」的理由。返回 null 表示一个都没有。
 *
 * 弃权（返回一个理由而不是 null）比误报重要：`{...spread}` 可能带着 onClick，
 * `asChild` 是 Radix 把 handler cloneElement 下来的写法，`disabled` 是刻意关掉的。
 * 三者都判成「有理由」，跟 inertGate 对 spread 的处理保持同一条口径。
 */
export function activationReason(shape) {
  if (shape.spread) return 'spread';
  for (const name of shape.names) if (/^on[A-Z]/u.test(name)) return name;
  if (shape.names.has('href') || shape.names.has('to')) return 'href';
  if (shape.literals.get('type') === 'submit') return 'submit';
  if (shape.names.has('asChild')) return 'asChild';
  if (shape.names.has('disabled')) return 'disabled';
  if (INTERACTIVE_ROLES.has(shape.literals.get('role'))) return 'role';
  return null;
}

// 祖先里有这些东西，就不判。都是「父元素会把 handler 传下来」的真实写法：
// Radix 的 `asChild`/`*Trigger` 走 cloneElement，`<a href>`/`<label>` 由外层承担点击。
function ancestorAbstains(ancestors) {
  return ancestors.some(ancestor => {
    if (ancestor.names.has('asChild')) return true;
    if (isComponentName(ancestor.tag) && /(?:Trigger|Link)$/u.test(ancestor.tag)) return true;
    if (ancestor.tag === 'a' && ancestor.names.has('href')) return true;
    if (ancestor.tag === 'label') return true;
    return false;
  });
}

// ---------------------------------------------------------------------------
// 组件表
// ---------------------------------------------------------------------------

/**
 * 把「函数名 -> 定义」收集起来。只认首字母大写、且函数体里出现过 JSX 的顶层函数
 * （`function Foo(){}` 与 `const Foo = () => {}` 两种写法）。
 *
 * 同名定义出现在两个文件里就把这个名字**整个作废**：本模块唯一的跨文件动作就是把标签名接到
 * 一个定义上，接错了得到的是一条自信的假发现（memory: browser-script-selector-measures-wrong-element）。
 */
export function collectComponents(ts, parsed) {
  const byName = new Map();
  const ambiguous = new Set();
  for (const { file, sourceFile } of parsed) {
    const record = (name, node) => {
      if (!isComponentName(name)) return;
      let hasJsx = false;
      const look = n => {
        if (hasJsx) return;
        if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) { hasJsx = true; return; }
        ts.forEachChild(n, look);
      };
      look(node);
      if (!hasJsx) return;
      if (byName.has(name) && byName.get(name).file !== file) ambiguous.add(name);
      if (!byName.has(name)) byName.set(name, { name, file, sourceFile, node });
    };
    const visit = (node) => {
      if (ts.isFunctionDeclaration(node) && node.name) record(node.name.getText(sourceFile), node);
      else if (ts.isVariableDeclaration(node) && node.initializer
        && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) {
        record(node.name.getText(sourceFile), node.initializer);
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  for (const name of ambiguous) byName.delete(name);
  return byName;
}

/** 一个组件的函数体里有没有没法被激活的原生按压控件。 */
function analyseComponent(ts, component) {
  const inert = [];
  walkJsx(ts, component.sourceFile, component.node, (shape, ancestors) => {
    if (!PRESSABLE.has(shape.tag)) return;
    if (ancestorAbstains(ancestors)) return;
    if (activationReason(shape) === null) inert.push(shape);
  });
  return { inert };
}

// ---------------------------------------------------------------------------
// 判据
// ---------------------------------------------------------------------------

/**
 * 这个自定义标签**自己的函数体**里有没有一个按下去没反应的原生控件。
 *
 * 只看一层，不沿着组合树往上传染 —— 这一条是量出来的，不是选出来的。在一个真实生成应用
 * （122 个 .tsx）里注入一个死的 `<NavGroupHeader>` 之后，允许递归的版本报了 5 条：
 * `<NavGroupHeader>` 一条，然后是包着它的 `<ViewNav>`、`<SidebarNav>`、`<Shell>`，
 * 一路传到 `main.tsx` 的 `<App>`。后面四条句句属实、条条没用：`<App>` 里确实间接渲染着那个
 * button，但没有人会去 App.tsx 修它。一个缺陷只有一个该改的地方，就是直接持有它的那个
 * 组件的调用点。
 */
function inertControlOf(ts, components, analysed, tag) {
  const component = components.get(tag);
  if (!component) return null;
  if (!analysed.has(tag)) analysed.set(tag, analyseComponent(ts, component));
  const { inert } = analysed.get(tag);
  return inert.length > 0 ? { control: inert[0], definedIn: component.file } : null;
}

/**
 * 唯一的判据：一个自定义组件的调用点，本身没有任何激活理由，而它解析下去**确实**落到一个
 * 真的 `<button>` / `<a>` 上、那个原生控件也没有任何激活理由。
 *
 * 「看起来可点」在这里不是靠 cursor-pointer 之类的样式猜的，是解析出来的：它渲染成了一个
 * 按钮。这比样式启发式窄，代价是漏掉纯装饰性的假按钮，换来的是这条判据在真实生成应用上
 * 零误报（见 tests/tsx-ast.test.mjs 里的标定说明）。
 *
 * 刻意**不**报的东西：页面里直接写的、没有 handler 的裸 `<button>`。那个 inertGate 本来就抓，
 * 这里再报一遍只是把同一条发现说两次。这道门只补它明说不看的那一半。
 */
export function nonSemanticClickTargets(ts, parsed, { projectRoot } = {}) {
  const components = collectComponents(ts, parsed);
  const analysed = new Map();
  const findings = [];
  const relative = file => (projectRoot ? path.relative(projectRoot, file).split(path.sep).join('/') : file);
  for (const { file, sourceFile } of parsed) {
    walkJsx(ts, sourceFile, sourceFile, (shape, ancestors) => {
      if (!isComponentName(shape.tag)) return;
      if (!components.has(shape.tag)) return;
      if (activationReason(shape) !== null) return;
      if (ancestorAbstains(ancestors)) return;
      // 报的是**使用它的地方**，不是定义处：用户看见的是页面上那个 `<NavGroupHeader>`，
      // 而一个没有任何人渲染的死组件不构成交付缺陷。
      const resolved = inertControlOf(ts, components, analysed, shape.tag);
      if (!resolved) return;
      if (resolved.control.line === shape.line && resolved.definedIn === file) return;
      findings.push({
        code: NON_SEMANTIC_CLICK_TARGET,
        file: relative(file),
        line: shape.line,
        tag: shape.tag,
        control: {
          tag: resolved.control.tag,
          file: relative(resolved.definedIn),
          line: resolved.control.line,
        },
        actual: `<${shape.tag}> 渲染成一个 <${resolved.control.tag}>，`
          + `调用点和 ${relative(resolved.definedIn)}:${resolved.control.line} 的原生控件都没有 onClick / href / type="submit" / {...spread}`,
        expected: '一个能按的东西要么自己带 handler，要么由调用点传一个进去；'
          + '两边都没有的时候它只是长得像按钮',
      });
    });
  }
  return findings;
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

/**
 * @param {object} options
 * @param {string|string[]} options.roots 要扫的目录或文件
 * @param {string} options.runtimeCwd typescript 从这里的 node_modules 取
 * @param {string} [options.projectRoot] 报告里路径相对于它
 * @param {number} [options.limit]
 * @param {object} [options.typescript] 直接注入 parser（测试用；生产路径不传，走 loadTypeScript）
 * @returns {{status: 'ok'|'parser-unavailable'|'truncated', findings: object[], scannedFiles: number, warnings: object[], parser: string|null}}
 */
export function auditTsxSources({ roots, runtimeCwd, projectRoot = null, limit = 600, typescript = null } = {}) {
  const collection = collectSourceFiles(roots, { limit });
  const warnings = [];
  if (collection.truncated) {
    warnings.push({
      code: SCAN_TRUNCATED,
      actual: `待扫描的 .tsx/.jsx 超过 ${collection.limit} 个`,
      expected: `一次有界扫描最多 ${collection.limit} 个文件；把剩下的分批扫，别把没看过的部分当成干净的`,
    });
  }
  const ts = typescript ?? (runtimeCwd ? loadTypeScript(runtimeCwd) : null);
  if (!ts) {
    // 这不是「没发现问题」。检查根本没跑起来 —— 报成一等公民的失败码，
    // 让调用方能把它跟「跑过了、是干净的」区分开。
    return {
      status: 'parser-unavailable',
      parser: null,
      scannedFiles: 0,
      findings: [],
      warnings: [
        {
          code: PARSER_UNAVAILABLE,
          actual: `${runtimeCwd ?? '(未提供 runtimeCwd)'} 里解析不到 typescript`,
          expected: '被测应用自己 node_modules 里的 typescript；这道门没有它就没有跑，'
            + '结果不能读成通过',
        },
        ...warnings,
      ],
    };
  }
  const parsed = [];
  for (const file of collection.files) {
    let source;
    try { source = fs.readFileSync(file, 'utf8'); } catch { continue; }
    if (source.length > 2_000_000) continue;
    parsed.push({
      file,
      sourceFile: ts.createSourceFile(
        file, source, ts.ScriptTarget.Latest, true,
        path.extname(file) === '.jsx' ? ts.ScriptKind.JSX : ts.ScriptKind.TSX,
      ),
    });
  }
  // 解析诊断是这次扫描的自证：有诊断的文件，它给出的「零发现」没有意义。
  // `parseDiagnostics` 不是公开 API 的一部分，所以取不到时按「没有诊断」处理——
  // 这条路只会让门退回到它原来的行为，不会把它变成一个恒假的守卫。
  for (const entry of parsed) {
    const diagnostics = entry.sourceFile.parseDiagnostics ?? [];
    if (diagnostics.length === 0) continue;
    const first = diagnostics[0];
    const line = entry.sourceFile.getLineAndCharacterOfPosition
      ? entry.sourceFile.getLineAndCharacterOfPosition(first.start ?? 0).line + 1
      : 0;
    const message = typeof first.messageText === 'string'
      ? first.messageText
      : (first.messageText?.messageText ?? '解析失败');
    warnings.push({
      code: UNPARSABLE_SOURCE,
      actual: `${projectRoot ? path.relative(projectRoot, entry.file) : entry.file}:${line} `
        + `TS${first.code}: ${message}`,
      expected: '每个随产品出货的 .tsx 都要能解析；解析不了的文件上，这次扫描的「零发现」'
        + '说明的是扫描没读到东西，不是文件没问题',
    });
  }
  const findings = nonSemanticClickTargets(ts, parsed, { projectRoot });
  return {
    status: warnings.some(entry => entry.code === UNPARSABLE_SOURCE)
      ? 'unparsable'
      : collection.truncated ? 'truncated' : 'ok',
    parser: ts.version ?? 'unknown',
    scannedFiles: parsed.length,
    findings,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// 手写页面的源码审计
// ---------------------------------------------------------------------------
//
// 只对 `pages/views/*.tsx` 里**不经过 `ViewRenderer`** 的那几个文件跑。共享渲染器的每一处
// 控件都在 `template-fragment/` 的测试和 `judge` 的浏览器基线里，而一张手写页两边都不在：
// 它是 `nocode guard-pages` 唯一会碰的东西，也是这三条规则唯一有资格说话的地方。刻意
// **不**接进 `verify` 的门：共享渲染器在这三条上是干净的（标定见 tests），把它们放进每次
// 交付都要过的门只会给一个从不出错的地方加一道永远绿的检查。
//
// 三条判据抄自 static-product-ui/scripts/static-ui-source-audit.mjs 的三条失败规则，
// 阈值一字未改；改的是**范围**——那边扫整个项目，这里只扫作者自己写的页。
export const CLICK_ON_NON_CONTROL = 'NOCODE_CLICK_ON_NON_CONTROL';
export const EXPOSED_IMPLEMENTATION_COPY = 'NOCODE_EXPOSED_IMPLEMENTATION_COPY';
export const DEAD_LINK = 'NOCODE_DEAD_LINK';

// 自己就是控件的原生标签：带 onClick 不需要再补 role / tabIndex / 键盘。`a` 单独处理——
// 只有带 href 的 `a` 才是链接，`<a onClick>` 没有 href 就是一个 span。
const NATIVE_CONTROLS = new Set(['button', 'input', 'label', 'option', 'select', 'summary', 'textarea']);
const CLICK_ROLES = new Set(['button', 'checkbox', 'link', 'menuitem', 'switch', 'tab', 'option', 'radio']);

// 出现在**用户看得见的文案**里就算：这些词说的是实现方式，不是产品。评审把「演示数据」
// 读成「没做完」，而不是读成「这是演示」。列表与来源一致；产品自己的登录页说「演示身份」
// 的那几句不在这个集合里，那是 eval-sign-in 刻意的披露，且它不是手写页。
const IMPLEMENTATION_COPY = /(?:mock data|static demo|demo only|for demonstration only|prototype only|reset demo data|模拟数据|演示数据|仅供演示|仅供原型|原型数据|重置演示数据)/iu;

function jsxTextOf(ts, node) {
  if (ts.isJsxText(node)) return node.text;
  if (ts.isJsxExpression(node) && node.expression) {
    const inner = node.expression;
    if (ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner)) return inner.text;
  }
  return null;
}

/**
 * @param {object} ts
 * @param {{file: string, sourceFile: object}[]} parsed
 * @param {{projectRoot?: string|null}} [options]
 */
export function authoredPageFindings(ts, parsed, { projectRoot = null } = {}) {
  const findings = [];
  const relative = file => (projectRoot ? path.relative(projectRoot, file).split(path.sep).join('/') : file);
  for (const { file, sourceFile } of parsed) {
    walkJsx(ts, sourceFile, sourceFile, (shape, ancestors, node) => {
      const tag = shape.tag;
      const lowercase = /^[a-z][a-z0-9-]*$/u.test(tag);

      // 1. 非语义点击目标：小写原生标签带 onClick，自己不是控件，也没把自己声明成控件。
      //    三样东西缺哪样报哪样——role 让读屏器知道它能按，tabIndex 让键盘到得了，
      //    onKeyDown/onKeyUp 让 Enter/Space 真的触发。`{...spread}` 弃权，和 activationReason 同口径。
      if (lowercase && shape.names.has('onClick') && !shape.spread
        && !NATIVE_CONTROLS.has(tag)
        && !(tag === 'a' && shape.names.has('href'))
        && shape.literals.get('aria-hidden') !== 'true'
        && !ancestorAbstains(ancestors)) {
        const missing = [];
        if (!CLICK_ROLES.has(shape.literals.get('role'))) missing.push('role');
        if (!shape.names.has('tabIndex')) missing.push('tabIndex');
        if (!shape.names.has('onKeyDown') && !shape.names.has('onKeyUp')) missing.push('onKeyDown');
        if (missing.length > 0) {
          findings.push({
            code: CLICK_ON_NON_CONTROL,
            file: relative(file),
            line: shape.line,
            tag,
            missing,
            actual: `<${tag} onClick> 缺 ${missing.join(' / ')}`,
            expected: '要么换成 <button type="button">，要么补齐 role、tabIndex={0} 和 onKeyDown：'
              + '鼠标点得到的东西键盘和读屏器也要到得了',
          });
        }
      }

      // 3. 死链接：`href="#"` / `javascript:` 是一个 span 在冒充链接，按下去要么跳到页顶，
      //    要么什么都不做。
      if (tag === 'a') {
        const href = shape.literals.get('href');
        if (href !== undefined && (href.trim() === '' || href.trim() === '#' || /^javascript:/iu.test(href.trim()))) {
          findings.push({
            code: DEAD_LINK,
            file: relative(file),
            line: shape.line,
            href,
            actual: `<a href=${JSON.stringify(href)}>`,
            expected: '一个真的路由（`to` / `href="/…"`），或者一个 <button type="button">',
          });
        }
      }

      // 2. 暴露实现的文案：只看 JSX 子节点里的文本与字符串字面量，不看 className、不看注释。
      if (node && ts.isJsxOpeningElement(node) && node.parent && ts.isJsxElement(node.parent)) {
        for (const child of node.parent.children) {
          const text = jsxTextOf(ts, child);
          if (text === null) continue;
          const match = IMPLEMENTATION_COPY.exec(text);
          if (!match) continue;
          findings.push({
            code: EXPOSED_IMPLEMENTATION_COPY,
            file: relative(file),
            line: sourceFile.getLineAndCharacterOfPosition(child.getStart(sourceFile)).line + 1,
            sample: text.replace(/\s+/gu, ' ').trim().slice(0, 80),
            actual: `页面文案里出现「${match[0]}」`,
            expected: '产品语言：说这份数据是什么、这个限制对用户意味着什么，不说它是怎么做出来的',
          });
        }
      }
    });
  }
  // 按出现顺序报，不按遍历顺序：`<main>` 的直接文本子节点在访问 `<main>` 时就被读到，
  // 会排在它后面的 `<p>` 之前，而读者要的是「从上往下」。
  findings.sort((left, right) => (left.file < right.file ? -1 : left.file > right.file ? 1 : left.line - right.line));
  return findings;
}

/**
 * 对一组已经读进内存的页面源码跑上面三条。入参是 `readPageSources` 的形状，因为调用方
 * （`guard-pages`）手里已经有源码；再从磁盘读一遍是第二个答案在等着漂移。
 *
 * @param {{file: string, source: string}[]} pages
 * @param {{runtimeCwd?: string, typescript?: object}} options
 * @returns {{status: 'ok'|'parser-unavailable'|'unparsable', findings: object[], warnings: object[], scannedFiles: number}}
 */
export function auditPageSources(pages, { runtimeCwd = null, typescript = null } = {}) {
  const ts = typescript ?? (runtimeCwd ? loadTypeScript(runtimeCwd) : null);
  if (!ts) {
    return {
      status: 'parser-unavailable',
      scannedFiles: 0,
      findings: [],
      warnings: [{
        code: PARSER_UNAVAILABLE,
        actual: `${runtimeCwd ?? '(未提供 runtimeCwd)'} 里解析不到 typescript`,
        expected: '被测应用自己 node_modules 里的 typescript；这次审计没有跑，结果不能读成通过',
      }],
    };
  }
  const warnings = [];
  const parsed = [];
  for (const page of pages) {
    if (typeof page?.source !== 'string' || page.source.length > 2_000_000) continue;
    const sourceFile = ts.createSourceFile(
      page.file, page.source, ts.ScriptTarget.Latest, true,
      path.extname(page.file) === '.jsx' ? ts.ScriptKind.JSX : ts.ScriptKind.TSX,
    );
    const diagnostics = sourceFile.parseDiagnostics ?? [];
    if (diagnostics.length > 0) {
      const first = diagnostics[0];
      const message = typeof first.messageText === 'string' ? first.messageText : (first.messageText?.messageText ?? '解析失败');
      warnings.push({
        code: UNPARSABLE_SOURCE,
        actual: `${page.file}:${sourceFile.getLineAndCharacterOfPosition(first.start ?? 0).line + 1} TS${first.code}: ${message}`,
        expected: '解析不了的页面上，这次审计的「零发现」说明的是没读到东西，不是页面没问题',
      });
    }
    parsed.push({ file: page.file, sourceFile });
  }
  return {
    status: warnings.length > 0 ? 'unparsable' : 'ok',
    scannedFiles: parsed.length,
    findings: authoredPageFindings(ts, parsed),
    warnings,
  };
}
