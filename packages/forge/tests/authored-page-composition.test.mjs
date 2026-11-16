import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { localPartSources, pageProjectionProblems } from '../scripts/page-projection.mjs';

// A View with one create/update form over five declared fields.
const VIEW = {
  id: 'role-management',
  type: 'EntityList',
  __hasCreate: true,
  __hasDelete: false,
  __requiresUpdateForm: true,
  __mutationFields: ['name', 'tenant', 'scope', 'description', 'active'],
  __projectedColumns: [],
};
const ENTITY = { name: 'Role', label: '角色', fields: [] };

function findings(source) {
  return pageProjectionProblems({
    view: VIEW, entity: ENTITY, form: null, source, file: 'client/src/pages/views/role-management.tsx',
  }).map(problem => problem.check);
}

// Composed out of the components this template ships, the way
// references/changing-generated-code.md recommends: the shipped dialog owns the form, and
// is handed the contract View rather than a field list.
const COMPOSED = `
import { ReadGate, ViewRoot, useCreateRecord, useRecords } from '@/business';
import { RecordFormDialog } from '@/components/structures/record-form-dialog';
export default function RoleConsole() {
  const fields = entityFields('Role');
  return (
    <ReadGate entity="Role"><ViewRoot viewId="role-management">
      <button data-business-action="create">新建角色</button>
      <div data-empty-state="true">还没有角色</div>
      <RecordFormDialog entity="Role" mode="create" fields={fields} values={values} onChange={onChange} />
      <RecordFormDialog entity="Role" mode="update" fields={fields} values={values} onChange={onChange} />
    </ViewRoot></ReadGate>
  );
}
`;

// Every one of these was reported against the composed page above, and none of them had an
// edit that would make it stop short of open-coding the form the template already ships.
test('a page composed from the shipped components reports nothing', () => {
  assert.deepEqual(findings(COMPOSED), []);
});

// The other direction, and the one that matters: the exemptions must not make the gate
// blind. A page that really does forget them still reports each, and reports only the
// fields it actually left out.
test('a page that really is missing them still reports each one', () => {
  const broken = `
import { useCreateRecord, useRecords } from '@/business';
export default function RoleConsole() {
  return (
    <div>
      <form data-view="EntityForm" data-mode="create">
        <input data-qa-field="name" /><input data-qa-field="scope" />
      </form>
      <table><tbody /></table>
    </div>
  );
}
`;
  const reported = findings(broken);
  assert.ok(reported.includes('missing empty state'));
  assert.ok(reported.includes('missing create fields'));
  assert.ok(reported.includes('create form not in an overlay'));
  const fields = pageProjectionProblems({
    view: VIEW, entity: ENTITY, form: null, source: broken, file: 'x.tsx',
  }).find(problem => problem.check === 'missing create fields');
  assert.match(fields.problem, /tenant, description, active/u,
    'only the fields the page actually left out — naming all five would be a plan twice its size');
});

// `RecordFormDialog` renders `Dialog`/`DialogContent` itself. It matched none of the
// overlay patterns, so an authored page that opened it was told to wrap it in a second one.
test('a component whose name ends in an overlay word counts as the overlay', () => {
  const inDialog = `<RecordFormDialog mode="create" fields={fields} />`;
  assert.ok(!findings(inDialog).includes('create form not in an overlay'));
  const inDrawer = `<EditDrawer mode="create" fields={fields} />`;
  assert.ok(!findings(inDrawer).includes('create form not in an overlay'));
  // A state variable is not a rendered overlay.
  const notRendered = `const [showDialog, setShowDialog] = useState(false);
    <form data-mode="create"><input data-qa-field="name" /></form>`;
  assert.ok(findings(notRendered).includes('create form not in an overlay'));
});

// The mechanism the whole round is about: this template writes `@/`, never `./`, so the
// one-level follow that exists for composed pages had never once fired.
test('local parts are followed through the alias this template actually writes', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'authored-page-'));
  await mkdir(path.join(root, 'client/src/pages/views'), { recursive: true });
  await mkdir(path.join(root, 'client/src/business'), { recursive: true });
  await writeFile(path.join(root, 'client/src/pages/RoleConsole.tsx'), 'MARKER_AUTHORED_PART');
  await writeFile(path.join(root, 'client/src/business/index.ts'), 'MARKER_GENERATED_LAYER');
  const page = `import RoleConsole from '@/pages/RoleConsole';
import { useRecords } from '@/business';
export default function View() { return <RoleConsole />; }`;
  const followed = await localPartSources(root, 'client/src/pages/views/role-management.tsx', page);
  assert.match(followed, /MARKER_AUTHORED_PART/u, "the author's own part is what the page is made of");
  assert.doesNotMatch(followed, /MARKER_GENERATED_LAYER/u,
    'following the shared layer would paste 1,600 lines of somebody else’s markers into '
    + 'every page and make this gate silent');
});
