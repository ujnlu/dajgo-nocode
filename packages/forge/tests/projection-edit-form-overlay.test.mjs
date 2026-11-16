// The edit form that opens below the table.
//
// The overlay rule was written for `create` and matched `data-mode="create"` alone, so an
// edit form rendered inline was invisible to it — and `update` is the worse half, not the
// lesser one. A delivered dish catalogue put `编辑桂花酒酿奶冻` under the table: the row that
// was clicked sits at the top of the screen and the form for it opens below every remaining
// row, so the click reads as doing nothing and the record being edited is off-screen from
// the fields being typed into.
//
// Nothing caught it twice over: the static rule only knew `create`, and the browser pass
// reports `create-form-not-in-an-overlay` with no `update` counterpart.

import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';

const HERE = path.dirname(new URL(import.meta.url).pathname);

const page = mode => `import { EntityForm } from '@/components/structures';
import { useRecords } from '@/business';
export default function DishListView() {
  const { data: rows = [] } = useRecords('Dish');
  return (
    <section>
      <button data-business-action="create-Dish">新建菜品</button>
      <table><tbody>{rows.map(row => (
        <tr key={row.id}><td>{row.name}</td><td><button>编辑</button></td></tr>
      ))}</tbody></table>
      <div data-view="EntityForm" data-mode="${mode}"><h2>编辑桂花酒酿奶冻</h2></div>
    </section>
  );
}
`;

const LIST = {
  id: 'dish-list',
  type: 'EntityList',
  __hasCreate: true,
  __requiresUpdateForm: true,
  __mutationFields: [],
};

function overlayProblem(problems) {
  return problems.find(problem => /not in an overlay/u.test(problem.check)) ?? null;
}

test('an inline edit form on a list is refused, the same as an inline create form', async () => {
  const { pageProjectionProblems } = await import(`${HERE}/../scripts/page-projection.mjs`);
  const run = source => overlayProblem(
    pageProjectionProblems({ view: LIST, entity: {}, form: null, source, file: 'dish-list.tsx' }),
  );

  assert.equal(run(page('create'))?.check, 'create form not in an overlay');
  assert.equal(run(page('update'))?.check, 'update form not in an overlay');
  // Products spell it both ways and the contract does not decide which.
  assert.equal(run(page('edit'))?.check, 'update form not in an overlay');

  // The update wording says what actually goes wrong, which is not what goes wrong on create.
  assert.match(run(page('update')).problem, /clicking 编辑 on a row opens the form below every remaining row/u);
  assert.match(run(page('update')).problem, /off-screen from the/u);
  // And it says the row action is not the thing to move.
  assert.match(run(page('update')).problem, /a row action stays on the row/u);
});

test('a form inside any of the overlay primitives passes', async () => {
  const { pageProjectionProblems } = await import(`${HERE}/../scripts/page-projection.mjs`);
  for (const [open, close] of [
    ['<Dialog><DialogContent>', '</DialogContent></Dialog>'],
    ['<Sheet><SheetContent>', '</SheetContent></Sheet>'],
    ['<Drawer><DrawerContent>', '</DrawerContent></Drawer>'],
    ['<div role="dialog">', '</div>'],
  ]) {
    const wrapped = page('update')
      .replace('<div data-view="EntityForm"', `${open}<div data-view="EntityForm"`)
      .replace('</h2></div>', `</h2></div>${close}`);
    const problems = pageProjectionProblems({
      view: LIST, entity: {}, form: null, source: wrapped, file: 'dish-list.tsx',
    });
    assert.equal(overlayProblem(problems), null, `${open} is an overlay`);
  }
});

