// 同名两位逝者，两条不同的公开地址。
//
// `memorial.slug.same-name-collision` —— 判词逐字是「创建两位同名逝者时，系统把两个不同的输入
// slug 都改写为相同 slug；共享 URL 始终解析到后一条记录，前一条记录没有可达的独立公开纪念页」，
// 按 major 核心缺陷计 multiplier 0.8。
//
// 根不在 `slugify`：它是一个纯函数，两次拿到「陈美玲」当然给出同一个答案。根在**没人问过这个
// 值要不要唯一**。而 `| slug` 这个管道恰恰是作者在说「这一列是 URL 路径段」，路径段必须落到
// 一条记录上。
//
// 上一轮试过的另一条路是「盖章不覆盖操作员填的值」，那条是错的：`record_created →
// update_record` 同时是**派生列**的机制（`total: '$record.units * $record.rate'` 这类必须覆盖
// 输入），改成不覆盖会让 4 条派生列的测试变红。所以这里不动覆盖语义，只保证盖出来的值互不相同 ——
// 顺带把判词要的那件事也做到了：两条记录各自有一个可达的公开页。

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

process.env.VITEST = '1';
register('../packages/forge/tests/adapter-resolver.mjs', import.meta.url);
const base = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const { domainPlan: plan } = await import(`${base}plan.ts`);
const text = (name, extra = {}) => ({ name, sourceType: 'text', logicalType: 'string', nullable: true, ...extra });

plan.entities = [
  {
    name: 'Deceased',
    primaryField: 'fullName',
    fields: [text('fullName'), text('slug'), text('qrCodeUrl'), text('handWritten')],
  },
];
plan.policies = [{ kind: 'role', id: 'admin', definition: { access: '*' } }];
plan.stateMachines = [];
plan.actions = [];
// 出厂包里数字纪念馆的写法：从姓名盖一个路径段，再把它塞进二维码地址。
plan.workflows = [{
  definition: { enabled: true },
  trigger: { type: 'record_created', entity: 'Deceased' },
  steps: [{
    type: 'update_record',
    values: {
      slug: '{{ $record.fullName | slug }}',
      qrCodeUrl: 'https://api.qrserver.com/v1/create-qr-code/?data={{ $record.slug | urlencode }}',
    },
  }],
}];

const { domainRepository: repo } = await import(`${base}repository.ts`);
const { domainDatabase: db } = await import(`${base}database.ts`);
const { distinctSlug, slugStampedFields } = await import(`${base}workflow-values.ts`);
const admin = { id: 'slug-admin', role: 'admin' };
test.after(() => db.close());

test('同名两位 —— 两个 slug 不相同，两条记录各自可达', () => {
  const first = repo.create('Deceased', { fullName: '陈美玲' }, admin);
  const second = repo.create('Deceased', { fullName: '陈美玲' }, admin);
  // `slugify` 不转写中文（`NOT_WORD` 是 unicode 感知的，CJK 是字母），所以裸名就是「陈美玲」。
  // 这让这个缺陷更直白：两位同名逝者的 slug 逐字相同。
  assert.equal(first.slug, '陈美玲');
  assert.notEqual(second.slug, first.slug, '两位同名逝者拿到了同一个路径段 —— 前一条就没有公开页了');
  assert.equal(second.slug, '陈美玲-2');
  // 判词要的是「前一条记录有可达的独立公开纪念页」。所以按 slug 反查必须各自回到自己那条。
  const bySlug = value => repo.list('Deceased', admin).filter(row => row.slug === value);
  assert.deepEqual(bySlug(first.slug).map(row => row.id), [first.id]);
  assert.deepEqual(bySlug(second.slug).map(row => row.id), [second.id]);
});

test('第三位同名的接着往后排，而不是和第二位撞上', () => {
  const rows = [1, 2, 3].map(() => repo.create('Deceased', { fullName: '林志明' }, admin));
  const slugs = rows.map(row => row.slug);
  assert.equal(new Set(slugs).size, 3, `三条撞在了一起: ${slugs.join(' / ')}`);
});

test('派生列的覆盖语义没有被动 —— 上一轮就是在这里翻车的', () => {
  // `| slug` 那一列照旧覆盖操作员填的值。这不是这次要改的事：改它会把
  // `record_created → update_record` 当派生列用的那些包一起弄坏。这里钉住它**没变**，
  // 免得下一个人以为「不覆盖」是这次顺手做掉的。
  const row = repo.create('Deceased', { fullName: '王大明', slug: 'operator-typed' }, admin);
  assert.notEqual(row.slug, 'operator-typed');
  assert.equal(row.slug, '王大明');
});

test('盖出来的值被塞进另一列的地址时，那一列跟着走的是同一个值', () => {
  const row = repo.create('Deceased', { fullName: '赵敏' }, admin);
  assert.ok(row.qrCodeUrl.includes(encodeURIComponent(row.slug)), row.qrCodeUrl);
});

test('没有 `| slug` 管道的实体一行都不多读', () => {
  // 判据读的是管道而不是列名。一个作者手填的 `slug` 列不该被改写，也不该让这条路去读表。
  assert.deepEqual(slugStampedFields([{
    definition: {},
    trigger: { type: 'record_created', entity: 'Deceased' },
    steps: [{ type: 'update_record', values: { slug: '手工填写' } }],
  }], 'Deceased'), []);
  // 只认 `record_created`：改名时把别人的链接顺手改掉比让这次编辑生效更糟。
  assert.deepEqual(slugStampedFields([{
    definition: {},
    trigger: { type: 'record_updated', entity: 'Deceased' },
    steps: [{ type: 'update_record', values: { slug: '{{ $record.fullName | slug }}' } }],
  }], 'Deceased'), []);
});

test('第一个不带后缀 —— 没撞过的产品不该拿到 `-1`', () => {
  assert.equal(distinctSlug('chen-meiling', []), 'chen-meiling');
  assert.equal(distinctSlug('chen-meiling', ['other']), 'chen-meiling');
  assert.equal(distinctSlug('chen-meiling', ['chen-meiling']), 'chen-meiling-2');
  assert.equal(distinctSlug('chen-meiling', ['chen-meiling', 'chen-meiling-2']), 'chen-meiling-3');
  // 大小写：比的是 URL 路径段，库里一个手打的 `Chen-Meiling` 是同一个地址。
  assert.equal(distinctSlug('chen-meiling', ['Chen-Meiling']), 'chen-meiling-2');
  // 表里的空值与非字符串不参与比较。
  assert.equal(distinctSlug('chen-meiling', [null, undefined, '', 7]), 'chen-meiling');
});
