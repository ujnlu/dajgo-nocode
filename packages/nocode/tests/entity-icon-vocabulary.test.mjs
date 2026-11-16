// Which icon a label actually gets, run rather than read.
//
// The icon table's own header says an unmatched entity gets no icon at all, "not a random
// one", because a wrong icon asserts something and the assertion is false. It then
// matched `套餐` as a bare substring of the food row, and `套餐` is four different
// products depending on who is selling it. A generated freediving school titled its
// certification-course page 考证套餐 共 3 条 and drew a knife and fork beside it.
//
// Nothing in this suite could have caught that. Every check on the table was a regular
// expression over `icons.tsx`, and `icons.tsx` imports `lucide-react`, so no test could
// ask it a question. That is why the vocabulary moved into a plain `.ts` module: the
// cases below are labels in, icon names out.
//
// The negative cases are the point. A rule that only ever gets fed 菜品 passes whether or
// not it disambiguates anything, so every non-food 套餐 the corpus actually ships is
// listed by name.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allPacks } from './paths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CAN_LOAD_TS = process.features.typescript === 'strip';
const mod = CAN_LOAD_TS
  ? await import('../template-fragment/structures/icon-vocabulary.ts')
  : {};
const skip = CAN_LOAD_TS ? false : `node ${process.versions.node} cannot load .ts without a flag`;

// Every label in `new-sKills/precomputed/packs` that contains 套餐, read out of the
// corpus on 2026-08-28 rather than imagined: nine entities across nine packs, and not one
// of them is food. This is the whole case against the bare key.
const CORPUS_TAOCAN = [
  ['积分套餐', 'tob/ai-credits-saas-operations, toc/ai-credits-saas-portal'],
  ['旅行套餐', 'tob/booking-platform-admin-operations, toc/booking-platform-admin-portal'],
  ['电价套餐', 'tob/ev-charging-park-operations'],
  ['保洁套餐', 'tob/home-cleaning-booking-operations, toc/home-cleaning-booking-portal'],
  ['通信套餐', 'tob/telecom-service-operations, toc/telecom-service-marketplace'],
];

test('an ambiguous key decides nothing on its own', { skip }, () => {
  // The report that started this: a consumer freediving product, whose 考证套餐 is a
  // diving-certification course bundle.
  assert.equal(mod.entityIconName('考证套餐'), null,
    '考证套餐 is a course package — crossed cutlery asserts it is a meal');

  for (const [label, packs] of CORPUS_TAOCAN) {
    assert.equal(mod.entityIconName(label), null,
      `${label} (${packs}) is not food and must not resolve to UtensilsCrossed`);
  }

  // The bare word, which is the ambiguity with nothing else attached.
  assert.equal(mod.entityIconName('套餐'), null);
});

test('the same key still decides when the label qualifies it', { skip }, () => {
  // What the key was added for, and what must not regress: a restaurant's own combos.
  for (const label of ['菜品套餐', '午餐套餐', '晚餐套餐', '宴会套餐', '餐饮套餐']) {
    assert.equal(mod.entityIconName(label), 'UtensilsCrossed',
      `${label} names food in the rest of the label and should keep the food icon`);
  }
  // The unambiguous keys of that row are untouched by any of this.
  assert.equal(mod.entityIconName('菜品'), 'UtensilsCrossed');
  assert.equal(mod.entityIconName('Menu Item'), 'UtensilsCrossed');
});

// The trap this rule is built around, asserted directly because it is the one way to
// write the rule that looks right and does nothing: 套餐 *contains* 餐, so corroboration
// tested against the whole label is satisfied by the ambiguous key itself.
test('corroboration is read from the label with the key removed', { skip }, () => {
  assert.equal(mod.keyMatchesLabel('考证套餐', '套餐'), false,
    'the 餐 inside 套餐 must not count as evidence that 考证套餐 is food');
  assert.equal(mod.keyMatchesLabel('午餐套餐', '套餐'), true);
  // An unqualified key is unchanged — plain substring containment.
  assert.equal(mod.keyMatchesLabel('客户工单', '工单'), true);
  assert.equal(mod.keyMatchesLabel('客户工单', '发票'), false);
});

