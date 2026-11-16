// Shells out to `forge.mjs` the same way an operator would run it from the command
// line, rather than importing forge's internal compiler modules. See
// scripts/lib/assets.mjs for why: the scaffold/contract compiler is the one part of
// forge's own README that reads as a list of fixed bugs, and dajgo-nocode has no
// reason to risk re-deriving them.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { forgeRoot } from './assets.mjs';

// `input` is for the forge commands that read a payload off stdin (`extend`, `derive`).
// Passing it through `--json <text>` instead would put a whole domain payload on argv,
// which is the shape that fails at a size nobody tests with and works at every size
// anybody demos with.
export async function runForge(args, { cwd, env, input } = {}) {
  const forge = await forgeRoot();
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(forge, 'forge.mjs'), ...args], {
      cwd,
      env: env ? { ...process.env, ...env } : process.env,
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    if (input !== undefined) {
      child.stdin.on('error', () => {});   // forge refusing before it reads is not our error
      child.stdin.end(input);
    }
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => resolve({ code, stdout, stderr }));
  });
}

// forge's `emit()` writes one JSON object as the command's primary stdout. A command
// that fails before reaching `emit` (a thrown, uncaught error) writes a coded string
// or a stack trace to stderr instead — that case returns null here rather than
// throwing, so the caller can fold `code !== 0` and `result === null` into one check.
export function parseForgeJson(stdout) {
  try {
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}