test('a View that declares no update form is not held to the update half', async () => {
  const { pageProjectionProblems } = await import(`${HERE}/../scripts/page-projection.mjs`);
  const createOnly = { ...LIST, __requiresUpdateForm: false };
  const problems = pageProjectionProblems({
    view: createOnly, entity: {}, form: null, source: page('update'), file: 'dish-list.tsx',
  });
  assert.equal(overlayProblem(problems), null, 'nothing declared it, so nothing is owed');

  // And a dedicated form route has no list to cover, so it keeps its form on the page.
  const formRoute = { ...LIST, type: 'EntityForm' };
  assert.equal(overlayProblem(pageProjectionProblems({
    view: formRoute, entity: {}, form: null, source: page('update'), file: 'dish-form.tsx',
  })), null);
});

test('both inline at once is reported once, naming both', async () => {
  const { pageProjectionProblems } = await import(`${HERE}/../scripts/page-projection.mjs`);
  const both = page('create').replace('</section>',
    '  <div data-view="EntityForm" data-mode="update" />\n    </section>');
  const problems = pageProjectionProblems({
    view: LIST, entity: {}, form: null, source: both, file: 'dish-list.tsx',
  });
  const overlay = problems.filter(problem => /not in an overlay/u.test(problem.check));
  assert.equal(overlay.length, 1, 'one finding, not two edits of the same file');
  assert.equal(overlay[0].check, 'create and update forms not in an overlay');
});

// The browser half, which did not exist. `inlineCreateFormFailure` was written for create
// and the update probe never asked where the form opened, so an edit form in the document
// flow passed the static gate and this pass both.
test('the browser pass reads where an edit form opened, the same as it does for create', async () => {
  const collector = await import(
    `${HERE}/../../shared/scripts/browser-qa-collector.mjs`
  );
  const { inlineUpdateFormFailure, inlineCreateFormFailure } = collector;
  assert.equal(typeof inlineUpdateFormFailure, 'function', 'the update half exists now');

  const inline = inlineUpdateFormFailure({ viewId: 'dish-list', hasRecordTable: true, formInOverlay: false });
  assert.match(inline, /^dish-list:update-form-not-in-an-overlay/u);
  assert.match(inline, /below every remaining row/u);
  assert.match(inline, /a row action stays on its row/u, 'the control does not move');
  assert.match(inline, /An in-row editor/u, 'the other correct answer is named');

  // In an overlay, or on a surface with no list to cover: not this failure.
  assert.equal(inlineUpdateFormFailure({ viewId: 'x', hasRecordTable: true, formInOverlay: true }), null);
  assert.equal(inlineUpdateFormFailure({ viewId: 'x', hasRecordTable: false, formInOverlay: false }), null);

  // The create half is untouched.
  assert.match(
    inlineCreateFormFailure({ viewId: 'x', hasRecordTable: true, formInOverlay: false }),
    /^x:create-form-not-in-an-overlay/u,
  );

  // And the probe actually calls it — the function existing is not the fix.
  const source = await (await import('node:fs/promises')).readFile(
    path.join(HERE, '../../shared/scripts/browser-qa-collector.mjs'), 'utf8',
  );
  assert.match(source, /const inlineUpdate = inlineUpdateFormFailure\(\{/u, 'called');
  assert.match(source, /if \(inlineUpdate\) failures\.push\(inlineUpdate\);/u, 'and reported');
});

// A failure code nothing downstream recognises is a code that reaches the user as noise.
test('repair and explain both know the new code', async () => {
  const { explain } = await import(`${HERE}/../scripts/explain.mjs`);
  const answer = await explain('update-form-not-in-an-overlay');
  assert.equal(answer.status, 'ok');
  assert.match(answer.rule, /update-form-not-in-an-overlay/u);
  assert.match(answer.where, /inlineUpdateFormFailure/u);

  const repair = await (await import('node:fs/promises'))
    .readFile(path.join(HERE, '../scripts/repair.mjs'), 'utf8');
  assert.match(repair, /match: 'update-form-not-in-an-overlay'/u, 'repair matches it');
  assert.match(repair, /Clicking edit on a row opens the form somewhere below the table/u);
});
