import assert from 'node:assert/strict';
import test from 'node:test';

import {
  previewConnectionLost,
  previewUnreachableByBrowser,
  withPreviewNavigationRecovery,
} from '../packages/shared/scripts/browser-qa-collector.mjs';
import { previewInfrastructureFailure } from '../packages/shared/scripts/manus-app-workflow.mjs';

// startPreviewServer only returns once it has fetched the preview URL over HTTP from
// Node and seen this app's client shell. A browser that then cannot reach the same
// loopback URL is being routed somewhere Node was not — but those codes matched no
// classifier, so the raw Playwright error reached the model with no PREVIEW_ token and
// was handed to the app-repair loop.

const failingPage = message => {
  const attempts = [];
  const page = {
    goto: async url => {
      attempts.push(url);
      throw new Error(message);
    },
  };
  return { page: withPreviewNavigationRecovery(page, { sleep: async () => {} }), attempts };
};

test('a proxied loopback is told apart from a dead server', () => {
  for (const code of [
    'ERR_PROXY_CONNECTION_FAILED',
    'ERR_TUNNEL_CONNECTION_FAILED',
    'ERR_SOCKS_CONNECTION_FAILED',
    'ERR_ADDRESS_UNREACHABLE',
    'ERR_TIMED_OUT',
  ]) {
    const message = `page.goto: net::${code} at http://127.0.0.1:4190/`;
    assert.ok(previewUnreachableByBrowser(message), `${code} must be recognised`);
    assert.ok(!previewConnectionLost(message), `${code} is not a server that went away`);
  }
});

test('a dead server keeps its existing classification', () => {
  const message = 'page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4190/';

  assert.ok(previewConnectionLost(message));
  assert.ok(!previewUnreachableByBrowser(message));
});

test('a routing failure is reported once, not retried', async () => {
  const { page, attempts } = failingPage('page.goto: net::ERR_PROXY_CONNECTION_FAILED at http://127.0.0.1:4190/');

  await assert.rejects(
    () => page.goto('http://127.0.0.1:4190'),
    error => {
      assert.match(error.message, /^PREVIEW_UNREACHABLE_FROM_BROWSER:/u);
      assert.match(error.message, /already fetched that URL over HTTP/u, 'the asymmetry is the evidence');
      assert.match(error.message, /do not edit app code for it/u);
      return true;
    },
  );
  assert.equal(attempts.length, 1, 'retrying a routing decision only repeats it');
});

test('a restart window is still retried before it is reported', async () => {
  const { page, attempts } = failingPage('page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4190/');

  await assert.rejects(() => page.goto('http://127.0.0.1:4190'), /PREVIEW_CONNECTION_LOST/u);
  assert.equal(attempts.length, 4);
});

// Without the token the release treats it as evidence about the app and routes it
// into the repair loop.
test('the release reads it as an instrument failure', () => {
  assert.ok(previewInfrastructureFailure(['PREVIEW_UNREACHABLE_FROM_BROWSER: the browser could not reach http://127.0.0.1:4190']));
});
