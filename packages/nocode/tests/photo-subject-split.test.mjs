import test from 'node:test';
import assert from 'node:assert/strict';
import { PHOTO_TAGS, NEUTRAL_PHOTOS, photosFor } from '../scripts/photo-library.mjs';

// The delivered 海淀法拍房 site illustrated a residential auction with tropical hotel
// suites, reported as 「配图与业务完全无关」. The cause was one substring: `房` was a key of
// the lodging tag, so every 房源 / 房产 / 法拍房 entity in the corpus resolved to a resort
// bedroom. Property and lodging are two subjects and now two tags.
test('a property listing gets property, and a hotel room still gets a room', () => {
  for (const hay of ['房源 Property 图片', '房源 RentalProperty 封面图', '法拍房 AuctionListing 房源照片',
    '住宅 Residence 户型图', '楼盘 Development 实景图']) {
    const answer = photosFor(hay, '海淀法拍房信息平台');
    assert.equal(answer.tier, 'entity', `${hay} did not match on its own subject`);
    assert.notEqual(answer.matched, '房', 'the bare substring is what sent property into lodging');
  }
  const lodging = photosFor('客房 Room 图片', '城市酒店管理系统');
  const property = photosFor('房源 Property 图片', '房产管理');
  assert.equal(lodging.photos.some(id => property.photos.includes(id)), false,
    'the two subjects share a photograph, which is the blend this split exists to undo');
});

// Every pool has to reach the corpus's longest lifecycle on its own: forge fails a blank
// image, fails a repeated one, and refuses to seed fewer records to cover fewer states, so
// supply is the only movable term. `photoPoolForCount` tops a short tag up from
// NEUTRAL_PHOTOS and skips ids the tag already holds — so an id counted in both pools
// shortens one of them silently.
test('every pool is as long as it reads, and no id is counted in two of them', () => {
  const seen = new Map();
  for (const tag of PHOTO_TAGS) {
    assert.ok(tag.photos.length >= 3, `${tag.keys[0]} carries ${tag.photos.length} photographs`);
    for (const id of tag.photos) {
      assert.equal(seen.has(id), false, `${id} is in both ${seen.get(id)} and ${tag.keys[0]}`);
      seen.set(id, tag.keys[0]);
    }
  }
  for (const id of NEUTRAL_PHOTOS) {
    assert.equal(seen.has(id), false, `${id} is both a themed photograph and a neutral texture`);
  }
  assert.ok(NEUTRAL_PHOTOS.length >= 7,
    `an untagged entity's whole supply is this pool; the corpus's longest lifecycle needs 7, it has ${NEUTRAL_PHOTOS.length}`);
  // The two subjects that carry a whole product's catalogue reach it without padding.
  for (const keys of [['房源'], ['客房']]) {
    const tag = PHOTO_TAGS.find(candidate => candidate.keys.includes(keys[0]));
    assert.ok(tag && tag.photos.length >= 7,
      `${keys[0]} is a catalogue subject and pads with a texture at ${tag?.photos.length} photographs`);
  }
});

// Three deliveries reported the same photograph — 「这个是房源图片？」, 「有图还给错了」,
// 「里面的配图这么恶心吗」 — and each fix moved the routing rather than the picture, so each
// one arrived back at index 0 of this pool: a rainbow gradient. The pool's own comment had
// already ruled saturated gradients out ("one that shouts is a wrong answer given loudly")
// while four of its seven entries were exactly that, so the rule was true and unenforced.
// This is the enforcement: the named ids by id, because a texture is not something an
// assertion can look at, and the four that were scored are what a regression would restore.
test('the pool that means "no photograph of this" holds nothing that shouts', () => {
  const scored = {
    'photo-1550859492-d5da9d8e45f3': 'a rainbow wash, 「彩虹渐变」, three deliveries',
    'photo-1557682224-5b8590cd9ec5': 'a saturated red-to-amber gradient from the same set',
    'photo-1557682250-33bd709cbe85': 'a saturated blue-to-magenta gradient from the same set',
    'photo-1554755229-ca4470e07232': 'the pink stone slab scored beside the rainbow',
  };
  for (const [id, why] of Object.entries(scored)) {
    assert.equal(NEUTRAL_PHOTOS.includes(id), false, `${id} is back in the neutral pool — ${why}`);
    assert.equal(PHOTO_TAGS.some(tag => tag.photos.includes(id)), false,
      `${id} moved into a tag, where it would be a claim about a subject rather than a quiet fallback`);
  }
});

