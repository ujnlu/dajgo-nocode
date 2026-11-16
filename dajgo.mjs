#!/usr/bin/env node
// Short entry point for the workflow CLI: `node "$SKILL_ROOT/dajgo.mjs" <command> ...`
// forwards to assets/manus-web-dev/scripts/manus-app-workflow.mjs unchanged.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const skillRoot = path.dirname(fileURLToPath(import.meta.url));
const sourceWorkflow = path.join(skillRoot, 'packages/shared/scripts/manus-app-workflow.mjs');
const workflow = existsSync(sourceWorkflow)
  ? sourceWorkflow
  : path.join(skillRoot, 'assets/manus-web-dev/scripts/manus-app-workflow.mjs');
const result = spawnSync(process.execPath, [workflow, ...process.argv.slice(2)], {
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
