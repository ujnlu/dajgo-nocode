import assert from 'node:assert/strict';
import test from 'node:test';

import { diagnoseRequirementCoverage } from '../packages/shared/scripts/requirement-coverage.mjs';
import { preflightBlockerFingerprint } from '../packages/shared/scripts/bootstrap-selection.mjs';
import { suggestRequirementContractKeys } from '../packages/shared/scripts/selection-draft.mjs';

// A sibling skill hard-stopped on exactly this shape: the gate demanded an
// auth:primary mapping, the repair channel only offered that key when the contract
// already declared auth, and the neutral contract it built declared none. Every
// round remapped, the gate reported the same gap, and the run died telling the
// author to go fix the skill. Both halves of that trap are checked here.

const CONTRACT = auth => ({
  audience: 'toc',
  app: {
    id: 'x',
    name: '苔庭',
    ...(auth ? { auth: { enabled: true, providers: ['phone'] } } : {}),
    entities: [{ name: 'Reservation', label: '预约', primaryField: 'code', fields: [{ name: 'code', label: '编号', type: 'text' }] }],
    roles: { defaultRole: 'visitor', roles: { visitor: { label: '访客', access: '*' } } },
    views: [{ id: 'v-book', type: 'EntityForm', title: '我要订座', entity: 'Reservation', actions: ['create'] }],
    navigation: [{ label: '我要订座', view: 'v-book', roles: [] }],
  },
});

const coverageFor = keys => ({
  schemaVersion: 1,
  requirements: [{
    id: 'prompt-a1b2c3d4e5f6',
    text: '用户使用手机号和验证码登录',
    decision: 'accepted',
    source: 'prompt',
    contractKeys: keys,
  }],
});

const codesFor = (auth, keys) => diagnoseRequirementCoverage({
  contract: CONTRACT(auth),
  coverage: coverageFor(keys),
  template: 'web-persistent',
}).issues.map(item => item.code);

test('an unmapped requirement against a contract that has auth is a mapping gap', () => {
  const codes = codesFor(true, ['view:v-book']);

  assert.ok(codes.includes('REQUIREMENT_AUTH_GAP'), codes.join(','));
  assert.ok(!codes.includes('CONTRACT_AUTH_UNDECLARED'), 'the mapping exists to be made');
});

// The case that could not terminate: no remapping reaches a key the contract
// never offers, so the diagnostic has to name the contract edit instead.
test('a contract with no auth reports the contract defect, not a mapping gap', () => {
  const codes = codesFor(false, ['view:v-book']);

  assert.ok(codes.includes('CONTRACT_AUTH_UNDECLARED'), codes.join(','));
  assert.ok(!codes.includes('REQUIREMENT_AUTH_GAP'), 'no mapping can satisfy it, so do not ask for one');
});

test('the undeclared diagnostic names the edit that ends it', () => {
  const [reported] = diagnoseRequirementCoverage({
    contract: CONTRACT(false),
    coverage: coverageFor(['view:v-book']),
    template: 'web-persistent',
  }).issues.filter(item => item.code === 'CONTRACT_AUTH_UNDECLARED');

  assert.match(reported.message, /app\.auth\.enabled with its providers/u);
  assert.match(reported.message, /no requirement mapping can satisfy it/u);
});

test('a satisfied requirement reports neither', () => {
  const codes = codesFor(true, ['view:v-book', 'auth:primary']);

  assert.ok(!codes.includes('REQUIREMENT_AUTH_GAP'), codes.join(','));
  assert.ok(!codes.includes('CONTRACT_AUTH_UNDECLARED'), codes.join(','));
});

