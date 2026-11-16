// 进了产物的用户可见文案,写死在一种语言里 —— D2.1 那条 0.6。
//
// 实测现象:一个**阿拉伯语**产品新建账号之后弹出一张**中文**对话框。根因不是翻译漏了,是那四句
// 话从来没进翻译体系:`copy-language.mjs` 按 `en:` 这个键扫全树,一句写死在 JSX 里的文案对它
// 是不可见的 —— `extract` 抽不到、`insert` 补不了,加一门语言时它原地不动。
//
// 这一条的边界最容易判反,所以这个文件里过半的判据都在守边界:**仓库自己的注释和测试名字是
// 中文,那是对的**;`pick({ zh: '…' })` 里的中文也是对的,那是中文产品该读到的那一句。要拦的
// 只有渲染出去给读者看的字符串。这段注释本身就是中文,而且必须是。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  hardcodedCopyProblems, withoutComments, withoutPickCalls,
} from '../scripts/product-language-copy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRUCTURES = path.join(ROOT, 'template-fragment/structures');

test('写死在 JSX 里的中文报出来 —— 这就是那张阿拉伯语产品上的中文对话框', () => {
  const problems = hardcodedCopyProblems(
    '<h2 className="x">初始密码</h2>', 'initial-password-receipt.tsx');
  assert.equal(problems.length, 1);
  assert.equal(problems[0].text, '初始密码');
  assert.equal(problems[0].kind, 'JSX text');
  assert.match(problems[0].what, /hardcoded in one language and never enters the copy system/u);
  // 报文要说清「为什么它不是『还没翻译』」—— 那是这条判据的全部要点。
  assert.match(problems[0].detail, /not\s+untranslated — it is \*untranslatable\*/u);
  assert.match(problems[0].detail, /`extract` scans for the `en:` key/u);
  // 也要说清为什么不能自动补:15 门语言的机翻凭据对话框。
  assert.match(problems[0].detail, /No translation is written here/u);
  assert.match(problems[0].detail, /copy-language\.mjs insert <lang>/u);
});

test('会印给人看的属性也查 —— 读屏读到的和眼睛读到的必须同一种语言', () => {
  const problems = hardcodedCopyProblems('<div aria-label="初始密码" role="dialog">', 'x.tsx');
  assert.equal(problems.length, 1);
  assert.match(problems[0].kind, /aria-label/u);
});

// ------------------------------- 边界:以下全部**不许**报 -------------------------------

test('注释里的中文不报 —— 它写给维护者,一个字都不进产物', () => {
  assert.deepEqual(hardcodedCopyProblems('// 这一行是给维护者看的说明,不进产物'), []);
  assert.deepEqual(hardcodedCopyProblems('/* 块注释里的中文同理 */'), []);
  assert.deepEqual(hardcodedCopyProblems(`
    /**
     * 一整段中文文档注释,里面还有 <h2>看起来像 JSX 的东西</h2>。
     */
    const x = 1;
  `), []);
});

test('JSX 里的块注释不报 —— 这个仓库到处是 {/* 中文 */} 那种写法', () => {
  assert.deepEqual(hardcodedCopyProblems('<div>{/* 这里解释为什么这么画 */}</div>'), []);
});

test('pick() 的语言支不报 —— zh 键下的中文正是这个体系在正常工作', () => {
  const source = "const COPY = { title: pick({ zh: '初始密码', en: 'Initial password', ar: 'كلمة المرور' }) };";
  assert.deepEqual(hardcodedCopyProblems(source), []);
});

test('pick() 里嵌了模板串、引号和 ${} 也剥得干净 —— 括号配平地扫', () => {
  const source = "const c = pick({ zh: `操作:${action}(共 ${n} 条)`, en: `Action: ${action}` });"
    + '\n<h2>硬编的标题</h2>';
  const problems = hardcodedCopyProblems(source);
  // 只该报 JSX 里那一条,pick 里那两句一条都不许报。
  assert.equal(problems.length, 1);
  assert.equal(problems[0].text, '硬编的标题');
});

test('走了 pick 的 JSX 不报 —— 那是修好的样子', () => {
  assert.deepEqual(hardcodedCopyProblems('<h2>{COPY.title}</h2>'), []);
  assert.deepEqual(hardcodedCopyProblems('<div aria-label={COPY.title}>'), []);
});

