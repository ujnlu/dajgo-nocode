// Chrome the author wrote in a language the product does not speak.
//
// A delivered zh-CN restaurant opened its edit dialog with `EDIT RECORD` set in Latin
// caps above 编辑食材, and nothing in the flow could have said so. `localizationGap`
// reads the *contract's* strings -- entity and field labels, View titles, navigation,
// state and role names -- and it only runs when the pack's own language differs from the
// product's, so a zh-CN product derived from a zh-CN request skips it outright. Every
// string a page author invents after that -- an eyebrow, an empty state, a button, a
// column header that is not a field label -- is read by nothing in the flow.
//
// The delivered cost is not one English phrase. It is that some surfaces got the Latin
// eyebrow and others did not, which is `references/design-pass.md`'s "two pages of the
// same product that disagree read as two products", arriving through the one channel no
// gate covers.
//
// This used to be gated on script alone -- Latin-vs-not -- because the one recorded
// incident was English left in a Chinese product. That is the rarer direction. The
// knowledge base every pack is drawn from is itself largely Chinese, so a locale that is
// not Chinese and not Latin -- ar-SA, ja-JP, ko-KR, ru-RU -- is the one actually exposed
// on every generation: a page author copies a View title or an eyebrow straight off
// `forge/brief.md`, which prints the pack's own Chinese, and ships 支付管理 on a login
// screen whose own hero copy is already correctly Arabic. The old check found nothing
// there -- it only ever looked for Latin letters, and 支付管理 has none -- so a Pioneer
// build shipped a fully Arabic marketing panel over a Chinese-only sidebar and passed
// `gate: locale` clean. The check now holds every non-Latin locale to its *own* script,
// not to "not Latin": Chinese chrome is exactly as foreign in an Arabic product as
// English chrome is in a Chinese one, and the reverse (Arabic in a Chinese product,
// Cyrillic in a Korean one) is the same defect by the same mechanism.
//
// Only products whose own language is written in Latin script are skipped entirely --
// an en, pt or de product writes Latin words because that is its language, and this
// still does not chase down a stray proper noun in another script inside one.

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { readJson } from './read-json.mjs';

// Each script's own Unicode ranges, checked per character rather than per word: CJK,
// Arabic, Cyrillic and the rest do not tokenize on whitespace the way Latin does, so a
// run of 支付管理 is one finding, not four.
const SCRIPTS = [
  ['latin', /[A-Za-z]/u],
  ['han', /[一-鿿㐀-䶿豈-﫿]/u],
  ['kana', /[぀-ヿ]/u],
  ['hangul', /[가-힣ᄀ-ᇿ]/u],
  ['arabic', /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/u],
  ['cyrillic', /[Ѐ-ӿ]/u],
  ['hebrew', /[֐-׿]/u],
  ['devanagari', /[ऀ-ॿ]/u],
  ['thai', /[฀-๿]/u],
  ['greek', /[Ͱ-Ͽ]/u],
];

// The script (or scripts, for ja/ko) a locale's own readers read as native. Absent here
// defaults to latin -- en, pt, de, fr, es, id, vi, tr and the rest of the products this
// gate skips outright.
const LOCALE_HOME_SCRIPTS = {
  zh: ['han'],
  ja: ['han', 'kana'],
  ko: ['hangul', 'han'],
  ar: ['arabic'], fa: ['arabic'], ur: ['arabic'],
  ru: ['cyrillic'], uk: ['cyrillic'], be: ['cyrillic'], bg: ['cyrillic'], sr: ['cyrillic'], mk: ['cyrillic'],
  he: ['hebrew'], yi: ['hebrew'],
  hi: ['devanagari'], mr: ['devanagari'], ne: ['devanagari'], sa: ['devanagari'],
  th: ['thai'], lo: ['thai'],
  el: ['greek'],
};

export function homeScriptsFor(locale) {
  const prefix = String(locale ?? '').split(/[-_]/u)[0].toLowerCase();
  return LOCALE_HOME_SCRIPTS[prefix] ?? ['latin'];
}