// The second half: the run has to notice when a repair round changed nothing the
// gate reads, instead of re-issuing the same instruction forever.
test('the blocker fingerprint changes only when the verdict does', () => {
  const blocked = { blockers: [{ code: 'REQUIREMENT_AUTH_GAP', requirementIds: ['prompt-a1b2c3d4e5f6'] }] };
  const reordered = { blockers: [{ code: 'REQUIREMENT_AUTH_GAP', requirementIds: ['prompt-a1b2c3d4e5f6'] }] };
  const moved = { blockers: [{ code: 'REQUIREMENT_AUTH_GAP', requirementIds: ['prompt-b2c3d4e5f6a1'] }] };
  const widened = {
    blockers: [
      { code: 'REQUIREMENT_AUTH_GAP', requirementIds: ['prompt-a1b2c3d4e5f6'] },
      { code: 'REQUIREMENT_VIEW_GAP', requirementIds: ['prompt-b2c3d4e5f6a1'] },
    ],
  };

  assert.equal(preflightBlockerFingerprint(blocked), preflightBlockerFingerprint(reordered));
  assert.notEqual(preflightBlockerFingerprint(blocked), preflightBlockerFingerprint(moved));
  assert.notEqual(preflightBlockerFingerprint(blocked), preflightBlockerFingerprint(widened));
  assert.equal(preflightBlockerFingerprint({ blockers: [] }), '');
});

test('a blocker with no requirement ids still fingerprints by code', () => {
  assert.equal(
    preflightBlockerFingerprint({ blockers: [{ code: 'DATABASE_CAPABILITY_REQUIRED' }] }),
    'DATABASE_CAPABILITY_REQUIRED',
  );
});

// The third half, and the one that actually shipped a blocked run.
//
// `app.roles.roles` arrives in three spellings -- a map keyed by id, an array of
// `{id, ...}`, and `app.roles.items` -- and the two halves of this gate used to read
// different subsets of them. `sync-implementation-coverage.mjs` builds the `known` set
// through its own `collectionEntries` and sees all three; `suggestRequirementContractKeys`
// read `Object.entries(app.roles?.roles ?? {})` and saw only the first.
//
// The failure is the same non-terminating shape the two tests above exist to prevent,
// arriving by a different door. The gate picks its diagnostic by asking whether `known`
// carries any `role:` key: it did, so it reported REQUIREMENT_AUTH_GAP ("you did not map
// it") for a key the mapper could not offer on any round, with recovery text asking the
// author to add a role to a pack that already declared two.
//
// Asserted as a differential, because the property is not "roles get mapped" -- it is
// that the shape of the declaration cannot change the answer. Same requirement, same
// contract, only `roles` re-spelled.
const ROLE_MAP = {
  defaultRole: 'reader',
  roles: {
    reader: { label: '读者', access: { Reservation: ['read'] } },
    editor: { label: '编辑', access: { Reservation: ['read', 'create'] } },
  },
};
const ROLE_ARRAY = {
  defaultRole: 'reader',
  roles: [
    { id: 'reader', label: '读者', access: { Reservation: ['read'] } },
    { id: 'editor', label: '编辑', access: { Reservation: ['read', 'create'] } },
  ],
};
const ROLE_ITEMS = { defaultRole: 'reader', items: ROLE_ARRAY.roles };

const shapedContract = roles => {
  const contract = CONTRACT(true);
  contract.app.roles = roles;
  return contract;
};

test('a role declaration is mapped the same whichever of its three shapes it arrives in', () => {
  const requirement = {
    id: 'prompt-a1b2c3d4e5f6',
    text: '搜索筛选/排序/分页；失败保留旧结果/条件；全角色；键盘焦点陷阱与 aria-sort',
    decision: 'accepted',
    source: 'prompt',
    kind: 'action-workflow',
    contractKeys: [],
  };
  const roleKeysFor = roles => {
    const [mapped] = suggestRequirementContractKeys([requirement], shapedContract(roles), { template: 'web-persistent' });
    return mapped.contractKeys.filter(key => key.startsWith('role:')).sort();
  };

  const fromMap = roleKeysFor(ROLE_MAP);
  assert.ok(fromMap.length > 0, 'the map shape is the one that always worked');
  assert.deepEqual(roleKeysFor(ROLE_ARRAY), fromMap, 'an array-shaped roles block maps the same roles');
  assert.deepEqual(roleKeysFor(ROLE_ITEMS), fromMap, 'an items-shaped roles block maps the same roles');
});

