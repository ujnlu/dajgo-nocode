// 给渲染器加一门语言 —— 两步,不进模型上下文。
//
//   node scripts/copy-language.mjs extract > en.json          # 每条 pick() 的英文原文(去重),含模板字面量
//   node scripts/copy-language.mjs insert pl translations.json # translations 是 { "<en 原文>": "<译文>" }
//
// 一份 pl-PL 请求在 verify 的 interface-copy 门上读到 0/386,唯一的替代是让产品一半波兰语一半英文。
// 386 条文案散在 52 个文件的 pick({ … }) 里,没有注册表;这里的解析器认得 `${}` 里嵌套的引号与反引号,
// 插入时沿用 en 那一条的引号种类(模板字面量仍是模板字面量,占位符原样保留)。已有该语言键的调用跳过,
// 译文缺席的调用报出来而不是猜。查覆盖:`localeCopyCoverage('<tag>')`(scripts/render-app.mjs)。
// template-fragment 之外还有两张表要手补:business/RoleSwitcher.tsx 与 record-fields.tsx 的布尔词
// (tests/locale-tables-agree.test.mjs 会逐张点名)。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIRS = [path.join(HERE, '..', 'template-fragment', 'structures'), path.join(HERE, '..', 'template-fragment', 'view-renderer')];

export function scanLiteral(s, i) {
  const q = s[i]; let j = i + 1;
  if (q === '`') {
    let depth = 0;
    while (j < s.length) {
      const c = s[j];
      if (c === '\\') { j += 2; continue; }
      if (depth === 0 && c === '`') return j + 1;
      if (c === '$' && s[j + 1] === '{') { depth++; j += 2; continue; }
      if (depth > 0) {
        if (c === '}') { depth--; j++; continue; }
        if (c === "'" || c === '"' || c === '`') { j = scanLiteral(s, j); continue; }
      }
      j++;
    }
    return j;
  }
  while (j < s.length) { const c = s[j]; if (c === '\\') { j += 2; continue; } if (c === q) return j + 1; j++; }
  return j;
}

export function sitesIn(source) {
  const out = []; const re = /\ben:\s*/g; let m;
  while ((m = re.exec(source))) {
    const i = m.index + m[0].length; const q = source[i];
    if (!"'\"`".includes(q)) continue;
    const end = scanLiteral(source, i);
    // `en:` inside a comment is not a copy site.
    const lineStart = source.lastIndexOf('\n', m.index) + 1;
    if (/^\s*(\/\/|\*)/u.test(source.slice(lineStart, m.index))) continue;
    out.push({ start: i, end, quote: q, body: source.slice(i + 1, end - 1) });
  }
  return out;
}

function literal(text, quote) {
  if (quote === '`') return `\`${text}\``;
  if (!text.includes("'")) return `'${text.replace(/\\/g, '\\\\')}'`;
  if (!text.includes('"')) return `"${text.replace(/\\/g, '\\\\')}"`;
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function files() {
  return DIRS.flatMap(dir => fs.readdirSync(dir).filter(f => /\.tsx?$/u.test(f) && !f.includes('.test.') && f !== 'copy.ts').map(f => path.join(dir, f)));
}

export function extract() {
  const uniq = new Map();
  for (const file of files()) for (const site of sitesIn(fs.readFileSync(file, 'utf8'))) {
    if (!uniq.has(site.body)) uniq.set(site.body, { quote: site.quote, files: [] });
    uniq.get(site.body).files.push(path.basename(file));
  }
  return [...uniq.entries()].map(([en, v]) => ({ en, quote: v.quote, files: [...new Set(v.files)] }));
}

export function insert(lang, translations) {
  const report = { inserted: 0, already: 0, missing: [] };
  const keyRe = new RegExp(`(^|[{,\\s])${lang}\\s*:`, 'u');
  for (const file of files()) {
    let s = fs.readFileSync(file, 'utf8'); const edits = [];
    for (const site of sitesIn(s)) {
      const callStart = s.lastIndexOf('{', site.start); const callEnd = s.indexOf('})', site.end);
      const call = s.slice(callStart, callEnd > 0 ? callEnd : site.end + 200);
      if (keyRe.test(call)) { report.already++; continue; }
      const t = translations[site.body];
      if (t === undefined) { report.missing.push(site.body); continue; }
      edits.push({ at: site.end, text: `, ${lang}: ${literal(t, site.quote)}` });
    }
    for (const e of edits.sort((a, b) => b.at - a.at)) { s = s.slice(0, e.at) + e.text + s.slice(e.at); report.inserted++; }
    if (edits.length) fs.writeFileSync(file, s);
  }
  report.missing = [...new Set(report.missing)];
  return report;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, lang, mapping] = process.argv.slice(2);
  if (mode === 'extract') process.stdout.write(`${JSON.stringify(extract(), null, 0)}\n`);
  else if (mode === 'insert' && lang && mapping) console.log(JSON.stringify(insert(lang, JSON.parse(fs.readFileSync(mapping, 'utf8')))));
  else { console.error('usage: copy-language.mjs extract | insert <lang> <translations.json>'); process.exit(2); }
}
