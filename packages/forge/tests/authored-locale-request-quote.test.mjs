// A word the request itself writes is not untranslated chrome.
//
// The failure this closes, from a delivered zh-CN memorial product: the PRD named its own
// brand `Memorial Digital`, its slogan «Preservando histórias. Eternizando memórias.» and
// an evaluation account, the run put all three on the sign-in page as asked, and this gate
// failed the build on five findings. The run answered by moving the strings into a config
// module so the scan would stop reading them — the gate went green, the page did not
// change, and one more verify cycle was spent on it. That is the same shape as the `PIN`
// entry in NATIVE_LATIN, where a run renamed a product concept to satisfy a missing
// dictionary word; the difference is that no hand-kept list could have anticipated a
// Portuguese slogan.
import assert from 'node:assert/strict';
import test from 'node:test';
import { foreignChromeIn, homeScriptsFor, requestQuoted } from '../scripts/authored-locale.mjs';

const zh = homeScriptsFor('zh-CN');
// The request as `brief` wrote it, cut to the lines the sign-in page quotes.
const REQUEST = [
  '# Memorial Digital - 私伦斯亚墓市政公墓',
  '- 首页：展示 Logo、欢迎语、标语「Preservando histórias. Eternizando memórias.」。',
  '| 管理员 | `eval.admin@memorial.example.test` | `EvalOnly!2026` | 纪念馆管理仪表盘 |',
].join('\n');

test('a foreign string the request itself writes is exempt; one it does not is still reported', () => {
  const page = `
    <p className="brand">Memorial Digital</p>
    <h1>Preservando histórias.<br />Eternizando memórias.</h1>
    <p>{'eval.admin@memorial.example.test'}</p>
    <p>密码：EvalOnly!2026</p>
  `;
  const findings = foreignChromeIn(page, zh);
  // Every string the page took from the request, exempt — including the one whose span is
  // mostly Chinese, because the exemption is scoped to the word that caused the finding.
  const exempt = findings.filter(finding => requestQuoted(finding, REQUEST, zh)).map(f => f.text);
  assert.ok(exempt.includes('Memorial Digital'), `brand not exempt: ${JSON.stringify(exempt)}`);
  assert.ok(exempt.includes('Preservando histórias.'), `slogan not exempt: ${JSON.stringify(exempt)}`);
  assert.ok(exempt.includes('密码：EvalOnly!2026'), `credential not exempt: ${JSON.stringify(exempt)}`);

  // The defect the gate exists for, on the same page and against the same request.
  const chrome = foreignChromeIn('<button>EDIT RECORD</button>', zh);
  assert.equal(chrome.length, 1);
  assert.equal(requestQuoted(chrome[0], REQUEST, zh), false);
});

test('the exemption is a quotation, not a wildcard', () => {
  const finding = foreignChromeIn('<button>EDIT RECORD</button>', zh)[0];
  // Case-sensitive: a request that merely mentions the lowercase words does not license
  // an English button, which is what makes this unusable as a general opt-out.
  assert.equal(requestQuoted(finding, '请为每条记录提供 edit 与 record 操作', zh), false);
  assert.equal(requestQuoted(finding, '按钮文案写 EDIT RECORD', zh), true);
  // Partial evidence is no evidence: both words have to be the request's own.
  assert.equal(requestQuoted(finding, '按钮文案写 EDIT', zh), false);
  // No request on disk at all falls back to reporting everything.
  assert.equal(requestQuoted(finding, '', zh), false);

  // A short run of another script is not evidence either — a single common character
  // occurs in any request of that language and would hand the whole script through.
  const [han] = foreignChromeIn("const nav = ['pay', '的'];", homeScriptsFor('ar-SA'));
  assert.equal(requestQuoted(han, '这是一个中文需求文档的正文', homeScriptsFor('ar-SA')), false);
});
