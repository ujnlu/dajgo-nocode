import assert from 'node:assert/strict';
import test from 'node:test';

import {
  providerBlocksDemoFixtures,
  validateFixturePlan,
} from '../packages/shared/scripts/generation-governance.mjs';

// Two rules about the same entity, pulling opposite ways, is a shape this file has already
// paid for once: a ToC `Lead` was refused `initial-data` for being transactional and
// refused `empty-state` for being a publicly readable directory, and a run followed the
// pair for three round trips before concluding the pack was wrong. The exemption added
// then — a provider-blocked entity owes no records — fixed that entity and left the
// classifier that decides which entities are provider-blocked untouched.
//
// A ToC shop found the hole from the other side. `Order` was refused as transactional and
// told to use `empty-state`; the run generalised that across the plan, and the next round
// returned `CartItem`, `DeliveryAddress`, `Coupon` and `Review` as "requires initial
// records". The flow was forbidding invented orders while demanding invented *delivery
// addresses* — somebody's home — because the private list was written around who a record
// is about (patient, customer, lead) and never covered the records a person owns.

const SHOP = [
  ['Order', '订单'],
  ['CartItem', '购物车商品'],
  ['DeliveryAddress', '收货地址'],
  ['Coupon', '优惠券'],
  ['Review', '商品评价'],
  ['Product', '商品'],
  ['StoreAddress', '门店地址'],
];

function shop(entities = SHOP) {
  return {
    audience: 'toc',
    app: {
      auth: { enabled: true, loginRequired: false },
      roles: { defaultRole: 'admin', roles: { admin: { label: '管理员', access: '*' } } },
      entities: entities.map(([name, label]) => ({
        name,
        label,
        primaryField: 'code',
        fields: [
          { name: 'code', label: '编号', type: 'text' },
          { name: 'title', label: '名称', type: 'text' },
        ],
      })),
      views: entities.map(([name]) => ({
        id: `${name.toLowerCase()}-list`,
        type: 'EntityList',
        entity: name,
        columns: ['code', 'title'],
      })),
    },
  };
}

const blocks = (definition, name) => providerBlocksDemoFixtures(
  definition,
  definition.app.entities.find(entity => entity.name === name),
);

test('what one person owns is not invented, and what a shop publishes is', () => {
  const definition = shop();

  for (const name of ['Order', 'CartItem', 'DeliveryAddress']) {
    assert.equal(blocks(definition, name), true, `${name} is one person's`);
  }
  // A review and a coupon are content a demo may legitimately show; only records a person
  // submitted about themselves are refused. Widening past that empties real catalogues.
  for (const name of ['Coupon', 'Review', 'Product']) {
    assert.equal(blocks(definition, name), false, `${name} is the shop's own`);
  }
  // `收货地址` and not `地址`: a shop's own address is catalogue data.
  assert.equal(blocks(definition, 'StoreAddress'), false, '门店地址 is the shop, not a customer');
});

test('the two rules can now both be satisfied in one pass', () => {
  const definition = shop();
  const owned = new Set(['Order', 'CartItem', 'DeliveryAddress']);
  const plan = {
    schemaVersion: 1,
    mode: 'ai-authored-data',
    pendingEntityNames: [],
    relationships: [],
    entities: SHOP.map(([name]) => (owned.has(name)
      ? { entity: name, identityField: 'code', mode: 'empty-state', reason: '属于具体用户，不伪造' }
      : {
        entity: name,
        identityField: 'code',
        mode: 'initial-data',
        records: [{ code: `${name}-1`, title: `${name} 一` }, { code: `${name}-2`, title: `${name} 二` }],
      })),
  };

  assert.doesNotThrow(() => validateFixturePlan(plan, definition));
});