// Latin strings a non-Latin product writes on purpose. Units, file formats, protocols and
// the acronyms its own readers read as native words. Checked per word, so `PDF 导出` is
// clean and `Export PDF` is not. There is no equivalent allowlist for the other scripts:
// a Han run inside an Arabic product is not a unit or a protocol name, it is the pack's
// own knowledge base showing through.
const NATIVE_LATIN = new Set([
  'id', 'ai', 'ui', 'ux', 'api', 'url', 'uri', 'qr', 'pdf', 'csv', 'xls', 'xlsx', 'doc',
  'docx', 'ppt', 'png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', 'mp3', 'mp4', 'zip', 'json',
  'sku', 'vip', 'kpi', 'roi', 'gmv', 'sop', 'erp', 'crm', 'pos', 'oa', 'saas', 'app',
  'web', 'http', 'https', 'www', 'wifi', 'gps', 'nfc', 'rfid', 'usb', 'led', 'lcd', 'sms',
  'kg', 'km', 'cm', 'mm', 'ml', 'kwh', 'ppm', 'gb', 'mb', 'kb', 'tb', 'hz', 'px', 'rem',
  'rmb', 'cny', 'usd', 'eur', 'jpy', 'hkd', 'gbp', 'krw', 'twd', 'sgd',
  'utc', 'gmt', 'iso', 'sla', 'faq', 'diy', 'ceo', 'cfo', 'cto', 'hr', 'it', 'pr',
  // Credentials and identifiers a reader of any language reads as the word itself.
  // Reported from a real run: a zh-CN lab console wrote 「操作 PIN」 on its login form and
  // this gate called `PIN` a foreign-script string, so the run renamed the concept to
  // 「操作码」 to get past it — a product term changed to satisfy a missing dictionary
  // entry. `PIN` is `PDF`'s class exactly: an acronym borrowed whole, which is why the
  // gate's own `decide` line already promises acronyms like it are not reported.
  'pin', 'otp', 'cvv', 'iban', 'swift', 'vpn', 'ssl', 'tls', 'ip', 'mac', 'imei', 'uuid',
  'sso', 'mfa', '2fa', 'jwt', 'oauth', 'token', 'wechat', 'whatsapp', 'email',
]);

// Props whose value is read by a person. `className`, `data-*`, `href` and every other
// attribute are not text and are never read here.
const TEXT_PROPS = /\b(?:title|label|placeholder|description|heading|subtitle|caption|alt|tooltip|emptyText|aria-label)\s*=\s*["']([^"']*)["']/gu;

// Literal JSX children only. `{...}` is an expression and its text comes from somewhere
// else; `;`, `=`, `(`, `)` and `:` inside the span mean the `>` was a comparison or a
// generic rather than a tag, which is how a regex over TSX starts reporting variable
// names. `:` joined the list after `Record<string, unknown>, id: Map<string, string>`
// -- two generics on one line with a plain parameter name between them -- read as JSX
// text `, id: Map` between the closing `>` of the first and the opening `<` of the
// second: no `;=()[]` anywhere in that span, only the colon a type annotation always
// carries and authored Chinese JSX text in this codebase never does (this codebase's
// own style writes "：", not ":", inside real copy).
const JSX_TEXT = />([^<>{};=():[\]]+)</gu;

// `homeScripts` is what this product's own readers read as native -- `homeScriptsFor`
// resolved it from the declared locale. Anything else found in an authored string is
// foreign to this product, Latin included: an ar-SA product is held to Arabic, not to
// "not Latin", so 支付管理 is exactly as reportable here as `EDIT RECORD` is in a
// zh-CN one.
export function foreignChromeIn(source, homeScripts = ['latin']) {
  const home = new Set(homeScripts);
  const code = source
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .replace(/(^|[^:])\/\/[^\n]*/gu, '$1')
    .replace(/^\s*import[^\n]*$/gmu, '')
    // A `pick({ zh: …, ko: …, tr: … })` call is a translation table, not chrome a page
    // invented: exactly one arm ever renders, and which one is this product's own locale.
    // Scanning the other arms reports the localisation mechanism as a localisation
    // defect, and it does so for *every* product -- the table's arms are foreign to all
    // but one locale by construction, so which locale gets accused is decided by which
    // languages the table happens to carry.
    //
    // Latent since `pick` was introduced and invisible while every arm was Latin or Han:
    // a zh-CN product read `pt`/`en`/`tr` as native Latin and its own `zh` as home, so
    // nothing was ever left over. The day `ko` was added to the shell's own `NAV_COPY`
    // -- which `tobShell()` emits into `App.tsx` as source text -- every zh-CN product
    // started failing on 메뉴 / 닫기 / 페이지 / 내비게이션, and a ko-KR one had been
    // failing on 菜单 the whole time in the other direction.
    .replace(/\bpick\(\s*\{[\s\S]*?\}\s*\)/gu, 'pick({})');
  const found = new Map();
  const record = (trimmed, foreign, index) => {
    if (foreign.size === 0 || found.has(trimmed)) return;
    found.set(trimmed, {
      text: trimmed,
      words: [...foreign],
      line: code.slice(0, index).split('\n').length,
    });
  };

  // Latin, scoped to JSX text and the text-bearing props: Latin letters are also every
  // identifier, import path and CSS class in the file, so this branch has to stay
  // narrow or it reports the source code back to itself.
  if (!home.has('latin')) {
    const considerLatin = (text, index) => {
      const trimmed = String(text).trim();
      if (trimmed.length < 3) return;
      const words = trimmed.match(/[A-Za-z]+/gu) ?? [];
      const foreign = new Set(
        words.filter(word => word.length >= 3 && !NATIVE_LATIN.has(word.toLowerCase())),
      );
      record(trimmed, foreign, index);
    };
    for (const match of code.matchAll(JSX_TEXT)) considerLatin(match[1], match.index);
    for (const match of code.matchAll(TEXT_PROPS)) considerLatin(match[1], match.index);
  }

  // Every other script, over the whole file rather than JSX text alone. Han, Arabic,
  // Cyrillic and the rest never occur in an identifier, an import specifier or a CSS
  // class in this codebase, so scanning past JSX/prop boundaries costs no false
  // positives here and is what actually catches a label sitting in a plain data array
  // -- `['payments', '支付管理']` -- rather than written as JSX text, which is exactly
  // the shape a navigation table takes.
  for (const [script, range] of SCRIPTS) {
    if (script === 'latin' || home.has(script)) continue;
    for (const match of code.matchAll(new RegExp(`${range.source}+`, 'gu'))) {
      const trimmed = match[0].trim();
      if (trimmed.length === 0) continue;
      record(trimmed, new Set([trimmed]), match.index);
    }
  }

  return [...found.values()];
}