test('no role shape can leave the gate demanding a key the mapper cannot offer', () => {
  // The exact trap: `known` has role keys, so the gate reports a mapping gap rather
  // than a contract defect -- which is only honest if a mapping round can close it.
  for (const [name, roles] of [['map', ROLE_MAP], ['array', ROLE_ARRAY], ['items', ROLE_ITEMS]]) {
    const contract = shapedContract(roles);
    const [mapped] = suggestRequirementContractKeys([{
      id: 'prompt-a1b2c3d4e5f6',
      text: '按角色控制可见范围，登录后进入',
      decision: 'accepted',
      source: 'prompt',
      kind: 'action-workflow',
      contractKeys: [],
    }], contract, { template: 'web-persistent' });
    const codes = diagnoseRequirementCoverage({
      contract,
      coverage: { schemaVersion: 1, requirements: [mapped] },
      template: 'web-persistent',
    }).issues.map(item => item.code);

    assert.ok(
      !codes.includes('REQUIREMENT_AUTH_GAP'),
      `${name}-shaped roles left an unclosable auth gap: ${codes.join(',')}`,
    );
  }
});

// The fourth door onto the same non-terminating run, and the one that survives a
// correct mapping.
//
// `diversifyRequirementMappings` breaks a tie between two leaves that mapped to the
// same tuple by trimming the loser to seven keys and appending a distinguishing one.
// It trimmed the *tail*, and `suggestRequirementContractKeys` appends in a fixed order
// -- view, entity, fields, action, `auth:primary`, roles -- so the tail is exactly the
// mappings the gates ask for back by name. Its refill pool is `field`/`action`/`domain`
// only, so a role cut here can never return: the gate demands `role:*`, the mapper
// produces it, and this trim removes it again, every round.
//
// The property is not "nothing is ever dropped" -- something has to be, or the tie does
// not break. It is that what gets dropped is a key no gate will ask for, which leaves
// only the surplus `field:` entries.
const COLLIDING_CONTRACT = {
  audience: 'toc',
  app: {
    id: 'quiet-notes',
    name: '静记',
    auth: { enabled: true, providers: ['email'] },
    entities: [{
      name: 'Category',
      label: '分类',
      primaryField: 'name',
      fields: [
        { name: 'name', label: '名称', type: 'text' },
        { name: 'description', label: '说明', type: 'text' },
        { name: 'archived', label: '归档', type: 'boolean' },
      ],
    }],
    actions: [{ id: 'archive-category', label: '归档分类', type: 'update', entity: 'Category' }],
    roles: {
      defaultRole: 'reader',
      roles: {
        reader: { label: '读者', access: { Category: ['read'] } },
        editor: { label: '编辑', access: { Category: ['read', 'update'] } },
      },
    },
    views: [{ id: 'tags', type: 'EntityList', title: '标签', entity: 'Category', actions: ['archive-category'] }],
    navigation: [{ label: '标签', view: 'tags', roles: [] }],
  },
};

// Identical words, so both leaves rank the same candidates and the second collides.
const COLLIDING_TEXT = '分类 名称 说明 归档 归档分类 按角色控制可见范围，登录后进入';

const collidingPair = () => suggestRequirementContractKeys(
  ['prompt-aaaaaaaaaaaa', 'prompt-bbbbbbbbbbbb'].map(id => ({
    id, text: COLLIDING_TEXT, decision: 'accepted', source: 'prompt', kind: 'action-workflow', contractKeys: [],
  })),
  COLLIDING_CONTRACT,
  { template: 'web-db-user' },
);