// The message a run acts on named one entity and read as a policy. Both halves now say
// which way to move the entity they name, and the transactional half says outright that
// an entity it did not name still owes records.
test('each refusal says which way to move the entity it names', () => {
  const definition = shop();
  const everythingEmpty = {
    schemaVersion: 1,
    mode: 'ai-authored-data',
    pendingEntityNames: [],
    relationships: [],
    entities: SHOP.map(([name]) => ({
      entity: name, identityField: 'code', mode: 'empty-state', reason: '由访客提交',
    })),
  };

  const error = (() => {
    try { validateFixturePlan(everythingEmpty, definition); return null; } catch (thrown) { return thrown; }
  })();
  assert.ok(error, 'switching everything to empty-state is still wrong');
  // Only the ones the provider does seed, and never the three it does not.
  assert.deepEqual(
    error.problems.map(problem => problem.split(' ')[4]).sort(),
    ['Coupon', 'Product', 'Review', 'StoreAddress'],
    'every entity the provider does seed, and none of the three it does not',
  );
  for (const problem of error.problems) {
    assert.match(problem, /put it back to `initial-data`/u, problem);
  }

  const everythingSeeded = {
    ...everythingEmpty,
    entities: SHOP.map(([name]) => ({
      entity: name,
      identityField: 'code',
      mode: 'initial-data',
      records: [{ code: `${name}-1`, title: '一' }, { code: `${name}-2`, title: '二' }],
    })),
  };
  const other = (() => {
    try { validateFixturePlan(everythingSeeded, definition); return null; } catch (thrown) { return thrown; }
  })();
  assert.ok(other, 'and so is seeding everything');
  assert.match(other.message, /use empty-state for this entity only/u);
  assert.match(other.message, /an entity not named is one the provider does seed/u);
});

// The provider seeds from its own copy of this rule. Two files, one classification: the
// validator accepting `initial-data` for an entity the seeder then drops is the shape that
// shipped a 法拍 catalogue holding nothing.
test('the validator and the seeder classify from the same list', async () => {
  const { readFile } = await import('node:fs/promises');
  const read = async relative => readFile(new URL(relative, import.meta.url), 'utf8');
  const pick = (source, name) => {
    const at = source.indexOf(`const ${name} =`);
    return source.slice(at, source.indexOf(';', at)).replace(/\s+/gu, ' ');
  };

  const governance = await read('../packages/shared/scripts/generation-governance.mjs');
  const provider = await read(
    '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/demo-fixtures.ts',
  );

  for (const name of ['STRICTLY_PRIVATE_ENTITY', 'TRANSACTIONAL_ENTITY']) {
    assert.equal(pick(governance, name), pick(provider, name), `${name} drifted between the two`);
  }
  assert.match(pick(governance, 'STRICTLY_PRIVATE_ENTITY'), /购物车/u, 'and carries what one person owns');
});

// The same deadlock one level up: not two rules about one entity, but two rules about the
// two ends of one arrow. `Order` is refused records for being one person's, which is
// right. A `Review` the provider *does* seed and which points at an order was then told
// its relationship "requires coverage" -- a link to a record this same file had just
// forbidden anyone to invent. The rule read the source end only, so the contradiction was
// invisible from either end alone.
//
// Found on a 12-entity furniture catalogue where seven relationships pointed into
// `Customer`, `QuoteRequest` and `CustomOrder`: every `fixtures --apply` returned
// FIXTURE_PLAN_INVALID and the product could not be generated at all. None of those
// relations were `required`, so an empty relation column was always the correct answer --
// there was simply no way to say so.
test('a relationship into an entity nobody may invent needs no coverage', () => {
  const entities = [...SHOP, ['Review2', '追评']];
  const definition = shop(entities);
  definition.app.relationships = [
    { id: 'Review-Order-1', sourceEntity: 'Review', targetEntity: 'Order' },
  ];
  const owned = new Set(['Order', 'CartItem', 'DeliveryAddress']);
  const plan = {
    schemaVersion: 1,
    mode: 'ai-authored-data',
    pendingEntityNames: [],
    relationships: [{ key: 'Review-Order-1', sourceEntity: 'Review', targetEntity: 'Order', coverage: [] }],
    entities: entities.map(([name]) => (owned.has(name)
      ? { entity: name, identityField: 'code', mode: 'empty-state', reason: '属于具体用户，不伪造' }
      : {
        entity: name,
        identityField: 'code',
        mode: 'initial-data',
        records: [{ code: `${name}-1`, title: `${name} 一` }, { code: `${name}-2`, title: `${name} 二` }],
      })),
  };

  assert.doesNotThrow(() => validateFixturePlan(plan, definition));

  // And the rule keeps its teeth in the other direction: a link *claiming* to reach a
  // record of an entity that ships none is still wrong, and says so.
  const claimed = {
    ...plan,
    relationships: [{
      key: 'Review-Order-1',
      sourceEntity: 'Review',
      targetEntity: 'Order',
      coverage: [{ sourceRecordId: 'Review-1', targetRecordId: 'Order-1' }],
    }],
  };
  const error = (() => {
    try { validateFixturePlan(claimed, definition); return null; } catch (thrown) { return thrown; }
  })();
  assert.ok(error, 'coverage into an entity that ships no records must still be rejected');
  assert.match(error.message, /Order/u);
});
