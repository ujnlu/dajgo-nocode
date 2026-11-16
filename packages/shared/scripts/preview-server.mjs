import { spawn } from 'node:child_process';
import { access, mkdir, open, readFile, stat, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

async function pathExists(target) {
  try {
    await access(target);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

async function availablePort(start = 4173, host = '127.0.0.1') {
  for (let port = start; port < start + 40; port += 1) {
    const free = await new Promise(resolve => {
      const server = net.createServer();
      server.once('error', () => resolve(false));
      server.listen(port, host, () => server.close(() => resolve(true)));
    });
    if (free) return port;
  }
  throw new Error(`PREVIEW_PORT_UNAVAILABLE: no free port from ${start} to ${start + 39}`);
}

async function waitForPort(port, host = '127.0.0.1', timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ready = await new Promise(resolve => {
      const socket = net.createConnection({ host, port });
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('error', () => resolve(false));
    });
    if (ready) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`PREVIEW_SERVER_TIMEOUT: ${host}:${port}`);
}

export function preferredPreviewPort(appRoot, basePort = 4173, span = 40) {
  let hash = 2166136261;
  for (const character of path.resolve(appRoot)) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return Number(basePort) + (hash % Number(span));
}

export function previewProcessSpec({
  appRoot,
  port,
  dataDir,
  execPath = process.execPath,
  npmCliPath = path.resolve(path.dirname(execPath), '../lib/node_modules/npm/bin/npm-cli.js'),
  baseEnv = process.env,
}) {
  return {
    command: execPath,
    args: [npmCliPath, 'run', 'dev'],
    cwd: path.resolve(appRoot),
    env: {
      ...baseEnv,
      PATH: [path.dirname(execPath), baseEnv.PATH].filter(Boolean).join(path.delimiter),
      PORT: String(port),
      ...(dataDir ? { APP_DATA_DIR: path.resolve(dataDir) } : {}),
    },
  };
}

// `stdio: 'ignore'` discarded the only account of why a preview died: a dev
// server that crashes mid-QA leaves `tsx watch` alive but not listening, and
// every later navigation reports a bare ERR_CONNECTION_REFUSED with no cause
// (SOURCES.md: preview liveness during browser QA). The child writes to a
// per-app log file instead, which survives the detached process.
export function previewSpawnOptions({ cwd, env, logFd }) {
  return {
    cwd,
    env,
    detached: true,
    stdio: logFd === undefined ? 'ignore' : ['ignore', logFd, logFd],
  };
}

export function previewLogPath(appRoot) {
  return path.join(path.resolve(appRoot), '.manus/preview.log');
}

// Bounded by construction: the tail is the model-facing cause, not a log dump.
export async function previewLogTail(appRoot, { maxLines = 12, maxChars = 240 } = {}) {
  const logPath = previewLogPath(appRoot);
  let handle;
  try {
    const { size } = await stat(logPath);
    if (size === 0) return [];
    handle = await open(logPath, 'r');
    const window = Math.min(size, 16 * 1024);
    const buffer = Buffer.alloc(window);
    await handle.read(buffer, 0, window, size - window);
    return buffer
      .toString('utf8')
      .replaceAll(/\u001B\[[0-9;]*[A-Za-z]/gu, '')
      .split(/\r?\n/u)
      .map(line => line.trim())
      .filter(Boolean)
      .slice(-maxLines)
      .map(line => line.slice(0, maxChars));
  } catch {
    // No log means no cause to report; the caller still names the failure.
    return [];
  } finally {
    await handle?.close();
  }
}

export function previewProcessAlive(pid, { killProcess = process.kill } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    killProcess(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

export function stopPreviewServer({ pid, killProcess = process.kill }) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    killProcess(-pid, 'SIGTERM');
    return true;
  } catch (error) {
    if (error?.code === 'ESRCH') return false;
    throw error;
  }
}

// A reachable port is not a serviceable preview: a stale detached preview,
// a foreign process, or an IPv4/IPv6 probe split can answer the port while
// the app itself runs elsewhere or never mounted its client — the collector
// then audits the wrong server and reports 404/role cascade noise
// (SOURCES.md: preview target identity). The served root must look like this
// stack's client shell.
export function previewRootServiceable({ status, body }) {
  if (!Number.isFinite(status) || status >= 400) return false;
  const text = String(body ?? '');
  return text.includes('id="root"')
    || text.includes("id='root'")
    || text.includes('/@vite/client')
    || text.includes('data-view-id');
}

async function verifyPreviewRoot(previewUrl) {
  let response;
  try {
    response = await fetch(previewUrl, { redirect: 'follow' });
  } catch (error) {
    return { serviceable: false, status: null, detail: String(error?.cause?.code ?? error?.message ?? error) };
  }
  const body = await response.text().catch(() => '');
  return {
    serviceable: previewRootServiceable({ status: response.status, body }),
    status: response.status,
    detail: body.slice(0, 120).replace(/\s+/gu, ' '),
  };
}

// Preview processes are detached and unref'd, so an interrupted run leaves
// one alive forever — squatting the app's port window and getting audited as
// the wrong server (SOURCES.md: preview target identity). Each app records
// its preview pid; the next start reaps the previous one first.
export async function reapRecordedPreview(appRoot, { killProcess = process.kill } = {}) {
  const recordPath = path.join(path.resolve(appRoot), '.manus/preview.json');
  let record;
  try {
    record = JSON.parse(await readFile(recordPath, 'utf8'));
  } catch {
    return { reaped: false, reason: 'no-record' };
  }
  if (!Number.isInteger(record?.pid) || record.pid <= 0) {
    return { reaped: false, reason: 'no-pid' };
  }
  try {
    killProcess(-record.pid, 'SIGTERM');
    return { reaped: true, pid: record.pid };
  } catch (error) {
    if (error?.code === 'ESRCH') return { reaped: false, reason: 'not-running', pid: record.pid };
    return { reaped: false, reason: String(error?.code ?? error?.message ?? error), pid: record.pid };
  }
}

async function recordPreview(appRoot, record) {
  const manusRoot = path.join(path.resolve(appRoot), '.manus');
  try {
    await mkdir(manusRoot, { recursive: true });
    await writeFile(
      path.join(manusRoot, 'preview.json'),
      `${JSON.stringify({ schemaVersion: 1, ...record }, null, 2)}\n`,
    );
  } catch {
    // Recording is best-effort; a missing record only skips the next reap.
  }
}

async function openPreviewLog(appRoot) {
  try {
    await mkdir(path.dirname(previewLogPath(appRoot)), { recursive: true });
    // Truncated per start: the log answers "why did this preview die", and a
    // previous run's output would misattribute the cause.
    return await open(previewLogPath(appRoot), 'w');
  } catch {
    // Capture is best-effort; a preview without a log still starts.
    return null;
  }
}

// A startup failure states its code but never why the dev server refused to
// stay up; the log tail is the only place that answer exists.
async function withPreviewLogCause(appRoot, error) {
  const tail = await previewLogTail(appRoot, { maxLines: 8 });
  if (tail.length === 0) return error;
  return new Error(`${error instanceof Error ? error.message : String(error)} Preview log tail: ${tail.join(' | ')}`);
}

export async function startPreviewServer({ appRoot, preferredPort, announce = true, dataDir }) {
  await reapRecordedPreview(appRoot);
  const port = await availablePort(
    preferredPort == null ? preferredPreviewPort(appRoot) : Number(preferredPort),
  );
  const spec = previewProcessSpec({ appRoot, port, dataDir });
  if (!(await pathExists(spec.args[0]))) {
    throw new Error(`PREVIEW_NPM_CLI_MISSING: ${spec.args[0]}`);
  }
  const logHandle = await openPreviewLog(appRoot);
  const child = spawn(
    spec.command,
    spec.args,
    previewSpawnOptions({ cwd: spec.cwd, env: spec.env, logFd: logHandle?.fd }),
  );
  // The child dup'd the descriptor; keeping the parent's copy open would tie
  // the log to this process instead of the detached preview.
  await logHandle?.close();
  const prematureExit = new Promise((_, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      reject(new Error(`PREVIEW_SERVER_EXITED: code ${code ?? 'null'}, signal ${signal ?? 'none'}`));
    });
  });
  const previewUrl = `http://127.0.0.1:${port}`;
  try {
    await Promise.race([waitForPort(port), prematureExit]);
    const root = await verifyPreviewRoot(previewUrl);
    if (!root.serviceable) {
      throw new Error(
        `PREVIEW_TARGET_UNSERVICEABLE: ${previewUrl} answered${root.status == null ? ' nothing' : ` HTTP ${root.status}`} without this app's client shell (${root.detail}). `
        + 'The port is likely answered by a stale detached preview or a foreign process, or the app moved to another port at startup. '
        + 'Stop stale preview processes for this workspace and rerun complete-release; do not audit or retry this URL.',
      );
    }
  } catch (error) {
    child.kill('SIGTERM');
    throw await withPreviewLogCause(appRoot, error);
  }
  child.removeAllListeners();
  child.unref();
  await recordPreview(appRoot, { pid: child.pid, port, previewUrl, startedAt: new Date().toISOString() });
  const result = {
    status: 'ready',
    previewUrl,
    pid: child.pid,
  };
  if (announce) process.stdout.write(`${JSON.stringify(result)}\n`);
  return result;
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) {
  const appRoot = process.argv[2];
  if (!appRoot) throw new Error('Usage: preview-server.mjs <app-root> [preferred-port]');
  await startPreviewServer({ appRoot, preferredPort: process.argv[3] });
}
