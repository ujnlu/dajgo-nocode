import { readFileSync, writeFileSync } from 'node:fs';
const [file, snippetPath] = process.argv.slice(2);
let src = readFileSync(file, 'utf8'); let snippet = readFileSync(snippetPath, 'utf8');
const imports = [...snippet.matchAll(/^import .*;$/gmu)].map(m => m[0]); snippet = snippet.replace(/^import .*;\n/gmu, '');
const marker = snippet.match(/^\/\/ ── .*$/mu)?.[0];
if (marker && src.includes(marker)) src = src.slice(0, src.indexOf(marker)) + snippet;
else if (/\nexport const businessRules: BusinessRules = \{\};\n/u.test(src)) src = src.replace(/\nexport const businessRules: BusinessRules = \{\};\n/u, '\n') + '\n' + snippet;
else throw new Error('neither marker nor stub');
// 模板的注释里恰好有一行 `import { domainDatabase } from './database';`，includes 会被它骗过；按行首判断。
// 同一模块的旧导入行先删掉（片段改了导入形状时不会留下重复标识符），再决定是否要加。
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
for (const line of imports) {
  const specifier = line.match(/from '([^']+)'/u)?.[1];
  if (specifier) {
    const same = new RegExp(`^import (?!type )[^\\n]* from '${escape(specifier)}';\\n`, 'gmu');
    src = src.replace(same, match => (match.trim() === line ? match : ''));
  }
  if (!new RegExp(`^${escape(line)}$`, 'mu').test(src)) { const at = src.indexOf('import '); src = src.slice(0, at) + line + '\n' + src.slice(at); }
}
writeFileSync(file, src);
const real = imports.filter(l => new RegExp(`^${escape(l)}$`, 'mu').test(src)).length;
console.log('rules applied; defs:', (src.match(/^export const businessRules/gmu) || []).length, 'real imports:', `${real}/${imports.length}`);
