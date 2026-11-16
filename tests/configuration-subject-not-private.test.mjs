// A record whose subject is a rule is not a record somebody submitted about themselves.
//
// `STRICTLY_PRIVATE_ENTITY` matches anywhere in an entity's name and label, which is what
// it has to do: `PatientCase` labelled 病例 and `SubscriberLead` labelled in German each
// name a person in the name alone. The cost is that the private word may be a qualifier
// rather than the subject. `AccountPolicy`, labelled 租户业务参数, is a tenant's
// configuration; on a real derived domain it planned four records, seeded none, opened
// every one of its pages empty, and was the only finding blocking a verify.
//
// Two copies of the rule, so both are exercised here: the plan side decides what may be
// asked for, the runtime side decides what is actually seeded, and a fix that reaches only
// one of them is the shape of the defect this area has already paid for once.

import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { providerBlocksDemoFixtures } = await import(
  path.join(root, 'packages/shared/scripts/generation-governance.mjs')
);
const { isOperatorManagedEntity, isPrivateOrTransactionalEntity } = await import(
  path.join(root, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/demo-fixtures.ts')
);

const STATE_FIELD = {
  name: 'status',
  label: '状态',
  type: 'status',
  required: true,
  options: [{ value: 'draft' }, { value: 'active' }, { value: 'archived' }],
  transitions: [{ from: 'draft', to: 'active', label: '启用' }],
};

const STAFF = { read: true, create: true, update: true, delete: true, actions: true, transitions: true };

function contract(name, label) {
  return {
    audience: 'tob',
    app: {
      locale: 'zh-CN',
      entities: [{
        name,
        label,
        primaryField: 'title',
        stateField: 'status',
        fields: [{ name: 'title', label: '名称', type: 'text', required: true }, STATE_FIELD],
      }],
      views: [{ id: 'list', type: 'EntityList', entity: name, title: label }],
      navigation: [{ view: 'list', label }],
      roles: { defaultRole: 'admin', roles: { admin: { label: '管理员', entities: { [name]: STAFF } } } },
    },
    stateMachines: [{ entity: name, states: ['draft', 'active', 'archived'], transitions: STATE_FIELD.transitions }],
    policies: [{ kind: 'role', id: 'admin', definition: { entities: { [name]: STAFF } } }],
  };
}

// Both sides are asked about the same object rather than about two hand-written ones.
const planRefuses = (name, label) => {
  const definition = contract(name, label);
  return providerBlocksDemoFixtures(definition, definition.app.entities[0]);
};
const runtimeSeeds = (name, label) => isOperatorManagedEntity(contract(name, label), name, label);

test('a configuration record carrying a private word is seeded by both halves', () => {
  // The entity that found this: a tenant's business parameters, named after the accounts
  // they configure. `account` is the qualifier, 参数 is the subject.
  assert.equal(planRefuses('AccountPolicy', '租户业务参数'), false);
  assert.equal(runtimeSeeds('AccountPolicy', '租户业务参数'), true);
  // A lookup table over customers is a lookup table.
  assert.equal(planRefuses('CustomerCategory', '客户分类'), false);
  assert.equal(runtimeSeeds('CustomerCategory', '客户分类'), true);
});

test('the record whose subject is the person stays refused, on both halves', () => {
  for (const [name, label] of [
    ['PatientCase', '病例'],
    ['Customer', '游客'],
    ['AccountRecharge', '账户充值'],
    ['LinenCart', '布草车'],
    ['CustomerPolicy', '客户保单'],
    ['UserRole', '用户角色'],
  ]) {
    assert.equal(runtimeSeeds(name, label), false, `${name} ${label} must stay refused`);
    assert.equal(isPrivateOrTransactionalEntity(name, label), true, `${name} ${label} is private`);
  }
});

test('the head noun decides, and it is read off the label', () => {
  // Not "contains a configuration word": `PolicyCustomer` is a customer, and 客户保单 is
  // somebody's insurance contract. `policy` is deliberately absent from the English half
  // for the same reason -- `InsurancePolicy` is a corpus entity.
  assert.equal(runtimeSeeds('PolicyCustomer', '策略客户'), false);
  assert.equal(runtimeSeeds('CustomerPolicy', '客户保单'), false);
  // ...and it does fire where the label's own head is a configuration noun.
  assert.equal(runtimeSeeds('AccountSetting', '账户设置'), true);
});

test('the exemption releases none of the 416-pack corpus, which is how it was calibrated', async () => {
  // The measurement kept as an assertion rather than as a sentence in a comment. 1,186
  // distinct entities, 86 of which the private rule matches, and this releases none of
  // them: an authored pack never puts a private word and a configuration head in one name.
  // An earlier attempt -- release when the label does not match while the name does --
  // would have released 22, almost all real: `PatientCase` labelled 病例, `Customer`
  // labelled 游客, and every `*Lead` labelled 咨询 or 委托. The corpus is what refused it.
  const packs = path.join(root, 'packages/forge/precomputed/packs');
  const files = (await readdir(packs)).filter(name => name.endsWith('.json'));
  assert.ok(files.length > 400, `expected the whole corpus, saw ${files.length} packs`);
  const seen = new Map();
  for (const file of files) {
    const pack = JSON.parse(await readFile(path.join(packs, file), 'utf8'));
    for (const entity of pack.entities ?? []) {
      if (entity?.name) seen.set(`${entity.name} ${entity.label ?? ''}`, [entity.name, entity.label ?? '']);
    }
  }
  const PRIVATE_WORD = /patient|customer|contact|lead|employee|user|account|audit|cart|basket|wishlist|favou?rite|患者|客户|联系人|线索|员工|用户|账户|审计|购物车|收藏|心愿单/iu;
  const released = [];
  for (const [name, label] of seen.values()) {
    if (!PRIVATE_WORD.test(`${name} ${label}`)) continue;
    if (isPrivateOrTransactionalEntity(name, label)) continue;
    released.push(`${name} ${label}`);
  }
  assert.deepEqual(released, [], 'the exemption must release nothing the corpus classifies as private');
});
