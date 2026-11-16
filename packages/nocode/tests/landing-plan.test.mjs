// What the ToC landing page is made of, tested by running the decision rather than by
// reading the source it is written in.
//
// Every other renderer rule in this package is asserted as a regular expression over
// source text, because the fragments are TSX and node:test has no toolchain to compile
// them. `landing-plan.ts` was written to escape that: it is plain TypeScript with types
// only at the import boundary, no React, no hooks, no `CONTRACT` global — so node's own
// type-stripping loads it and the plan for a synthetic contract can be asserted directly.
// A regex can check that a rule is *spelled*; these check that it *decides* correctly,
// which is the difference between the two kinds of test this suite can hold.
//
// The contract below is a faithful miniature of the coffee-subscription PRD every one of
// these rules was measured on: a photographed catalogue, a plan list with prices, a
// questions entity, and the visitor's own submission carrying a four-state lifecycle
// with a cancel-from-anywhere sink. Before this module shipped, that product rendered
// three consecutive and visually identical three-up card grids.

import assert from 'node:assert/strict';
import test from 'node:test';

// Node strips types from `.ts` on its own from 22.18 / 23.6. The package's declared
// engine is `>=22`, so on an older 22.x the import throws instead of failing an
// assertion — skipped with a reason rather than pretending to have run.
const CAN_LOAD_TS = process.features.typescript === 'strip';
const plan = CAN_LOAD_TS
  ? await import('../template-fragment/structures/landing-plan.ts')
  : {};

const skip = CAN_LOAD_TS ? false : `node ${process.versions.node} cannot load .ts without a flag`;

const FAQ = {
  name: 'Faq', label: '常见问题', primaryField: 'question',
  fields: [
    { name: 'question', label: '问题', type: 'text' },
    { name: 'answer', label: '答案', type: 'longText' },
  ],
};
const CATALOGUE = {
  name: 'Bean', label: '当季豆单', primaryField: 'name',
  fields: [
    { name: 'name', label: '名称', type: 'text' },
    { name: 'photo', label: '图片', type: 'image' },
    { name: 'price', label: '零售价', type: 'currency' },
    { name: 'origin', label: '产地', type: 'text' },
  ],
};
const PRICING = {
  name: 'Plan', label: '订阅方案', primaryField: 'name',
  fields: [
    { name: 'name', label: '方案名', type: 'text' },
    { name: 'price', label: '每期价格', type: 'currency' },
    { name: 'frequency', label: '配送频率', type: 'text' },
  ],
};
const SUBMISSION = {
  name: 'Request', label: '订阅申请', primaryField: 'name',
  fields: [
    { name: 'name', label: '姓名', type: 'text' },
    { name: 'phone', label: '联系电话', type: 'text' },
    { name: 'address', label: '配送地址', type: 'text' },
    {
      name: 'status', label: '状态', type: 'status',
      optionLabels: { pending: '待确认', confirmed: '已确认', shipped: '已发货', done: '已完成' },
    },
  ],
};
const MACHINE = {
  entity: 'Request', field: 'status',
  states: ['pending', 'confirmed', 'shipped', 'done', 'cancelled'],
  transitions: [
    { from: ['pending'], to: 'confirmed' },
    { from: ['confirmed'], to: 'shipped' },
    { from: ['shipped'], to: 'done' },
    // Cancel from anywhere, declared last, reachable from two states, leading nowhere.
    { from: ['pending', 'confirmed'], to: 'cancelled' },
  ],
};

const contractOf = (entities, overrides = {}) => ({
  defaultRole: 'visitor',
  roles: [{
    id: 'visitor',
    entityPermissions: Object.fromEntries(entities.map(entity => [
      entity.name,
      entity.name === 'Request' ? { create: true, read: true } : { read: true },
    ])),
  }],
  entities,
  stateMachines: [MACHINE],
  ...overrides,
});

// ---------------------------------------------------------------------------
// patternFor: the defect this whole module exists to fix
// ---------------------------------------------------------------------------

test('three entities that used to draw the same card grid draw three different sections', { skip }, () => {
  // The measured failure, verbatim from the browser: 当季豆单, 订阅方案 and 常见问题
  // rendered as three consecutive three-column card grids with the same card, the same
  // spacing and the same heading treatment. Nothing was broken — the page was simply the
  // same section three times, which is the "repetitive and generic" result to reject.
  assert.equal(plan.patternFor(CATALOGUE), 'catalogue');
  assert.equal(plan.patternFor(PRICING), 'pricing');
  assert.equal(plan.patternFor(FAQ), 'faq');
});

test('a photographed catalogue that carries a price is still a catalogue', { skip }, () => {
  // The carve-out that keeps the price check from swallowing the picture: `Bean` has a
  // `currency` field and four fields total, which is everything the pricing rule asks
  // for. What decides it is the image — a product that declared a photograph wants the
  // photograph looked at, and a card wall of prices with no picture is a worse page.
  assert.ok(CATALOGUE.fields.some(field => field.type === 'currency'));
  assert.equal(plan.patternFor(CATALOGUE), 'catalogue');
});

