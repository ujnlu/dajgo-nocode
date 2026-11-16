// 「拿这条记录能开始什么」——判据全来自契约,没有新键。
import assert from 'node:assert/strict';
import test from 'node:test';
import { startFromRecordView } from '../template-fragment/structures/view-destinations.ts';

const views = [
  { id: 'artwork-gallery', title: '作品目录', entities: ['TattooArtwork'], actions: ['create', 'update'] },
  { id: 'artwork-detail', title: '作品详情', entities: ['TattooArtwork'], actions: ['update'] },
  { id: 'simulator', title: '模拟与预约', entities: ['Composition'], actions: ['create'] },
  { id: 'composition-detail', title: '构图详情', entities: ['Composition'], actions: ['update'] },
];
const reachesAll = () => true;
const mayCreateAll = () => true;
const KIND = { 'artwork-gallery': 'Gallery', 'artwork-detail': 'Detail', simulator: 'Form', 'composition-gallery': 'Gallery' };
const kindOf = id => KIND[id];

test('一件作品指向那个能用它新建构图的 View', () => {
  const found = startFromRecordView(views, {
    entity: 'TattooArtwork', dependents: ['Composition'], reaches: reachesAll, mayCreate: mayCreateAll, kindOf,
  });
  assert.equal(found?.id, 'simulator');
});

test('没有 create 的 View 不是「开始」的地方 —— 详情页只是另一种看', () => {
  const readOnly = views.map(v => (v.id === 'simulator' ? { ...v, actions: ['update'] } : v));
  assert.equal(startFromRecordView(readOnly, {
    entity: 'TattooArtwork', dependents: ['Composition'], reaches: reachesAll, mayCreate: mayCreateAll, kindOf,
  }), null);
});

test('这个角色到不了的 View 不offer —— 和 ViewNav 用同一个可达判据', () => {
  assert.equal(startFromRecordView(views, {
    entity: 'TattooArtwork', dependents: ['Composition'], reaches: id => id !== 'simulator' && id !== 'composition-gallery', mayCreate: mayCreateAll, kindOf,
  }), null);
});

test('没有实体必填指向它时,不发明一条路', () => {
  assert.equal(startFromRecordView(views, {
    entity: 'ScheduleSlot', dependents: [], reaches: reachesAll, mayCreate: mayCreateAll, kindOf,
  }), null);
});

test('不把人送回他已经在的那一页', () => {
  assert.equal(startFromRecordView(views, {
    entity: 'TattooArtwork', dependents: ['Composition'], reaches: reachesAll, mayCreate: mayCreateAll, kindOf, currentViewId: 'simulator', 
  }), null);
});

test('到得了不等于建得了 —— 没有 create 授权就不 offer', () => {
  assert.equal(startFromRecordView(views, {
    entity: 'TattooArtwork', dependents: ['Composition'],
    reaches: reachesAll, mayCreate: () => false, kindOf,
  }), null);
});

test('专门做这件事的那一页优先于浏览面', () => {
  // 两个都声明 create,Gallery 排在前面;仍要选 Form。
  const both = [
    { id: 'composition-gallery', title: '构图', entities: ['Composition'], actions: ['create'] },
    { id: 'simulator', title: '模拟与预约', entities: ['Composition'], actions: ['create'] },
  ];
  assert.equal(startFromRecordView(both, {
    entity: 'TattooArtwork', dependents: ['Composition'],
    reaches: reachesAll, mayCreate: mayCreateAll, kindOf,
  })?.id, 'simulator');
});
