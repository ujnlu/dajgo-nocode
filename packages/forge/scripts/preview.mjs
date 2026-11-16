// Forge owns its preview.
//
// The upstream lifecycle assumes the port it chose is the port the app binds. It
// is not: the template's dev server shifts on collision and says so on stdout --
// `Port 4190 is busy, using port 4191 instead` -- while the parent goes on waiting
// for 4190. If something foreign already answers there, `waitForPort` succeeds
// against the wrong server and the run dies with `PREVIEW_TARGET_UNSERVICEABLE`
// naming a URL this app never served. Reaping does not help either: it only kills
// the preview recorded for *this* app root, and the squatter is usually another.
//
// So the port is not decided here, it is *read*. Start the server, watch its log
// until it announces the URL it actually bound, and hand that to browser QA.

import { spawn } from 'node:child_process';
import { access, readFile, mkdir, open, rm } from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';

// Every line the template's server prints when it settles on a port. Both shapes
// matter: the second is the only evidence a collision happened at all.
const ANNOUNCED = /(?:Server running on|Local:)\s+(https?:\/\/[^\s/]+)/u;
const SHIFTED = /using port (\d+) instead/u;

const LOG = '.manus/forge-preview.log';

function serviceable(body, status) {
  if (!Number.isFinite(status) || status >= 400) return false;
  const text = String(body ?? '');
  return text.includes('id="root"') || text.includes("id='root'")
    || text.includes('/@vite/client') || text.includes('data-view-id');
}

// The probe has to bind the way the server will, or it answers a different question.
//
// `probe.listen(port, '127.0.0.1')` asks whether IPv4 loopback is free. The template's
// `listenOn` calls `server.listen(port)` with no host, which Node binds to `::` —
// dual-stack, every interface. Those two disagree in exactly one case, and it is a case
// this flow creates for itself: a port held by an IPv6-loopback-only listener is *free*
// to the probe and `EADDRINUSE` to the server. Measured on Linux, holding one port three
// ways:
//
//     holder                 probe(127.0.0.1)   server.listen(port)
//     dual-stack listen()    EADDRINUSE         EADDRINUSE      agree
//     [::1] only             free               EADDRINUSE      <- disagree
//     127.0.0.1 only         EADDRINUSE         EADDRINUSE      agree
//
// So `freePort` could hand the child a port the child cannot bind, and the child's own
// `scanForPort` then walked its twenty-port window hitting the same mismatch at every
// stop and gave up — while this function still had thirty more ports it would have
// accepted. Reported from a Mac as `PREVIEW_SERVER_EXITED ... No available port found
// starting from 4310`, a message that names neither half of the disagreement.
//
// Binding with no host makes the probe ask the child's own question. Nothing else about
// the scan changes.
export async function freePort(start = 4310, createServer = () => net.createServer()) {
  const end = Math.min(start + 59, 65535);
  for (let port = start; port <= end; port += 1) {
    const bindable = host => new Promise((resolve, reject) => {
      const probe = createServer();
      probe.once('error', error => {
        if (error.code === 'EADDRINUSE') resolve(false);
        else reject(new Error(`PREVIEW_BIND_DENIED: port ${port} (${host ?? 'wildcard'}): ${error.code ?? error.message}`, { cause: error }));
      });
      probe.once('listening', () => probe.close(() => resolve(true)));
      if (host) probe.listen(port, host);
      else probe.listen(port);
    });
    // Ask both questions this preview lifecycle relies on. The child binds without a
    // host, while the URL handed to every browser is explicitly 127.0.0.1. Current
    // macOS permits a wildcard IPv6 listener beside an older IPv4-only listener, so the
    // first probe can succeed even though the published URL belongs to another app.
    if (await bindable(null) && await bindable('127.0.0.1')) return port;
  }
  throw new Error(`PREVIEW_PORT_UNAVAILABLE: no free port in ${start}-${end}`);
}

// The announced URL, or nothing yet. Reading the log rather than probing a port is
// the whole point: a probe cannot tell this app's server from a squatter, and the
// log line is the child saying where it went.
async function announcedUrl(logPath) {
  const text = await readFile(logPath, 'utf8').catch(() => '');
  const direct = ANNOUNCED.exec(text);
  if (direct) return direct[1].replace('localhost', '127.0.0.1');
  const shifted = SHIFTED.exec(text);
  return shifted ? `http://127.0.0.1:${shifted[1]}` : null;
}

// The runner, checked before it is spawned.
//
// `spawn` reports a missing binary as an `'error'` event, and nothing listened for one:
// an absent `node_modules/.bin/tsx` therefore came out of Node as an unhandled event --
// eleven lines of `ChildProcess._handle.onexit` stack, `errno: -2`, and the process gone
// before the `exit` handler below could turn it into `PREVIEW_SERVER_EXITED`. Measured
// twice in one recorded session, both times because the root resolved to a directory
// that was never scaffolded (a run typed `preview --help`, and `--help` is not a
// positional, so the root defaulted to the working directory).
//
// The two ways to reach it are the two things this says: the path is not an app root, or
// it is one whose dependencies were never installed.
async function runnerPath(root) {
  const runner = path.join(root, 'node_modules/.bin/tsx');
  if (await access(runner).then(() => true, () => false)) return runner;
  const scaffolded = await access(path.join(root, 'server/_core/index.ts'))
    .then(() => true, () => false);
  throw new Error(
    `PREVIEW_NOT_RUNNABLE: ${runner} does not exist, so there is nothing here to start. `
    + (scaffolded
      ? 'This is a scaffolded app whose dependencies are not installed — `forge install '
        + '<root>` (or `nocode scaffold` without `--skip-install`) writes them.'
      : `${root} is not a generated app root: it has no server/_core/index.ts either. `
        + 'Point this at the run root a scaffold wrote (the one holding `generated-app`), '
        + 'and check the command actually received it — a flag is not a positional, so '
        + '`preview --help` resolves the root to the working directory.'),
  );
}