test('a questions entity is recognised by shape when its label does not say 常见问题', { skip }, () => {
  // The structural fallback. A pack author writing 「常见问题」 has named the entity more
  // precisely than its field types ever could, but a derived payload routinely does not,
  // and a questions entity and a reviews entity are structurally identical without it.
  const unnamed = {
    name: 'Help', label: '帮助中心', primaryField: 'question',
    fields: [
      { name: 'question', label: '提问', type: 'text' },
      { name: 'answer', label: '解答', type: 'longText' },
    ],
  };
  assert.equal(plan.patternFor(unnamed), 'faq');

  // …and the same two-field shape scored rather than answered is a testimonial.
  const scored = {
    name: 'Note', label: '客户心声', primaryField: 'title',
    fields: [
      { name: 'title', label: '标题', type: 'text' },
      { name: 'body', label: '内容', type: 'longText' },
      { name: 'score', label: '评分', type: 'rating' },
    ],
  };
  assert.equal(plan.patternFor(scored), 'testimonial');
});

test('an entity with nothing to look at falls through to what the product records', { skip }, () => {
  // `collects` is the floor, and it is the honest one: it draws the field labels the
  // contract carries. The alternative floor — a benefits section — would have to invent
  // three reasons to buy, which is the one thing a contract cannot state.
  assert.equal(plan.patternFor({
    name: 'Note', label: '备注', primaryField: 'text',
    fields: [{ name: 'text', label: '内容', type: 'text' }],
  }), 'collects');
});

// ---------------------------------------------------------------------------
// happyPath: the rail must not end on a failure state
// ---------------------------------------------------------------------------

test('the journey rail ends where the visitor wants to end, not where the states end', { skip }, () => {
  // Measured over the 133 ToC packs that declare transitions: the **last declared state
  // is a failure state in 106 of them** (无效, 已取消, 已退订). `states` in declaration
  // order — the obvious rail — ends on 「已取消」 four times out of five, and a "how it
  // works" diagram that finishes on "cancelled" is worse than no diagram.
  assert.deepEqual(plan.happyPath(MACHINE), ['pending', 'confirmed', 'shipped', 'done']);
});

test('a cancel-from-anywhere sink is trimmed off the end of the rail', { skip }, () => {
  // Rule 3, and the only rule here that fires on a path the longest-path walk chose.
  // The shape: a state two or more states can reach that leads nowhere. No forward step
  // in this corpus has it, and every sink does.
  const withSink = {
    entity: 'Request', field: 'status',
    states: ['pending', 'confirmed', 'shipped', 'void'],
    transitions: [
      { from: ['pending'], to: 'confirmed' },
      { from: ['confirmed'], to: 'shipped' },
      { from: ['shipped', 'confirmed'], to: 'void' },
    ],
  };
  assert.deepEqual(plan.happyPath(withSink), ['pending', 'confirmed', 'shipped']);
});

test('a cyclic lifecycle still yields a rail rather than nothing', { skip }, () => {
  // `states.find(state => !sources.has(state))` is undefined when every state is
  // transitioned into, which a return-to-draft loop produces. Falling back to `states[0]`
  // is what keeps the rail from disappearing on a legitimate contract.
  const cyclic = {
    entity: 'Request', field: 'status',
    states: ['draft', 'review', 'published'],
    transitions: [
      { from: ['draft'], to: 'review' },
      { from: ['review'], to: 'published' },
      { from: ['review'], to: 'draft' },
    ],
  };
  assert.deepEqual(plan.happyPath(cyclic), ['draft', 'review', 'published']);
});

test('a rail shorter than three steps is a sentence and does not render', { skip }, () => {
  const twoStep = {
    entity: 'Request', field: 'status',
    states: ['pending', 'done'],
    transitions: [{ from: ['pending'], to: 'done' }],
  };
  const contract = contractOf([SUBMISSION], { stateMachines: [twoStep] });
  assert.equal(plan.journeyFor(contract, 'Request'), null);
});

test('the rail carries the pack\'s own words for each state', { skip }, () => {
  // The same `optionLabels` lookup the record's own badge makes, so the rail and the
  // badge cannot disagree — the visitor sees 「已发货」 on the landing page and 「已发货」
  // on their record.
  const journey = plan.journeyFor(contractOf([SUBMISSION]), 'Request');
  assert.deepEqual(journey.steps.map(step => step.label), ['待确认', '已确认', '已发货', '已完成']);
  assert.equal(journey.field, 'status');
});

// ---------------------------------------------------------------------------
// primaryEntityOf: the call to action that silently did not render
// ---------------------------------------------------------------------------

test('the CTA subject is found even when the home View does not list it', { skip }, () => {
  // Measured on an authored 5-entity product: the home View listed the four things a
  // visitor *reads* and, correctly, not the subscription request they submit. So the
  // only creatable entity was not in `view.entities`, `primaryEntity` came back
  // undefined, and the hero buttons, the hero chips and the closing call-to-action band
  // all silently did not render. A landing page with no call to action anywhere is the
  // one failure this component cannot be allowed to have.
  const contract = contractOf([CATALOGUE, PRICING, FAQ, SUBMISSION]);
  assert.equal(plan.primaryEntityOf(contract, ['Bean', 'Plan', 'Faq']), 'Request');
});