// The request's own words, as a dictionary entry nobody had to anticipate.
//
// `NATIVE_LATIN` above is a hand-kept list of words a reader of any language reads as the
// word itself, and its `PIN` entry records what happens when the list is short by one: a
// zh-CN lab console renamed 「操作 PIN」 to 「操作码」 -- a product term changed to satisfy a
// missing dictionary entry. The same shape reappeared on a memorial product whose PRD
// named its own brand and slogan in Portuguese («Preservando histórias. Eternizando
// memórias.») and listed an evaluation account: five findings, every one of them a string
// the request had asked for by name, and the run answered them by moving the strings into
// a config module so this scan would stop reading them. The gate was satisfied and the
// page was unchanged, which is the worst outcome available -- a check that taught a run to
// hide its input from it.
//
// A word the request itself writes in this product's own context is evidence of exactly
// what `NATIVE_LATIN` asserts by hand: this product's readers read it. So the request is
// consulted as an extension of that list -- and only as that. The test is a verbatim,
// case-sensitive occurrence of the word that *caused* the finding, which is why this
// cannot be used to launder ordinary untranslated chrome: `EDIT RECORD` is exempt only
// from a request that literally contains `EDIT` and `RECORD` in those cases, and a request
// that does is a request written that way on purpose.
//
// Scoped to the offending words rather than the whole flagged span, because the span is
// whatever the surrounding markup put around them -- 「密码：EvalOnly!2026」 is one JSX text
// node and only `EvalOnly` is what this gate objected to. Matching the span would have
// made the exemption depend on punctuation the author chose.
export function requestQuoted(finding, requestText, homeScripts = ['latin']) {
  if (!requestText) return false;
  const runs = foreignRuns(finding?.text ?? '', homeScripts);
  if (runs.length === 0) return false;
  return runs.every(run => requestText.includes(run));
}

// The foreign part of a flagged span, as contiguous runs.
//
// Matching word by word was the first cut and it was measurably too loose: calibrated
// against this repo's own 437KB hotel PRD, 2 of 26 ordinary English chrome labels came out
// exempt — `No data` on the strength of the word `data` appearing somewhere in the
// document, `Sign in` on `Sign`. A generic word occurs in any long request, so a rule that
// accepts one accepts the label built around it.
//
// A run is what actually has to be quoted. Home-script characters are the boundaries, so
// 「密码：EvalOnly!2026」 reduces to `EvalOnly!2026` and is checked as that — the exemption
// stays independent of the punctuation and the native words the author wrapped around it,
// which is the property word-matching was reached for in the first place — while `No data`
// has no home-script character in it, reduces to itself, and now needs the request to say
// `No data`.
function foreignRuns(text, homeScripts) {
  const home = SCRIPTS.filter(([script]) => homeScripts.includes(script)).map(([, range]) => range.source);
  const boundary = home.length > 0 ? new RegExp(home.join('|'), 'gu') : null;
  return (boundary ? String(text).split(boundary) : [String(text)])
    .map(run => run.replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, '').trim())
    // Two characters is not evidence of anything: `No`, `ID`, a stray 的. Runs below the
    // length the finding itself needed to be reportable cannot license it.
    .filter(run => run.length >= 3);
}

