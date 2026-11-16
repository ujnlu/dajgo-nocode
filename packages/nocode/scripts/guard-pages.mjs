// Putting the two authorization gates back on a page somebody authored by hand.
//
// `capabilities.unguarded` names the pages and `UNGUARDED_FIX` says what to write; this
// writes it. The loop it removes was measured on a delivered vehicle console: six
// hand-authored pages under `pages/views`, six findings, six hand-edits of bespoke JSX
// that nothing mechanical checked afterwards.
//
// The transform is deliberately not a rewrite of the page. It renames the page's own
// component out of the `export default` position and adds a new one above it that guards
// and then renders it:
//
//     function EmployeeVehiclesViewBody() { …every line the author wrote, untouched… }
//
//     export default function EmployeeVehiclesView() {
//       const view = viewById('employee-vehicles');
//       const { role, visibleViewIds } = useActor();
//       if (!view) return null;
//       if (!viewReachableBy('employee-vehicles', role, navigationRolesFor(…), visibleViewIds)) …
//       return <ReadGate entity={view.entities[0]}><EmployeeVehiclesViewBody /></ReadGate>;
//     }
//
// So the bespoke markup is moved, not edited: no return is wrapped, no JSX is reindented,
// and the diff is one changed token plus appended lines. Wrapping the page's own `return`
// in place is the obvious alternative and it is the one that mangles files — a page has as
// many returns as it likes, and picking the one that renders it is the analysis this
// module would have to get right on source it cannot see.
//
// Every refusal below leaves the file alone. That includes the last one, which is the
// point of the whole design: the result is handed back to `pageGuards`, and a page that
// does not come out guarded is not written. A repair that reports success on a file it
// did not actually guard is the false green this exists to avoid.
import { liveCode, pageGuards } from './capability-coverage.mjs';

// The names the check reads literally. `viewReachableBy` has to be that call and
// `<ReadGate>` has to be that element — an alias would be a different name to the analysis
// even though it is the same function — so a page that already binds one of them to
// something else cannot be repaired by adding an import, and is refused rather than
// guessed at.
const NEEDED = [
  ['@/business', ['navigationRolesFor', 'ReadGate', 'useActor', 'viewReachableBy']],
  ['@/contract', ['viewById']],
  ['@/components/structures/copy', ['pick']],
];

// `RouteDenied`'s own copy and markers, because a refusal that reads differently on a
// hand-authored page than on a generated one is two refusals. `data-route-denied` is what
// the browser pass's read-access probe looks for, and the four languages are the ones
// `copy.ts` covers — an invented English string would fail the `locale` gate on any
// product that is not English.
const DENIAL = `    return (
      <div role="alert" data-route-denied="true" className="mx-auto max-w-xl p-6 sm:p-8">
        <p>
          {pick({
            zh: '当前角色无权查看此页面。导航中列出的，是这个角色可以打开的页面。',
            en: 'Your role cannot open this page. The navigation lists the ones it can.',
            ko: '현재 역할은 이 페이지를 열 수 없습니다. 내비게이션에는 열 수 있는 페이지가 표시됩니다.',
            tr: 'Rolünüz bu sayfayı açamıyor. Menüde açabildiği sayfalar listeleniyor.',
          })}
        </p>
      </div>
    );`;