test('an unrestricted role compiles to an empty grant map and still names a subject', { skip }, () => {
  // `access: "*"` compiles to no `entityPermissions` at all. Read as "nothing is
  // permitted" it produces the same missing-CTA page as above, from the opposite cause.
  const contract = { ...contractOf([CATALOGUE, SUBMISSION]), roles: [{ id: 'visitor' }] };
  assert.equal(plan.primaryEntityOf(contract, ['Bean']), 'Bean');
});

// ---------------------------------------------------------------------------
// planLanding: order, body, and the photograph
// ---------------------------------------------------------------------------

test('sections are ordered as an argument, not in the order the contract declares them', { skip }, () => {
  // Contract order is authoring order. On the real product it put the questions entity
  // above the catalogue because it happened to be declared first, so the page opened on
  // 「常见问题」 — answers to questions the visitor had not been given the chance to form.
  const contract = contractOf([FAQ, CATALOGUE, PRICING, SUBMISSION]);
  const composed = plan.planLanding(contract, { viewEntities: ['Faq', 'Bean', 'Plan'] });
  assert.deepEqual(
    composed.sections.map(section => section.pattern),
    ['catalogue', 'pricing', 'process', 'faq'],
  );
});

test('the hero does not repeat a photograph a catalogue section already shows', { skip }, () => {
  // Browser-measured on the shipped page: the hero image and the first catalogue card
  // resolved to the same file — `photo-1507003211169…` at y=148 and again at y=762, 614
  // pixels apart on one screen. A catalogue is a better home for an entity's pictures
  // than the hero is, so the hero only claims one no section below will draw.
  //
  // Counted across all 198 ToC packs: the first-image-wins rule this replaced put a
  // photograph in the hero on 53 of them and on **49** that photograph was already in a
  // catalogue underneath. None of the remaining four lose it — see the next test.
  //
  // A fallback letting the hero take a shared entity from the far end of the record list
  // was tried and browser-disproved: `ContentSection` draws `records.slice(0, 6)` and a
  // seeded entity has two or three rows, so the last row is one the catalogue is already
  // showing — `photo-1561037404` at y=148 and y=794 on the page it was written for. The
  // rule stands as written; see `heroMedia` in landing-plan.ts for why the text-only hero
  // it produces is a supply problem rather than a selection one.
  const contract = contractOf([CATALOGUE, PRICING, FAQ, SUBMISSION]);
  const composed = plan.planLanding(contract, { viewEntities: ['Bean', 'Plan', 'Faq'] });
  assert.ok(composed.sections.some(section => section.pattern === 'catalogue'));
  assert.equal(composed.heroMedia, null, 'the catalogue is showing that photograph already');
});

test('the hero still claims a photograph no section below will draw', { skip }, () => {
  // The other half of the same rule, and the reason it is not simply "no hero image".
  // This is `toc/creative-portfolio`'s real shape: the entity carrying the pictures is
  // the one the visitor submits, so it is the CTA subject and never a content section —
  // nothing below draws it, and the hero is the only place it can go.
  const photographed = {
    ...SUBMISSION,
    fields: [...SUBMISSION.fields, { name: 'cover', label: '作品封面', type: 'image' }],
  };
  const composed = plan.planLanding(contractOf([photographed]), { viewEntities: ['Request'] });
  assert.ok(!composed.sections.some(section => section.pattern === 'catalogue'));
  assert.deepEqual(composed.heroMedia, { entity: 'Request', field: 'cover' });
});

test('the hero prefers the CTA subject\'s own photograph over a listed entity\'s', { skip }, () => {
  // `toc/digital-memorial-portal`, the one pack in the corpus where both halves of the
  // rule apply at once. Its home View lists 逝者纪念档案 and the visitor submits 纪念照片,
  // so the replaced rule — walk the View's entity list, take the first image — picked the
  // archive's photograph, which the catalogue below was already showing, and never looked
  // at the entity the page's own call to action is about. Reading the CTA subject first
  // finds an image nothing else draws.
  const photographed = {
    ...SUBMISSION,
    fields: [...SUBMISSION.fields, { name: 'cover', label: '照片', type: 'image' }],
  };
  const composed = plan.planLanding(contractOf([CATALOGUE, photographed]), {
    viewEntities: ['Bean'],
  });
  assert.ok(composed.sections.some(s => s.pattern === 'catalogue' && s.entity === 'Bean'));
  assert.deepEqual(composed.heroMedia, { entity: 'Request', field: 'cover' });
});