// A row unrelated to the ambiguity, so a regression that broke matching outright cannot
// hide behind tests that all expect `null`.
test('the rest of the vocabulary still resolves', { skip }, () => {
  const cases = [
    ['客户工单', 'ClipboardList'], ['会员', 'Users'], ['血袋库存', 'Boxes'],
    ['SLA 里程碑', 'CalendarDays'], ['结算批次', 'CreditCard'], ['发票明细', 'Receipt'],
    ['数据看板', 'TrendingUp'], ['系统设置', 'Settings'], ['审计日志', 'FileText'],
    ['影厅', 'LayoutGrid'],
  ];
  for (const [label, expected] of cases) assert.equal(mod.entityIconName(label), expected, label);
  assert.equal(mod.entityIconName(''), null);
  assert.equal(mod.entityIconName(undefined), null);
  // 潜点, 学员评价, 常见问题: the freediving product's other five entities match nothing,
  // which is the table falling back rather than failing. Pinned so a later widening of
  // the vocabulary is a deliberate edit rather than a surprise.
  assert.equal(mod.entityIconName('潜点'), null);
});

// Every name the vocabulary can return has a component to draw it. The `Record` in
// icons.tsx makes this a type error, and nothing in this package runs `tsc`.
test('icons.tsx binds every name the vocabulary resolves', { skip }, async () => {
  const source = await readFile(
    path.join(ROOT, 'template-fragment/structures/icons.tsx'), 'utf8');
  const bound = source.match(/const ENTITY_ICON_COMPONENTS[^=]*=\s*\{([^}]*)\}/u);
  assert.ok(bound, 'icons.tsx no longer binds names to components');
  const names = new Set(bound[1].split(',').map(part => part.trim()).filter(Boolean));
  for (const row of mod.ENTITY_ICON_ROWS) {
    assert.ok(names.has(row.icon), `icons.tsx has no component for ${row.icon}`);
  }
  // And there is no second table here. A `keys:` row in this file would match labels
  // without ever reaching `keyMatchesLabel`, which is exactly how the bare 套餐 shipped —
  // so the delegation, not just the absence of one word, is what gets asserted.
  assert.match(source, /entityIconName\(/u, 'icons.tsx no longer delegates to the vocabulary');
  assert.doesNotMatch(source, /\bkeys:\s*\[/u,
    'a key table in icons.tsx would bypass the qualifier rule in icon-vocabulary.ts');
});

// The corpus, walked. The cases above name five labels; this one asserts nothing else in
// the catalogue picked up the food icon on a bare 套餐 either — including packs added
// after this test was written.
test('no corpus entity resolves to UtensilsCrossed without naming food', { skip }, async () => {
  // 不再 `.catch(() => [])`：读不到语料要报红。那个吞掉写在「这份 checkout 里没有语料」的
  // 名义下，实际吞掉的是装好的包（分片目录被 `bundlePackShards()` 删了），于是这条在接收方
  // 那里扫 0 个包、报绿。`allPacks()` 两种形状都认，认不出就抛。
  const corpus = await allPacks();
  const wrong = [];
  let scanned = 0;
  for (const pack of corpus) {
    for (const entity of pack.entities ?? []) {
      const label = String(entity?.label ?? '');
      if (!label) continue;
      scanned += 1;
      if (mod.entityIconName(label) !== 'UtensilsCrossed') continue;
      if (!/菜|餐|饭|食|厨|宴|dish|menu|food/iu.test(label.replace(/套餐/gu, ''))) {
        wrong.push(`${label} (${pack.pack})`);
      }
    }
  }
  assert.ok(scanned > 1000, `expected the full catalogue, scanned ${scanned} entities`);
  assert.deepEqual(wrong, [], `these get crossed cutlery and are not food: ${wrong.join(', ')}`);
});
