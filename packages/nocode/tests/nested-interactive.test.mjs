import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { templateFile } from './paths.mjs';

// `<button>` cannot contain `<button>`. React says so at runtime — `validateDOMNesting`,
// once per row — and browsers repair it by closing the outer element early, which moves
// whatever followed out of the control it was written inside.
//
// The renderer produced it out of two decisions that were each right. `record-table`
// draws an image first column *inside* the button that opens the record, so the cell
// keeps `data-record-detail-target` and a visible `img[src]` for `carriesValue`;
// `RecordThumb` renders its enlarge trigger as a `button`, so a keyboard reader can open
// the lightbox. Neither file mentions the other. An acceptance review of a generated
// household product recorded 「控制台持续出现 button 嵌套 button」 — three of its Views
// declared an image as their first column, so every row of every one of them logged it.
//
// `fragment-syntax.mjs` states plainly that it "never [reports] whether an element nests
// correctly". This is that gap, narrowed to the one nesting rule that is invalid HTML
// rather than a matter of taste.

const ROOTS = [
  path.join(import.meta.dirname, '../template-fragment'),
  await templateFile('client/src'),
];

// Comments and string bodies, blanked out with spaces so every offset and line number
// survives. Without this the scan is fooled by its own documentation: the comment added
// beside the fix contains the words `<button>`, which the tag scan read as an opening
// tag, and the depth counter never returned to zero — so the file scan reported no
// problems for a file it had stopped parsing. It passed green while blind, which is the
// one outcome a gate must not have.
//
// `//` and `/*` are unambiguous here: an empty regex literal is invalid and one starting
// with `*` is too, so a `/` followed by either always begins a comment. What this does
// not model is `//` sitting in raw JSX text rather than in a string, which no fragment
// does.
export function withoutCommentsAndStrings(source) {
  const out = [...source];
  const blank = (from, to) => {
    for (let index = from; index < to && index < out.length; index += 1) {
      if (out[index] !== '\n') out[index] = ' ';
    }
  };
  let index = 0;
  while (index < source.length) {
    const two = source.slice(index, index + 2);
    if (two === '//') {
      const end = source.indexOf('\n', index);
      blank(index, end === -1 ? source.length : end);
      index = end === -1 ? source.length : end;
      continue;
    }
    if (two === '/*') {
      const end = source.indexOf('*/', index + 2);
      const stop = end === -1 ? source.length : end + 2;
      blank(index, stop);
      index = stop;
      continue;
    }
    const quote = source[index];
    if (quote === '"' || quote === "'" || quote === '`') {
      let cursor = index + 1;
      while (cursor < source.length) {
        if (source[cursor] === '\\') { cursor += 2; continue; }
        if (source[cursor] === quote) break;
        cursor += 1;
      }
      blank(index + 1, cursor);
      index = cursor + 1;
      continue;
    }
    index += 1;
  }
  return out.join('');
}

// The tag's own text, from `<Name` to the `>` that ends it. Attributes run over several
// lines here, so the end is found rather than assumed.
function tagText(source, start) {
  let depth = 0;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{') depth += 1;
    else if (char === '}') depth -= 1;
    else if (char === '>' && depth === 0) return source.slice(start, index + 1);
  }
  return source.slice(start);
}

// Everything here renders a `<button>` of its own, directly or through a primitive —
// except a `RecordThumb` that has been told not to, which is the whole point of the prop.
function interactiveInside(body) {
  const found = [];
  for (const hit of body.matchAll(/<(RecordThumb|Button|button|DropdownMenuTrigger|SelectTrigger)\b/gu)) {
    if (hit[1] === 'RecordThumb' && /enlargeable=\{false\}/u.test(tagText(body, hit.index))) continue;
    found.push(hit[1]);
  }
  return [...new Set(found)];
}

// Regions from a `<button` to the `</button>` that closes it, by depth. The fragments
// close every `button` explicitly, which is what makes counting enough.
export function nestedInteractive(rawSource) {
  const source = withoutCommentsAndStrings(rawSource);
  const found = [];
  const tokens = [...source.matchAll(/<button\b|<\/button>/gu)];
  let depth = 0;
  let start = 0;
  for (const token of tokens) {
    if (token[0] === '<button') {
      // A self-closing `<button … />` opens nothing. Counted as an opener it left every
      // later token off by one and the file ended unbalanced — reported against
      // `SidebarRail`, which is a correctly written control with no children at all.
      if (tagText(source, token.index).endsWith('/>')) continue;
      if (depth === 0) start = token.index;
      depth += 1;
      continue;
    }
    depth -= 1;
    if (depth !== 0) continue;
    const region = source.slice(start, token.index + token[0].length);
    const body = region.slice(region.indexOf('>') + 1);
    const inner = interactiveInside(body);
    if (inner.length > 0) found.push({ line: source.slice(0, start).split('\n').length, inner });
  }
  // A file whose buttons do not balance is a file this scan did not read. Silence from a
  // blinded scanner is indistinguishable from silence from a clean one, so it is not
  // allowed to be silent.
  if (depth !== 0) found.push({ line: 0, inner: ['UNBALANCED'], unbalanced: true });
  return found;
}