test('the hero never borrows a photograph from an entity it is not about', { skip }, () => {
  // The hero is one subject. `HeroChips` reads its record from `primaryEntity` and the
  // photograph read its own from `heroMedia.entity`, and nothing made those the same
  // entity: walking the listed entities for *any* image meant a CTA subject carrying no
  // picture simply took someone else's. Here Request is the subject and Review has the
  // photo, so the page drew a review's photograph above a request's chips and caption --
  // two entities, two records, one heading, and every word around the picture describing
  // something else.
  //
  // Review carries prose *and* a photograph, which makes it a `testimonial` and not a
  // `catalogue` -- so the old rule's one exclusion (see the test above) never fired on it.
  // That exclusion was the only thing standing between the hero and a foreign photograph,
  // and a testimonial wall walks straight past it. Drop the long field and this entity
  // becomes a catalogue, the exclusion fires, and the bug hides: the fixture is this
  // shape on purpose.
  const REVIEW = {
    name: 'Review', label: '顾客评价', primaryField: 'title',
    fields: [
      { name: 'title', label: '标题', type: 'text' },
      { name: 'body', label: '评价内容', type: 'longText' },
      { name: 'photo', label: '实拍图', type: 'image' },
    ],
  };
  assert.equal(plan.patternFor(REVIEW), 'testimonial', 'the fixture must dodge the catalogue exclusion');
  const composed = plan.planLanding(contractOf([SUBMISSION, REVIEW]), {
    viewEntities: ['Review'],
  });
  assert.equal(composed.primaryEntity, 'Request', 'the CTA subject is still the hero subject');
  assert.equal(composed.heroMedia, null,
    'Request carries no picture, so the hero has none -- it does not take Review\'s');
  // Stated as the property rather than as this one case, because "null here" would also
  // hold on a build that simply stopped choosing photographs at all.
  for (const viewEntities of [['Review'], ['Review', 'Request'], []]) {
    const other = plan.planLanding(contractOf([SUBMISSION, REVIEW]), { viewEntities });
    assert.ok(other.heroMedia === null || other.heroMedia.entity === other.primaryEntity,
      `heroMedia named ${JSON.stringify(other.heroMedia)} against subject ${other.primaryEntity}`);
  }
  // ...and the subject's own photograph is still claimed, so the rule above is a
  // constraint on *whose* picture it is and not a removal of the picture.
  const photographed = {
    ...SUBMISSION,
    fields: [...SUBMISSION.fields, { name: 'cover', label: '封面', type: 'image' }],
  };
  const kept = plan.planLanding(contractOf([photographed, REVIEW]), { viewEntities: ['Review'] });
  assert.deepEqual(kept.heroMedia, { entity: 'Request', field: 'cover' });
});

// ---------------------------------------------------------------------------
// heroChipsOf: what the hero band is allowed to quote
// ---------------------------------------------------------------------------

// The bench lane the rule was written against, kept faithful to the contract `forge`
// actually emitted for it. The load-bearing line is `read: false` on TrialBooking: the
// product grants its visitors the right to file a booking and no right to read one back,
// which is the ordinary shape of a ToC submission and the reason `primaryEntityOf` found
// this entity in the first place.
const FREEDIVING = {
  defaultRole: 'visitor',
  roles: [{
    id: 'visitor',
    entityPermissions: {
      TrialBooking: { read: false, create: true, update: false, delete: false },
      DiveSite: { read: true, create: false, update: false, delete: false },
      CoursePlan: { read: true, create: false, update: false, delete: false },
      TripDeparture: { read: true, create: false, update: false, delete: false },
      TraineeReview: { read: true, create: false, update: false, delete: false },
      CommonQuestion: { read: true, create: false, update: false, delete: false },
    },
  }],
  entities: [
    {
      name: 'TrialBooking', label: '体验课预约', primaryField: 'applicantName',
      fields: [
        { name: 'applicantName', label: '报名人姓名', type: 'text' },
        { name: 'phone', label: '手机号', type: 'text' },
        { name: 'preferredDate', label: '期望到店日期', type: 'date' },
        { name: 'diveSite', label: '想体验的潜点', type: 'text' },
        { name: 'note', label: '备注', type: 'longText' },
      ],
    },
    {
      name: 'DiveSite', label: '潜点', primaryField: 'name',
      fields: [
        { name: 'name', label: '潜点名称', type: 'text' },
        { name: 'photo', label: '实景图', type: 'image' },
        { name: 'maxDepth', label: '最大深度', type: 'number' },
      ],
    },
    {
      name: 'CoursePlan', label: '考证套餐', primaryField: 'name',
      fields: [
        { name: 'name', label: '套餐名称', type: 'text' },
        { name: 'price', label: '价格', type: 'currency' },
        { name: 'certLevel', label: '对应证书等级', type: 'text' },
      ],
    },
    {
      name: 'TripDeparture', label: '出行团期', primaryField: 'name',
      fields: [
        { name: 'name', label: '团期名称', type: 'text' },
        { name: 'departDate', label: '出发日期', type: 'date' },
        { name: 'seatsLeft', label: '剩余名额', type: 'number' },
      ],
    },
    {
      name: 'TraineeReview', label: '学员评价', primaryField: 'author',
      fields: [
        { name: 'author', label: '学员', type: 'text' },
        { name: 'body', label: '评价内容', type: 'longText' },
      ],
    },
    {
      name: 'CommonQuestion', label: '常见问题', primaryField: 'question',
      fields: [
        { name: 'question', label: '问题', type: 'text' },
        { name: 'answer', label: '解答', type: 'longText' },
      ],
    },
  ],
  stateMachines: [],
};