// The environment a preview boots with, as a value rather than an object literal buried
// in the `spawn` call below. Two roots sharing one database is decided entirely here, and
// a decision that exists only inside a spawned process is one no test can read.
export function previewEnv({ port, dataDir = null, seed = true, baseEnv = process.env }) {
  return {
    ...baseEnv,
    NODE_ENV: 'development',
    MANUS_TEST_PERSONAS: '1',
    PORT: String(port),
    // `MANUS_PORT_MAY_SHIFT` is what keeps the shift legal here. The template's
    // server now treats a named `PORT` as a contract and fails on a collision --
    // the right answer for a platform proxy or a hand-typed `PORT=4399 pnpm dev`,
    // where the tab is already pointed at the port and a neighbour silently serves
    // a stale app instead. This starter is the one that does not assume: it reads
    // the bound URL back out of the log below, so shifting off a raced port costs
    // it nothing and refusing to start would cost it the pass.
    MANUS_PORT_MAY_SHIFT: '1',
    // The two roots of a split request share their records by sharing this directory --
    // `database.ts` resolves it and falls back to `.data` beside the app. Absent is the
    // ordinary case: one product, its own database.
    ...(dataDir ? { APP_DATA_DIR: path.resolve(dataDir) } : {}),
    // And exactly one of those two roots may seed into it. `initialDataReconciliation`
    // retires every seeded row the booting plan does not list, so a second seeding root
    // deletes the first's entities on every boot -- the toB console's orders and stock
    // vanish the moment the toC front end starts. The second root boots with this off and
    // reads what the first one seeded.
    ...(seed ? {} : { MANUS_INITIAL_DATA: '0' }),
  };
}

export function requestedPreviewPort(env = process.env) {
  const raw = env.DAJGO_PREVIEW_PORT ?? env.PORT;
  if (!raw) return 4310;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PREVIEW_INVALID_PORT: DAJGO_PREVIEW_PORT or PORT must be an integer from 1 to 65535');
  }
  return port;
}

export async function startPreview(appRoot, { timeoutMs = 60_000, dataDir = null, seed = true, preferredPort = requestedPreviewPort() } = {}) {
  if (!Number.isInteger(preferredPort) || preferredPort < 1 || preferredPort > 65535) {
    throw new Error('PREVIEW_PORT_INVALID: expected an integer between 1 and 65535');
  }
  const root = path.resolve(appRoot);
  const runner = await runnerPath(root);
  const logPath = path.join(root, LOG);
  await mkdir(path.dirname(logPath), { recursive: true });
  await rm(logPath, { force: true });
  const handle = await open(logPath, 'a');
  const port = await freePort(preferredPort);
  const child = spawn(
    runner,
    ['server/_core/index.ts'],
    {
      cwd: root,
      env: previewEnv({ port, dataDir, seed }),
      detached: true,
      stdio: ['ignore', handle.fd, handle.fd],
    },
  );
  await handle.close();

  let exited = null;
  child.once('exit', (code, signal) => { exited = `code ${code ?? 'null'}, signal ${signal ?? 'none'}`; });
  // Belt to `runnerPath`'s braces: anything else `spawn` reports asynchronously (a
  // permission bit, a runner that is not executable) is a refusal this loop can report
  // rather than an unhandled event that takes the process with it.
  child.once('error', error => { exited = `spawn failed: ${error.message}`; });

  const deadline = Date.now() + timeoutMs;
  let url = null;
  while (Date.now() < deadline) {
    if (exited) {
      throw new Error(
        `PREVIEW_SERVER_EXITED: ${exited}. Log tail: ${(await readFile(logPath, 'utf8').catch(() => '')).slice(-400)}`,
      );
    }
    url = await announcedUrl(logPath);
    if (url) {
      const probe = await fetch(url, { redirect: 'follow' })
        .then(async response => ({ status: response.status, body: await response.text().catch(() => '') }))
        .catch(() => null);
      if (probe && serviceable(probe.body, probe.status)) {
        child.removeAllListeners();
        child.unref();
        return { url, pid: child.pid, requestedPort: port, logPath, shifted: !url.endsWith(`:${port}`) };
      }
    }
    await new Promise(resolve => { setTimeout(resolve, 400); });
  }
  stopPreview(child.pid);
  throw new Error(
    `PREVIEW_SERVER_TIMEOUT: no serviceable URL within ${timeoutMs}ms`
    + `${url ? ` (last announced ${url})` : ' (server never announced a URL)'}. `
    + `Log tail: ${(await readFile(logPath, 'utf8').catch(() => '')).slice(-400)}`,
  );
}

// Detached, so the child outlives this process unless it is killed by group. An
// interrupted run that leaves one alive is what squats the next run's port.
export function stopPreview(pid, { killProcess = process.kill } = {}) {
  if (!pid) return false;
  try {
    killProcess(-pid, 'SIGTERM');
    return true;
  } catch {
    try {
      killProcess(pid, 'SIGTERM');
      return true;
    } catch {
      return false;
    }
  }
}