test('breaking a mapping tie spends a surplus field, not a key a gate asks back', () => {
  const [first, second] = collidingPair();

  // The tie did break -- otherwise this test would pass by doing nothing.
  assert.notDeepEqual(first.contractKeys, second.contractKeys, 'the collision was not resolved at all');
  assert.ok(second.contractKeys.length < first.contractKeys.length, 'the loser was trimmed');

  for (const [name, keys] of [['first', first.contractKeys], ['trimmed', second.contractKeys]]) {
    assert.ok(keys.some(key => key.startsWith('view:')), `${name}: lost its view mapping`);
    assert.ok(keys.some(key => key.startsWith('action:') || key.startsWith('workflow:')), `${name}: lost its action mapping`);
    assert.ok(keys.includes('auth:primary'), `${name}: lost its auth mapping`);
    assert.ok(keys.some(key => key.startsWith('role:')), `${name}: lost its role mapping`);
    assert.ok(
      keys.some(key => key.startsWith('entity:') || key.startsWith('field:')),
      `${name}: lost its whole domain tuple`,
    );
  }
  // `workflow:` is pinned beside `action:`, and the fixture above only ever produced
  // `action:` -- so the assertion that covers both would stay green with `workflow:`
  // deleted from `PINNED_CONTRACT_KEY`. The c14 blocker that started this was reported
  // against a contract carrying three of them (`submit_review`, `publish_article`,
  // `unsubscribe`), which is exactly the shape the pool never exercised. So a second
  // contract, identical except its interaction is a workflow rather than an action.
  const workflowPair = suggestRequirementContractKeys(
    ['prompt-aaaaaaaaaaaa', 'prompt-bbbbbbbbbbbb'].map(id => ({
      id, text: COLLIDING_TEXT, decision: 'accepted', source: 'prompt', kind: 'action-workflow', contractKeys: [],
    })),
    {
      ...COLLIDING_CONTRACT,
      app: {
        ...COLLIDING_CONTRACT.app,
        actions: [],
        workflows: [{ id: 'archive-category', label: '归档分类', entity: 'Category' }],
        views: [{ id: 'tags', type: 'EntityList', title: '标签', entity: 'Category', workflows: ['archive-category'] }],
      },
    },
    { template: 'web-db-user' },
  );
  for (const [name, requirement] of [['first', workflowPair[0]], ['trimmed', workflowPair[1]]]) {
    assert.ok(
      requirement.contractKeys.some(key => key.startsWith('workflow:')),
      `${name}: REQUIREMENT_INTERACTION_GAP demands a workflow key and the trim took it — `
        + requirement.contractKeys.join(', '),
    );
  }

  // And what it did spend is a field, which is the only kind nothing demands back.
  const spent = first.contractKeys.filter(key => !second.contractKeys.includes(key));
  assert.ok(spent.length > 0 && spent.every(key => key.startsWith('field:')), `spent ${spent.join(',')}`);
});

test('a tie-broken mapping still closes every requirement gate', () => {
  const codes = diagnoseRequirementCoverage({
    contract: COLLIDING_CONTRACT,
    coverage: { schemaVersion: 1, requirements: collidingPair() },
    template: 'web-db-user',
  }).issues.map(item => item.code);

  assert.deepEqual(codes.filter(code => code.endsWith('_GAP')), [], codes.join(','));
});

// Not a gate this time: the *cost* of the answer.
//
// A 28-minute, 168-credit session on a skill whose claim is minutes was taken apart by
// tool-output volume rather than by wall clock, and two things dominated. This file keeps
// the smaller one honest, because it is the one that silently grows back: `verify`'s
// waived findings.
//
// A tool result stays in the context of every turn after it, so a block that is 68% of
// one command's output is not paid once -- it is paid again on every later turn, and
// three `verify` runs is an ordinary session. The rule is not "print less": it is that
// findings this same response declares do not count must not be the majority of it.
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('waived findings are counted inline and kept whole in a file', async () => {
  const { summariseWaived } = await import('../packages/nocode/scripts/verify.mjs');
  if (typeof summariseWaived !== 'function') {
    assert.fail('summariseWaived is not exported; the size guard below cannot run');
  }
  const root = await mkdtemp(path.join(tmpdir(), 'waived-'));
  const problems = Array.from({ length: 40 }, (_, index) => ({
    file: `client/src/pages/views/view-${index}.tsx`,
    line: null,
    check: 'missing empty state',
    // The real rows carry a paragraph each, which is the whole reason this is expensive.
    problem: 'x'.repeat(400),
  }));
  const waived = [{ gate: 'projection', status: 'fail', checked: 17, problems }];

  const summary = await summariseWaived(root, waived);

  assert.equal(summary.counts.projection, 40, 'the count is what says how much was waived');
  assert.equal(summary.examples.length, 1, 'one example per gate, not one per problem');
  assert.ok(!('detail' in summary), 'the full list must not also be inline');
  // Nothing is lost: every row is on disk, verbatim.
  const written = JSON.parse(await readFile(summary.reportPath, 'utf8'));
  assert.equal(written.waived[0].problems.length, 40);
  assert.equal(written.waived[0].problems[7].problem, problems[7].problem);
  // And the summary is a fraction of what it replaced, measured rather than asserted-by-eye.
  const inline = Buffer.byteLength(JSON.stringify({ detail: waived }));
  const now = Buffer.byteLength(JSON.stringify(summary));
  assert.ok(now * 8 < inline, `summary ${now}B is not materially smaller than ${inline}B`);
});