const FREEDIVING_VIEW = {
  viewEntities: ['DiveSite', 'CoursePlan', 'TripDeparture', 'TraineeReview', 'CommonQuestion', 'TrialBooking'],
};

test('the hero of a booking site does not quote the booking form', { skip }, () => {
  // The delivered screenshot: 屿光自由潜 / a subtitle / 「我们会记录」 / five pills reading
  // 报名人姓名 · 手机号 · 期望到店日期 · 想体验的潜点 · 备注 / 立即咨询. The pills are the
  // column labels of `TrialBooking` — the form — printed on the front page of a diving
  // club, above the fold, as if they were the reason to book.
  //
  // Asserted as two separate facts on purpose. The first is that the form is not the
  // hero's subject, which is the defect. The second is what replaces it, and without the
  // first a build that merely renamed the leak would still pass.
  const composed = plan.planLanding(FREEDIVING, FREEDIVING_VIEW);
  assert.equal(composed.primaryEntity, 'TrialBooking',
    'the call to action still submits the booking — this is not a fix to the CTA');
  assert.notEqual(composed.heroChips?.entity, 'TrialBooking',
    'an entity the visitor may not read must never be the thing the hero quotes');
  assert.deepEqual(composed.heroChips, { entity: 'DiveSite', mode: 'offers' },
    'the hero shows what the visitor came to see — the catalogue, not the form');

  // Whatever the hero names, the page must also draw it. A pill row is the one surface
  // with no heading over it to say whose rows these are, so its subject has to be
  // something the reader meets again further down.
  assert.ok(composed.sections.some(section => section.entity === composed.heroChips.entity),
    'the hero may only quote an entity the page itself puts on display');

  // The same fix seen from the grant rather than from the entity: flip `read` to true and
  // the product has said its bookings are public, so the old branch is correct again.
  // This is what makes the rule a rule and not a special case for one lane.
  const readable = {
    ...FREEDIVING,
    roles: [{
      id: 'visitor',
      entityPermissions: {
        ...FREEDIVING.roles[0].entityPermissions,
        TrialBooking: { read: true, create: true, update: false, delete: false },
      },
    }],
  };
  assert.deepEqual(plan.planLanding(readable, FREEDIVING_VIEW).heroChips,
    { entity: 'TrialBooking', mode: 'record' });
});

test('the hero quotes the CTA subject itself when the visitor may read it', { skip }, () => {
  // The ordinary case and the one that already shipped: a catalogue the visitor browses,
  // whose rows the hero describes with their own fields — 「耶加雪菲 · 埃塞俄比亚 · 水洗」.
  // `record`, not `offers`: there is a subject here and the hero is about it, so one row
  // described beats four rows named.
  const composed = plan.planLanding(contractOf([CATALOGUE, PRICING, SUBMISSION]), {
    viewEntities: ['Bean', 'Plan', 'Request'],
  });
  assert.deepEqual(composed.heroChips, { entity: 'Request', mode: 'record' },
    'the `contractOf` fixture grants the visitor read on its submission, so it is quotable');

  // And on the shape `access: "*"` compiles to — an empty grant map, meaning
  // unrestricted. `consumerCanRead` reads that as permission, so an unrestricted product
  // keeps the branch it has always taken rather than silently losing its hero row.
  const open = {
    ...contractOf([CATALOGUE, SUBMISSION]),
    roles: [{ id: 'visitor', entityPermissions: {} }],
  };
  const opened = plan.planLanding(open, { viewEntities: ['Bean', 'Request'] });
  assert.equal(opened.heroChips.mode, 'record');
  assert.equal(opened.heroChips.entity, opened.primaryEntity);
});

test('the hero shows nothing rather than a question or a schema', { skip }, () => {
  // A product whose only public content is a FAQ and a testimonial wall. Both draw rows,
  // and neither row is an offer: their primary fields are a question and a person's name,
  // so a pill would read 「潜水前需要体检吗」 — a sentence fragment in a marketing slot,
  // which is the shape of the defect this rule removes rather than an escape from it.
  //
  // Nothing is the answer. The hero keeps its title, its promise and its button, and the
  // FAQ meets the reader below the fold under a heading that makes it a question again.
  const contract = {
    ...contractOf([FAQ, SUBMISSION]),
    roles: [{
      id: 'visitor',
      entityPermissions: { Faq: { read: true }, Request: { create: true, read: false } },
    }],
  };
  const composed = plan.planLanding(contract, { viewEntities: ['Faq', 'Request'] });
  assert.ok(composed.sections.some(section => section.pattern === 'faq'),
    'the FAQ is still drawn — this is about the hero, not about hiding content');
  assert.equal(composed.heroChips, null,
    'no readable subject and no offer on display means the hero quotes nothing');
});

