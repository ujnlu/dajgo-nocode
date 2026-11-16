import assert from 'node:assert/strict';
import test from 'node:test';

import {
  providerBlocksDemoFixtures,
  validateFixturePlan,
} from '../packages/shared/scripts/generation-governance.mjs';

// A ToC entity can be publicly readable, rendered by a directory view, and still be
// something the local provider must not fabricate. `Lead` is all three, and the two
// gates that own those facts used to reject both of the only two modes:
//
//   initial-data -> "Lead is a private or transactional ToC entity that the local
//                    provider does not seed; use empty-state"
//   empty-state  -> "publicly readable directory entity Lead requires initial records"
//
// Each message named the mode the other rule rejects, so following either one landed on
// the other. A recorded run spent three `fixtures --apply` round trips on that loop,
// concluded the industry pack was wrong, and re-ran `derive` and `scaffold` twice more
// -- 18 minutes and roughly half the run's tool output before a page was authored.
//
// The provider rule wins, because it is the one about not inventing records: a Lead
// holds submitted personal data, and a directory that opens empty is the smaller
// failure. The gate's job is to leave exactly one mode standing, never zero.
const TOC_LEAD = {
  audience: 'toc',
  app: {
    entities: [{
      name: 'Lead',
      label: '线索',
      primaryField: 'name',
      fields: [
        { name: 'name', label: '姓名', type: 'text' },
        { name: 'status', label: '状态', type: 'status', options: ['新建', '已联系'] },
      ],
    }],
    views: [{ id: 'lead-list', type: 'EntityList', entity: 'Lead' }],
    roles: { defaultRole: 'visitor', roles: { visitor: { entities: { Lead: { read: true } } } } },
  },
};

const planWith = mode => ({
  mode: 'ai-authored-data',
  entities: [{
    entity: 'Lead',
    identityField: 'name',
    stateField: 'status',
    expectedStates: ['新建', '已联系'],
    mode,
    ...(mode === 'empty-state'
      ? { reason: '线索是访客提交的私密记录，不预置演示数据', records: [] }
      : { records: [{ name: '张三', status: '新建' }, { name: '李四', status: '已联系' }] }),
  }],
  relationships: [],
});

test('a publicly readable directory entity the provider blocks still has a legal mode', () => {
  // The trap conditions all hold: this is the entity class, not a hypothetical.
  assert.equal(
    providerBlocksDemoFixtures(TOC_LEAD, TOC_LEAD.app.entities[0]),
    true,
    'Lead is provider-blocked, which is what used to make initial-data illegal',
  );

  assert.doesNotThrow(
    () => validateFixturePlan(planWith('empty-state'), TOC_LEAD),
    'empty-state is the mode the other gate points at, so it has to be reachable',
  );
});

test('the provider rule still refuses to seed the entity, and says which mode to use', () => {
  assert.throws(
    () => validateFixturePlan(planWith('initial-data'), TOC_LEAD),
    error => {
      assert.match(error.message, /does not seed; use empty-state/u);
      // The advice has to be followable. If this ever throws again for the mode it just
      // named, the loop is back.
      assert.doesNotThrow(() => validateFixturePlan(planWith('empty-state'), TOC_LEAD));
      return true;
    },
  );
});

test('a public directory that is not provider-blocked still requires records', () => {
  const catalog = {
    audience: 'toc',
    app: {
      entities: [{
        name: 'ServiceOffering',
        label: '服务',
        primaryField: 'title',
        fields: [{ name: 'title', label: '名称', type: 'text' }],
      }],
      views: [{ id: 'offering-list', type: 'EntityList', entity: 'ServiceOffering' }],
      roles: {
        defaultRole: 'visitor',
        roles: { visitor: { entities: { ServiceOffering: { read: true } } } },
      },
    },
  };
  assert.equal(providerBlocksDemoFixtures(catalog, catalog.app.entities[0]), false);

  assert.throws(
    () => validateFixturePlan({
      mode: 'ai-authored-data',
      entities: [{
        entity: 'ServiceOffering',
        identityField: 'title',
        stateField: null,
        expectedStates: [],
        mode: 'empty-state',
        reason: '暂不预置',
        records: [],
      }],
      relationships: [],
    }, catalog),
    /publicly readable directory entity ServiceOffering requires initial records/u,
    'the exemption is for provider-blocked entities only, not for every directory',
  );
});
