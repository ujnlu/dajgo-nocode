// The probe that picks a preview port has to bind the way the server will.
//
// `freePort` hands a port to the child; the child's `listenOn` calls
// `server.listen(port)` with no host, which Node binds to `::` — dual-stack, every
// interface. The probe bound `127.0.0.1`, which is a different question, and the two
// answers differ in exactly one case: a port held by an IPv6-loopback-only listener is
// free to the probe and EADDRINUSE to the server. The child then walked its own
// twenty-port window hitting the same mismatch at every stop and gave up, while
// `freePort` still had thirty more ports it would have accepted.
//
// Reported from a Mac as `PREVIEW_SERVER_EXITED ... No available port found starting
// from 4310` — a message naming neither half of the disagreement.
import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';

import { freePort } from '../scripts/preview.mjs';

const listen = (port, host) => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  if (host) server.listen(port, host, () => resolve(server));
  else server.listen(port, () => resolve(server));
});

const bindable = (port, host) => new Promise(resolve => {
  const probe = net.createServer();
  probe.once('error', error => resolve(error.code));
  probe.once('listening', () => probe.close(() => resolve('free')));
  if (host) probe.listen(port, host);
  else probe.listen(port);
});

test('an IPv6-only holder is rejected exactly when the child bind would reject it', async () => {
  // Whether a wildcard listener can coexist with an ::1-only listener is platform
  // policy: Linux commonly rejects it while current macOS allows it. The picker must
  // agree with the child on either platform; pinning one kernel's answer made this test
  // itself fail while both the probe and server agreed.
  const port = 4361;
  const holder = await listen(port, '::1');
  try {
    assert.equal(await bindable(port, '127.0.0.1'), 'free',
      'the premise: an IPv4-loopback probe cannot see an IPv6-loopback holder');
    const childBindability = await bindable(port, null);

    const picked = await freePort(port);
    if (childBindability === 'free') assert.equal(picked, port);
    else assert.notEqual(picked, port, 'freePort offered a port the child could not have bound');
  } finally {
    holder.close();
  }
});

test('a port held on the advertised IPv4 address is never offered, even if an IPv6 listener can coexist', async () => {
  // macOS can allow `server.listen(port)` to bind `::` beside an existing
  // 127.0.0.1 listener. That means the child starts successfully, but `announcedUrl`
  // deliberately hands the reviewer `http://127.0.0.1:<port>` and every request reaches
  // the older IPv4 service. A furniture benchmark then authenticated against an unrelated
  // app and produced 109 derived errors. The port must be free on the address we publish,
  // not merely bindable by the address family the child happens to choose.
  const port = 4363;
  const holder = await listen(port, '127.0.0.1');
  try {
    const picked = await freePort(port);
    assert.notEqual(picked, port, 'freePort offered a port whose published IPv4 URL belongs to another app');
    assert.ok(picked > port);
  } finally {
    holder.close();
  }
});

test('freePort still returns a genuinely free port', async () => {
  const picked = await freePort(4362);
  assert.ok(Number.isInteger(picked) && picked >= 4362 && picked < 4422);
  assert.equal(await bindable(picked, null), 'free', 'the port it chose has to be bindable');
});