test('the hero takes the catalogue over the price list, whatever order they are declared in', { skip }, () => {
  // `heroChipsOf` reads `sections` after they are sorted into the narrative, so "the first
  // one that puts an offer on display" is catalogue → pricing → schedule and not authoring
  // order. Declared backwards here precisely because contract order is the thing it must
  // not be following: on a real product the questions entity came first for no reason
  // other than being written first.
  const SCHEDULE = {
    name: 'Departure', label: '出行团期', primaryField: 'name',
    fields: [
      { name: 'name', label: '团期', type: 'text' },
      { name: 'departDate', label: '出发日期', type: 'date' },
    ],
  };
  const readOnly = entities => ({
    ...contractOf(entities),
    roles: [{
      id: 'visitor',
      entityPermissions: Object.fromEntries(entities.map(entity => [
        entity.name,
        entity.name === 'Request' ? { create: true, read: false } : { read: true },
      ])),
    }],
  });
  const both = plan.planLanding(readOnly([SUBMISSION, SCHEDULE, PRICING, CATALOGUE]), {
    viewEntities: ['Departure', 'Plan', 'Bean', 'Request'],
  });
  assert.deepEqual(both.heroChips, { entity: 'Bean', mode: 'offers' });

  // Drop the catalogue and the price list is the next offer on display; drop that too and
  // the schedule is. Stated as the ladder rather than as its top rung, because "Bean"
  // alone would also hold on a build that only ever looked at catalogues.
  const noCatalogue = plan.planLanding(readOnly([SUBMISSION, SCHEDULE, PRICING]), {
    viewEntities: ['Departure', 'Plan', 'Request'],
  });
  assert.deepEqual(noCatalogue.heroChips, { entity: 'Plan', mode: 'offers' });
  const scheduleOnly = plan.planLanding(readOnly([SUBMISSION, SCHEDULE]), {
    viewEntities: ['Departure', 'Request'],
  });
  assert.deepEqual(scheduleOnly.heroChips, { entity: 'Departure', mode: 'offers' });
});

test('a one-entity product still gets a body under the fold', { skip }, () => {
  // 141 of 198 ToC packs declare exactly one entity and it is the visitor's own
  // submission, so `contentEntities` is empty and the page was a hero, a destination
  // index, and the end of the document. `collects` is what those pages can honestly show.
  const contract = contractOf([SUBMISSION]);
  const composed = plan.planLanding(contract, { viewEntities: ['Request'] });
  assert.deepEqual(composed.sections.map(section => section.pattern), ['process', 'collects']);
});

test('collects stays out of the hero\'s way on a page that already has a body', { skip }, () => {
  // A page with sections has somewhere better to send the reader, and the field list is
  // not it. The hero no longer carries the same list as pills either (`heroChipsOf`), so
  // this is now the only place a product's field labels appear outside its own form.
  const contract = contractOf([CATALOGUE, PRICING, FAQ, SUBMISSION]);
  const composed = plan.planLanding(contract, { viewEntities: ['Bean', 'Plan', 'Faq'] });
  assert.ok(!composed.sections.some(section => section.pattern === 'collects'));
});

test('an entity the View does not list is still drawn when the View lists only the CTA subject', { skip }, () => {
  // The third fallback, and the one worth arguing for. A real appliance-repair portal
  // declares an offering entity with a photograph and a price, and its home View lists
  // only the work order the visitor files — so the catalogue that is the entire reason a
  // visitor opens the site was never on the page.
  const contract = contractOf([CATALOGUE, SUBMISSION]);
  const composed = plan.planLanding(contract, { viewEntities: ['Request'] });
  assert.ok(composed.sections.some(section => section.entity === 'Bean'));
});

test('widening the net cannot surface an entity the consumer may not read', { skip }, () => {
  // The guard on that third fallback. `Bean` is readable only by staff here, and a
  // landing page that lists it is a data leak dressed as a catalogue.
  const contract = {
    ...contractOf([CATALOGUE, SUBMISSION]),
    roles: [{ id: 'visitor', entityPermissions: { Request: { create: true, read: true } } }],
  };
  const composed = plan.planLanding(contract, { viewEntities: ['Request'] });
  assert.ok(!composed.sections.some(section => section.entity === 'Bean'));
});

test('a composed View\'s own regions win over the entities it names', { skip }, () => {
  // 「热门房型」 rather than 「房型」 is the page's editorial content and the plan must not
  // overwrite it. Regions naming no entity are containers for other regions and draw
  // nothing.
  const contract = contractOf([CATALOGUE, PRICING, SUBMISSION]);
  const composed = plan.planLanding(contract, {
    viewEntities: ['Bean', 'Plan'],
    regions: [
      { id: 'wrap', entity: null, title: null },
      { id: 'featured', entity: 'Bean', title: '本周精选' },
    ],
  });
  const catalogue = composed.sections.find(section => section.pattern === 'catalogue');
  assert.equal(catalogue.title, '本周精选');
  assert.equal(catalogue.key, 'featured');
  assert.ok(!composed.sections.some(section => section.pattern === 'pricing'),
    'a View that states its composition states all of it');
});

