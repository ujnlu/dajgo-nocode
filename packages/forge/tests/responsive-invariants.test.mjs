// What a 390/768/1024/1440 sweep of the shared template found, pinned so it stays found.
//
// These are string assertions over template source, and they prove exactly what a string
// assertion proves: the declaration is still written down. None of them renders anything,
// so none of them can tell you the layout still holds — the measurement that produced each
// number below was a real Chromium at four viewports, and re-running that is the only way
// to re-establish the claim. What these do catch is the cheap regression: someone deletes
// a utility that looks decorative, or reverts a media query while tidying a file, and no
// other test in either suite notices.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const CSS = new URL('../templates/web-db-user/client/src/index.css', import.meta.url);
const GANTT = new URL('../templates/web-db-user/client/src/components/structures/gantt-chart.tsx', import.meta.url);
const FIELDS = new URL('../templates/web-db-user/client/src/components/structures/record-fields.tsx', import.meta.url);

const squash = source => source.replace(/\s+/gu, ' ');

// Nesting depth of `index` in a stylesheet, counting braces outside comments and strings.
// A rule at depth 0 is unlayered; anything deeper sits inside an @layer or @media, which
// for cascade purposes is the whole difference this file is testing.
function braceDepthAt(css, index) {
  let depth = 0;
  for (let i = 0; i < index; i += 1) {
    if (css[i] === '/' && css[i + 1] === '*') { i = css.indexOf('*/', i + 2); if (i < 0) break; i += 1; continue; }
    if (css[i] === '"' || css[i] === "'") { const q = css[i]; i += 1; while (i < index && css[i] !== q) i += css[i] === '\\' ? 2 : 1; continue; }
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') depth -= 1;
  }
  return depth;
}

test('the stylesheet answers prefers-reduced-motion, and answers it without unmounting Radix', async () => {
  const css = squash(await readFile(CSS, 'utf8'));
  const block = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\} \}/u.exec(css)?.[1] ?? '';
  assert.ok(block, 'no prefers-reduced-motion block: 49 animated utilities across the template consult nothing');

  // The four that carry the fix. `iteration-count` is the one that stops an infinite
  // `animate-pulse`/`animate-spin`; duration alone only makes them spin faster.
  for (const decl of [
    'animation-duration: 0.01ms !important',
    'animation-iteration-count: 1 !important',
    'transition-duration: 0.01ms !important',
    'scroll-behavior: auto !important',
  ]) {
    assert.ok(block.includes(decl), `reduced-motion block dropped "${decl}"`);
  }

  // Radix keeps a closed dialog mounted until its exit animation fires `animationend`.
  // `animation: none` never fires it, so the tree fills with closed dialogs — which is
  // why this is a near-zero duration and not a cancellation.
  assert.ok(!/animation: *none/u.test(block), 'animation:none strands Radix exit animations mid-unmount');
});

test('the focus indicator overrides only the colour, and outranks a utility written on the element', async () => {
  const css = await readFile(CSS, 'utf8');
  const rule = /\n:is\(\*\):focus-visible \{([^}]*)\}/u.exec(css)?.[1] ?? '';
  assert.ok(rule, 'the focus-visible colour override is gone: half-alpha --ring is 1.88:1 over white, and 1.4.11 asks 3');
  assert.match(rule, /outline-color: var\(--ring\)/u);
  // `ring-ring/50` is written on eighteen components/ui primitives; reaching it needs the
  // custom property, not just the outline.
  assert.match(rule, /--tw-ring-color: var\(--ring\)/u);
  assert.ok(!/\/ *50|50%/u.test(rule), 'the half-alpha this rule exists to replace is back inside it');

  // Unlayered on purpose: Tailwind emits utilities in `@layer utilities`, and an unlayered
  // rule outranks every layered one whatever its specificity. Inside a layer it would lose
  // to the very utility it is meant to override — so what this checks is that the rule sits
  // at brace depth zero, not merely that the word `@layer` is absent near it.
  assert.equal(braceDepthAt(css, css.indexOf(':is(*):focus-visible')), 0,
    'the focus rule is nested inside an at-rule and now loses to focus-visible:ring-ring/50');
});