// The picture loop fills image slots forge left blank, and there is one kind of blank it
// must not fill: an entity whose rows came off an attachment that has no column for the
// field. `ExpenseRecord.imageImport` on a 办公费用 console was the measured one — 2194
// imported expense lines, an image field the payload invented out of a sentence about
// uploading, and seven stock photographs dealt across all of them.
test('an image field no imported row fills is left for the gate, not dealt photographs', async () => {
  const { imageFieldsWithoutSource } = await import('../scripts/fixtures.mjs');
  const fields = [{ name: 'imageImport', type: 'image' }];
  const rows = values => values.map((value, index) => ({ name: `费用 ${index + 1}`, imageImport: value }));

  // No column behind it: every imported row is empty.
  assert.deepEqual(
    imageFieldsWithoutSource({ source: 'imported', records: rows(['', '', '']) }, fields).map(f => f.name),
    ['imageImport'],
  );
  // The unresolved marker is an absence too, not an answer.
  assert.deepEqual(
    imageFieldsWithoutSource({ source: 'imported', records: rows(['待补充', '待补充']) }, fields).map(f => f.name),
    ['imageImport'],
  );
  // One row filled means the attachment does have the column, and the rest are gaps the
  // loop may close.
  assert.deepEqual(
    imageFieldsWithoutSource({ source: 'imported', records: rows(['/a.jpg', '', '']) }, fields),
    [],
  );
  // The pre-seeded resource this loop exists for: blank because forge has no photo
  // library, not because the data lacks a column. Never withheld.
  assert.deepEqual(
    imageFieldsWithoutSource({ records: rows(['', '', '']) }, fields),
    [],
  );
  assert.deepEqual(
    imageFieldsWithoutSource({ source: 'ai-authored', records: rows(['', '']) }, fields),
    [],
  );
});

// 图片和租户各有一个「补 forge 留白」的循环,而缺口不是这两个族 —— 是这个**实体**。
//
// 一个 forge 预播种的实体不在 fixtures 的请求里,所以 `fixtures.mjs` 的取值循环从不跑到它,
// 契约给它声明的字段里除了 bootstrap 认得的那几个之外**每一列在每一行上都是空的**。实测:
// 38 实体的酒店后台里 `KnowledgeAsset` 声明 18 个字段、4 条 bootstrap 记录只带 7 个键,
// 缺的十一列里两列(活动主题、办公文档名称)是 `knowledge-marketing` / `knowledge-document`
// 声明的列 —— 两页都在每一行上画一个有表头的空格。
test('forge 一个值都没写过的列才补,写过的不发表第二意见', async () => {
  const { columnsForgeLeftBlank } = await import('../scripts/fixtures.mjs');
  const fields = [
    { name: 'title', type: 'text' },
    { name: 'topic', type: 'text' },
    { name: 'cover', type: 'image' },
    { name: 'tenant', type: 'text' },
  ];
  const named = list => list.map(field => field.name);

  // 每一行都空 —— 这一列谁都没答过。
  assert.deepEqual(
    named(columnsForgeLeftBlank([{ title: 'a' }, { title: 'b' }], fields)),
    ['topic'],
  );
  // 有一行有值就说明 forge 答过了,剩下的空格是它的答案的一部分,不是这里的事。
  assert.deepEqual(
    named(columnsForgeLeftBlank([{ title: 'a', topic: '春季营销' }, { title: 'b' }], fields)),
    [],
  );
  // 空白串和缺键一样是「没答」。
  assert.deepEqual(
    named(columnsForgeLeftBlank([{ title: 'a', topic: '  ' }, { title: 'b', topic: '' }], fields)),
    ['topic'],
  );
  // 图片和租户各自有循环,这里不抢。
  assert.equal(named(columnsForgeLeftBlank([{ title: 'a' }], fields)).includes('cover'), false);
  assert.equal(named(columnsForgeLeftBlank([{ title: 'a' }], fields)).includes('tenant'), false);
  // 没有行就没有列可补。
  assert.deepEqual(columnsForgeLeftBlank([], fields), []);
});

// …而这一条驱动的是**真正跑的那段**,不只是它的判据。
//
// `planFixtures` 要一个 scaffold 过的运行根,所以没有任何测试跑得到它的循环体 —— 上一次把
// 判据抽出来时顺手删掉了循环里的 `const declared`,后面几行还在用它:判据的单测全绿、1,592
// 条测试全绿,`nocode fixtures` 一跑就 `ReferenceError: declared is not defined`。整段抽成
// `fillColumnsForgeLeftBlank` 之后,同类错误会被这条测试执行到。
test('补白算得出值,并且锚在这条记录自己的标识上', async () => {
  const { fillColumnsForgeLeftBlank } = await import('../scripts/fixtures.mjs');
  const declared = [
    { name: 'assetName', label: '资产名称', type: 'text' },
    { name: 'topic', label: '活动主题', type: 'text' },
    { name: 'docName', label: '办公文档名称', type: 'text' },
  ];
  const entry = {
    entity: 'KnowledgeAsset',
    identityField: 'assetName',
    records: [{ assetName: 'knowledgeasset-01' }, { assetName: 'knowledgeasset-02' }],
  };
  const patch = fillColumnsForgeLeftBlank(entry, entry.records, declared, {
    entityLabel: '营销知识资产',
  });
  assert.ok(patch, '两列全空,应该补得出来');
  assert.equal(patch.columns, 2);
  for (const record of patch.records) {
    for (const key of ['topic', 'docName']) {
      assert.ok(typeof record[key] === 'string' && record[key].trim() !== '',
        `${key} 应该有值,拿到的是 ${JSON.stringify(record[key])}`);
    }
    // forge 写过的那一列不能被改写 —— 这里不对它发表第二意见。
    assert.match(record.assetName, /^knowledgeasset-0[12]$/u);
  }
  // 一列都不空时什么都不做,调用方靠 undefined 判断跳过。
  assert.equal(
    fillColumnsForgeLeftBlank(entry, [{ assetName: 'a', topic: 't', docName: 'd' }], declared, {}),
    undefined,
  );
  assert.equal(fillColumnsForgeLeftBlank(entry, [], declared, {}), undefined);
});