test('composing a landing page costs microseconds, which is why it is done at render time', { skip }, () => {
  // The property the whole approach rests on: no model call, no build step, no cache.
  // Measured in-browser on three generated products at 0.006–0.014 ms against a
  // DOMContentLoaded of 612–814 ms. The bound here is loose on purpose — it exists to
  // catch a rule that starts walking records or the whole contract per section, not to
  // pin a number that varies with the machine running it.
  const contract = contractOf([CATALOGUE, PRICING, FAQ, SUBMISSION]);
  const input = { viewEntities: ['Bean', 'Plan', 'Faq'] };
  for (let i = 0; i < 200; i += 1) plan.planLanding(contract, input);
  const started = process.hrtime.bigint();
  for (let i = 0; i < 2000; i += 1) plan.planLanding(contract, input);
  const perCall = Number(process.hrtime.bigint() - started) / 2000 / 1e6;
  assert.ok(perCall < 1, `planLanding took ${perCall.toFixed(4)}ms per call`);
});

// ---------------------------------------------------------------------------
// The renderer side. These three rules live in TSX and a hook, so they are asserted
// against the source the way the rest of this suite's renderer rules are — but each is
// written against the *mechanism* rather than against a class string, so a later edit to
// the spacing scale or the nav's own layout does not turn them red without changing what
// they guard.
// ---------------------------------------------------------------------------

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const structure = name =>
  readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');

test('the ToC header row is capped and guttered exactly like the page body', async () => {
  // Measured in the compiled render at three widths: the brand sat at x=32 while every
  // heading under it sat at x=176, so the product's own name was the one thing on the
  // page not lining up with the page. The fix has to be a shared *cap*, not a copied
  // number — a header that hardcodes `max-w-6xl` today and a body that changes tomorrow
  // is the same defect with an extra step.
  const system = await structure('design-system.ts');
  const band = /LANDING_BAND = ([\s\S]*?);\n/u.exec(system)?.[1] ?? '';
  const header = /SHELL_HEADER_TOC = ([\s\S]*?);\n/u.exec(system)?.[1] ?? '';
  assert.ok(band && header, 'both constants must exist for the rule to be statable');

  const cap = /max-w-\w+/u.exec(band)?.[0];
  assert.ok(cap, 'the body band has to state a reading-width cap');
  assert.ok(header.includes(cap), `the header row must carry the body's own cap (${cap})`);

  // The gutters too: a matching cap under mismatched padding still misaligns, and the
  // padding here is the pack's own spacing token with a floor under it.
  for (const gutter of band.match(/px-\[[^\]]+\]/gu) ?? []) {
    assert.ok(header.includes(gutter), `the header row must carry the body gutter ${gutter}`);
  }

  // …and the tint stays full-bleed, which is why this is two elements and not one: a
  // header that is merely capped paints a floating bar with the page showing either side.
  assert.match(system, /SHELL_HEADER_TOC_BAR = /u,
    'the full-bleed band and the capped row inside it are separate elements');
  const shell = await readFile(path.join(ROOT, 'scripts/render-app.mjs'), 'utf8');
  assert.match(shell, /<header className=\{SHELL_HEADER_TOC_BAR\}>\s*(?:\{\/\*[\s\S]*?\*\/\}\s*)?<div className=\{SHELL_HEADER_TOC\}>/u,
    'the capped row has to be nested inside the full-bleed band');
});

test('a journey rail wraps at 390 instead of laying every step in one row', async () => {
  // A six-state lifecycle in a six-column grid gives each step 52px at 390, which is not
  // a step label in any language. Each rail width declares its own base column count and
  // widens with the viewport; only the three-step rail may stay single-row, because three
  // across 390 is 108px each and still reads.
  const code = await structure('toc-landing-view.tsx');
  const table = /STEP_COLUMNS[^=]*= \{([\s\S]*?)\n\};/u.exec(code)?.[1];
  assert.ok(table, 'the rail must state its columns per step count in one place');
  for (const [, count, classes] of table.matchAll(/(\d+): '([^']+)'/gu)) {
    if (Number(count) <= 3) continue;
    assert.match(
      classes, /(^|\s)grid-cols-\d/u,
      `a ${count}-step rail with no unprefixed column count is ${count} columns wide at 390px`,
    );
  }
});