test('record text is allowed to break, and breaks in the mode that also shrinks min-content', async () => {
  const css = squash(await readFile(CSS, 'utf8'));
  // 读那条规则本身,不是它此刻的选择器序列。原来的判据把 `[data-field-value], [data-field-name]`
  // 逐字钉住,于是渲染器往同一条规则里多加一个标记(`[data-record-text]` —— 几列值拼成的
  // 副标题也是记录文本)就把它判红,而规则要保证的那件事一个字都没变。判据钉在会变的参照物上
  // 就是这样:实现更完整了,门却报了红。
  // 注释里也写着 `[data-field-value]`,而注释不带大括号 —— 不剥掉它,选择器段就从上一个 `}`
  // 一路吃到那条移动端字号规则,断言读的是另一条规则的声明。
  const bare = squash((await readFile(CSS, 'utf8')).replace(/\/\*[\s\S]*?\*\//gu, ' '));
  const wrapRule = /([^{}]*\[data-field-value\][^{}]*)\{([^}]*overflow-wrap[^}]*)\}/u.exec(bare);
  assert.ok(wrapRule, 'field values no longer carry a wrap rule at all');
  assert.match(wrapRule[1], /\[data-field-name\]/u,
    'labels dropped out of the wrap rule: an unbreakable label widens its track just as a value does');
  assert.match(wrapRule[2], /overflow-wrap:\s*anywhere/u,
    'field values and labels no longer wrap: one unbreakable id widens its track and scrolls the document');
  assert.match(css, /:is\(h1, h2, h3, h4, h5, h6\) \{ overflow-wrap: anywhere; \}/u);

  // `break-word` and `anywhere` both break a word that would overflow its line, but only
  // `anywhere` is counted when the engine computes min-content — and min-content is what
  // sizes an `auto`/`1fr` track. Swapping one for the other fixes the paint and leaves the
  // layout broken, which is a regression no screenshot of a short-label fixture shows.
  const rule = /\[data-field-value\],\s*\[data-field-name\]\s*\{([^}]*)\}/u.exec(await readFile(CSS, 'utf8'))?.[1] ?? '';
  assert.ok(!/break-word/u.test(rule), 'overflow-wrap:break-word does not reduce min-content; the track still grows');
});

