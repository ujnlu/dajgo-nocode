// Controls that render and do nothing.
//
// Every gate this Skill runs, and the browser pass too, looks at controls that
// *declare* themselves: `data-business-action` is how QA finds a command and decides
// whether it produced a result. A control carrying no marker is not checked by
// anything -- so a search box, a notification bell, a help button and a day/week/month
// toggle can all ship, all render, and all do nothing, and every gate passes.
//
// That is what a delivered app looked like: a full operations shell whose chrome was
// entirely inert. The pages were real underneath; the product read as fake because the
// first five things a person clicks were.
//
// The check is static and narrow on purpose. It flags a *raw* element -- `button`,
// `input`, `select`, `textarea`, `a` -- that carries no way to do anything: no
// handler, no `href`, no `type="submit"`, no spread that could be carrying one. A
// component (`<ActionButton>`, `<EntityForm>`) is never flagged, because what it does
// with its props is not visible here. False negatives are fine; a false positive that
// makes an author delete a working control is not.

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isAuthoredPath } from './open-shell.mjs';

const RAW_OPEN = /<(button|input|select|textarea|a)(?=[\s/>])/gu;

// 开标签的属性段,认得 `{ … }` 里的 `>`。
//
// 从前一条正则 `(\s[^>]*?)?>` 在第一个 `>` 处收口,而 JSX 属性里常有比较:
// `className={cn('…', rows.length>0 ? 'a' : 'b')}` —— 扫到 `rows.length>` 就当标签结束了,
// 后面的 `onClick={…}` 根本没被读到,于是一个带 handler 的月份按钮被报成 inert,整份 verify 变红。
// 这里按花括号深度与引号扫到真正的 `>`;找不到闭合就放弃这一处(宁可漏报,不误伤)。
function* rawControls(code) {
  for (const open of code.matchAll(RAW_OPEN)) {
    let index = open.index + open[0].length; let depth = 0; let quote = null; let end = -1;
    while (index < code.length) {
      const character = code[index];
      if (quote) { if (character === '\\') index += 1; else if (character === quote) quote = null; }
      else if (character === '"' || character === "'") quote = character;
      else if (character === '{') depth += 1;
      else if (character === '}') depth = Math.max(0, depth - 1);
      else if (character === '>' && depth === 0) { end = index; break; }
      index += 1;
    }
    if (end === -1) continue;
    const attributes = code.slice(open.index + open[0].length, end).replace(/\/$/u, '');
    yield { index: open.index, tag: open[1], attributes, whole: code.slice(open.index, end + 1) };
  }
}

// Anything that could make the element do something. A spread counts: `{...props}`
// may carry `onClick`, and this file cannot see where it came from.
const ACTIVE = [
  /\bon[A-Z]\w+\s*=/u,          // onClick, onChange, onSubmit, onKeyDown…
  /\{\s*\.\.\./u,                // {...props}, {...actionProps('x')}
  /\btype\s*=\s*["'{]?submit/u,  // a form's own submit
  /\bhref\s*=/u,
  /\bdisabled\b/u,               // deliberately inert, and says so
  /\bform\s*=/u,
];

// A `label`/`value` pair with a `name` inside a form is wired by the form, not by the
// element. Flagging those would fail every uncontrolled form in the codebase.
const FORM_WIRED = /\bname\s*=/u;

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length;
}

// Authored means the author wrote it, and `isAuthoredPath` is one half of that: it
// excludes the runtime directories but not the loose template components beside them.
// `DashboardLayout.tsx` ships with a menu button whose handler lives in a prop, and
// reporting forge's own file to an author is the false positive that makes a gate get
// ignored. So: a path the shipped template also has is forge's, whoever last wrote it.
async function templatePaths() {
  const { forgeTemplatesRoot, FORGE_TEMPLATE } = await import('./lib/assets.mjs');
  const root = path.join(forgeTemplatesRoot(), FORGE_TEMPLATE, 'client/src');
  const paths = new Set();
  const walk = async (directory, prefix) => {
    for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
      const next = `${prefix}${entry.name}`;
      if (entry.isDirectory()) { await walk(path.join(directory, entry.name), `${next}/`); continue; }
      paths.add(next);
    }
  };
  await walk(root, '');
  return paths;
}

