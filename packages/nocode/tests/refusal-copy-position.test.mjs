// What a refusal surface may tell the reader to look at.
//
// `RouteDenied` said 「左侧导航列出的是这个角色可以打开的页面。」 and `render-app.mjs`
// chooses the shell with `audience === 'toc' ? tocShell() : tobShell()`: the ToC shell is
// a `<header>` holding a horizontal `<ViewNav>`, with no rail anywhere on the page. Every
// consumer product therefore refused a route by sending its reader down the left edge of
// a top bar. Seen on a generated freediving school — `forge verify` skipped its `shell`
// gate with 「this pack does not ask for a sidebar」 while the denial page pointed at one.
//
// The rule is not "say 顶部 instead". The generated `App.tsx` tells its reader in its own
// header that the shell and the nav layout are not load-bearing and are theirs to
// restyle, so any position stated in a component can be made false by an edit somewhere
// else. What holds for every shell is that a navigation exists; where it sits is the one
// thing this copy cannot know. So: refusal copy names the navigation, never its
// direction.
//
// Scanned rather than spot-checked, because the same sentence is easy to write again in
// `ReadGate`'s copy next door, and one of these files is edited nearly every week.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { templateFile } from './paths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Comments are exempt and must be, because this very file's neighbours explain the bug in
// prose that quotes the banned sentence — `ViewRenderer.tsx` carries 「左侧导航」 in the
// comment above `RouteDenied` for exactly that reason. So the scan runs on source with
// comments blanked, and blanking them needs to know where strings are: `//` inside
// `'https://…'` opens no comment.
export function stripComments(source) {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const two = source.slice(i, i + 2);
    if (two === '//') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (two === '/*') {
      i += 2;
      while (i < source.length && source.slice(i, i + 2) !== '*/') i += 1;
      i += 2;
      continue;
    }
    const ch = source[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      out += ch;
      i += 1;
      while (i < source.length && source[i] !== ch) {
        if (source[i] === '\\') { out += source.slice(i, i + 2); i += 2; continue; }
        out += source[i];
        i += 1;
      }
      out += source[i] ?? '';
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

// A direction attached to a navigation. Deliberately not the bare words: `顶部` appears in
// layout prose and `sidebar` is a component name — what is banned is telling a reader
// which *edge* of the page to look at.
export const POSITIONAL_NAV =
  /(?:左侧|右侧|顶部|底部|上方|下方|左边|右边)[^\s。，、]{0,6}?(?:导航|菜单|栏)|侧边栏|侧栏|顶栏|左栏|右栏|(?:left|right|top|bottom)[-\s](?:hand[-\s])?(?:nav(?:igation)?|sidebar|menu|rail|bar|column)/iu;

async function sourcesUnder(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await sourcesUnder(full));
    else if (/\.tsx?$/u.test(entry.name)) found.push(full);
  }
  return found;
}

// The scanner, before it is trusted with a verdict. A stripper that ran away on a regex
// literal or an apostrophe would return almost nothing and the sweep below would pass by
// finding nothing to look at — the shape this repo has already been caught by once.
test('the comment stripper keeps copy and drops prose', async () => {
  const renderer = await readFile(
    path.join(ROOT, 'template-fragment/view-renderer/ViewRenderer.tsx'), 'utf8');
  const stripped = stripComments(renderer);
  assert.ok(stripped.includes('无权访问'), 'the denial copy was stripped along with the comments');
  assert.ok(stripped.includes('data-route-denied'), 'the QA marker did not survive stripping');
  assert.ok(stripped.length < renderer.length * 0.5,
    `ViewRenderer.tsx is mostly comment; stripping kept ${stripped.length}/${renderer.length}`);
  // A `//` inside a string is not a comment, and an apostrophe inside a comment does not
  // open one — the two ways this kind of scanner usually breaks.
  assert.ok(stripComments("const u = 'https://a/b'; // gone\n").includes('https://a/b'));
  assert.equal(stripComments("// it's fine\nconst a = 1;\n").trim(), 'const a = 1;');
});

// The checker, proven on the sentence that shipped before it is used to declare anything
// clean. Both arms, because a regex that matches everything and one that matches nothing
// are equally green when only the fixed string is tried.
test('the rule flags a direction and passes a plain navigation', () => {
  assert.match('当前角色无权查看此页面。左侧导航列出的是这个角色可以打开的页面。', POSITIONAL_NAV);
  assert.match('请使用顶部导航返回', POSITIONAL_NAV);
  assert.match('Use the left sidebar to switch pages', POSITIONAL_NAV);
  assert.match('见侧边栏', POSITIONAL_NAV);

  assert.doesNotMatch('当前角色无权查看此页面。导航中列出的，是这个角色可以打开的页面。', POSITIONAL_NAV);
  assert.doesNotMatch('Your role cannot open this page. The navigation lists the ones it can.', POSITIONAL_NAV);
  // Layout code, which is where the words legitimately live.
  assert.doesNotMatch('md:sticky md:top-0 md:h-screen md:w-56 md:border-r', POSITIONAL_NAV);
  assert.doesNotMatch('bottom-full mb-2 w-full min-w-full rounded-md border', POSITIONAL_NAV);
  assert.doesNotMatch('<SidebarNav />', POSITIONAL_NAV);
});

test('no rendered copy names a navigation direction', async () => {
  const roots = [
    path.join(ROOT, 'template-fragment'),
    // `ReadGate`'s own refusal — the other half of the pair, in the base template.
    await templateFile('client/src/business'),
  ];
  const offenders = [];
  let scanned = 0;
  for (const root of roots) {
    for (const file of await sourcesUnder(root).catch(() => [])) {
      scanned += 1;
      const stripped = stripComments(await readFile(file, 'utf8'));
      for (const line of stripped.split('\n')) {
        if (POSITIONAL_NAV.test(line)) offenders.push(`${path.relative(ROOT, file)}: ${line.trim()}`);
      }
    }
  }
  assert.ok(scanned > 20, `expected the fragment tree, scanned ${scanned} files`);
  assert.deepEqual(offenders, [],
    `refusal and shell copy must not name an edge of the page:\n${offenders.join('\n')}`);
});
