// 新增成功要说一声,而且每个新增入口都说。
//
// 编辑走 `saveEditWithUndo` 弹「已保存」,新增什么都不说。实测一份彩票产品的验收逐条问「保存成功后
// 显示 toast 提示」,渲染器九个新增入口一个都没有(批量导入有自己的汇总,不算)。写完 helper 要数
// 调用点:少接一个就是「列表页有、看板页没有」。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = file => readFile(path.join(ROOT, 'template-fragment/structures', file), 'utf8');

test('the helper exists and speaks the product language', async () => {
  const outcome = await read('command-outcome.ts');
  assert.match(outcome, /export function reportCreated\(\): void \{\s*toast\.success\(COPY\.added\);/u);
  assert.match(outcome, /added: pick\(\{ in: 'Ditambahkan', zh: '已新增'/u);
});

test('every create submit calls it once per create', async () => {
  const expected = {
    'entity-list-view.tsx': 1, 'entity-detail-view.tsx': 1, 'related-records.tsx': 1,
    'entity-view-adapters.tsx': 4, 'dashboard-view.tsx': 1, 'temporal-calendar-view.tsx': 1,
  };
  for (const [file, count] of Object.entries(expected)) {
    const source = await read(file);
    const creates = (source.match(/await create\(/gu) ?? []).length;
    const reports = (source.match(/reportCreated\(\)/gu) ?? []).length;
    assert.equal(reports, count, `${file}: reportCreated ${reports}`);
    assert.equal(creates, count, `${file}: await create ${creates} — 新加的入口也要接`);
    const imported = source.match(/import \{([^}]*)\} from '\.\/command-outcome';/u);
    assert.ok(imported && imported[1].includes('reportCreated'), `${file}: reportCreated 要从 command-outcome 导入`);
  }
});
