import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { projectContract } from '../scripts/open-shell.mjs';

process.env.VITEST = '1';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ADAPTER = path.join(ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain');

test.before(() => register('./adapter-resolver.mjs', import.meta.url));

test('an explicitly compiled activity surface carries the capability and every declared entity', () => {
  const contract = projectContract({ app: {
    views: [{ id: 'changes', type: 'ActivityTimelineView', entity: 'Task', entities: ['Comment'] }],
  } });
  assert.equal(contract.views[0].activity, true);
  assert.deepEqual(contract.views[0].entities, ['Task', 'Comment']);
});

test('activity rendering is contract-gated and sends the complete entity scope', async () => {
  const [renderer, feed, router] = await Promise.all([
    readFile(path.join(ROOT, 'packages/nocode/template-fragment/view-renderer/ViewRenderer.tsx'), 'utf8'),
    readFile(path.join(ROOT, 'packages/nocode/template-fragment/structures/activity-feed.tsx'), 'utf8'),
    readFile(path.join(ADAPTER, 'router.ts'), 'utf8'),
  ]);
  assert.match(renderer, /view\.activity === true/u);
  assert.doesNotMatch(renderer, /activity\|audit\|活动\|动态\|日志/u);
  assert.match(renderer, /<ActivityFeed entities=\{view\.entities\}/u);
  assert.match(feed, /entities\?: readonly string\[\]/u);
  assert.match(router, /entities: z\.array\(z\.string\(\)\.min\(1\)\)/u);
});

test('a readable delete stays visible from its authorization snapshot', async () => {
  const repositoryUrl = pathToFileURL(path.join(ADAPTER, 'repository.ts')).href;
  const { domainRepository } = await import(repositoryUrl);
  const actor = { id: `owner-${Date.now()}`, role: 'member' };
  const created = domainRepository.create('Task', { title: 'delete receipt', status: 'pending' }, actor);
  domainRepository.remove('Task', created.id, created.version, actor);
  const result = domainRepository.activity({ entities: ['Task'], limit: 100 }, actor);
  assert.ok(result.events.some(event => event.recordId === created.id && event.action === 'delete'));
});

test('activity scans with indexed keysets instead of write locks and offsets', async () => {
  const [database, repository] = await Promise.all([
    readFile(path.join(ADAPTER, 'database.ts'), 'utf8'),
    readFile(path.join(ADAPTER, 'repository.ts'), 'utf8'),
  ]);
  assert.match(database, /manus_audit_entity_at/u);
  const activity = repository.slice(repository.indexOf('  activity('), repository.indexOf('\n  create(', repository.indexOf('  activity(')));
  assert.doesNotMatch(activity, /inTransaction/u);
  assert.match(activity, /inReadTransaction/u);
  assert.doesNotMatch(activity, /LIMIT \? OFFSET/u);
  assert.match(activity, /scanCursor/u);
});
