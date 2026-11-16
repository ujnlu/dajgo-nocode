import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { industryViewPriors } from '../scripts/industry-view-prior.mjs';

test('industry view priors reuse a close entity mapping only when the authored shape can supply it', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'industry-prior-'));
  try {
    await writeFile(path.join(root, 'catalogue.json'), JSON.stringify({
      entities: [{ name: 'Product', label: '商品', fields: [
        { name: 'name', label: '名称', type: 'text' },
        { name: 'cover', label: '商品图片', type: 'image' },
      ] }],
      views: [{ id: 'catalogue', type: 'GalleryView', entities: ['Product'] }],
    }));
    const matching = { name: 'ProductItem', label: '商品', fields: [
      { name: 'name', label: '名称', type: 'text' },
      { name: 'cover', label: '商品图片', type: 'image' },
    ] };
    const withoutImage = { ...matching, name: 'PlainProduct', fields: matching.fields.slice(0, 1) };
    const result = await industryViewPriors([matching, withoutImage], [], { packsRoot: root });
    assert.equal(result.get('ProductItem'), 'GalleryView');
    assert.equal(result.has('PlainProduct'), false, 'a catalogue prior must not create an empty gallery');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('board and calendar priors require lifecycle movement and a semantic date', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'industry-prior-'));
  try {
    await writeFile(path.join(root, 'catalogue.json'), JSON.stringify({
      entities: [
        { name: 'WorkOrder', label: '工单', fields: [{ name: 'status', label: '状态' }] },
        { name: 'Booking', label: '预约', fields: [{ name: 'startsAt', label: '开始时间' }] },
      ],
      views: [
        { id: 'work', type: 'KanbanBoard', entities: ['WorkOrder'] },
        { id: 'calendar', type: 'CalendarView', entities: ['Booking'] },
      ],
    }));
    const work = { name: 'WorkOrder', label: '工单', fields: [{ name: 'status', label: '状态', options: ['new', 'doing', 'done'] }] };
    const booking = { name: 'Booking', label: '预约', fields: [{ name: 'startsAt', label: '开始时间', type: 'datetime' }] };
    const noMovement = await industryViewPriors([work, booking], [], { packsRoot: root });
    assert.equal(noMovement.has('WorkOrder'), false);
    assert.equal(noMovement.get('Booking'), 'CalendarView');
    const moving = await industryViewPriors([work], [{ entity: 'WorkOrder', states: ['new', 'doing', 'done'], transitions: [{ from: 'new', to: 'doing' }] }], { packsRoot: root });
    assert.equal(moving.get('WorkOrder'), 'KanbanBoard');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('one bundled stream provides the same prior as the shards it was built from', async () => {
  // 打包时 416 个分片合成一条 `precomputed/packs.jsonl.gz`（2.44MB -> 1.73MB）。同样的字节，
  // 一条流；这条钉住的是「同样的先验」——读取端换了形态而结论没换。
  const root = await mkdtemp(path.join(os.tmpdir(), 'industry-prior-bundle-'));
  try {
    const shard = {
      pack: 'tob/x',
      entities: [{ name: 'Asset', label: '素材', fields: [{ name: 'file', label: '文件', type: 'file' }] }],
      views: [{ id: 'files', type: 'FileManagerView', entities: ['Asset'] }],
    };
    await writeFile(path.join(root, 'x.json'), JSON.stringify(shard));
    const bundle = path.join(root, 'packs.jsonl.gz');
    await writeFile(bundle, gzipSync(`${JSON.stringify(shard)}\n`));
    const entity = { name: 'AssetFile', label: '素材', fields: [{ name: 'file', label: '文件', type: 'file' }] };
    const fromShards = await industryViewPriors([entity], [], { packsRoot: root });
    const fromBundle = await industryViewPriors([entity], [], { packsRoot: bundle });
    assert.equal(fromShards.get('AssetFile'), 'FileManagerView');
    assert.deepEqual([...fromBundle], [...fromShards]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('packaged gzip shards provide the same prior as source JSON shards', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'industry-prior-'));
  try {
    const bundle = JSON.stringify({
      entities: [{ name: 'Asset', label: '素材', fields: [{ name: 'file', label: '文件', type: 'file' }] }],
      views: [{ id: 'files', type: 'FileManagerView', entities: ['Asset'] }],
    });
    await writeFile(path.join(root, 'catalogue.json.gz'), gzipSync(bundle));
    const entity = { name: 'AssetFile', label: '素材', fields: [{ name: 'file', label: '文件', type: 'file' }] };
    const result = await industryViewPriors([entity], [], { packsRoot: root });
    assert.equal(result.get('AssetFile'), 'FileManagerView');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
