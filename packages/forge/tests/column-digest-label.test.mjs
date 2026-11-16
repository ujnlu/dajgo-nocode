import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

import { COLUMN_DIGEST_TAIL, columnNameOf, fileDigest } from '../scripts/ingest.mjs';
import { summarizeTabularInput } from '../../shared/scripts/tabular-data-pipeline.mjs';

// 一份列剖析摘要被整行当成了字段标签。
//
// `forge data` 每列打印一行 `<名字> <类型> <非空>/<总行数> <去重数>u` 给写 payload 的人读。
// 一份交付的进货台账把整行抄进了 `label`，于是产品的每个表头都印着
// 「购买日期 STRING 105/105 60U」——表头自己的大写样式还把 `60u` 变成 `60U`，
// 读起来更像一句正式的类型声明。下面这批就是那次交付截图里的原文。

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('the labels from the delivered screenshot reduce to their column names', () => {
  const shot = {
    '购买日期 STRING 105/105 60u': '购买日期',
    '分装 STRING 91/105 2u': '分装',
    '数量 NUMBER 91/105 52u': '数量',
    '总成本 NUMBER 91/105 76u': '总成本',
    '单位成本 STRING 91/105 65u': '单位成本',
    // 名字自己带斜杠，而尾巴里也有一个 —— 模式锚在末尾，所以名字留得住。
    '数量合计/每月 STRING 44/105 43u': '数量合计/每月',
  };
  for (const [was, now] of Object.entries(shot)) {
    assert.equal(columnNameOf(was), now);
  }
});

// 上面那批是**渲染后**的样子,而模式是照着它写的 —— 于是它一次都没匹配上过。
//
// `inferType` 返回的是小写的 `string` / `number`,`fileDigest` 拼出来的原文是
// `购买日期 string 105/105 60u`;截图里的大写是表头 CSS 干的。旧模式写着 `[A-Z]+`,
// 所以这道剥离从上线起就是死代码,而这份测试照抄了截图,一直是绿的 —— 又一份交付的
// 设备台账因此把 `设备类型 string 12/12 2u` 原样印成了表头。
//
// 所以这条不拿手抄的字符串验,拿**真剖析器**的输出验:CSV 进去,`summarizeTabularInput`
// 剖析,`fileDigest` 拼摘要,再问模式认不认。两端分家就会红。
test('every digest the real profiler produces reduces to its own column name', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'forge-digest-'));
  await writeFile(path.join(dir, 'inventory.csv'),
    ['设备类型,设备型号（详细介绍）,库存数量,手机号',
      '显示器,BenQ MA270U,7,13800000001',
      '显示器,BenQ PD2706UA,2,13800000002',
      '笔记本电脑,MacBookPro-M4 16G 1T,5,13800000003'].join('\n'), 'utf8');
  const summary = await summarizeTabularInput({ inputRoot: dir });
  const files = summary.files ?? summary;
  assert.equal(files.length, 1, '剖析器没读到那份 CSV');
  const digests = fileDigest(files[0]).columnDigests;
  assert.equal(digests.length, 4);
  for (const [index, digest] of digests.entries()) {
    assert.ok(COLUMN_DIGEST_TAIL.test(digest), `模式认不出真摘要:${JSON.stringify(digest)}`);
    assert.equal(columnNameOf(digest), files[0].columns[index].name,
      `剥完不等于列名:${JSON.stringify(digest)}`);
  }
  // 至少有一条带可选标记,否则尾部那半个模式没被验到。
  assert.ok(digests.some(digest => /\s(?:sensitive|unique)/iu.test(digest)),
    '这份样本没产生 sensitive/unique,标记那一段就没被验到');
});

test('the optional flags at the end come off with the rest of the tail', () => {
  assert.equal(columnNameOf('手机号 STRING 91/105 52u sensitive'), '手机号');
  assert.equal(columnNameOf('资产编号 STRING 105/105 105u unique'), '资产编号');
});

test('an ordinary label is not touched', () => {
  // 误伤一个真名字，代价是产品的表头被这条检查改坏 —— 比它要修的那个缺陷更糟。
  for (const plain of [
    '购买日期', 'Purchase Order', 'A/B 测试', '单位成本',
    '进度 80/100',            // 有比值，没有类型也没有 u
    'ID NUMBER',              // 有类型，没有统计
    '库存 STRING 12/34',      // 有类型有比值，没有去重数
    '批次 12/12 3u',          // 有比值有去重数，没有类型词
    '型号 text 12/12 3u',     // 类型词不是 inferType 会返回的那五个之一
  ]) {
    assert.equal(columnNameOf(plain), plain, `${plain} 被误剥了`);
    assert.ok(!COLUMN_DIGEST_TAIL.test(plain));
  }
});

