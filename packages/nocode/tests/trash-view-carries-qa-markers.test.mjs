// 回收站的两个浏览器 QA 标记。
//
// `judge-disqualifying.test.mjs` 里那条豁免测试写着:「`trash` 不在豁免里,而且必须不在:
// 回收站列的是真记录,`TrashView` 自己画空态,那条规则对它是对的。」—— 前半句成立,后半句
// 当时不成立。`trash-view.tsx` 既没有 `[data-record-id]` 也没有 `[data-empty-state]`,
// 于是 `visual-probe.mjs` 在这一页上数到 0 条记录、看不到空态,`scoreView` 照规则开火:
// 「surface renders no records and no empty state」,一个视口一条 major —— 而页面上明明
// 有行。豁免只写了一端:规则这一端认定 TrashView 会标记,而 TrashView 那一端从没标过。
//
// 这不取决于哪份产品:任何声明 `deletion: { mode: "soft" }` 并给回收站开一个 View 的交付
// 都会中,而它在出厂的 114 个结构里是唯一一个两个标记都缺的记录面。
//
// 实测(Pioneer 医疗实验室,同一个 URL、同一份数据,回收站里 1 行):
//   补标记前 `judge --url` 97,findings 里 4 条 `deleted-files` `emptyState` major
//   补标记后 `judge --url` 100,0 条
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { scoreView } from '../scripts/lib/visual-score.mjs';

const TRASH_VIEW = fileURLToPath(new URL('../template-fragment/structures/trash-view.tsx', import.meta.url));

const observation = marked => ({
  surface: { width: 1440, height: 900, inkedRows: 40, lastInkedRow: 40 },
  records: { count: marked ? 1 : 0, fieldMarkers: marked ? 6 : 0, emptyStateVisible: false },
  controls: [], headings: [{ level: 1, text: 'الملفات المحذوفة' }],
  typography: [{ px: 14, weight: 400, runs: 20 }, { px: 24, weight: 700, runs: 1 }],
});

test('回收站不在豁免里 —— 不标记就必然被判 emptyState,所以标记是承重的', () => {
  const unmarked = scoreView(observation(false), {
    viewId: 'deleted-files', viewport: 'desktop',
    appContext: { viewType: 'EntityList', systemResource: 'trash' },
  });
  assert.ok(unmarked.findings.some(finding => finding.dimension === 'emptyState'),
    '没有这条规则,下面半个断言什么都没证明');

  const marked = scoreView(observation(true), {
    viewId: 'deleted-files', viewport: 'desktop',
    appContext: { viewType: 'EntityList', systemResource: 'trash' },
  });
  assert.deepEqual(marked.findings.filter(finding => finding.dimension === 'emptyState'), [],
    '标记到位后同一页不该再被判「没有记录也没有空态」');
});

test('TrashView 两个标记都带:每一行一个 data-record-id,空态一个 data-empty-state', async () => {
  const source = await readFile(TRASH_VIEW, 'utf8');
  assert.match(source, /<article[^>]*data-record-id=/u,
    'TrashView 的每一行要带 data-record-id —— visual-probe.mjs 数记录只认它');
  assert.match(source, /query\.data\?\.length === 0 && <p data-empty-state/u,
    'TrashView 的空态要带 data-empty-state —— 少了它,一个真的空回收站会被读成画不出来');
});
