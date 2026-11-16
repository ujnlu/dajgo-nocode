// A transition edge that names a role in `allowedRoles`, and a role policy that never
// grants `transitions` on that entity, are two halves of one sentence that only ever
// disagree.
//
// `allowedRoles` is a *narrowing*: `transitionRestrictionRefuses` in `repository.ts`
// refuses the move when the actor's role is outside the list. It is not a grant. The
// grant is the second half of `recordTransitionAllowed`:
//
//   const permissions = transitionPermissionsFor(plan, entityName, actor);
//   const explicitlyGranted = permissions === true || names.some(...)
//   return explicitlyGranted && planPermissionAllowed(...)
//
// and `transitionPermissionsFor` produces `true` only for `access === '*'` or
// `policy.transitions === true`, plus the transition names an approval rule widens it
// with. A role holding `{create, read, update}` and no `transitions` key therefore gets
// `permissions === []`, `explicitlyGranted === false`, and a 403 on the one edge the
// contract named it on -- while `admin` (`access: '*'`) drives the same edge fine.
//
// So the edge's own `allowedRoles` was narrowing a permission that had never been
// granted: declared and yet worth nothing, and silent -- every static gate passes,
// because the contract does declare the machine and the page does draw the control.
//
// Measured on the shipped corpus: of the 27 transitions carrying `allowedRoles`, 2
// name a role whose policy on that entity exists and withholds `transitions`
// (`community-resource-marketplace-portal`, `Resource.status`, role `operator`, edges
// `-> Pending Review` and `-> Draft`).
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { deriveDomain } = await import('../packages/forge/scripts/derive-domain.mjs');

const REPO = path.join(import.meta.dirname, '..');
const REPOSITORY = path.join(
  REPO,
  'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts',
);

// The runtime rule, not a paraphrase of it: `recordTransitionAllowed`'s grant half is
// read out of the shipped file so this test cannot drift from the door it describes.
// `permissions === true` for `access: '*'` or `transitions: true`, else the declared
// name list, and a match on any of the four names the endpoint compares.
function grantedTransitions(policy) {
  if (policy?.access === '*') return true;
  if (policy?.transitions === true) return true;
  return Array.isArray(policy?.transitions) ? policy.transitions : [];
}

function explicitlyGranted(policy, transition) {
  const permissions = grantedTransitions(policy);
  if (permissions === true) return true;
  const names = [transition.id, transition.label, transition.action, transition.to]
    .filter(name => typeof name === 'string' && name.length > 0);
  return names.some(name => permissions.includes(name));
}

// A product where one edge names a role that the role policy gives plain CRUD and no
// `transitions` key -- the measured shape, with nothing industry-specific in it.
const PAYLOAD = {
  name: '设备报修工单系统',
  audience: 'tob',
  entities: [
    {
      name: 'WorkOrder',
      label: '工单',
      primaryField: 'title',
      fields: [
        { name: 'title', label: '标题', type: 'text' },
        {
          name: 'status',
          label: '状态',
          type: 'status',
          options: [
            { value: 'open', label: '待处理' },
            { value: 'repairing', label: '维修中' },
            { value: 'closed', label: '已完成' },
          ],
          transitions: [
            {
              from: ['open'],
              to: 'repairing',
              label: '开始维修',
              allowedRoles: ['technician', 'admin', 'subadmin'],
            },
            { from: ['repairing'], to: 'closed', label: '完成维修', allowedRoles: ['admin'] },
          ],
        },
      ],
    },
    {
      name: 'Asset',
      label: '设备',
      primaryField: 'name',
      fields: [
        { name: 'name', label: '名称', type: 'text' },
        {
          name: 'condition',
          label: '状况',
          type: 'status',
          options: [
            { value: 'usable', label: '可用' },
            { value: 'scrapped', label: '已报废' },
          ],
          // No `allowedRoles`: nobody is named on this edge, so nobody may be handed
          // `transitions` on `Asset` off the back of a declaration.
          transitions: [{ from: ['usable'], to: 'scrapped', label: '报废' }],
        },
      ],
    },
  ],
  roles: {
    defaultRole: 'technician',
    roles: {
      admin: { label: '管理员', access: '*' },
      technician: {
        label: '维修工',
        entities: {
          WorkOrder: { create: true, read: true, update: true },
          Asset: { read: true },
        },
      },
      // Named on no edge at all, and holding plain CRUD on the stateful entity. This is
      // the role that must stay unable to drive the lifecycle.
      viewer: {
        label: '访客',
        entities: {
          WorkOrder: { read: true },
          Asset: { read: true },
        },
      },
    },
  },
};