// 附件的列有两扇门:`derive` 和 `extend`。只堵一扇,另一扇照样把摘要印成表头。
test('extend strips the tail too, not only derive', async () => {
  const { validateExtension } = await import('../scripts/extend-contract.mjs');
  const payload = {
    entities: [{
      name: 'ComputerInventory',
      label: '电脑与显示器库存',
      fields: [
        { name: 'deviceKind', label: '设备类型 string 12/12 2u', type: 'text' },
        { name: 'model', label: '设备型号（详细介绍） string 12/12 12u unique', type: 'text' },
        { name: 'stock', label: '库存数量 number 3/12 3u', type: 'number' },
      ],
    }],
  };
  validateExtension({ app: { entities: [], views: [] } }, payload);
  assert.deepEqual(payload.entities[0].fields.map(field => field.label),
    ['设备类型', '设备型号（详细介绍）', '库存数量']);
});

// 两边都剥，但只有一边**报**。顺序反了，标签照样干净，作者却再也不知道被改过。
test('derive still reports the rewrite after extend learned to strip too', async () => {
  const derive = await readFile(path.join(ROOT, 'scripts/derive-domain.mjs'), 'utf8');
  const stripped = derive.indexOf('const digestLabels = columnDigestLabels(payload);');
  // 调用点按语句位置找，不按某一种排版找：`validateExtension(` 曾被换行拆开、
  // 又多收了第三个参数，逐字匹配的写法会在顺序完全没变的时候变红。
  const validated = derive.search(/^[ \t]*validateExtension\(/mu);
  assert.ok(stripped > 0 && validated > 0, '两处调用都要在');
  assert.ok(stripped < validated,
    '`validateExtension` 就地改 label —— 它先跑，columnDigestLabels 就数到 0，'
    + 'WARNING_COLUMN_DIGEST_LABELS 从此不再出现（改写变成静默的）');
});

test('the pattern has exactly one definition, shared by both ends', async () => {
  // 产生这串尾巴的是 `fileDigest`，剥掉它的是 `derive`。两处各写一份正则，
  // 就是下一次「两端慢慢分家」。
  const ingest = await readFile(path.join(ROOT, 'scripts/ingest.mjs'), 'utf8');
  const derive = await readFile(path.join(ROOT, 'scripts/derive-domain.mjs'), 'utf8');
  assert.match(ingest, /export const COLUMN_DIGEST_TAIL/u, '模式要从产生方导出');
  const extend = await readFile(path.join(ROOT, 'scripts/extend-contract.mjs'), 'utf8');
  for (const [name, source] of [['derive', derive], ['extend', extend]]) {
    assert.match(source, /import \{ COLUMN_DIGEST_TAIL, columnNameOf \} from '\.\/ingest\.mjs'/u,
      `${name} 要用产生方的那一份，而不是自己抄一个`);
  }
  assert.doesNotMatch(derive, /export const COLUMN_DIGEST_TAIL/u, 'derive 里不该有第二份正则');
});

// 同一份文档还要能被**不会剥尾巴的读者**读:一次真实的运行用 python 打开
// `forge/data-profile.json`、按 `headers` 取列名、`KeyError: 'headers'` 就停了。名字本来
// 就在文档里,只是得先认得 `COLUMN_DIGEST_TAIL` 才拿得到 —— 而这份文档自己说的是
// 「每一个列名都在这里」。列名里带空格时,那个最容易想到的读法(取第一个空格前的一段)
// 还会**静默**取错:`Unit Price` 变成 `Unit`,写出来的 `fieldMap` 于是漏掉一整列。
test('the profile carries the column names themselves, not only the digests', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'forge-headers-'));
  await writeFile(path.join(dir, 'ledger.csv'),
    ['物品名称,Unit Price,购买日期',
      '农夫山泉19L,19.9,2025-06-16',
      '打印纸A4,32,2025-07-02'].join('\n'), 'utf8');
  const summary = await summarizeTabularInput({ inputRoot: dir });
  const digest = fileDigest(summary.files[0]);

  assert.deepEqual(digest.headers, ['物品名称', 'Unit Price', '购买日期'],
    '写 `fieldMap` 的人要能直接读到列名,不必先实现一遍剥尾巴');
  // 两份是同一批名字,顺序也一样 —— 否则 `headers[i]` 和 `columnDigests[i]` 会指向不同的列。
  assert.deepEqual(digest.headers, digest.columnDigests.map(columnNameOf));
  // 钉住那个静默取错:名字带空格时,取第一段是错的,而 `headers` 是对的。
  assert.notDeepEqual(digest.columnDigests.map(one => one.split(' ')[0]), digest.headers);
});

test('the digest key says it is a digest', () => {
  // 叫 `columns` 的时候，把整个字符串读成列名并非没有道理。
  return readFile(path.join(ROOT, 'scripts/ingest.mjs'), 'utf8').then(source => {
    assert.match(source, /columnDigests: file\.columns\.map/u);
  });
});
