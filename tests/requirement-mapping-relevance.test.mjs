import assert from 'node:assert/strict';
import test from 'node:test';

import { suggestRequirementContractKeys } from '../packages/shared/scripts/selection-draft.mjs';

// fallbackViewForRequirement matches on View type alone, and it used to be consulted
// before the ranked lexical score -- so "照片管理页" landed on whichever EntityList
// came first in the app rather than on the View titled 照片管理, and a leaf about
// deleting took whatever action that View's entity happened to expose. Both defects
// were invisible to every gate: the keys existed and belonged to the contract.
const CONTRACT = {
  app: {
    id: 'memorial',
    auth: { enabled: true, providers: ['email'] },
    entities: [
      { name: 'Deceased', label: '逝者纪念档案', fields: [{ name: 'fullName', label: '逝者全名', type: 'text' }] },
      { name: 'Photo', label: '纪念照片', fields: [{ name: 'image', label: '照片', type: 'image' }] },
    ],
    actions: [
      { id: 'create_deceased', label: '新增逝者纪念档案', type: 'create', entity: 'Deceased' },
      { id: 'submit_photo', label: '发送照片', type: 'create', entity: 'Photo' },
      { id: 'delete_photo', label: '删除照片', type: 'delete', entity: 'Photo' },
    ],
    views: [
      { id: 'home', type: 'EntityList', title: '纪念馆检索', entity: 'Deceased' },
      { id: 'admin-photos', type: 'EntityList', title: '照片管理', entity: 'Photo', authRequired: true },
    ],
    navigation: [
      { label: '纪念馆检索', view: 'home' },
      { label: '照片管理', view: 'admin-photos' },
    ],
    roles: { defaultRole: 'visitor', roles: { visitor: { label: '公众访客' }, admin: { label: '管理员', access: '*' } } },
  },
};

function mapOne(text, kind) {
  const [mapped] = suggestRequirementContractKeys(
    [{ id: 'prompt-0123456789ab', text, kind, decision: 'accepted', contractKeys: [] }],
    CONTRACT,
  );
  return mapped.contractKeys;
}

test('a leaf naming a View maps to that View, not to the first View of the same type', () => {
  const keys = mapOne('照片管理页', 'surface-capability');
  assert.ok(keys.includes('view:admin-photos'), `expected view:admin-photos in ${keys.join(', ')}`);
  assert.ok(!keys.includes('view:home'), `view:home should not win over the named View: ${keys.join(', ')}`);
});

test('a leaf asking to delete maps to a delete action, not to a create', () => {
  const keys = mapOne('在"照片"管理中查看并删除任意照片', 'action-workflow');
  assert.ok(keys.includes('action:delete_photo'), `expected action:delete_photo in ${keys.join(', ')}`);
  assert.ok(
    !keys.some(key => key === 'action:submit_photo' || key === 'action:create_deceased'),
    `a create action cannot satisfy a delete leaf: ${keys.join(', ')}`,
  );
});

test('a leaf asking to submit still maps to the create action', () => {
  const keys = mapOne('访客上传照片并提交', 'action-workflow');
  assert.ok(keys.includes('action:submit_photo'), `expected action:submit_photo in ${keys.join(', ')}`);
  assert.ok(!keys.includes('action:delete_photo'), `a delete action cannot satisfy a submit leaf: ${keys.join(', ')}`);
});

// `CRUD` / `增删改查` — the one word a PRD writes when it means all three verbs at once, and
// the word ACTION_INTENT_PATTERN did not know. A leaf that carries no action intent gets no
// `action:*` key, and where the View it maps to is a Dashboard — which has no entity — the
// tuple is a bare `view:`, which is precisely what REQUIREMENT_DOMAIN_GAP refuses.
//
// Reproduced from a blocked scaffold: `prompt-63e1bc61f11a` 「支持CRUD」 came out as
// `["view:care-command-center"]`, and the recovery it printed (add surfaces to the pack)
// names nothing that closes it — the missing half was a verb, not a surface. 12 of the 35
// stored request documents write one of these two words.
const CRUD_CONTRACT = {
  app: {
    auth: { enabled: true, providers: ['manus'] },
    entities: [{ name: 'Resident', label: '长者', fields: [{ name: 'name', label: '姓名', type: 'text' }] }],
    views: [
      // No `entity`: this is the shape whose selection produced the bare `view:` tuple.
      { id: 'care-command-center', title: '护理指挥中心', type: 'DashboardView' },
      { id: 'resident', title: '长者', type: 'EntityListView', entity: 'Resident',
        actions: ['create', 'update', 'delete'] },
    ],
    navigation: [{ label: '护理指挥中心', view: 'care-command-center' }, { label: '长者', view: 'resident' }],
    roles: { roles: { admin: { label: '管理员' } } },
  },
};
const DOMAIN_KEY = /^(?:entity|field|query|action|workflow|state-machine|relationship|role|auth|navigation|localization):/u;

for (const text of ['支持CRUD', '供应商管理：CRUD，城市关联，CSV批量导入。', '系统参数支持增删改查']) {
  test(`a CRUD leaf carries a domain key rather than a bare view: ${text}`, () => {
    const [mapped] = suggestRequirementContractKeys(
      [{ id: 'prompt-63e1bc61f11a', text, kind: 'surface-capability', decision: 'accepted', contractKeys: [] }],
      CRUD_CONTRACT,
    );
    const keys = mapped.contractKeys;
    assert.ok(keys.some(key => DOMAIN_KEY.test(key)),
      `REQUIREMENT_DOMAIN_GAP refuses a view-only tuple: ${keys.join(', ')}`);
    // And it reaches a verb, which is the half the requirement actually states.
    assert.ok(keys.some(key => key.startsWith('action:')),
      `a leaf that says CRUD must map to an action: ${keys.join(', ')}`);
  });
}

// The negative side of the same widening: `CRUD` is a word, not a substring to be found
// inside another one, and no leaf without it gains an action intent it did not have.
test('a leaf with no mutation verb still maps to no action', () => {
  const [mapped] = suggestRequirementContractKeys(
    [{ id: 'prompt-63e1bc61f11b', text: '按房间号检索长者', kind: 'surface-capability',
      decision: 'accepted', contractKeys: [] }],
    CRUD_CONTRACT,
  );
  assert.ok(!mapped.contractKeys.some(key => key.startsWith('action:')),
    `no verb, no action key: ${mapped.contractKeys.join(', ')}`);
});