// Exported for `authored-actions`, which asks a different question of the same set:
// what the author wrote, with forge's own files and the template's excluded.
export async function authoredFiles(appRoot) {
  const shipped = await templatePaths();
  const found = [];
  const walk = async directory => {
    for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) { await walk(full); continue; }
      if (!/\.[jt]sx$/u.test(entry.name)) continue;
      const relative = path.relative(appRoot, full);
      if (!isAuthoredPath(relative)) continue;
      if (shipped.has(relative.replaceAll('\\', '/').replace('client/src/', ''))) continue;
      found.push(full);
    }
  };
  await walk(path.join(appRoot, 'client/src'));
  return found;
}

export function inertControlsIn(source, file = '<source>') {
  // Comments first: a commented-out control is not a control, and the view stubs ship
  // with a comment block that mentions markup.
  //
  // `/\*[\s\S]*?\*\//` does not know a JS comment from a string that merely contains
  // the same two characters, and `accept="image/*"` -- the ordinary way a file input
  // restricts itself to pictures -- is exactly that: a bare `/*` inside a quoted
  // attribute value, not a comment opening. Reading it as one made every character
  // from there to the next real `*/` anywhere later in the file disappear, and on a
  // page authored with its own comments below the input, that swallowed real markup
  // whole -- a `<DialogTrigger>` two dialogs down came out fused onto the input's own
  // `accept` attribute, and the input was reported inert for a handler the merge had
  // deleted along with everything else in between. A real comment's `/*` is never
  // immediately followed by the quote that opened the attribute value it would have
  // to be inside for this to matter, so excluding that one case costs no true
  // positive: `(?!["'])` after `/\*` leaves `/* comment */` alone and stops matching
  // `/*"` / `/*'` as an opening at all.
  const code = source.replace(/\/\*(?!["'])[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/gu, '$1');
  const found = [];
  for (const match of rawControls(code)) {
    const { whole, tag, attributes } = match;
    if (ACTIVE.some(pattern => pattern.test(attributes))) continue;
    if (tag !== 'button' && FORM_WIRED.test(attributes)) continue;
    // An `<a>` with neither href nor handler is a styled span; only worth reporting
    // when it looks like navigation.
    if (tag === 'a' && !/class|data-/u.test(attributes)) continue;
    found.push({
      file,
      line: lineOf(code, match.index),
      element: tag,
      snippet: whole.replace(/\s+/gu, ' ').slice(0, 110),
    });
  }
  return found;
}

// The other way a control does nothing: it has a handler, and the handler announces.
//
// `Acender vela` on a delivered memorial product opened a toast reading `Vela acesa com
// carinho` and changed nothing -- no tribute record, no count, no state. Every gate
// passed it. The rule it breaks is one the brief states in so many words -- "a label, an
// active state, or a toast is not a result" -- and until now nothing measured it: the
// check above reads the *attributes* and stops at `onClick=`, and the browser pass only
// collects a control as a business command when its label matches a verb it knows, in
// English or Chinese. `Acender vela` matches neither, so QA never clicked it.
//
// Same shape as the check above and the same bias: a handler this file cannot resolve is
// skipped. It reports only the case it can prove -- every call the handler makes is an
// announcement.
const ANNOUNCE = /^(?:toast|sonner|notify|alert|Notification|window\.alert|toast\.\w+|console\.\w+)$/u;

// Calls that are neither an announcement nor a result: they say nothing about whether
// the command did anything, so a handler made only of these is still announce-only.
const NEUTRAL = /(?:^|\.)(?:preventDefault|stopPropagation|stopImmediatePropagation)$|^(?:String|Number|Boolean|Date|JSON\.\w+|Math\.\w+)$/u;

// The subset of `NEUTRAL` that is the browser's own event plumbing rather than a call
// that merely says nothing. A handler made *only* of these is not a command that fails to
// deliver — it is the correct way to stop a click from reaching what is behind it, and
// the comment further down already says so. That exemption was written for `href` and
// `type=submit` alone, and a hand-authored overlay has neither: its backdrop takes the
// close and its content pane takes `onClick={event => event.stopPropagation()}` on a
// `<div>` or a `<figure>`. Measured on one authored landing page — a lightbox and a
// policy dialog — the gate failed with two findings whose `announces` were both empty:
// no toast, no console line, and a rule that reads "every call it makes is a toast"
// satisfied vacuously by a handler that makes no call the rule is about.
const EVENT_HYGIENE = /(?:^|\.)(?:preventDefault|stopPropagation|stopImmediatePropagation)$/u;

// Any `onSomething={...}`, with the expression taken by matching braces rather than by
// regex: a handler body holds braces of its own.
//
// `onClick` and `onSubmit` are the raw ones and `onAction` is `ActionButton`'s -- the
// declared-command path, whose whole point is that something happens. The rest of the
// `on[A-Z]` space is here for the case the first version of this check could not see: a
// page that hands the handler to a component -- `<TributeControls onCandle={() => toast(
// 'Vela acesa')} />` -- keeps the button in the child, where `onClick={onCandle}` is a
// prop this file cannot judge, and puts the only readable expression in the parent under
// a name nobody can enumerate.
const HANDLER = /\bon[A-Z]\w*\s*=\s*\{/gu;

// The `on[A-Z]` props that are not commands. An empty `onOpenChange` is how a controlled
// overlay is written, an `onError` that only logs is a log, and `onChange` handlers that
// only announce are a different argument than this gate is making. Excluded by name
// rather than by heuristic, because a false positive here makes an author delete a
// working control.
const NOT_A_COMMAND = /^on(?:Change|Input|OpenChange|ValueChange|CheckedChange|SelectionChange|Blur|Focus|Key\w+|Mouse\w+|Pointer\w+|Touch\w+|Drag\w+|Drop|Scroll|Wheel|Load|Error|Abort|Copy|Cut|Paste|ContextMenu|Animation\w+|Transition\w+|EscapeKeyDown|InteractOutside|\w*AutoFocus)$/u;
// 可选链也是调用。`instance.current?.easeTo({pitch:0})` 是地图的相机按钮,而这条正则原先只认
// `a.b(`:它在这样的处理器里数出**零个**调用,而零个调用会掉进下面那条「只报信」——报出来的
// finding 里 `announces` 是空的,自己就说了它证不出任何一次 toast。实测:一份巡检产品的两个
// 地图按钮(2D / 三维倾斜)被判成死按钮,而它们真的在移动相机。
const CALL = /(?:^|[^.\w$])([A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)*)\s*\(/gu;

function balanced(source, open) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const character = source[index];
    if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  return '';
}

// The file's own functions, so `onClick={lightCandle}` can be read. Two shapes cover
// what pages are written in: a declaration, and a const bound to an arrow. A handler
// that resolves to neither -- a prop, an import -- is not this file's to judge.
function localFunctions(code) {
  const bodies = new Map();
  for (const match of code.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/gu)) {
    bodies.set(match[1], balanced(code, match.index + match[0].length - 1));
  }
  for (const match of code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?=(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>|useCallback)/gu)) {
    const arrow = code.indexOf('=>', match.index);
    if (arrow === -1) continue;
    const rest = code.slice(arrow + 2);
    const brace = rest.match(/^\s*\{/u);
    if (brace) {
      bodies.set(match[1], balanced(code, arrow + 2 + brace[0].length - 1));
      continue;
    }
    // A single-expression arrow: everything to the end of the statement.
    bodies.set(match[1], rest.slice(0, rest.search(/;|\n/u)).trim());
  }
  return bodies;
}

// The handler plus the bodies of every local function it names, one round of following
// each. Deeper than that is a page that has earned the benefit of the doubt.
function resolved(expression, bodies) {
  let text = expression;
  for (let round = 0; round < 2; round += 1) {
    let grown = text;
    for (const [name, body] of bodies) {
      if (!body || text.includes(body)) continue;
      if (new RegExp(`(?:^|[^.\\w$])${name}\\b`, 'u').test(text)) grown += `\n${body}`;
    }
    if (grown === text) break;
    text = grown;
  }
  return text;
}

// `parts` is the source of the page's own relative imports, one level deep -- the same
// thing `page-projection` reads for the same reason. Without it a page that keeps its
// handlers in `./tribute-actions.ts` is unreadable here and reports as fine.
export function announceOnlyCommandsIn(source, file = '<source>', parts = '') {
  const strip = text => text.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/gu, '$1');
  const code = strip(source);
  const bodies = localFunctions(parts ? `${code}\n${strip(parts)}` : code);
  const found = [];
  for (const match of code.matchAll(HANDLER)) {
    if (NOT_A_COMMAND.test(match[0].replace(/\s*=\s*\{$/u, ''))) continue;
    const open = match.index + match[0].length - 1;
    const expression = balanced(code, open).trim();
    if (!expression) continue;
    // A bare name this file does not define is a prop or an import, and what it does is
    // not visible here.
    if (/^[A-Za-z_$][\w$.]*$/u.test(expression) && !bodies.has(expression)) continue;
    const text = resolved(expression, bodies);
    const calls = [...text.matchAll(CALL)].map(call => call[1]);
    if (calls.some(name => !ANNOUNCE.test(name) && !NEUTRAL.test(name))) continue;
    // 一个调用都没数出来,而处理器里明明有一对调用括号:这条检查读不懂它,而读不懂不是证据。
    // 同一条偏向写在这个文件开头 ——「a handler this file cannot resolve is skipped」。
    if (calls.length === 0 && /\)\s*\(|\w\s*\(/u.test(text)) continue;
    // Nothing at all is the empty handler; only announcements is the toast. Both render
    // a control that a person clicks and nothing happens.
    const tag = code.lastIndexOf('<', match.index);
    // An `href` navigates and a submit submits, whatever the handler does: `onClick={e =>
    // e.stopPropagation()}` on a link inside a clickable row is the correct way to write
    // that, and reporting it is the false positive this gate cannot afford.
    const attributes = code.slice(tag, match.index);
    if (/\bhref\s*=|\btype\s*=\s*["'{]?submit|\bdisabled\b/u.test(attributes)) continue;
    // The same exemption, decided by what the handler does instead of by which element it
    // sits on. `calls.length > 0` is what keeps `onClick={() => {}}` reportable: nothing
    // at all is still the empty handler, and only a handler that actually handles the
    // event is let through.
    if (calls.length > 0 && calls.every(name => EVENT_HYGIENE.test(name))) continue;
    found.push({
      file,
      line: lineOf(code, match.index),
      element: code.slice(tag + 1).match(/^[A-Za-z][\w.]*/u)?.[0] ?? 'element',
      announces: calls.filter(name => ANNOUNCE.test(name)),
      snippet: code.slice(tag, match.index + match[0].length + expression.length + 1)
        .replace(/\s+/gu, ' ').slice(0, 140),
    });
  }
  return found;
}

export async function inertGate(appRoot) {
  const files = await authoredFiles(appRoot);
  if (files.length === 0) return { gate: 'inert', status: 'skip', detail: 'no authored files yet' };
  const problems = [];
  const announceOnly = [];
  const { localPartSources } = await import('./page-projection.mjs');
  for (const file of files) {
    const source = await readFile(file, 'utf8').catch(() => '');
    const relative = path.relative(appRoot, file);
    problems.push(...inertControlsIn(source, relative));
    announceOnly.push(...announceOnlyCommandsIn(
      source,
      relative,
      await localPartSources(appRoot, relative, source).catch(() => ''),
    ));
  }
  if (problems.length === 0 && announceOnly.length === 0) {
    return { gate: 'inert', status: 'pass', checked: files.length };
  }
  return {
    gate: 'inert',
    status: 'fail',
    ...(problems.length > 0
      ? {
        detail: `${problems.length} control(s) render and can do nothing: no handler, no href, `
          + 'no submit, no spread that could carry one. Nothing else checks these — QA only '
          + 'reads controls carrying `data-business-action` — so a search box, a bell and a '
          + 'view toggle can all ship inert and every other gate passes.',
        decide:
          'Wire each one, or remove it. A control the product does not implement is worse '
          + 'than its absence: it is the first thing a person clicks. If it is genuinely '
          + 'not available yet, `disabled` says so and passes this gate.',
        problems: problems.slice(0, 40),
        ...(problems.length > 40 ? { omitted: problems.length - 40 } : {}),
      }
      : {}),
    ...(announceOnly.length > 0
      ? {
        announceOnly: {
          detail: `${announceOnly.length} command(s) have a handler that only announces: every `
            + 'call it makes is a toast, an alert or a console line, and nothing it does '
            + 'outlives the message. `Acender vela` on a delivered memorial product opened '
            + '`Vela acesa com carinho` and wrote no tribute, moved no count and changed no '
            + 'state.',
          rule: 'A visible business command must produce a persistent, query, navigation, '
            + 'disclosure or download result bound to its declared action. A label, an active '
            + 'state, or a toast is not a result — the brief says so, and this is the check.',
          decide: 'Give each one its result: `useRunAction` / `useCreateRecord` / '
            + '`useUpdateRecord` / `useTransitionRecord` from `@/business` for a command that '
            + 'changes a record, a route for one that navigates, an overlay for one that '
            + 'discloses. Keep the toast if you like — beside the result, not instead of it. '
            + 'A command the product cannot implement should not render: the contract\'s '
            + 'actions are the ones that exist.',
          blind: 'This reads the page and the modules it imports one level down. A handler '
            + 'that arrives from further away than that, or through a component the page does '
            + 'not import directly, is not judged here and is still yours to check.',
          commands: announceOnly.slice(0, 40),
          ...(announceOnly.length > 40 ? { omitted: announceOnly.length - 40 } : {}),
        },
      }
      : {}),
  };
}