async function derivedApp(payload) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-transition-grant-'));
  try {
    const authored = await deriveDomain(root, payload, { prompt: '设备报修工单，维修工处理工单' });
    const definition = JSON.parse(
      await readFile(path.join(authored.packDir, 'app-definition.json'), 'utf8'),
    );
    return definition.app ?? definition;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function edgesOf(app, entityName, fieldName) {
  const entity = (app.entities ?? []).find(item => item.name === entityName);
  const field = (entity?.fields ?? []).find(item => item.name === fieldName);
  return field?.transitions ?? [];
}

function policyOf(app, roleId, entityName) {
  const role = (app.roles?.roles ?? {})[roleId];
  if (role?.access === '*') return { access: '*' };
  return (role?.entities ?? {})[entityName] ?? null;
}

test('the grant half of the runtime rule is still the one this test replicates', async () => {
  const source = await readFile(REPOSITORY, 'utf8');
  assert.match(
    source,
    /const explicitlyGranted = permissions === true \|\| names\.some\(name => permissions\.includes\(name\)\)/u,
    'recordTransitionAllowed still requires an explicit grant beside `allowedRoles`',
  );
  assert.match(
    source,
    /if \(policy\?\.transitions === true\) return true;/u,
    '`transitions: true` on the entity policy is still what produces the blanket grant',
  );
});

test('a role an edge names may drive that edge', async () => {
  const app = await derivedApp(PAYLOAD);
  const edge = edgesOf(app, 'WorkOrder', 'status')
    .find(item => item.to === 'repairing');
  assert.ok(edge, 'the derived contract keeps the edge the payload declared');
  assert.deepEqual(
    edge.allowedRoles,
    ['technician', 'admin', 'subadmin'],
    'the narrowing survives derive untouched -- only the grant is being added',
  );

  // `admin` holds `access: '*'`, so it was never the one refused.
  assert.equal(explicitlyGranted(policyOf(app, 'admin', 'WorkOrder'), edge), true);

  // `technician` is named on the edge and holds create/read/update on the entity. Before
  // the fix its policy carried no `transitions` key, `permissions` was `[]`, and the
  // endpoint answered 403 on the one edge the contract had named it on.
  assert.equal(
    explicitlyGranted(policyOf(app, 'technician', 'WorkOrder'), edge),
    true,
    'a role named in `allowedRoles` must hold the `transitions` grant that edge requires',
  );

  // And `subadmin` is named on the edge but is not a declared role: naming an absent
  // role must not invent one.
  assert.equal((app.roles?.roles ?? {}).subadmin, undefined,
    'a role the payload never declared stays undeclared');
});

test('the grant is per edge and not the whole lifecycle', async () => {
  const app = await derivedApp(PAYLOAD);
  const closing = edgesOf(app, 'WorkOrder', 'status').find(item => item.to === 'closed');
  assert.deepEqual(closing.allowedRoles, ['admin'],
    'the second edge names only `admin`');
  assert.equal(
    explicitlyGranted(policyOf(app, 'technician', 'WorkOrder'), closing),
    false,
    '`technician` is not named on this edge, so widening must not reach it -- a blanket '
    + '`transitions: true` would have handed it the whole machine',
  );
});

test('a role no edge names holds no transitions grant', async () => {
  const app = await derivedApp(PAYLOAD);
  const viewer = policyOf(app, 'viewer', 'WorkOrder');
  assert.ok(viewer, '`viewer` still holds its declared read grant');
  assert.equal(viewer.read, true);
  for (const edge of edgesOf(app, 'WorkOrder', 'status')) {
    assert.equal(
      explicitlyGranted(viewer, edge),
      false,
      `\`viewer\` is named on no edge and must not be able to drive ${edge.to}`,
    );
  }
  assert.notEqual(viewer.transitions, true,
    'the widening is per role and per edge, never a blanket grant');
});

test('an entity whose edges name nobody grants transitions to nobody', async () => {
  const app = await derivedApp(PAYLOAD);
  const scrap = edgesOf(app, 'Asset', 'condition').find(item => item.to === 'scrapped');
  assert.ok(scrap, 'the `Asset` lifecycle survives derive');
  assert.equal(scrap.allowedRoles, undefined, 'and it still names no role');
  for (const roleId of ['technician', 'viewer']) {
    const policy = policyOf(app, roleId, 'Asset');
    assert.equal(
      explicitlyGranted(policy, scrap),
      false,
      `nothing declared ${roleId} on this edge, so nothing may grant it`,
    );
  }
});

test('the widening is per entity: a grant on one entity is not a grant on another', async () => {
  const app = await derivedApp(PAYLOAD);
  const workOrder = policyOf(app, 'technician', 'WorkOrder');
  const asset = policyOf(app, 'technician', 'Asset');
  assert.ok(grantedTransitions(workOrder) !== true
    ? grantedTransitions(workOrder).length > 0
    : true, '`technician` gained the grant on the entity an edge named it on');
  assert.equal(
    grantedTransitions(asset) === true ? true : grantedTransitions(asset).length,
    0,
    'and gained nothing on the entity no edge named it on',
  );
});

test('a shipped pack carries the exact shape this fixes', async () => {
  const pack = path.join(
    REPO,
    'packages/shared/IndustryPacks/toc/community-resource-marketplace-portal/app-definition.json',
  );
  const app = JSON.parse(await readFile(pack, 'utf8')).app;
  const edges = edgesOf(app, 'Resource', 'status')
    .filter(edge => (edge.allowedRoles ?? []).includes('operator'));
  assert.ok(edges.length >= 2,
    'the pack names `operator` on at least two `Resource.status` edges');
  const policy = policyOf(app, 'operator', 'Resource');
  assert.ok(policy, '`operator` holds a policy on `Resource`');
  assert.notEqual(policy.access, '*');
  // The pack is authored input, not derive output, so it is asserted as evidence of the
  // shape rather than as something this fix rewrites on disk.
  for (const edge of edges) {
    assert.equal(
      explicitlyGranted(policy, edge),
      false,
      `the shipped pack names \`operator\` on \`-> ${edge.to}\` and withholds the grant, `
      + 'which is the 403 this fix removes for a derived contract',
    );
  }
});
