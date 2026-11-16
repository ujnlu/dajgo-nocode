// 一个产品的状态词,得用这个产品的语言说。
//
// `LIFECYCLE_WORDS` 只有 `zh` 一种语言,而 `stateLabel` 是每个读面共用的那次查找:状态芯片、
// 表格、看板列头、图表轴、表单下拉。所以一份 zh-CN 产品读到「草稿」,而**其余任何非英语产品**
// 都落到 `humanised()`,在页面上印出英文 `Draft` / `Published` / `Archived`。
//
// 一份交付的巴西公墓纪念门户被验收记在内容可信度上:「还公开显示 draft/published/archived、
// 内部关联标识和原始状态拼接」,证据是「João 公开详情显示 draft」。同一形状今天早上刚在隔壁
// 修过一次 —— `record-fields.tsx` 的是非词表「四个条目对 `copy.ts` 的十二个」—— 而这张表是
// 它的另一半,一个条目对十二个。
//
// 断言的是**覆盖对齐**,不是某一个词翻得对不对:一张答得上一半的表,和一张空表,在页面上是同
// 一种东西 —— 一列中英混排。所以每种语言都必须答同一套键。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RECORDS = path.join(ROOT, 'templates/web-db-user/client/src/business/records.ts');
const FIELDS = path.join(ROOT, 'templates/web-db-user/client/src/components/structures/record-fields.tsx');

// 读的是表本身,不是文件里有没有某个词。`vm` 的上下文是空的,而这是这条管线自己写的数据。
async function vocabulary() {
  const source = await readFile(RECORDS, 'utf8');
  const literal = /const LIFECYCLE_WORDS[^=]*=\s*(\{[\s\S]*?\n\};)/u.exec(source)?.[1];
  assert.ok(literal, 'LIFECYCLE_WORDS 的字面量没读出来 —— 表可能被改了形状');
  return vm.runInNewContext(`(${literal.replace(/;$/u, '')})`, Object.create(null), { timeout: 1000 });
}

// 同一份模板里那张是非词表 —— `formatFieldValue` 给 `boolean` 用的 `是/否`。选它当基准而不是
// 选 nocode 的 `copy.ts`:那是另一个技能的文件,而这两张表在同一个模板、同一个渲染器、同一个
// 页面上说话。今早它从四个条目补到十二个,理由和这条一模一样。
async function siblingLanguages() {
  const source = await readFile(FIELDS, 'utf8');
  const literal = /const words: Record<string, readonly \[string, string\]> = \{([\s\S]*?)\n\s*\};/u
    .exec(source)?.[1];
  assert.ok(literal, 'record-fields.tsx 的是非词表没读出来');
  return new Set([...literal.matchAll(/(?:^|[,{\s])'?([a-z]{2}(?:-[a-z]{2})?)'?\s*:/gu)]
    .map(match => match[1]));
}

test('状态词表覆盖同一个渲染器会说的每一种语言', async () => {
  const table = await vocabulary();
  const spoken = new Set(Object.keys(table).map(tag => tag.toLowerCase()));
  const missing = [...await siblingLanguages()]
    .filter(tag => tag !== 'en' && !spoken.has(tag.toLowerCase()));
  assert.deepEqual(
    missing,
    [],
    '同一张页面上,布尔列说这些语言,而状态列说英文',
  );
});

// `en` 不在表里是**对的**:`humanised()` 把 `in_progress` 读成 `In progress`,那正是英文产品
// 要的。写进表里只会多一份要维护的东西。
test('英文没有条目,因为 humanised 就是英文的答案', async () => {
  assert.equal(Object.keys(await vocabulary()).includes('en'), false);
});

test('每种语言答的是同一套键', async () => {
  const table = await vocabulary();
  const reference = Object.keys(table.zh).sort();
  assert.ok(reference.length > 40, '基准表本身得是完整的');
  for (const [language, words] of Object.entries(table)) {
    assert.deepEqual(
      Object.keys(words).sort(),
      reference,
      `${language} 的键集与 zh 不同 —— 答一半的表在页面上就是一列中英混排`,
    );
    for (const [key, word] of Object.entries(words)) {
      assert.notEqual(String(word).trim(), '', `${language}.${key} 是空的`);
    }
  }
});

// 交付那一份读到的三个词,逐个点名。
test('draft / published / archived 每种语言都答得上', async () => {
  const table = await vocabulary();
  for (const [language, words] of Object.entries(table)) {
    for (const state of ['draft', 'published', 'archived']) {
      assert.ok(words[state], `${language} 答不上 ${state}`);
      assert.notEqual(
        words[state].toLowerCase(),
        state,
        `${language}.${state} 还是那个 slug 本身`,
      );
    }
  }
});

// 繁体不是简体。表里有 `zh-TW`,而 `LANGUAGE` 只算子标签,所以查找必须先试整个标签 —— 否则
// 这张新表永远查不到,一份 zh-TW 产品读到的仍然是简体。
test('查找先试整个标签,再退回子标签', async () => {
  const source = await readFile(RECORDS, 'utf8');
  // 查表那一半现在叫 `lifecycleWord`：`optionLabel` 需要它而不需要 `stateLabel` 的跨实体
  // 扫描（那次扫描会把一个实体给某个值起的别名印到另一个实体的页面上）。同一段逻辑，换了
  // 个门牌，所以这条断言跟着它走。
  const body = /export function lifecycleWord[\s\S]*?\n\}/u.exec(source)?.[0];
  assert.ok(body, 'lifecycleWord 没读出来');
  assert.match(source, /export function stateLabel[\s\S]*?lifecycleWord\(value\)/u,
    'stateLabel 仍然要走同一张表，别各查各的');
  assert.match(body, /LOCALE_TAG/u, '整个标签要参与查找');
  assert.match(body, /LIFECYCLE_WORDS\[LANGUAGE\]/u, '子标签仍然是兜底');
  assert.ok(Object.keys(await vocabulary()).includes('zh-TW'), '繁体得自带一套');
});
