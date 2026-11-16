import { access, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

async function firstExecutable(candidates, accessFile = access) {
  for (const candidate of candidates) {
    try {
      await accessFile(candidate);
      return candidate;
    } catch (error) {
      if (error?.code !== 'ENOENT' && error?.code !== 'EACCES') throw error;
    }
  }
  return '';
}

async function browserExecutablePath() {
  if (process.env.MANUS_BROWSER_EXECUTABLE_PATH) return process.env.MANUS_BROWSER_EXECUTABLE_PATH;
  return firstExecutable([
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ]);
}

function browserRevision(entry) {
  return Number(entry.match(/-(\d+)$/u)?.[1] ?? 0);
}

async function installedPlaywrightExecutables(roots, readDirectory = readdir) {
  const candidates = [];
  for (const root of roots.filter(Boolean)) {
    let entries;
    try {
      entries = await readDirectory(root, { withFileTypes: true });
    } catch (error) {
      if (error?.code === 'ENOENT' || error?.code === 'EACCES') continue;
      throw error;
    }
    for (const entry of entries
      .filter(item => item.isDirectory() && /^chromium(?:_headless_shell)?-\d+$/u.test(item.name))
      .sort((left, right) => browserRevision(right.name) - browserRevision(left.name))) {
      const directory = path.join(root, entry.name);
      if (entry.name.startsWith('chromium_headless_shell-')) {
        candidates.push(path.join(directory, 'chrome-linux', 'headless_shell'));
      } else {
        candidates.push(
          path.join(directory, 'chrome-linux', 'chrome'),
          path.join(directory, 'chrome-linux64', 'chrome'),
        );
      }
    }
  }
  return candidates;
}

export async function browserRuntimePreflight({
  loadPlaywright = () => import('playwright-core'),
  findSystemExecutable = browserExecutablePath,
  accessFile = access,
  readDirectory = readdir,
  browserRoots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    '/ms-playwright',
    path.join(homedir(), '.cache', 'ms-playwright'),
  ],
} = {}) {
  let chromium;
  try {
    ({ chromium } = await loadPlaywright());
  } catch (error) {
    throw new Error(`PLAYWRIGHT_COLLECTOR_UNAVAILABLE: ${error instanceof Error ? error.message : String(error)}`);
  }
  const systemExecutable = await findSystemExecutable();
  const bundledExecutable = typeof chromium?.executablePath === 'function'
    ? chromium.executablePath()
    : '';
  const installedExecutables = await installedPlaywrightExecutables(browserRoots, readDirectory);
  const executablePath = await firstExecutable(
    [systemExecutable, bundledExecutable, ...installedExecutables].filter(Boolean),
    accessFile,
  );
  if (!executablePath) {
    throw new Error('BROWSER_RUNTIME_UNAVAILABLE: no system or Playwright Chromium executable was found');
  }
  return { status: 'ready', executablePath };
}
