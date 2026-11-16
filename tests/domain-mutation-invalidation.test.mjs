import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(
  new URL('../packages/forge/templates/web-db-user/client/src/business/records.ts', import.meta.url),
  'utf8',
);

test('domain mutations await every record projection they can leave stale', () => {
  const helper = source.match(/function useInvalidateDomain\(\) \{[\s\S]*?\n\}/u)?.[0] ?? '';
  assert.ok(helper, 'useInvalidateDomain must remain the shared mutation refresh path');
  assert.match(helper, /return useCallback\(async \(\) =>/u,
    'the callback promise must be returned so mutateAsync does not finish ahead of the refresh');
  assert.match(helper, /await Promise\.all\(/u);
  for (const procedure of ['list', 'get', 'query', 'history']) {
    assert.match(helper, new RegExp(`utils\\.manusDomain\\.${procedure}\\.invalidate\\(\\)`, 'u'),
      `successful writes must refresh manusDomain.${procedure}`);
  }
  assert.doesNotMatch(helper, /utils\.manusDomain\.invalidate\(\)/u,
    'router-level invalidation did not refresh active procedure queries in the generated client');
});

test('all six named mutation entries share the awaited refresh', () => {
  const consumers = [...source.matchAll(/trpc\.manusDomain\.(\w+)\.useMutation\(\{ onSuccess: invalidate \}\)/gu)].map(match => match[1]).sort();
  assert.deepEqual(consumers, ['create', 'createImageBatch', 'update', 'remove', 'action', 'transition'].sort());
  for (const name of ['useCreateRecord', 'useUpdateRecord', 'useRemoveRecord', 'useRunAction', 'useTransitionRecord']) {
    const hook = source.match(new RegExp(`export function ${name}\\([^]*?\\n\\}`, 'u'))?.[0] ?? '';
    assert.match(hook, /const invalidate = useInvalidateDomain\(\)/u);
    if (['useRunAction', 'useTransitionRecord'].includes(name)) {
      assert.match(hook, /reauth: \{ password \} \}\)\), invalidate,/u,
        'sensitive direct transport must await the same refresh as ordinary mutations');
    }
  }
});

// 主批次里有哪些读,从 `useInvalidateDomain` 自己的源码里读出来,不在这里再手写一份。
// 手写过一次就漂移过一次:`report` 进了路由却没进那份清单,写入后汇总面板不刷新,同一页上印出
// 两套对不上的数,被判 major、bug_penalty=0.8。夹具跟着源码走,补一个读不必回来改夹具。
function awaitedReads() {
  const helper = source.match(/function useInvalidateDomain\(\) \{[\s\S]*?\n\}/u)[0];
  const batch = helper.slice(0, helper.indexOf(']'));
  const names = [...batch.matchAll(/utils\.manusDomain\.(\w+)\.invalidate\(\)/gu)].map(match => match[1]);
  if (names.length < 4) throw new Error(`只认出 ${names.length} 个读,解析错了`);
  return names;
}

function refreshHarness() {
  const pending = {}, started = [], deferred = [];
  const utils = { manusDomain: Object.fromEntries(awaitedReads().map(name => [name, {
    invalidate: () => { started.push(name); return new Promise((resolve, reject) => { pending[name] = { resolve, reject }; }); },
  }])) };
  // b16ce1ad 起四个读刷完后还会延时 1.5s 再拉一次发件箱（`outbox`）。夹具里没有它时，那个定时器
  // 在测试结束后才炸成 uncaughtException，整份文件被判 'test failed' 且不带消息。这里把
  // `setTimeout` 换成登记而不触发，让它成为可断言的一步而不是漏到测试外的活动。
  utils.manusDomain.outbox = { invalidate: () => { started.push('outbox'); return Promise.resolve(); } };
  const helper = source.match(/function useInvalidateDomain\(\) \{[\s\S]*?\n\}/u)[0];
  const invalidate = new Function('trpc', 'useCallback', 'setTimeout', `${helper}; return useInvalidateDomain();`)(
    {useUtils: () => utils}, callback => callback, callback => { deferred.push(callback); });
  return { invalidate, pending, started, deferred };
}

test('history refresh starts alongside other reads and keeps success pending until settled', async () => {
  const h = refreshHarness(); let succeeded = false;
  const reads = awaitedReads();
  const completion = h.invalidate().then(() => { succeeded = true; });
  assert.deepEqual(h.started, reads, '主批次里的每一个读都要同时起跑');
  // 留 `history` 最后落地:要证的是「有一个还没回来,写入就不算成功」,拿哪一个都成立。
  for (const name of reads.filter(name => name !== 'history')) h.pending[name].resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(succeeded, false);
  h.pending.history.resolve(); await completion;
  assert.equal(succeeded, true);
  // 发件箱是这些读都落地之后的延时一步，不在 Promise.all 里，也不能拖住写入的完成。
  assert.deepEqual(h.started, reads);
  assert.equal(h.deferred.length, 1, 'the outbox refresh is scheduled once, after the reads settle');
  h.deferred[0]();
  assert.deepEqual(h.started.at(-1), 'outbox');
});

test('history refresh rejection cannot report successful completion', async () => {
  const h = refreshHarness(); let succeeded = false;
  const completion = h.invalidate().then(() => { succeeded = true; });
  const rejected = assert.rejects(completion, /history unavailable/u);
  assert.ok(h.pending.history, 'history must participate in the refresh');
  for (const name of awaitedReads().filter(name => name !== 'history')) h.pending[name].resolve();
  h.pending.history.reject(new Error('history unavailable'));
  await rejected; assert.equal(succeeded, false);
});
