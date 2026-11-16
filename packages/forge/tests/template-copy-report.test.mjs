import assert from 'node:assert/strict';
import test from 'node:test';

// 同一句话被写在了五个实体上。
//
// 一份实验室控制台的验收在两条判据下记了同一件事:「多数详情标题/说明采用 The full ... record
// 通用文案」和「多个实体使用相同 New/Import/Export、表格和 The full record 详情模板」。那不是
// 一句难听的文案 —— 一个详情弹窗如果只能说「这是这条记录的全部字段」,说明写它的人没拿到任何
// 关于这个业务的东西可说,而共用模板是这件事唯一留下的痕迹。
//
// 判据不用词表:词表要么漏(下一份产品写「完整信息」),要么误伤(「保存」也是重复的)。判的是
// 同一句人可读的话出现在几个页面上。
import { humanCopyIn, normalizeCopy, repeatedCopy } from '../scripts/template-copy.mjs';

const page = (file, body) => ({ file, source: `export function P(){ return <div>${body}</div>; }` });
const DETAIL = `
  <h2 className="text-base font-medium">{\`The full \${label} record\`}</h2>
  <p>Every field of this record, as stored.</p>
  <button data-business-action="create">New</button>
  <button>Import</button><button>Export</button>
  <span>共 12 条</span>
  <a href="/patients/list/all">go</a>
`;

test('插值抹平之后,同一个模板在几页上就是几页', () => {
  const found = repeatedCopy([page('a.tsx', DETAIL), page('b.tsx', DETAIL), page('c.tsx', DETAIL)]);
  const copies = found.map(item => item.copy);
  assert.ok(copies.includes('The full {} record'), '不同实体名代进去仍是同一句话');
  assert.ok(copies.includes('Every field of this record, as stored.'));
  assert.deepEqual(found[0].pages, ['a.tsx', 'b.tsx', 'c.tsx']);
});

test('两页不算模板 —— 那是复制粘贴,三页以上才是拿模板代替自己的话', () => {
  assert.deepEqual(repeatedCopy([page('a.tsx', DETAIL), page('b.tsx', DETAIL)]), []);
});

test('按钮标签、类名、marker、路径都不是文案', () => {
  const copies = humanCopyIn(`export function P(){ return (
    <div className="grid gap-2 text-sm rounded-lg border bg-card">
      <button data-business-action="create" type="submit">New</button>
      <button>Import</button><button>Save changes</button>
      <a href="/suppliers/payments/list">共 3 条</a>
      <span key="row-1" id="patient-table">—</span>
    </div>); }`);
  assert.deepEqual([...copies], [], '一个 className 出现在四十个文件里不是缺陷');
});

test('承载文案的属性留着 —— 它们是产品说给人听的话', () => {
  const copies = humanCopyIn('<input placeholder="Search by name or code" aria-label="Find a patient" />');
  assert.ok([...copies].includes('Search by name or code'));
  assert.ok([...copies].includes('Find a patient'),
    '三个词的短语算一句话,哪怕其中一个是 `a` —— 单字母的冠词是真的词');
});

test('标点漏出来的代码片段不是话', () => {
  // 对着本仓 98 个文件标定出来的两条误报:JSX 三元的分隔符从 `>…<` 之间漏出来。
  for (const fragment of [') : (', '0 && (', '} : {']) {
    assert.deepEqual([...humanCopyIn(`<div>${fragment}</div>`)], [], JSON.stringify(fragment));
  }
});

test('注释里的句子不是产品说的话', () => {
  const copies = humanCopyIn(`
    // The full patient record, as stored in the system, with every field
    /* Every field of this record, as stored. */
    export function P(){ return <div>—</div>; }`);
  assert.deepEqual([...copies], []);
});

test('中文按可见字数,不按码元 —— 否则中文产品整片免检', () => {
  const zh = humanCopyIn('<p>这条记录的全部字段</p><button>保存</button><button>新建</button>');
  assert.deepEqual([...zh], ['这条记录的全部字段'], '两个字的按钮进不来,九个字的描述进得来');
});

test('抹掉插值之后什么都不剩的是一个变量,不是一句话', () => {
  assert.equal(normalizeCopy('${title}'), '{}');
  assert.deepEqual([...humanCopyIn('<h2>{`${title}`}</h2>')], []);
});

test('覆盖面最广的排在最前面 —— 读的人先看见铺得最开的那一句', () => {
  const wide = '<p>Every field of this record, as stored.</p>';
  const narrow = '<p>Reconcile this payment against the visit.</p>';
  const found = repeatedCopy([
    page('a.tsx', wide + narrow), page('b.tsx', wide + narrow),
    page('c.tsx', wide + narrow), page('d.tsx', wide),
  ]);
  assert.equal(found[0].pages.length, 4);
  assert.match(found[0].copy, /Every field/u);
});