test('a gantt bar keeps a 24px pointer target however narrow its date range', async () => {
  const source = await readFile(GANTT, 'utf8');
  // A one-day booking inside a two-month window came out 1.5% == 16px at 390, 768 and
  // 1440 alike. WCAG 2.5.8 asks 24x24 of a pointer target, and the bar is the only handle
  // the row offers, so the floor has to be in the same unit as the target size.
  assert.match(source, /width: `max\(\$\{width\}%, 1\.5rem\)`/u,
    'the CSS pixel floor is gone; a percentage floor cannot guarantee a pixel minimum');
  // A floored bar has to stay inside its own track: the bare offset hung past the axis
  // for any task ending on the window's max, floor or no floor.
  assert.match(source, /insetInlineStart: `min\(\$\{startAt\}%, calc\(100% - max\(\$\{width\}%, 1\.5rem\)\)\)`/u);
  // And it has to be the *logical* inset. `left` measures from the physical left edge
  // while the axis above it is a flex row that reverses under `dir="rtl"`, so an Arabic
  // console drew its ticks newest-on-the-left and its bars newest-on-the-right: every
  // bar sat under the wrong date, and no gate said so because the arithmetic was right.
  // The pair is asserted rather than the property alone — a physical `left` reappearing
  // anywhere in the positioning of this bar is the same defect however it is spelled.
  assert.ok(!/\bleft:\s*`/u.test(source),
    'the gantt bar is positioned from a physical side again; it does not follow dir="rtl"');
});

test('the shared field grid still prints whole values, and still marks them', async () => {
  const source = await readFile(FIELDS, 'utf8');
  // The whole opening tag, however it is wrapped. The first cut matched
  // `<dd data-field-value={field.name} className="..."` as one line, which froze the
  // formatting rather than the rule: adding a third attribute pushed the tag onto four
  // lines and this went red while both properties below still held. `[^>]*` spans the
  // newlines because an attribute list contains no `>`. Same correction, and the same
  // reason, as the `<TableRow>` matcher in the nocode suite.
  const ddTag = /<dd\b[^>]*>/u.exec(source)?.[0] ?? '';
  // className 可能是一个字符串,也可能是 `cn('…', 条件 && '…')` —— 这一格后来给金额加了一档
  // 字号,写法从前者变成了后者。上一次纠正把「整个开标签,不管怎么换行」读进来了,却仍然只认
  // 带引号的那一种写法,于是同一个毛病换个形状又犯一次:钉的还是拼写不是规则。把标签里所有
  // 字符串字面量都取出来,规则(有类名、且没有 truncate)就与写法无关了。
  const dd = [...ddTag.matchAll(/'([^']*)'|"([^"]*)"/gu)]
    .map(match => match[1] ?? match[2])
    .filter(value => /[a-z]/u.test(value) && !/^[a-z-]+=/u.test(value))
    .join(' ');
  // Two things this file must not lose. The marker, because browser QA reads the
  // `[data-field-name]` -> `[data-field-value]` pairing to know a record was rendered —
  // and because it is what subscribes every value to the wrapping rule above.
  assert.match(ddTag, /data-field-value=\{field\.name\}/u,
    'the value cell is no longer a dd carrying data-field-value');
  assert.ok(dd, 'the value cell lost its className');
  // And the absence of `truncate`: this is the detail surface, the one that owes the
  // reader the whole value. A card that wants an ellipsis passes its own class, and the
  // wrapping rule is what keeps a long value here from widening the grid. Measured by
  // reverting that rule: a 110-character value scrolls this page to 630px at 390.
  assert.ok(!/\btruncate\b/u.test(dd), 'the detail surface started clipping values it exists to show in full');
});

// The Gantt bar is a `<button>`, and inside its View's root it is the only one — so its
// radius *is* that page's answer to "the shape of a command", which the browser pass
// samples per View and `houseStyleDisagreements` compares across the product. It carried
// Tailwind's bare `rounded`, the literal `border-radius: .25rem`, which consults no
// variable and so is the one radius a compiled theme cannot move. Every other command is a
// `Button` at `rounded-md` == `calc(var(--radius) - 2px)` off `--business-radius-control`.
// A delivered content studio measured `r4|none` on its timeline against `r2|none` on its
// eight other pages and was reported: 2px of disagreement on a pack whose control radius
// is 0.25rem, 6px on one at 0.75rem, where the token moves and the literal does not.
//
// The track is asserted with the bar because it is the groove the bar sits in; the two
// have to round together or the fix reads as a misfit.
test('a gantt bar is shaped like every other command in the product', async () => {
  const source = squash(await readFile(GANTT, 'utf8'));
  assert.match(source, /className="relative h-6 rounded-md bg-muted"/u,
    'the bar track no longer matches the bar it holds');
  assert.match(source, /'absolute inset-y-0 rounded-md'/u,
    'the gantt bar left rounded-md, the only class here that tracks --business-radius-control');
  // The bar draws no text of its own. It used to print `task.label` a second time inside
  // a rectangle floored at 24px, over an inline `truncate` that clips nothing (overflow
  // does not apply to an inline box) — so on a delivered timeline the name spilled out of
  // the chip and across the track it sits in, at 12px beside the same string at 14px in
  // the label column. One row, one name, one size: the column names the record and the
  // bar says when.
  assert.ok(!/<span className="truncate">\{task\.label\}<\/span>/u.test(source),
    'the bar prints the row label a second time; it has no width to hold it and does not clip');
  assert.match(source, /aria-label=\{task\.label\}/u,
    'a bar with no text and no aria-label is a button with no accessible name');
});
