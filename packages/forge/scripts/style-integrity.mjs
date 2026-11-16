// Whether the styles the pages ask for exist.
//
// A delivered back office had a 门店管理 page whose records rendered as bare label-above-
// value text on a white page -- no card, no grid, nothing -- while every other page in the
// same product was laid out. The page was written, the markup was right, and its one
// container was `<div className="ops-store-grid">`: a class that was never written into
// any stylesheet. The browser fell back to block layout, and every gate passed. The run
// found it too, 19 minutes in -- `rg "ops-store-grid" client/src/index.css` returned exit
// 1 -- and moved on, because nothing in the flow treats an undefined class as a defect and
// there were browser-QA findings still open.
//
// Two checks, both read from the built stylesheet rather than guessed at:
//
//   1. A class the JSX asks for and no CSS defines. `vite build` has already run by the
//      time this gate does, and Tailwind emits every utility it recognized into
//      `dist/public/assets/*.css` -- so a token missing from that file is missing from the
//      product, whether it was meant to be a utility or a hand-written rule.
//   2. `<meter>` and `<progress>`. They render in the browser's own colours -- a green
//      bar on a grey track -- which is the one palette the compiled theme cannot reach. A
//      delivered 顾客满意度 page drew every rating with one, inside a wine-and-gold
//      product, with the values hard-coded at 4 and 5.

