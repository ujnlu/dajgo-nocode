// 界面文案的两个盲区,各钉一次。
//
// 一份交付的 ko-KR 安防控制台在「内容与数据可信度」上被扣分,理由是一列 VIP 显示 `Yes` /
// `No` —— 韩语产品里的英文值。查下去不是漏译:`record-fields.tsx` 的布尔词表写了四门语言,
// 而这个渲染器的其他地方说十二门。真正的问题是**没有任何一道门看得见那张表**:
// `verify` 的 `interface-copy` 数的是 nocode fragment 里的 `pick({ … })` 调用,而这张表是
// 模板里一个按 locale 取值的字面量,既不在那个目录,也不是那个形状。
//
// 第二个盲区更难看,而且是同一道门自己造出来的:`pick` 按小写整标签查表,表里的键却写成
// BCP-47 的 `'zh-TW'`,于是 27 个文件里 221 条繁体文案一条都渲染不出来 —— 而
// `localeCopyCoverage` 查同一个键时**带了 `i` 标志**,所以那道门给 zh-TW 报的是 100% 齐全。
// 一个测量和一个运行时对同一次查表的规则不一致,绿灯就什么都不说明了。
import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
// 模板文件按技能自己的解析层找，临时目录走 scratchDir —— 两条都是 `paths.mjs` 顶上那段
// 注释讲过的:`../../new-sKills/...` 在仓库里对、在装好的技能里全错。
import { scratchDir, templateFile } from './paths.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const FRAGMENT = path.join(here, '..', 'template-fragment');
// 模板里那些也按 locale 取值、却在 fragment 之外的文件。`interface-copy` 走不到这里。
const UNMEASURED = [
  'business/RoleSwitcher.tsx',
  'components/structures/record-fields.tsx',
];

// `'zh-TW':` 和 `ko:` 两种写法都算,值是什么形状不管 —— 布尔词表的值是一对字符串。
const KEY = /(?:^|[{,\s])'?([a-z]{2}(?:-[A-Za-z]{2})?)'?\s*:/gu;
const LANGUAGE_LIKE = /^[a-z]{2}(-[A-Za-z]{2})?$/u;

function keysIn(literal) {
  const found = new Set();
  for (const match of literal.matchAll(KEY)) {
    if (LANGUAGE_LIKE.test(match[1])) found.add(match[1].toLowerCase());
  }
  return found;
}

// 注释里引用 `pick({ en, zh, … })` 当例子的地方不算 —— `localeCopyCoverage` 为同一个理由
// 也不去正则扫自己的源码。
function withoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/[^\n]*$/gmu, '');
}

function tablesIn(source, { onlyPick }) {
  const body = withoutComments(source);
  const tables = [];
  for (const match of body.matchAll(/\{[^{}]{0,6000}\}/gsu)) {
    const isPick = /pick\(\s*$/u.test(body.slice(Math.max(0, match.index - 8), match.index));
    if (onlyPick !== isPick) continue;
    const keys = keysIn(match[0]);
    // 两门以上才算一张文案表。单个 `en:` 或一个恰好叫 `it` 的属性不是。
    if (keys.size >= 2 && keys.has('en')) tables.push(keys);
  }
  return tables;
}

async function fragmentSources() {
  const sources = [];
  for (const dir of ['structures', 'view-renderer']) {
    const full = path.join(FRAGMENT, dir);
    for (const file of await readdir(full)) {
      if (!/\.tsx?$/u.test(file) || file === 'copy.ts') continue;
      sources.push(await readFile(path.join(full, file), 'utf8'));
    }
  }
  return sources;
}

/** 这个渲染器一共说得出哪几门语言 —— fragment 里每个 `pick({ … })` 声明过的键的并集。 */
async function languagesSpoken() {
  const spoken = new Set();
  for (const source of await fragmentSources()) {
    for (const table of tablesIn(source, { onlyPick: true })) {
      for (const language of table) spoken.add(language);
    }
  }
  return spoken;
}

test('渲染器说得出的每一门语言,门看不见的那些表也要说得出', async () => {
  const spoken = await languagesSpoken();
  assert.ok(spoken.size >= 8, `只认出 ${spoken.size} 门语言,说明这个扫描本身失效了`);
  assert.ok(spoken.has('ko') && spoken.has('zh-tw'), '这两门是被记下缺陷的那两门');

  for (const file of UNMEASURED) {
    const source = await readFile(await templateFile('client', 'src', file), 'utf8');
    const tables = tablesIn(source, { onlyPick: false });
    assert.ok(tables.length > 0, `${file} 里没找到按 locale 取值的表,扫描规则该更新了`);
    for (const [index, keys] of tables.entries()) {
      const missing = [...spoken].filter(language => !keys.has(language)).sort();
      assert.deepEqual(
        missing, [],
        `${file} 的第 ${index + 1} 张表少了 ${missing.join('、')}。`
          + '这些字符串没有任何一道门在数 —— 少一条就是一个韩语产品里的英文按钮。',
      );
    }
  }
});

// 运行时和测量必须对同一次查表用同一条规则。这一条是把 `pick` 真跑起来,不是正则看它长什么样:
// 上一版正是「看起来对」而查不到 —— `variants[LOCALE_TAG]` 每个字都没错,错在表里的键是 `zh-TW`。
async function pickFor(locale) {
  const source = await readFile(path.join(FRAGMENT, 'structures/copy.ts'), 'utf8');
  // `./language` 读的是 `@/contract`,那是生成出来的 app 才有的模块。它导出的 `ACTIVE_LOCALE`
  // 是一个字符串常量,所以直接换成常量是忠实的替身。
  const standalone = source.replace(
    /^import \{ ACTIVE_LOCALE \} from '\.\/language';$/mu,
    `const ACTIVE_LOCALE = ${JSON.stringify(locale)};`,
  );
  assert.notEqual(standalone, source, 'copy.ts 的 ACTIVE_LOCALE 导入方式变了');
  const dir = await scratchDir('nocode-copy-');
  const file = path.join(dir, 'copy.ts');
  await writeFile(file, standalone, 'utf8');
  return (await import(`file://${file}`)).pick;
}

test('繁体产品读到的是表里为它写的那一条,不是简体', async () => {
  const variants = { zh: '新建', 'zh-TW': '新增', en: 'New' };
  for (const locale of ['zh-TW', 'zh_TW', 'zh-tw']) {
    assert.equal((await pickFor(locale))(variants), '新增', `${locale} 取到了简体`);
  }
  // 而其余的解析顺序一个字没动。
  assert.equal((await pickFor('zh-CN'))(variants), '新建');
  assert.equal((await pickFor('en-GB'))(variants), 'New', '区域标签仍然退回子标签');
  assert.equal((await pickFor('fr-FR'))(variants), 'New', '没写过的语言仍然退回英文');
});

test('测量和运行时对大小写的规则一致 —— 不一致时那道门报的绿是假的', async () => {
  const { localeCopyCoverage } = await import('../scripts/render-app.mjs');
  const coverage = await localeCopyCoverage('zh-TW');
  assert.ok(coverage.total > 0);
  // 这道门认为 zh-TW 写齐了。上面那条测试保证产品确实读得到它们;两条一起才说明门是真的。
  assert.equal(
    coverage.covered, coverage.total,
    'fragment 里的繁体文案没写齐 —— 而运行时现在真的会去读它们了',
  );
});
