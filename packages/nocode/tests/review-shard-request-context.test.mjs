import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewShards } from '../scripts/fixtures.mjs';

// 分片是「不带契约、不带别的分片也能单独审」的 —— 这正是拆分审校能并行的原因，也正是审校方
// 从来不知道请求说过什么的原因。于是它编。实测一份品牌站请求，记录的名字全写在请求里：
// 「两家酒吧（分别位于 Achimota 和 Ashiama）」、「Family Affairs Album」、
// 「Audiomack、YouTube、Spotify、Boomplay、Apple Music」。只拿着 PlatformLink.json 的审校方
// 会写两个像模像样的平台名，而点名了这些名词的验收场景一条都过不了。
const request = `# Asus Empire 个人品牌网站
- **专辑**：音乐类别下的专辑，如 Family Affairs Album，用于对歌曲分类。
- **外部平台链接**：Audiomack、YouTube、Spotify、Boomplay、Apple Music 等音乐平台个人资料页链接。
- **分类**：商人类别展示两家酒吧（分别位于 Achimota 和 Ashiama）。
`;
const plan = { fixtures: { entities: [
  { entity: 'Album', identityField: 'title', records: [{ title: '专辑1号' }] },
  { entity: 'PlatformLink', identityField: 'platform', records: [{ platform: '音乐平台1号' }] },
  { entity: 'Venue', identityField: 'name', records: [{ name: '经营场所1号' }] },
] } };
const contract = { entities: [
  { name: 'Album', label: '专辑', fields: [{ name: 'title', label: '专辑名称', type: 'text' }] },
  { name: 'PlatformLink', label: '音乐平台', fields: [{ name: 'platform', label: '平台名称', type: 'text' }] },
  { name: 'Venue', label: '经营场所', fields: [{ name: 'name', label: '场所名称', type: 'text' }] },
] };
const byEntity = source => new Map(reviewShards(plan, contract, source).map(s => [s.entity, s]));

test('a shard carries the request lines that name its own entity', () => {
  const shards = byEntity(request);
  assert.match(shards.get('Album').requestLines.join('\n'), /Family Affairs Album/u);
  const platforms = shards.get('PlatformLink').requestLines.join('\n');
  for (const name of ['Audiomack', 'YouTube', 'Spotify', 'Boomplay', 'Apple Music']) {
    assert.ok(platforms.includes(name), `${name} 没有到审校方手里`);
  }
});

// 匹配是钝的，所以一定有落空的实体 —— 请求写的是「酒吧」，实体标签是「经营场所」。落空时
// `requestPath` 仍在每一张分片上，审校方还知道去哪儿看；这是刻意的下限，不是漏掉的分支。
test('an entity the request words differently still gets pointed at the request', () => {
  const venue = byEntity(request).get('Venue');
  assert.equal(venue.requestLines, undefined, '匹配不到就不要塞一堆不相干的行');
  assert.equal(venue.requestPath, 'forge/user-prompt.md');
});

// 没有请求文本的根（从未 brief 过、或前端清单那条路）照旧出分片，不是拒绝。
test('a root with no request text still produces shards', () => {
  const shards = byEntity('');
  assert.equal(shards.size, 3);
  for (const shard of shards.values()) {
    assert.equal(shard.requestLines, undefined);
    assert.equal(shard.requestPath, 'forge/user-prompt.md');
  }
});