async function fragments(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await fragments(full));
    else if (entry.name.endsWith('.tsx')) files.push(full);
  }
  return files;
}

test('no shipped fragment puts a control inside a button', async () => {
  let scanned = 0;
  const problems = [];
  for (const root of ROOTS) {
    for (const file of await fragments(root)) {
      scanned += 1;
      const source = await readFile(file, 'utf8');
      for (const hit of nestedInteractive(source)) {
        problems.push(`${path.relative(path.join(import.meta.dirname, '../../..'), file)}:${hit.line} contains ${hit.inner.join(', ')}`);
      }
    }
  }
  // Calibration, so a green result means the scan ran rather than that it found nothing
  // to read: this is the same corpus `fragment-syntax.mjs` walks.
  assert.ok(scanned > 80, `only ${scanned} .tsx scanned`);
  assert.deepEqual(problems, []);
});

// A check that cannot fail is worse than an absent one — the manifest counts it as
// checked. This is the shape the fix removed, asserted directly.
test('and the scan would have caught the one that shipped', () => {
  const shipped = [
    '<button type="button" data-record-detail-target="true" onClick={() => onOpen(record)}>',
    '  <RecordThumb value={record[field.name]} className="h-10 w-14" />',
    '  <span className="sr-only">{recordOpenLabel(entity, record)}</span>',
    '</button>',
  ].join('\n');
  assert.deepEqual(nestedInteractive(shipped).map(hit => hit.inner), [['RecordThumb']]);

  // And the prop is what clears it — the fix, not a rewording of the call site.
  const fixed = shipped.replace('<RecordThumb value', '<RecordThumb enlargeable={false} value');
  assert.deepEqual(nestedInteractive(fixed), []);
});

// The scan blinded itself once, on the comment written beside the fix: prose naming a
// `<button>` was counted as an opening tag, the depth never returned to zero, and a file
// it had stopped reading reported clean. Both halves are asserted — that documentation is
// not code, and that a file whose tags do not balance is reported rather than skipped.
test('documentation about buttons is not a button', () => {
  const documented = [
    '// RecordThumb renders its enlarge trigger as a `<button>`, so nesting it here would',
    '// be invalid HTML.',
    '<button type="button" onClick={() => onOpen(record)}>',
    '  <RecordThumb value={record.photo} />',
    '</button>',
  ].join('\n');
  assert.deepEqual(nestedInteractive(documented).map(hit => hit.inner), [['RecordThumb']]);
});

test('a self-closing button opens nothing', () => {
  // `SidebarRail` is one: a control with no children, which counted as an opener put
  // every later tag in the file off by one.
  const rail = '<button data-sidebar="rail" onClick={toggleSidebar} className={cn("x")} />\n<RecordThumb value={x} />';
  assert.deepEqual(nestedInteractive(rail), []);
});

test('a file whose buttons do not balance is reported, never passed', () => {
  const truncated = '<button type="button">\n  <RecordThumb value={record.photo} />\n';
  assert.deepEqual(nestedInteractive(truncated), [{ line: 0, inner: ['UNBALANCED'], unbalanced: true }]);
});

test('每张记录表都有一个可访问名称', async () => {
  // 一份交付评审记录的是「套餐表缺少 caption 或可访问名称」：屏幕阅读器在一个放着好几张
  // 表的页面上只念得出「表格，6 列」，说不出这是哪一张。表头上方的标题在视觉上已经说了
  // 这件事，`sr-only` 的 caption 是把同一件事说给看不见那层关系的读者。
  const source = await readFile(
    path.join(import.meta.dirname, '../template-fragment/structures/record-table.tsx'), 'utf8',
  );
  assert.match(source, /<caption className="sr-only">/u);
  // 名字取自合同，不是写死的字面量——写死的话每张表都叫同一个名字，等于没有名字。
  assert.match(source, /<caption[^>]*>\{entityContract\(entity\)\?\.label \?\? entity\}<\/caption>/u);
});
