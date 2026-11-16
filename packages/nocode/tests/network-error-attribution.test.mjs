import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

import { sharedFile } from './paths.mjs';

const {
  remoteAssetFailure,
  unattributedNetworkConsoleError,
} = await import(pathToFileURL(
  await sharedFile('scripts', 'browser-qa-collector.mjs'),
).href);

test('a generic browser resource error is replaced by the failed request URL', () => {
  assert.equal(
    unattributedNetworkConsoleError('Failed to load resource: net::ERR_CONNECTION_CLOSED'),
    true,
  );
  assert.match(
    remoteAssetFailure({
      url: 'http://127.0.0.1:4319/api/trpc/manusDomain.list',
      failureText: 'net::ERR_CONNECTION_CLOSED',
    }),
    /127\.0\.0\.1:4319\/api\/trpc\/manusDomain\.list/u,
  );
});

test('a template-owned photograph host remains a network degradation, not an app defect', () => {
  assert.equal(
    remoteAssetFailure({
      url: 'https://images.unsplash.com/photo-123',
      failureText: 'net::ERR_CONNECTION_CLOSED',
    }),
    null,
  );
});
