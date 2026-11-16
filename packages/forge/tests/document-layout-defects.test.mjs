import assert from 'node:assert/strict';
import test from 'node:test';
import { documentLayoutDefects } from '../scripts/contract-defects.mjs';

const app = summary => ({
  app: {
    entities: [{
      name: 'Opportunity',
      fields: [{ name: 'title', type: 'text' }, { name: 'uf', type: 'text' }],
    }],
    documents: [{
      id: 'opportunity-report', entity: 'Opportunity', label: '招标报告', kind: 'receipt',
      fields: [{ label: '标的名称', field: 'title' }, { label: '州', field: 'uf' }],
      ...(summary === undefined ? {} : { summary }),
    }],
  },
});

test('a well-formed layout reports nothing', () => {
  assert.deepEqual(documentLayoutDefects(app(undefined)), []);
  assert.deepEqual(documentLayoutDefects(app([{ label: '州', field: 'uf' }])), []);
});

// 这一条是「下载 PDF」按下去 500 的那个形状:`summary` 读起来像一句话,写成字符串编译得过,
// 而 `buildRecordDocument` 对它 `.map`。静态判得出来,就不该留到按钮上。
test('a string summary is named as the 500 it becomes', () => {
  const problems = documentLayoutDefects(app('本报告由系统自动生成。'));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /declares `summary` as string/u);
  assert.match(problems[0], /500/u);
});

test('a row missing label/field, and a field the entity does not declare, are both reported', () => {
  assert.match(documentLayoutDefects(app([{ field: 'uf' }]))[0], /not `\{ label, field \}`/u);
  assert.match(documentLayoutDefects(app([{ label: '金额', field: 'amount' }]))[0], /declares no such field/u);
});

// `parent` 是版式自己实体上的关系字段,父记录是那条关系的目标 —— 与运行时 `document-model.ts`
// 同一种解析。以前按「全应用第一个声明了同名字段的实体」找,一份 Budget 版式的 `parent: "customer"`
// 落到先声明的 Event 上(它也有 `customer` 列),父记录的 `phone` 被报成「Event 没有这个字段」,
// 而 PDF 里那一行印得好好的。
test('a parent row is checked against the relation target, not the first entity sharing the field name', () => {
  const contract = {
    app: {
      entities: [
        { name: 'Event', fields: [{ name: 'name', type: 'text' }, { name: 'customer', type: 'relation', relationEntity: 'Customer' }] },
        { name: 'Customer', fields: [{ name: 'name', type: 'text' }, { name: 'phone', type: 'text' }] },
        { name: 'Budget', fields: [{ name: 'code', type: 'text' }, { name: 'customer', type: 'relation', relationEntity: 'Customer' }] },
      ],
      documents: [{
        id: 'budget-pdf', entity: 'Budget', label: '预算单', kind: 'receipt', parent: 'customer',
        fields: [{ label: '编号', field: 'code' }, { label: '客户', field: 'name', from: 'parent' }, { label: '电话', field: 'phone', from: 'parent' }],
      }],
    },
  };
  assert.deepEqual(documentLayoutDefects(contract), []);
  contract.app.documents[0].fields.push({ label: '邮箱', field: 'email', from: 'parent' });
  const problems = documentLayoutDefects(contract);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /Customer declares no such field/u);
});