const DEFAULT_EXPORT = /export\s+default\s+function\s+([A-Za-z_$][\w$]*)\s*\(/gu;

// Where the bracket opened at `from` closes, or -1. Local rather than borrowed from
// `capability-coverage`: that module's scan runs over `liveCode`, whose offsets are not
// this source's, and the whole safety of this file rests on editing the real bytes.
function closes(source, from) {
  const openers = '({[';
  const closers = ')}]';
  let depth = 0;
  for (let index = from; index < source.length; index += 1) {
    if (openers.includes(source[index])) depth += 1;
    else if (closers.includes(source[index])) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

// Already bound at all — imported, declared, whatever. A collision is a refusal rather
// than a shadowed binding, because the shadow would be silent.
function binds(code, name) {
  // 绑定,不是「出现过」。这个函数原来问的是 `\bname\b` 在页面里出现过没有,而一张页面上
  // 出现这个词最常见的地方是**它自己的正文**:`<p>… or pick a listing and see what looks
  // like it</p>` 里的那个 `pick`,让 `withImports` 认定这一页已经绑定了 `pick`,于是不写
  // 那行 import —— 而它接着生成的守卫正要调用 `pick({...})`。产出的页面 `TS2304: Cannot
  // find name 'pick'`,typecheck 红,而工具报告的是「已守卫」。实测就是这么红的。
  //
  // 上面那段注释说的意图仍然成立:一页把这些名字**绑给了别的东西**时不能靠加 import 修好。
  // 那是绑定,不是提及 —— 所以这里问的是绑定的四种写法:import 名单、`const`/`let`/`var`/
  // `function`/`class` 声明、解构、以及形参。散文里的一个词哪一种都不是。
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  return new RegExp(
    `import\\s*(?:\\{[^}]*\\b${escaped}\\b[^}]*\\}|${escaped}\\b|\\*\\s+as\\s+${escaped}\\b)`
    + `|(?:const|let|var|function|class)\\s+${escaped}\\b`
    + `|(?:\\{|,)\\s*${escaped}\\s*(?:[,}:=]|$)`
    + `|\\(\\s*${escaped}\\s*[,)]`,
    'mu',
  ).test(code);
}

// A plain `import { a, b } from 'spec';` and nothing cleverer — a default import, a
// namespace, a type-only import or a multi-line list is left alone and the missing names
// arrive on a line of their own. Two imports of one module are legal, so the fallback is
// correct rather than merely tolerable; merging is for the ordinary case, where a second
// line beside the author's first one is noise in their diff.
const plainImport = specifier => new RegExp(
  `import\\s*\\{([^}]*)\\}\\s*from\\s*['"]${specifier.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}['"]`, 'u',
);

/**
 * @returns {{source: string, lines: string[]}} the source with names merged into imports it
 *   already has, and the import lines still owed.
 */
function withImports(source, code) {
  const lines = [];
  let merged = source;
  for (const [specifier, names] of NEEDED) {
    const missing = names.filter(name => !binds(code, name));
    if (missing.length === 0) continue;
    const existing = plainImport(specifier).exec(merged);
    if (existing) {
      const inside = existing[1].trim();
      const list = inside === '' ? missing.join(', ') : `${inside}, ${missing.join(', ')}`;
      merged = merged.slice(0, existing.index)
        + `import { ${list} } from '${specifier}';`
        + merged.slice(existing.index + existing[0].length + (merged[existing.index + existing[0].length] === ';' ? 1 : 0));
      continue;
    }
    lines.push(`import { ${missing.join(', ')} } from '${specifier}';`);
  }
  return { source: merged, lines };
}

/**
 * @param {string} source the page file as written
 * @param {{viewId: string}} options
 * @returns {{status: 'guarded'|'skipped'|'refused', source?: string, why: string}}
 */
export function guardPage(source, { viewId }) {
  const guards = pageGuards(source);
  if (guards.rendersThroughRenderer) {
    return { status: 'skipped', why: 'renders through `ViewRenderer`, which carries both gates' };
  }
  if (guards.refusesRoute && guards.refusesRead) {
    return { status: 'skipped', why: 'already refuses the route and gates the read' };
  }

  const code = liveCode(source);
  const matches = [...source.matchAll(DEFAULT_EXPORT)];
  if (matches.length !== 1) {
    return {
      status: 'refused',
      why: matches.length === 0
        ? 'no `export default function <Name>()` to move — an arrow function or a bare '
          + '`export default <Name>;` has to be guarded by hand'
        : `${matches.length} \`export default function\` declarations, so which one is the page `
          + 'is not this script\'s to decide',
    };
  }
  const [match] = matches;
  const name = match[1];
  const open = match.index + match[0].length - 1;
  const close = closes(source, open);
  if (close < 0) return { status: 'refused', why: 'the page\'s parameter list does not close' };
  if (source.slice(open + 1, close).trim() !== '') {
    return { status: 'refused', why: `\`${name}\` takes parameters, so it is not a route component` };
  }
  const body = `${name}Body`;
  if (binds(code, body)) return { status: 'refused', why: `\`${body}\` is already taken` };
  // One reference means the declaration and nothing else. A page that names itself again —
  // recursion, a second `export default`, a `memo(Name)` — would be renamed in one place
  // and left dangling in the other.
  if ((code.match(new RegExp(`\\b${name}\\b`, 'gu')) ?? []).length !== 1) {
    return { status: 'refused', why: `\`${name}\` is referenced more than once, so renaming it is not local` };
  }

  // Merging rewrites an import line, which moves every offset after it — so the default
  // export is located again on the merged source rather than reusing `match.index`.
  const { source: withMerged, lines: imports } = withImports(source, code);
  const relocated = [...withMerged.matchAll(DEFAULT_EXPORT)];
  if (relocated.length !== 1) return { status: 'refused', why: 'merging imports lost the page declaration' };
  const [moved] = relocated;
  const head = withMerged.slice(0, moved.index);
  const rest = withMerged.slice(moved.index + moved[0].length);
  const preamble = imports.length > 0 ? `${imports.join('\n')}\n` : '';
  const guarded = `${head}${preamble}function ${body}(${rest}

// Added by \`nocode guard-pages\`: the two gates a page outside \`ViewRenderer\` drops.
// \`capabilities.unguarded\` reports their absence; \`references/changing-generated-code.md\`
// is the argument for them.
export default function ${name}() {
  const view = viewById('${viewId}');
  const { role, visibleViewIds } = useActor();
  if (!view) return null;
  if (!viewReachableBy('${viewId}', role, navigationRolesFor('${viewId}'), visibleViewIds)) {
${DENIAL}
  }
  return (
    <ReadGate entity={view.entities[0]}>
      <${body} />
    </ReadGate>
  );
}
`;

  // The two things that must hold of the output, asked of the output rather than assumed
  // of the transform.
  const after = pageGuards(guarded);
  if (!after.refusesRoute || !after.refusesRead) {
    const short = [...(after.refusesRoute ? [] : ['route access']), ...(after.refusesRead ? [] : ['entity read access'])];
    return { status: 'refused', why: `the rewrite would still not check ${short.join(' or ')}, so it was not written` };
  }
  if (!guarded.includes(head) || !guarded.includes(rest)) {
    return { status: 'refused', why: 'the rewrite is not additive over the page as written, so it was not written' };
  }
  // Everything the author wrote is still there, line for line. The merge edits import
  // lines and the rename edits one token; nothing else may move, and a repair that
  // silently reflowed a page is one its author cannot review.
  const kept = source.split('\n')
    .filter(line => line.trim() !== '' && !/^\s*import\b/u.test(line) && !line.includes('export default'));
  const missing = kept.find(line => !guarded.includes(line));
  if (missing !== undefined) {
    return { status: 'refused', why: `the rewrite would not preserve \`${missing.trim()}\`, so it was not written` };
  }
  return { status: 'guarded', source: guarded, why: `moved into \`${body}\` and guarded` };
}
