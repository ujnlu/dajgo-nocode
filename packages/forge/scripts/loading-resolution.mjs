// A page that can render its loading branch forever.
//
// A delivered product's report route was `正在加载尽调报告...` and nothing else, at every
// reload, for as long as the tab was open. Nothing was slow: the URL carried
// `BG-HD-2026-0815`, the 报告编号 the reader is given, and the page had one branch for "no
// record yet" and none for "no such record". The two states look identical from the
// outside and only one of them ends.
//
// Every other gate passes on it. The file typechecks, the route is declared and answers,
// the markers are correct, and the browser pass reads the destination as reachable --
// `record-interaction` asks whether the URL changed, not whether the destination
// resolved. The one check that would catch it, `has no observable domain result facts`,
// only runs on the contract's own navigation destinations, and a detail route reached
// from a list is not one.
//
// So the question is asked of the source, where it is cheap: a page that resolves one
// record from the URL, renders something while it waits, and has no branch for the
// record not being there.
//
// One-directional like the other source gates. Any absence branch at all clears it --
// `notFound` from `useRecord`, the query's own `isError`, a `data-empty-state`, a
// redirect, or copy that says nothing was found -- and a page whose absence branch is
// computed somewhere this cannot read reports nothing and stays the browser pass's to
// judge. False negatives are the price; a gate that fails a correct page is how a gate
// gets disabled.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { authoredFiles } from './inert-controls.mjs';

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/gu, '$1');
}

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length;
}

// One record, resolved from the URL. `useRecord` is the direct form; the other one a run
// reaches for is the list read plus a `find` over a route parameter, which fails the same
// way and more quietly -- an unmatched `find` is `undefined`, never an error.
const SINGLE_RECORD_READ = /\buseRecord\s*\(/u;
const ROUTE_PARAMETER = /\buseParams\s*[<(]|\buseRoute\s*[<(]/u;
const CLIENT_SIDE_LOOKUP = /\.find\s*\(/u;

// What the page puts on the screen while it waits. Copy, or the shapes of a skeleton:
// all of them are indistinguishable from a working page that is merely slow, which is
// what makes a permanent one so expensive to notice.
const WAITING = [
  /加载中|正在加载|载入中|讀取中|\bLoading\b/iu,
  /<Skeleton\b/u,
  /\banimate-pulse\b/u,
  /\baria-busy\s*=/u,
];

// Any answer to "there is no such record". The list is deliberately loose: what the
// screen says is the author's, and this only asks whether it exists.
const ABSENCE = [
  /\bnotFound\b/u,
  /\bisError\b|\.error\b/u,
  /\bdata-empty-state\b/u,
  /未找到|找不到|不存在|没有找到|沒有找到|無此|查无|无此/u,
  /\bnot\s*found\b/iu,
  /<Redirect\b|\bsetLocation\s*\(|\bnavigate\s*\(/u,
];

export function unresolvedLoadingIn(source, file = '<source>') {
  const code = stripComments(String(source ?? ''));
  const resolvesOneRecord = SINGLE_RECORD_READ.test(code)
    || (ROUTE_PARAMETER.test(code) && CLIENT_SIDE_LOOKUP.test(code));
  if (!resolvesOneRecord) return [];
  const waiting = WAITING.map(pattern => pattern.exec(code)).find(Boolean);
  if (!waiting) return [];
  if (ABSENCE.some(pattern => pattern.test(code))) return [];
  const byId = SINGLE_RECORD_READ.test(code);
  return [{
    file,
    line: lineOf(code, waiting.index),
    check: 'loading with no absence branch',
    problem: `this page resolves one record ${byId ? 'with `useRecord`' : 'from the route parameter'} `
      + `and renders \`${waiting[0].trim().slice(0, 24)}\` while it waits, and it has no branch for `
      + 'the record not being there. A URL that names a record that is gone, filtered out of this '
      + "actor's rows, or never existed then renders the waiting state for the life of the page: "
      + 'the reader waits on something that already answered',
  }];
}

export async function loadingResolutionGate(appRoot) {
  const root = path.resolve(appRoot);
  const files = await authoredFiles(root);
  if (files.length === 0) {
    return { gate: 'absence', status: 'skip', detail: 'no authored files yet' };
  }
  const problems = [];
  for (const file of files) {
    const source = await readFile(file, 'utf8').catch(() => '');
    if (source.includes('data-forge-placeholder')) continue;
    problems.push(...unresolvedLoadingIn(source, path.relative(root, file)));
  }
  if (problems.length === 0) return { gate: 'absence', status: 'pass', checked: files.length };
  return {
    gate: 'absence',
    status: 'fail',
    detail: `${problems.length} page(s) can render their loading state forever: each resolves a `
      + 'single record from the URL, draws a waiting state, and answers "no such record" with the '
      + 'same waiting state.',
    decide: 'Draw the third answer. `useRecord` returns `notFound` — true when the id matches no '
      + 'record and when the route arrived without one — beside `data` and `isLoading`; a page '
      + 'that resolves its record by hand has the same three states in `find` returning '
      + '`undefined` after the list has loaded. Make it a screen rather than a fallback: what was '
      + 'looked for, and the way back to the list it came from.',
    problems: problems.slice(0, 20),
    ...(problems.length > 20 ? { omitted: problems.length - 20 } : {}),
  };
}
