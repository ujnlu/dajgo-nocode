import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const modulePath = path.join(ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/sign-in-rate-limit.ts');

test('sign-in failures are bounded per origin and identifier and success resets the budget', async () => {
  const { SignInRateLimiter, signInAttemptKey } = await import(pathToFileURL(modulePath).href);
  let now = 1_000;
  const limiter = new SignInRateLimiter({ limit: 3, windowMs: 60_000, now: () => now });
  const key = '127.0.0.1:user@example.com';
  assert.equal(limiter.allowed(key), true);
  limiter.failed(key); limiter.failed(key); limiter.failed(key);
  assert.equal(limiter.allowed(key), false);
  assert.equal(limiter.allowed('127.0.0.2:user@example.com'), true);
  limiter.succeeded(key);
  assert.equal(limiter.allowed(key), true);
  limiter.failed(key); limiter.failed(key); limiter.failed(key);
  now += 60_001;
  assert.equal(limiter.allowed(key), true);
  assert.equal(signInAttemptKey(' User@Example.com ', '127.0.0.1'), '127.0.0.1:user@example.com');
});
