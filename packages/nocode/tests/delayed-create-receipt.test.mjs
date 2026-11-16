// A standalone create form checks for duplicate identities before it writes. `networkidle`
// can resolve during that check, before the later create request even starts, so the QA
// driver must subscribe to the create response before clicking submit.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { sharedFile } from './paths.mjs';

test('the create probe waits for a real domain create receipt', async () => {
  const collectorPath = await sharedFile('scripts', 'browser-qa-collector.mjs');
  const source = await readFile(collectorPath, 'utf8');
  assert.match(source,
    /performAndWaitForDomainResponse\(\s*page,\s*procedure => \/\(\?:\^\|\\\.\)create\\b\//u,
    'create submission must wait on the create procedure, not an already-idle page');
});

test('the receipt subscription exists before the action and resolves after a delayed response', async () => {
  const { performAndWaitForDomainResponse } = await import(
    await sharedFile('scripts', 'browser-qa-collector.mjs')
  );
  const order = [];
  let deliver;
  const page = {
    waitForResponse(predicate) {
      order.push('subscribed');
      return new Promise(resolve => {
        deliver = response => resolve(predicate(response) ? response : null);
      });
    },
  };
  const response = { url: () => 'http://app/api/trpc/manusDomain.create?batch=1' };
  const received = await performAndWaitForDomainResponse(
    page,
    procedure => /(?:^|\.)create\b/u.test(procedure),
    async () => {
      order.push('performed');
      setTimeout(() => { order.push('response'); deliver(response); }, 10);
    },
    100,
  );

  assert.equal(received, response);
  assert.deepEqual(order, ['subscribed', 'performed', 'response']);
});

test('the persisted projection gets a bounded window to commit its invalidated query', async () => {
  const source = await readFile(
    await sharedFile('scripts', 'browser-qa-collector.mjs'),
    'utf8',
  );

  assert.match(source, /const projectionDeadline = Date\.now\(\) \+ 2_000/u);
  assert.match(source, /while \(!visibleAfterReload && Date\.now\(\) < projectionDeadline\)/u);
});
