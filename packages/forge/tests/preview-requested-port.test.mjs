import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { requestedPreviewPort, freePort } from '../scripts/preview.mjs';
test('preview honours a configured port and refuses invalid values', () => {
  assert.equal(requestedPreviewPort({PORT:'4470'}),4470);
  assert.equal(requestedPreviewPort({DAJGO_PREVIEW_PORT:'4480',PORT:'4470'}),4480);
  assert.equal(requestedPreviewPort({DAJGO_PREVIEW_PORT:'4480'}),4480);
  assert.equal(requestedPreviewPort({}),4310);
  for (const PORT of ['abc','0','65536','1.5']) assert.throws(()=>requestedPreviewPort({PORT}),/PORT/);
});
test('permission denial is reported directly and the scan never exceeds 65535', async () => {
  const ports = [];
  const server = code => () => {
    const emitter = new EventEmitter();
    emitter.listen = port => { ports.push(port); queueMicrotask(() => emitter.emit('error', Object.assign(new Error(code), {code}))); };
    return emitter;
  };
  await assert.rejects(freePort(4470, server('EPERM')), /PREVIEW_BIND_DENIED.*4470.*EPERM/);
  assert.deepEqual(ports, [4470]);
  ports.length = 0;
  await assert.rejects(freePort(65535, server('EADDRINUSE')), /65535-65535/);
  assert.deepEqual(ports, [65535]);
});
