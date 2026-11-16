import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { previewProcessSpec } from '../packages/shared/scripts/preview-server.mjs';

// A generated app was reported with every request in the network panel red at once:
// the `manusDomain.list` batches, `/__manus__/logs` from the debug collector, and
// `favicon.ico` — all `(failed) net::ERR_...` at 0.0 kB, against `localhost:4399`,
// on a page that had loaded from that port minutes earlier.
//
// The origin was the port, not the app. `PORT=4399 pnpm dev` on a machine that has
// generated apps before finds 4399 held by one of them — measured on the machine
// this was found on: sixteen abandoned dev servers between 4310 and 4530, one
// holding 4399 for three days — and the template's server walked forward to the
// next free port and said so in a log nobody reads. The tab then talks to the stale
// app, which serves the same shell and the same collector, so nothing looks wrong
// until that process exits and every request from the tab fails at once, while the
// app it was meant to reach has been serving one port over the whole time.
//
// So a named `PORT` is a contract. The only starter allowed to shift is the one
// that reads the bound URL back out of the server's own output.

const read = url => readFile(new URL(url, import.meta.url), 'utf8');

const TEMPLATES = [
  '../packages/forge/templates/web-db-user/server/_core/index.ts',
  '../packages/shared/templates/web-db-user/server/_core/index.ts',
];

test('a named PORT is claimed, and a shift needs the starter to opt in', async () => {
  for (const url of TEMPLATES) {
    const source = await read(url);
    const start = /const named = [\s\S]*?claimNamedPort\(server, preferredPort\);/u.exec(source)?.[0] ?? '';

    assert.match(start, /process\.env\.PORT/u, `${url}: the named port comes from the environment`);
    assert.match(
      start,
      /mayShift = !Number\.isFinite\(named\) \|\| process\.env\.MANUS_PORT_MAY_SHIFT === "1"/u,
      `${url}: shifting is for an unnamed port, or a starter that asked for it`,
    );
    assert.match(start, /\? await scanForPort\(server, preferredPort\)/u, `${url}: the shift path`);
    assert.match(start, /: await claimNamedPort\(server, preferredPort\)/u, `${url}: the contract path`);
  }
});

test('the collision message names the port, the holder, and the command that frees it', async () => {
  for (const url of TEMPLATES) {
    const source = await read(url);
    // Rewrapped as one string: the message is a concatenation of template literals,
    // and where its line breaks fall is not what this test is about.
    const failure = (/PORT_IN_USE[\s\S]*?until it exits\.`/u.exec(source)?.[0] ?? '')
      .replace(/`\s*\+\s*`/gu, '');

    assert.match(failure, /lsof -ti:\$\{port\} \| xargs kill/u, `${url}: what to kill is the whole repair`);
    // Without this sentence the message reads as an inconvenience, and the next run
    // works around it by starting on another port — which is the original defect.
    assert.match(
      failure,
      /would leave that tab talking to whatever holds \$\{port\}/u,
      `${url}: why serving one port over is worse than failing`,
    );
    // A wait, not a refusal: `tsx watch` re-binds the same port on every restart, and
    // a start that failed on its own predecessor would make the app unrunnable.
    assert.match(source, /const PORT_HANDOVER_MS = \d+;/u, `${url}: the handover is waited out`);
    assert.match(
      source,
      /if \(error\.code !== "EADDRINUSE"\) throw error;/u,
      `${url}: only a taken port is retried`,
    );
  }
});

test('a start that fails leaves, because setupVite has already opened handles', async () => {
  for (const url of TEMPLATES) {
    const source = await read(url);
    const exit = /startServer\(\)\.catch\([\s\S]*?\n\}\);/u.exec(source)?.[0] ?? '';

    assert.match(exit, /DEV_SERVER_START_FAILED/u, `${url}: the failure is announced`);
    assert.match(exit, /process\.exit\(1\)/u, `${url}: an exit code alone ends nothing`);
  }
});

test('the announcements forge parses are still the ones the server prints', async () => {
  const preview = await read('../packages/forge/scripts/preview.mjs');
  const template = await read('../packages/forge/templates/web-db-user/server/_core/index.ts');

  // The two regexes are forge's only way to learn where the server went; the two
  // template literals are the only two lines it prints about the port. They are in
  // different files and different languages, so nothing but this connects them.
  const announced = new RegExp(/const ANNOUNCED = (\/.*\/u);/u.exec(preview)[1].slice(1, -2), 'u');
  const shifted = new RegExp(/const SHIFTED = (\/.*\/u);/u.exec(preview)[1].slice(1, -2), 'u');

  const announceLine = /console\.log\(`(Server running on [^`]*)`\)/u.exec(template)[1]
    .replace('${port}', '4191');
  const shiftLine = /console\.log\(`(Port [^`]*)`\)/u.exec(template)[1]
    .replace('${preferredPort}', '4190')
    .replace('${port}', '4191');

  // The capture stops at the path, which is what forge hands to browser QA.
  assert.equal(announced.exec(announceLine)?.[1], 'http://localhost:4191');
  assert.equal(shifted.exec(shiftLine)?.[1], '4191');
});

test('only the starter that reads the bound URL back asks to be allowed to shift', async () => {
  const preview = await read('../packages/forge/scripts/preview.mjs');
  assert.match(preview, /MANUS_PORT_MAY_SHIFT: '1'/u, 'forge reads the announced URL out of the log');

  // The upstream preview waits on the port it picked and never reads the log for a
  // URL, so a shift there is the `PREVIEW_TARGET_UNSERVICEABLE` in SOURCES.md: it
  // must fail at the bind instead.
  const spec = previewProcessSpec({ appRoot: '/app', port: 4173, baseEnv: {}, execPath: '/usr/bin/node' });
  assert.equal(spec.env.PORT, '4173');
  assert.equal(spec.env.MANUS_PORT_MAY_SHIFT, undefined);
});