test('纯英文的硬编串不报 —— 这道门管的是「与产品语言不符」,不是「有没有走 pick」', () => {
  // 一句英文硬编在一个英文产品上读起来是对的。这条判据只认 CJK,故意的:它是从实测那条
  // 「阿拉伯语产品弹中文对话框」推出来的,而不是一条通用的 i18n 洁癖。
  assert.deepEqual(hardcodedCopyProblems('<h2>Initial password</h2>'), []);
});

test('剥注释与剥 pick 都保住行号 —— 报出来的行号要能直接跳过去', () => {
  const source = '// 第一行注释\nconst a = 1;\n<h2>第三行的中文</h2>';
  assert.equal(withoutComments(source).split('\n').length, 3);
  const problems = hardcodedCopyProblems(source);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].line, 3);
});

test('withoutPickCalls 不吃掉 pick 之外的东西', () => {
  const source = "const a = 1; const b = pick({ zh: 'x' }); const c = 2;";
  const stripped = withoutPickCalls(source);
  assert.match(stripped, /const a = 1;/u);
  assert.match(stripped, /const c = 2;/u);
  assert.doesNotMatch(stripped, /zh/u);
  // 等长替换,长度不变。
  assert.equal(stripped.length, source.length);
});

test('空与畸形输入不炸', () => {
  assert.deepEqual(hardcodedCopyProblems(''), []);
  assert.deepEqual(hardcodedCopyProblems(undefined), []);
  assert.deepEqual(withoutComments(undefined), '');
  assert.deepEqual(withoutPickCalls(undefined), '');
  // 括号没配平的 pick 不许让扫描死循环。
  assert.doesNotThrow(() => hardcodedCopyProblems("const x = pick({ zh: '未收尾"));
});

// ------------------------------- 全树标定 -------------------------------

const structureFiles = async () => (await readdir(STRUCTURES))
  .filter(name => /\.tsx?$/u.test(name) && !name.includes('.test.'));

test('全树标定:127 个结构件里只有 initial-password-receipt.tsx 一处硬编 CJK', async () => {
  const files = await structureFiles();
  // 读不到就是读不到,不能变成一次空扫描 —— 空扫描会把「没读到」印成「没问题」。
  assert.ok(files.length >= 100, `只扫到 ${files.length} 个结构件,标定不能作数`);

  const byFile = new Map();
  for (const name of files) {
    const problems = hardcodedCopyProblems(
      await readFile(path.join(STRUCTURES, name), 'utf8'), name);
    if (problems.length > 0) byFile.set(name, problems);
  }

  // 命中率低才是好消息:这个仓库的翻译体系是好的,漏的就这一处。高了说明判据把注释或
  // pick() 的语言支算进来了 —— 回去看 `product-language-copy.mjs` 那段边界。
  assert.deepEqual([...byFile.keys()], ['initial-password-receipt.tsx'],
    '命中的文件集变了 —— 要么有人新写了硬编文案,要么这条判据的边界漂了');
  const hits = byFile.get('initial-password-receipt.tsx');
  // 五条:标题(JSX 与 aria-label 各一次)、说明、两个按钮。
  assert.equal(hits.length, 5, `报了 ${hits.length} 条 —— 那张对话框是四句话、五处渲染`);
  assert.ok(hits.some(hit => hit.text === '初始密码'));
  assert.ok(hits.some(hit => hit.text.startsWith('该密码只显示一次')));
  assert.ok(hits.some(hit => hit.text === '复制密码'));
  assert.ok(hits.some(hit => hit.text === '我已保存'));
});

test('反证:全树里中文注释成千上万条,一条都没被报进来', async () => {
  const files = await structureFiles();
  let commented = 0;
  for (const name of files) {
    const source = await readFile(path.join(STRUCTURES, name), 'utf8');
    // 剥掉注释之后 CJK 少了,说明这个文件确实有中文注释。
    const before = (source.match(/[\u4e00-\u9fff]/gu) ?? []).length;
    const after = (withoutComments(source).match(/[\u4e00-\u9fff]/gu) ?? []).length;
    if (before > after) commented += 1;
  }
  // 这个数只用来证明「样本量足够大」:几十个文件带中文注释,而上一条判据只报出一个文件。
  assert.ok(commented >= 50,
    `只有 ${commented} 个文件带中文注释,样本太小,证不出边界是有效的`);
});
