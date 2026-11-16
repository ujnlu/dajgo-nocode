// A bracket-balance scanner for the shared fragments, and why a test suite needs one.
//
// Every other assertion in nocode.test.mjs is a regular expression over source *text*.
// That is the right shape for most of what this renderer promises — a QA marker is a
// string, a permission gate is a call — and it is why the suite runs with no toolchain.
// It also cannot tell a file that compiles from one that does not, and on 2026-08-27 a
// merge concatenated both parents' `<TableBody>` contents into entity-list-view.tsx,
// leaving a block of prose running as JSX text and a `*/}` that closed nothing.
// TypeScript reported two parse errors. All 56 assertions passed, because a regex over a
// broken file matches exactly as well as one over a working file. List is the most-used
// View kind, so the fragment that could not compile was the one nearly every generated
// app copies.
//
// There is no TypeScript in this package's dependency tree and adding one to run a test
// is a large answer to a small question. What actually failed was *balance*: duplicated
// JSX leaves closers with nothing open, and openers with nothing to close. That is
// decidable with a scanner, and the scanner catches the real incident at line 525 —
// the same line tsc named.
//
// This is a smoke test, not a type-checker. It reports structure, never types, never
// unused imports, and never whether an element nests correctly. Compilation is still
// proven downstream by `forge verify` in a real generated app. What this buys is that a
// fragment which cannot possibly compile can no longer pass a suite of green checks.
//
// Calibration, since a false positive here blocks work that is fine: run over 695
// unrelated .tsx files in this repository it reports zero problems, and over the merged
// entity-list-view.tsx it reports five.

const OPEN = { '(': ')', '[': ']', '{': '}' };
const CLOSE = { ')': '(', ']': '[', '}': '{' };

// Words after which a `/` opens a regular expression rather than dividing.
const KEYWORDS = new Set([
  'return', 'typeof', 'case', 'in', 'of', 'do', 'else', 'delete', 'void',
  'instanceof', 'new', 'throw', 'yield', 'await',
]);

// Characters after which a `/` opens a regular expression. Deliberately excludes `<`
// and `}`: in TSX those precede `</div>` and `{expr}/{expr}`, and reading either as a
// regex makes the scanner swallow the rest of the line.
const REGEX_PREV = new Set(['=', '(', ',', '[', ':', '!', '&', '|', '?', ';', '{', '']);

const isIdent = c => /[A-Za-z0-9_$]/u.test(c);

/**
 * @param {string} src TSX or TS source
 * @returns {Array<{kind: 'unmatched-close'|'unclosed-open', ch: string, line: number}>}
 */
export function scanBrackets(src) {
  const stack = [];
  const problems = [];
  let line = 1;
  let prev = '';        // previous significant character
  let prevWord = '';    // the identifier that ended at `prev`, if any

  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    const next = src[i + 1];
    if (c === '\n') { line += 1; continue; }
    if (/\s/u.test(c)) continue;

    // Comments before anything else, so `{/* … */}` is never read as a regex.
    if (c === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') i += 1;
      line += 1;
      continue;
    }
    if (c === '/' && next === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') line += 1;
        i += 1;
      }
      i += 1;
      prev = '/'; prevWord = '';
      continue;
    }

    if (c === '"' || c === "'") {
      // A JS string literal cannot hold a raw newline, so a quote whose partner is not
      // on this line was never a string opener — it is an apostrophe in JSX text
      // ("doesn't exist"). Reading it as a string is how a scanner swallows the braces
      // that follow and reports an imbalance that is not there.
      let j = i + 1;
      let closed = false;
      for (; j < src.length; j += 1) {
        if (src[j] === '\\') { j += 1; continue; }
        if (src[j] === '\n') break;
        if (src[j] === c) { closed = true; break; }
      }
      if (closed) i = j;
      prev = c; prevWord = '';
      continue;
    }

    if (c === '`') {
      i += 1;
      let depth = 0;
      while (i < src.length) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '\n') line += 1;
        if (src[i] === '$' && src[i + 1] === '{') { depth += 1; i += 2; continue; }
        if (src[i] === '}' && depth > 0) { depth -= 1; i += 1; continue; }
        if (src[i] === '`' && depth === 0) break;
        i += 1;
      }
      prev = '`'; prevWord = '';
      continue;
    }

    if (c === '/' && (REGEX_PREV.has(prev) || KEYWORDS.has(prevWord))) {
      let j = i + 1;
      let inClass = false;
      let closed = false;
      for (; j < src.length; j += 1) {
        const k = src[j];
        if (k === '\\') { j += 1; continue; }
        if (k === '\n') break;
        if (k === '[') inClass = true;
        else if (k === ']') inClass = false;
        else if (k === '/' && !inClass) { closed = true; break; }
      }
      if (closed) {
        i = j;
        while (i + 1 < src.length && /[a-z]/u.test(src[i + 1])) i += 1;
        prev = '/'; prevWord = '';
        continue;
      }
    }

    if (OPEN[c]) { stack.push({ ch: c, line }); prev = c; prevWord = ''; continue; }
    if (CLOSE[c]) {
      const top = stack.pop();
      if (!top || top.ch !== CLOSE[c]) problems.push({ kind: 'unmatched-close', ch: c, line });
      prev = c; prevWord = '';
      continue;
    }

    if (isIdent(c)) {
      let j = i;
      while (j < src.length && isIdent(src[j])) j += 1;
      prevWord = src.slice(i, j);
      prev = src[j - 1];
      i = j - 1;
      continue;
    }

    prev = c; prevWord = '';
  }

  for (const open of stack) problems.push({ kind: 'unclosed-open', ch: open.ch, line: open.line });
  return problems;
}