import { access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { assetPaths } from './lib/assets.mjs';

const SOURCE = 'client/src';
const BUILT = 'dist/public/assets';

// Marker classes, which are supposed to have no rule. Tailwind's `group` and `peer` name
// a subtree for a variant to hang off (`group-hover/menu-sub-item:…`); the marker itself
// never becomes a rule, and reporting it would put every shipped primitive over the line.
const MARKERS = /^(?:group|peer)(?:\/[A-Za-z0-9_-]+)?$/u;

// A file that came with the template is not this run's to fix. The dead `prose` in the
// scaffold's chat box and the named groups in the shadcn sidebar are real and they are
// upstream's; a gate that fails a product over them is the template contradiction this
// repo has already paid for twice -- a required file audited against a rule its author
// cannot satisfy.
async function shippedFiles(files) {
  // Failing open, deliberately: an install that cannot resolve its own templates would
  // otherwise turn this gate into a wall of findings against files nobody wrote.
  const forgeTemplates = await assetPaths().then(paths => paths.forgeTemplates, () => null);
  if (!forgeTemplates) return null;
  const templates = (await readdir(forgeTemplates, { withFileTypes: true }).catch(() => []))
    .filter(entry => entry.isDirectory()).map(entry => path.join(forgeTemplates, entry.name));
  if (templates.length === 0) return null;
  const shipped = new Set();
  for (const file of files) {
    for (const template of templates) {
      const found = await access(path.join(template, file)).then(() => true, () => false);
      if (found) { shipped.add(file); break; }
    }
  }
  return shipped;
}

async function sourceFiles(root, dir, extensions, out = []) {
  const entries = await readdir(path.join(root, dir), { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory()) await sourceFiles(root, relative, extensions, out);
    else if (extensions.some(extension => entry.name.endsWith(extension))) out.push(relative);
  }
  return out;
}

// Every class name a stylesheet defines. `\.` escapes are what Tailwind writes for the
// characters a utility carries -- `.md\:flex`, `.w-\[32px\]`, `.w-1\/2` -- so the escape
// is dropped and the token read the way the JSX spells it.
export function definedClasses(css) {
  const found = new Set();
  for (const match of String(css ?? '').matchAll(/\.((?:[A-Za-z0-9_-]|\\.)+)/gu)) {
    found.add(match[1].replace(/\\(.)/gu, '$1'));
  }
  return found;
}

// A class token is what survives being spelled in a class position. Anything with a
// character a CSS class cannot carry is not one -- which is what keeps a Chinese status
// value out of the list when a page picks its class with a ternary on one.
const CLASS_TOKEN = /^[A-Za-z0-9_@:/.[\]()%!&<>+*-]+$/u;

// Keep line offsets and leave comment-like text inside strings untouched.
function maskTrivia(source, { includeStrings = false } = {}) {
  return source.replace(
    /("(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/gu,
    (match, literal) => literal && !includeStrings ? match : match.replace(/[^\r\n]/gu, ' '),
  );
}

// String literals in class position. `className="a b"`, `className={'a b'}`, the static
// halves of a template literal, and the arms of a ternary or a `cn(...)` call all name
// classes; the operand of the comparison that chose between them does not, and taking it
// is how `variant === 'primary'` reports a missing `.primary`.
export function classTokens(source) {
  source = maskTrivia(source);
  const found = [];
  const lineOf = index => source.slice(0, index).split('\n').length;
  for (const match of source.matchAll(/className\s*=\s*(?:"([^"]*)"|'([^']*)'|\{)/gu)) {
    const line = lineOf(match.index);
    const direct = match[1] ?? match[2];
    if (direct !== undefined) {
      for (const token of direct.split(/\s+/u)) if (token) found.push({ token, line });
      continue;
    }
    // Balanced scan from the `{`, so a nested call or object does not end the expression.
    let depth = 0;
    let end = -1;
    for (let scan = match.index + match[0].length - 1; scan < source.length; scan += 1) {
      const char = source[scan];
      if (char === '{') depth += 1;
      else if (char === '}') { depth -= 1; if (depth === 0) { end = scan; break; } }
    }
    if (end < 0) continue;
    const expression = source.slice(match.index + match[0].length, end)
      .replace(/[=!]==?\s*(['"`])(?:\\.|(?!\1)[\s\S])*\1/gu, '');
    for (const literal of expression.matchAll(/(['"`])((?:\\.|(?!\1)[\s\S])*)\1/gu)) {
      for (const chunk of literal[2].split(/\$\{[\s\S]*?\}/u)) {
        for (const token of chunk.split(/\s+/u)) if (token) found.push({ token, line });
      }
    }
  }
  return found.filter(entry => CLASS_TOKEN.test(entry.token));
}

export function uaStyledControls(source) {
  return [...maskTrivia(source, { includeStrings: true }).matchAll(/<(meter|progress)\b/gu)]
    .map(match => ({ tag: match[1], line: source.slice(0, match.index).split('\n').length }));
}

export async function styleIntegrityGate(appRoot) {
  const root = path.resolve(appRoot);
  const pages = await sourceFiles(root, SOURCE, ['.tsx', '.jsx']);
  if (pages.length === 0) return { gate: 'styles', status: 'skip', detail: 'no client source yet' };

  const problems = [];
  const built = await sourceFiles(root, BUILT, ['.css']);
  const defined = new Set();
  for (const file of built) {
    for (const name of definedClasses(await readFile(path.join(root, file), 'utf8').catch(() => ''))) {
      defined.add(name);
    }
  }
  // Only the built stylesheet can answer the class question: Tailwind's utilities exist
  // because the build generated them, and judging them against the source CSS alone would
  // report every `flex` and `px-4` in the product. No build, no class check -- and the
  // control check still runs, because it reads the source.
  const classesJudged = built.length > 0;

  // `null` means the templates did not resolve, so nothing can be told apart from the
  // scaffold and the class half stands down rather than reporting the scaffold's own.
  const shipped = classesJudged ? await shippedFiles(pages) : new Set();
  const judgeClasses = classesJudged && shipped !== null;
  let checked = 0;
  for (const file of pages) {
    const source = await readFile(path.join(root, file), 'utf8').catch(() => '');
    checked += 1;
    if (judgeClasses && !shipped.has(file)) {
      const missing = new Map();
      for (const { token, line } of classTokens(source)) {
        if (defined.has(token) || MARKERS.test(token)) continue;
        if (!missing.has(token)) missing.set(token, line);
      }
      for (const [token, line] of missing) {
        problems.push({
          file,
          line,
          check: 'class with no rule behind it',
          problem: `\`${token}\` is asked for here and no stylesheet defines it — not this `
            + 'product\'s CSS and not the utilities Tailwind generated for the build. The element '
            + 'renders with browser defaults, which on a container means block flow: labels above '
            + 'values, no card, no grid. Write the rule, or use classes that exist.',
        });
      }
    }
    for (const { tag, line } of uaStyledControls(source)) {
      problems.push({
        file,
        line,
        check: 'a control the theme cannot reach',
        problem: `\`<${tag}>\` paints itself in the browser's own colours — a green bar on a grey `
          + 'track in every Chromium — so it ignores the compiled theme wherever it lands. Draw the '
          + 'bar: a div with a width from the value and a background from the theme tokens, or a '
          + 'shipped primitive. The value must come from a record; a literal in a meter is a '
          + 'fabricated measurement.',
      });
    }
  }

  if (problems.length === 0) {
    return {
      gate: 'styles',
      status: 'pass',
      checked,
      ...(judgeClasses ? {} : {
        detail: classesJudged
          ? 'controls only — the shipped templates did not resolve, so nothing separates them from this run\'s files'
          : 'controls only — no built stylesheet to judge classes against',
      }),
    };
  }
  return {
    gate: 'styles',
    status: 'fail',
    checked,
    detail: `${problems.length} style defect(s). Every other gate reads what a page declares; this `
      + 'one reads whether the declaration has anything behind it — the class that renders as '
      + 'nothing, and the control that renders in a palette this product never chose.',
    problems: problems.slice(0, 30),
    ...(problems.length > 30 ? { omitted: problems.length - 30 } : {}),
  };
}