// The other half: a `brief` re-run over a derived root used to answer with a different
// product. `derive` passes its own pack to `buildBrief`; a later bare `brief` passed
// nothing, re-resolved the prompt against the 416 shipped packs, and overwrote
// selection.json with the winner -- reported as a `toc/quiet-notes` blog coming back as
// `tob/content-operations`, in 4 seconds, with no error.
test('a root that carries derived packs is discovered before the shipped corpus', async () => {
  const { derivedPacksIn } = await import('../packages/forge/forge.mjs');
  if (typeof derivedPacksIn !== 'function') {
    assert.fail('derivedPacksIn is not exported; the brief guard below cannot run');
  }
  const root = await mkdtemp(path.join(tmpdir(), 'derived-'));

  assert.deepEqual(await derivedPacksIn(root), [], 'an empty root carries none');

  const pack = path.join(root, 'local-packs', 'toc', 'quiet-notes');
  await mkdir(pack, { recursive: true });
  // A directory alone is not a pack -- `app-definition.json` is what makes it one.
  assert.deepEqual(await derivedPacksIn(root), [], 'a bare directory is not a pack');

  await writeFile(path.join(pack, 'app-definition.json'), '{}');
  const found = await derivedPacksIn(root);
  assert.equal(found.length, 1);
  assert.equal(found[0].audience, 'toc');
  assert.equal(found[0].dir, pack);

  // Two is a question this cannot answer, and the caller refuses rather than guessing.
  const second = path.join(root, 'local-packs', 'tob', 'other');
  await mkdir(second, { recursive: true });
  await writeFile(path.join(second, 'app-definition.json'), '{}');
  assert.equal((await derivedPacksIn(root)).length, 2);
});

test('a derived pack recorded outside the run root blocks instead of compiling the old one', async () => {
  const { localPackOutsideRoot } = await import('../packages/forge/scripts/stages.mjs');

  // The shape that shipped silently. `brief.json` holds an absolute path; copy the run
  // root and it keeps naming the original, which still exists and still parses. Every
  // edit made in the new root is ignored, the receipt names the pack the author meant,
  // and nothing anywhere says the two are different directories.
  assert.match(
    localPackOutsideRoot('/tmp/run-b', '/tmp/run-a/local-packs/tob/authored-domain') ?? '',
    /^LOCAL_PACK_OUTSIDE_ROOT: .*\/tmp\/run-a\/local-packs\/tob\/authored-domain.*\/tmp\/run-b/su,
    'the blocker has to name both paths, or it cannot be acted on',
  );

  assert.equal(
    localPackOutsideRoot('/tmp/run-a', '/tmp/run-a/local-packs/tob/authored-domain'), null,
    'a pack beside its own root is the ordinary case and must not block',
  );
  assert.equal(
    localPackOutsideRoot('/tmp/run-a', '/tmp/run-a/./local-packs/../local-packs/tob/x'), null,
    'and it is a path question, not a string question',
  );
  assert.equal(localPackOutsideRoot('/tmp/run-a', null), null, 'no derived pack, nothing to check');

  // Prefix matching without the separator would read `/tmp/run-a-old` as inside
  // `/tmp/run-a`, which is the neighbouring root a `--restart` is most likely to have.
  assert.match(
    localPackOutsideRoot('/tmp/run-a', '/tmp/run-a-old/local-packs/tob/x') ?? '',
    /LOCAL_PACK_OUTSIDE_ROOT/u,
    'a sibling root that shares a prefix is still a different root',
  );
});