// `brief` writes the request verbatim here before anything else runs, so it is on disk by
// the time any gate reads it. The app root is normally `<root>/generated-app`, which puts
// the request one level up; a root that *is* the app root is checked too rather than
// assumed away.
async function requestTextFor(appRoot) {
  for (const base of [path.dirname(appRoot), appRoot]) {
    const held = await readFile(path.join(base, 'forge/user-prompt.md'), 'utf8').catch(() => null);
    if (held !== null) return held;
  }
  return '';
}

export function productLocale(definition, generationLocale) {
  return generationLocale?.locale ?? definition?.app?.locale ?? definition?.locale ?? null;
}

// The pages this run wrote. `NotFound.tsx`, `Home.tsx` and `ComponentShowcase.tsx` ship
// with the template and are not the author's to translate.
const TEMPLATE_OWNED = new Set(['NotFound.tsx', 'Home.tsx', 'ComponentShowcase.tsx']);

// Paths relative to `appRoot`, not to `client/src/pages` -- `App.tsx` lives one level up
// from the directory the rest of this walk is scoped to.
async function authoredPageFiles(appRoot) {
  const pagesRoot = path.join(appRoot, 'client/src/pages');
  const files = [];
  for (const directory of ['', 'views', '_parts', 'generated']) {
    const here = path.join(pagesRoot, directory);
    for (const entry of await readdir(here, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isFile() || !/\.[jt]sx$/u.test(entry.name)) continue;
      if (directory === '' && TEMPLATE_OWNED.has(entry.name)) continue;
      files.push(path.join('client/src/pages', directory, entry.name));
    }
  }
  // The shell every page shares, and where this gate's own worst miss shipped: a
  // navigation table of `[viewId, label]` tuples is data, not JSX text, so a label sitting
  // there in the pack's own Chinese was invisible to a check that only ever looked at
  // `client/src/pages`. `App.tsx` is authored the same as any page -- "the routing shell
  // too" is what `forge/brief.md` calls it -- and untranslated chrome in it repeats on
  // every route, not just one.
  if (await readFile(path.join(appRoot, 'client/src/App.tsx'), 'utf8').catch(() => null) !== null) {
    files.push('client/src/App.tsx');
  }
  return files;
}

export async function authoredLocaleGate(appRoot) {
  const root = path.resolve(appRoot);
  const definition = await readJson(path.join(root, 'industry/final-app-definition.json'));
  if (!definition) return { gate: 'locale', status: 'skip', detail: 'no shipped contract' };
  const locale = productLocale(
    definition,
    await readJson(path.join(root, 'industry/generation-locale.json')),
  );
  if (!locale) return { gate: 'locale', status: 'skip', detail: 'the contract declares no locale' };
  const homeScripts = homeScriptsFor(locale);
  if (homeScripts.length === 1 && homeScripts[0] === 'latin') {
    return { gate: 'locale', status: 'skip', detail: `${locale} is written in Latin script` };
  }

  const requestText = await requestTextFor(root);
  const problems = [];
  const quoted = [];
  for (const file of await authoredPageFiles(root)) {
    const source = await readFile(path.join(root, file), 'utf8').catch(() => '');
    for (const finding of foreignChromeIn(source, homeScripts)) {
      const entry = { file, line: finding.line, text: finding.text };
      // Reported either way. An exemption nobody can see is indistinguishable from a
      // check that stopped running, and this one is granted by a file the reader of this
      // result may not have read.
      (requestQuoted(finding, requestText, homeScripts) ? quoted : problems).push(entry);
    }
  }
  const quotedNote = quoted.length === 0 ? {} : {
    quotedFromRequest: {
      count: quoted.length,
      why: 'the request writes these words itself, so they are this product\'s own terms '
        + 'rather than untranslated chrome — same exemption NATIVE_LATIN grants by hand, '
        + 'granted here on the evidence in forge/user-prompt.md',
      strings: quoted.slice(0, 10),
    },
  };
  if (problems.length === 0) return { gate: 'locale', status: 'pass', locale, ...quotedNote };
  const files = new Set(problems.map(problem => problem.file));
  return {
    gate: 'locale',
    status: 'fail',
    detail: `${problems.length} authored string(s) across ${files.size} page(s) are written in `
      + `a script this ${locale} product does not read in as its own -- Latin, Chinese, or `
      + 'whichever the pack\'s own knowledge base happened to be written in. The contract\'s '
      + 'own strings are translated at scaffold; these are chrome the pages invented '
      + 'afterwards, which nothing reads.',
    decide:
      'Write them in the product\'s language. A label that belongs to the contract — an '
      + 'entity, a field, a View title, a state — is not authored at all: read it from '
      + '`@/contract` so it stays translated. Units, file formats and acronyms a reader of '
      + 'this language reads as native (PDF, VIP, kg) are not reported.',
    problems: problems.slice(0, 30),
    ...(problems.length > 30 ? { omitted: problems.length - 30 } : {}),
    ...quotedNote,
  };
}
