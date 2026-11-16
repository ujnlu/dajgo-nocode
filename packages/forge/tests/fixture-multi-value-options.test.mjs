import assert from 'node:assert/strict';
import test from 'node:test';

import { fixtureProblems, reportedProblems } from '../scripts/fixtures.mjs';

// Reported from a Mac run. Every value in this fixture is declared, and `forge fixtures
// --apply` refused it twelve times over with sentences that contradict themselves:
//   MenuItem.allergens="无" is outside its declared options (花生|…|无)
// `allowed.has(["无"])` is false because Set membership on an array is by identity, and
// the message interpolated that same array into `"${value}"`, which renders as `无`.
const MENU_ITEM = [{
  entity: 'MenuItem',
  identityField: 'name',
  fields: [
    { name: 'name', type: 'text' },
    {
      name: 'tags',
      type: 'multiSelect',
      options: ['招牌', '素食', '辣', '新品', '热销', '限时'].map(value => ({ value })),
    },
    {
      name: 'allergens',
      type: 'multiSelect',
      options: ['花生', '坚果', '乳制品', '鸡蛋', '海鲜', '麸质', '大豆', '无'].map(value => ({ value })),
    },
  ],
}];

test('a multi-value field is checked member by member, not as a list', () => {
  const problems = fixtureProblems({
    entities: [{
      entity: 'MenuItem',
      records: [
        { name: '梅香烟熏鸭胸', tags: ['招牌', '热销'], allergens: ['无'] },
        { name: '酒酿黄鱼', tags: ['招牌', '限时'], allergens: ['海鲜'] },
        { name: '素烧狮子头', tags: ['素食', '新品'], allergens: ['大豆'] },
        { name: '桂花米糕', tags: ['热销'], allergens: ['麸质'] },
      ],
    }],
  }, MENU_ITEM);
  assert.deepEqual(problems, [], `a legal fixture must apply:\n${problems.join('\n')}`);
});

test('a member that is genuinely undeclared is still named, and only that member', () => {
  const problems = fixtureProblems({
    entities: [{
      entity: 'MenuItem',
      records: [{ name: '梅香烟熏鸭胸', tags: ['招牌', '主厨精选'], allergens: ['无'] }],
    }],
  }, MENU_ITEM);
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0], /MenuItem\.tags="主厨精选" is outside its declared options/u);
  // Not the whole list, and not the members that were fine.
  assert.doesNotMatch(problems[0], /招牌"/u);
});

// A contract that omits `type` on a multi-value field is common, so list-ness is read
// off the value. Deciding it from the declared type would turn today's false refusal
// into a differently-worded one.
test('an untyped multi-value field is read from the value it holds', () => {
  const untyped = [{
    entity: 'MenuItem',
    identityField: 'name',
    fields: [
      { name: 'name', type: 'text' },
      { name: 'tags', options: [{ value: '招牌' }, { value: '热销' }] },
    ],
  }];
  assert.deepEqual(
    fixtureProblems({ entities: [{ entity: 'MenuItem', records: [{ name: '鸭胸', tags: ['招牌', '热销'] }] }] }, untyped),
    [],
  );
});

test('a scalar closed set is unchanged', () => {
  const scalar = [{
    entity: 'MenuItem',
    identityField: 'name',
    fields: [{ name: 'name', type: 'text' }, { name: 'status', type: 'status', options: [{ value: '在售' }] }],
  }];
  assert.deepEqual(
    fixtureProblems({ entities: [{ entity: 'MenuItem', records: [{ name: '鸭胸', status: '在售' }] }] }, scalar),
    [],
  );
  const bad = fixtureProblems(
    { entities: [{ entity: 'MenuItem', records: [{ name: '鸭胸', status: '下架' }] }] }, scalar,
  );
  assert.equal(bad.length, 1);
  assert.match(bad[0], /MenuItem\.status="下架" is outside its declared options \(在售\)/u);
});

// The messages carry no record identity, so six records with one bad field produced six
// indistinguishable copies — and the cap is twelve, so a payload that read as twelve
// problems was two problems and ten repeats.
test('repeats are collapsed and whatever the cap cut is counted, not dropped in silence', () => {
  const repeated = Array.from({ length: 6 }, () => 'MenuItem.tags="主厨精选" is outside its declared options (招牌)');
  assert.deepEqual(reportedProblems(repeated, 12), {
    problems: ['MenuItem.tags="主厨精选" is outside its declared options (招牌)'],
  });

  const many = Array.from({ length: 15 }, (_, index) => `problem ${index}`);
  const capped = reportedProblems(many, 12);
  assert.equal(capped.problems.length, 12);
  assert.equal(capped.omitted, 3, 'a cap that says nothing reads as "that is all of them"');
});

// The refusal is right — an entity that ships empty has to say why — but the author was
// left to find the payload shape themselves.
test('the empty-state refusal names where the reason goes', () => {
  const problems = fixtureProblems({
    entities: [{ entity: 'TableReservation', mode: 'empty-state', records: [] }],
  }, [{ entity: 'TableReservation', identityField: 'name', mode: 'empty-state', fields: [] }]);
  const unexplained = problems.filter(problem => /needs a `reason`/u.test(problem));
  assert.equal(unexplained.length, 1, problems.join('\n'));
  assert.match(unexplained[0], /"mode":"empty-state","reason":"<why>"/u);
  assert.match(unexplained[0], /TableReservation/u);
});
