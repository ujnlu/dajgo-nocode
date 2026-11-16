// 按记录名选图:实体级的标签只知道「这是一张菜品表」,于是 冰镇酸梅汤 配了烤串、金牌佛跳墙
// 配了沙拉 —— 用户看一眼就说「走的兜底图」。记录级的标签读记录自己的名字。
import assert from 'node:assert/strict';
import test from 'node:test';
import { RECORD_PHOTO_TAGS, allPhotoIds, recordPhotosFor } from '../scripts/photo-library.mjs';
import { valueForField } from '../scripts/fixtures.mjs';

test('a record name picks its own subject; the compound head wins, the longer key wins a tie', () => {
  const subject = name => recordPhotosFor(name)?.subject ?? null;
  assert.equal(subject('蒜蓉粉丝蒸扇贝'), 'seafood', '扇贝 is the head, not 粉丝');
  assert.equal(subject('清蒸东星斑'), 'seafood');
  assert.equal(subject('金牌佛跳墙'), 'soup');
  assert.equal(subject('蟹粉狮子头'), 'meat', '狮子头 is the head, not 蟹');
  assert.equal(subject('冰镇酸梅汤'), 'drink', '酸梅汤 beats 汤 at the same end');
  assert.equal(subject('口水鸡'), 'poultry');
  assert.equal(subject('牛肉拉面'), 'noodles');
  assert.equal(subject('凉拌黄瓜'), 'cold');
  assert.equal(subject('Grilled Salmon'), 'seafood', 'the head of an English compound is its last word too');
  assert.equal(subject('张三'), null, 'a name that says nothing falls back to the entity');
  assert.equal(subject(''), null);
});

test('every record-subject photo is a distinct verified id and reaches allPhotoIds for precompute to re-check', () => {
  const ids = RECORD_PHOTO_TAGS.flatMap(tag => tag.photos);
  for (const id of ids) assert.match(id, /^photo-\d{10,13}-[0-9a-f]{12}$/u, id);
  const all = new Set(allPhotoIds());
  for (const id of ids) assert.ok(all.has(id), `${id} must be verified with the rest`);
  for (const tag of RECORD_PHOTO_TAGS) assert.ok(tag.photos.length >= 3, `${tag.subject} needs at least three photographs`);
});

test('fixtures give a dish its own subject photograph, two dishes of one subject different ones, and an unmatched name the entity pool', () => {
  const field = { name: 'photo', label: '图片', type: 'image', ownerEntity: 'MenuItem', ownerLabel: '菜品', productText: '餐饮门店管理' };
  const url = (identity, index) => String(valueForField(field, index, true, new Map(), identity, 0));
  const id = value => /images\.unsplash\.com\/(photo-[^?]+)/u.exec(value)?.[1];
  const drinkIds = new Set(RECORD_PHOTO_TAGS.find(tag => tag.subject === 'drink').photos);
  const seafoodIds = new Set(RECORD_PHOTO_TAGS.find(tag => tag.subject === 'seafood').photos);
  const scallop = url('蒜蓉粉丝蒸扇贝', 0);
  const grouper = url('清蒸东星斑', 1);
  const plum = url('冰镇酸梅汤', 6);
  assert.ok(seafoodIds.has(id(scallop)), `${scallop} should be seafood`);
  assert.ok(seafoodIds.has(id(grouper)), `${grouper} should be seafood`);
  assert.notEqual(id(scallop), id(grouper), 'two seafood dishes do not share a picture');
  assert.ok(drinkIds.has(id(plum)), `${plum} should be a drink`);
  // 名字说不出主题的,照旧走实体池(菜品 → 食物照)。
  const plain = url('招牌', 2);
  assert.match(plain, /^https:\/\/images\.unsplash\.com\/photo-/u);
  assert.ok(!drinkIds.has(id(plain)) && !seafoodIds.has(id(plain)));
  // 只有**显式给定的池子**关掉记录级(那是调用方在自己排照片)。`photoStart` 不关 —— 它是同一个
  // 池子被几个实体共用时的发牌游标,而记录级用的是另一个池子。这条钉反过一版:`dealPhotoStarts`
  // 给每个 image 字段都发 start,于是记录级在真实流水线上一次都没跑过(实测 restaurant2:
  // 酥皮虾多士 拿到的是实体池的第一张,不是海鲜)。
  const dealt = url('冰镇酸梅汤', 0);
  assert.ok(drinkIds.has(id(dealt)));
  const started = String(valueForField({ ...field, photoStart: 0 }, 0, true, new Map(), '冰镇酸梅汤', 0));
  assert.ok(drinkIds.has(id(started)), 'photoStart 不该把记录级关掉');
  // 非空的实体池不挡记录级 —— 它只有一个来源(计划阶段按实体算的那一池),而记录名要盖过的
  // 正是它。这条钉反过两版,每一版都让这条路在真实流水线上一次都没跑。
  const pooled = String(valueForField({ ...field, photoPool: ['photo-1111111111-aaaaaaaaaaaa'] }, 0, true, new Map(), '冰镇酸梅汤', 0));
  assert.ok(drinkIds.has(id(pooled)), '实体池不该盖过记录自己的名字');
  // 空池子仍然说了算:那是「这里不该有照片」,比记录名更靠前。
  assert.equal(valueForField({ ...field, photoPool: [] }, 0, true, new Map(), '冰镇酸梅汤', 0), null);
});