test('the hero never points its call to action at a View the visitor may not read', async () => {
  // The CTA opened 无权访问. `findBrowseView` returns a List over the primary entity, and
  // a consumer product routinely grants `create: true, read: false` on the very entity
  // the hero is about — the visitor submits a request and must not read anyone else's.
  // The submit destination is unaffected: creating is what they are permitted to do.
  const code = await structure('toc-landing-view.tsx');
  const stripped = code.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
  assert.match(
    stripped,
    /primaryPermissions\.canRead\s*\n?\s*\?\s*findBrowseView\(/u,
    'the browse destination must be gated on the read grant it needs',
  );
  // And the directory below must not repeat what the hero already offers.
  assert.match(stripped, /<DirectorySection\s+viewId=\{view\.id\}\s+exclude=\{heroDestinations\}/u,
    'a destination the hero already links is a duplicate card in the index below');
  // And an entity a section above already drew is a duplicate for the same reason: the
  // index is for what the page has not shown yet.
  assert.match(stripped, /excludeEntities=\{sectionEntities\}/u,
    'the index must not re-list an entity a catalogue section already drew');
});

test('a catalogue card carries the attributes a shopper compares on, not only a blurb the seeder never writes', { skip }, () => {
  // The card had one slot besides its title and it was reserved for prose — a `longText`
  // the fixture generator is deliberately built never to invent. Measured on a derived
  // pet-boarding contract: `nightlyPrice`, `capacity` and `petSize` carried real values on
  // every record, `description` carried none, and the landing page rendered a photograph
  // with a name under it. The request that built the product had asked for those three
  // fields by name.
  const { cardFactFields, CARD_FACT_LIMIT } = plan;
  const fields = [
    { name: 'name', label: '房型名称', type: 'text' },
    { name: 'photo', label: '房型照片', type: 'image' },
    { name: 'nightlyPrice', label: '每晚价格', type: 'currency' },
    { name: 'capacity', label: '可住数量', type: 'number' },
    { name: 'petSize', label: '适合体型', type: 'status' },
    { name: 'description', label: '房型说明', type: 'longText' },
    { name: 'roomType', label: '关联房型', type: 'relation' },
    { name: 'status', label: '状态', type: 'status' },
    { name: 'tenantId', label: '租户', type: 'text' },
  ];
  const picked = cardFactFields(fields, 'name', 'description').map(field => field.name);

  // Money first: a price is what a shopper looks for. Then the closed set that classifies
  // the row, then the measurement. Order is by type, never by the order the contract
  // happens to declare — `capacity` is declared before `petSize` and ranks after it.
  assert.deepEqual(picked, ['nightlyPrice', 'petSize', 'capacity']);

  // The four exclusions, each for its own reason, asserted by name rather than by count:
  // a count stays true when the right number of wrong fields survives.
  assert.ok(!picked.includes('name'), 'the primary field is already the card title');
  assert.ok(!picked.includes('photo'), 'the picture is the card media band, not a spec line');
  assert.ok(!picked.includes('description'), 'the blurb has its own slot and is clamped prose');
  assert.ok(!picked.includes('roomType'), 'a relation on a landing card prints an id');
  // A field *named* status is the lifecycle and is internal; a field *typed* status is a
  // closed set that classifies the goods. The asymmetry is the point.
  assert.ok(!picked.includes('status'), 'the lifecycle column does not belong on a shop window');
  assert.ok(picked.includes('petSize'), 'a closed set that classifies the goods does belong');
  assert.ok(!picked.includes('tenantId'), 'system columns are not product attributes');

  assert.ok(picked.length <= CARD_FACT_LIMIT,
    'cards in one row keep their titles on one baseline only if the fact list is capped');

  // And an entity with nothing rankable offers nothing rather than falling back to
  // whatever is left: an empty list is what lets the card render no `CardContent` at all.
  assert.deepEqual(
    cardFactFields([{ name: 'title', label: '标题', type: 'text' },
      { name: 'body', label: '正文', type: 'longText' }], 'title', 'body'),
    [],
  );
});

test('a catalogue card describes with prose or not at all, and never with a bare value', async () => {
  // The blurb used to fall back to "any field that is not an image", then to "any field
  // at all", which is a value with its label taken off: a 包间 declaring no prose printed
  // 「1」 under its name, and 10 of the corpus's 283 ToC entities put a `relation` there —
  // a record id where a sentence should be. `CardFacts` draws those same fields with
  // their labels, so the fallback now costs information rather than adding it.
  const code = await structure('toc-landing-view.tsx');
  const stripped = code.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
  const blurb = /const blurb = ([\s\S]*?);\n/u.exec(stripped)?.[1];
  assert.ok(blurb, 'the card still has to choose a description field somewhere');
  // One `find`, over the prose types, and nothing after it but the null.
  assert.equal(
    (blurb.match(/fields\.find\(/gu) ?? []).length, 1,
    'a second finder is the fallback this test exists to keep out',
  );
  assert.match(blurb, /longtext[\s\S]*richtext[\s\S]*textarea[\s\S]*markdown/u,
    'the one finder must be the prose-typed one');
  assert.match(blurb, /\?\?\s*null/u, 'an entity with no prose has no description, not a value');

  // And the facts row is what catches what the blurb no longer takes.
  assert.match(stripped, /<CardFacts\s+record=\{record\}\s+fields=\{facts\}\s*\/>/u,
    'the labelled row has to be rendered, or the fields the blurb dropped are simply gone');
});
