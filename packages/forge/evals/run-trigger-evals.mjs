#!/usr/bin/env node
// Runs trigger-evals.json queries against a real `claude -p` session and checks
// whether the dajgo-forge Skill gets invoked, per the agentskills.io
// optimizing-descriptions methodology.
//
// Safety: each query runs inside an isolated sandbox directory (never this repo),
// and the child process is killed the instant the first tool_use block appears in
// the stream — before that tool actually executes — so a should-not-trigger query
// that wanders toward Bash/Edit never gets the chance to run anything for real.
//
// Usage:
//   SANDBOX=/tmp/dajgo-forge-trigger-eval RUNS=3 CONCURRENCY=4 \
//     node run-trigger-evals.mjs [trigger-evals.json] [--set train|validation]

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2).filter(a => !a.startsWith('--set'));
const setArgIdx = process.argv.indexOf('--set');
const SET_FILTER = setArgIdx >= 0 ? process.argv[setArgIdx + 1] : undefined;

const QUERIES_FILE = args[0] || path.join(here, 'trigger-evals.json');
const RUNS = Number(process.env.RUNS || 1);
const CONCURRENCY = Number(process.env.CONCURRENCY || 4);
const SANDBOX = process.env.SANDBOX || '/tmp/dajgo-forge-trigger-eval';
const SKILL_NAME = process.env.SKILL_NAME || 'dajgo-forge';
const PER_CALL_TIMEOUT_MS = Number(process.env.PER_CALL_TIMEOUT_MS || 90_000);
const MAX_BUDGET_USD = process.env.MAX_BUDGET_USD || '0.20';
const MODEL = process.env.EVAL_MODEL || 'sonnet';
const OUT = process.env.OUT || '/tmp/trigger-eval-results.json';

const data = JSON.parse(readFileSync(QUERIES_FILE, 'utf8'));
let queries = data.queries;
if (SET_FILTER) queries = queries.filter(q => q.set === SET_FILTER);

function runOnce(query) {
  return new Promise((resolve) => {
    const child = spawn('claude', [
      '-p', query,
      '--output-format', 'stream-json',
      '--verbose',
      '--model', MODEL,
      '--no-session-persistence',
      '--max-budget-usd', MAX_BUDGET_USD,
    ], { cwd: SANDBOX });

    let settled = false;
    const finish = (outcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { child.kill('SIGTERM'); } catch { /* already gone */ }
      resolve(outcome);
    };

    const timer = setTimeout(() => finish({ triggered: false, firstTool: 'TIMEOUT', reason: 'timeout' }), PER_CALL_TIMEOUT_MS);

    const rl = createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      if (settled || !line.trim()) return;
      let evt;
      try { evt = JSON.parse(line); } catch { return; }
      if (evt.type === 'assistant' && evt.message?.content) {
        for (const block of evt.message.content) {
          if (block.type === 'tool_use') {
            const triggered = block.name === 'Skill' && block.input?.skill === SKILL_NAME;
            finish({ triggered, firstTool: block.name, toolInput: block.input });
            return;
          }
        }
      }
      if (evt.type === 'result') {
        finish({ triggered: false, firstTool: null, reason: 'no_tool_use', subtype: evt.subtype });
      }
    });

    child.on('exit', () => finish({ triggered: false, firstTool: null, reason: 'exited_without_tool_use' }));
    child.on('error', (err) => finish({ triggered: false, firstTool: null, reason: `spawn_error:${err.message}` }));
  });
}

async function pMapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const jobs = [];
for (const q of queries) {
  for (let r = 0; r < RUNS; r++) jobs.push({ q, run: r });
}

let done = 0;
const jobResults = await pMapLimit(jobs, CONCURRENCY, async (job) => {
  const outcome = await runOnce(job.q.query);
  done++;
  process.stderr.write(
    `[${done}/${jobs.length}] ${job.q.id} run${job.run} -> triggered=${outcome.triggered} firstTool=${outcome.firstTool ?? 'none'}${outcome.reason ? ` (${outcome.reason})` : ''}\n`,
  );
  return { id: job.q.id, run: job.run, ...outcome };
});

const byId = {};
for (const r of jobResults) {
  (byId[r.id] ??= []).push(r);
}

const summary = queries.map((q) => {
  const runs = byId[q.id] || [];
  const triggers = runs.filter((r) => r.triggered).length;
  const rate = runs.length ? triggers / runs.length : null;
  const pass = rate === null ? null : q.should_trigger ? rate > 0.5 : rate < 0.5;
  return {
    id: q.id,
    query: q.query,
    should_trigger: q.should_trigger,
    set: q.set,
    runs: runs.length,
    triggers,
    trigger_rate: rate,
    pass,
    details: runs.map((r) => ({
      run: r.run,
      triggered: r.triggered,
      firstTool: r.firstTool,
      reason: r.reason,
      skillCalled: r.firstTool === 'Skill' ? r.toolInput?.skill : undefined,
      commandPreview: r.firstTool === 'Bash' ? String(r.toolInput?.command ?? '').slice(0, 120) : undefined,
    })),
  };
});

const trainSummary = summary.filter((s) => s.set === 'train');
const valSummary = summary.filter((s) => s.set === 'validation');
const passRate = (arr) => (arr.length ? arr.filter((s) => s.pass).length / arr.length : null);

const report = {
  skill_name: SKILL_NAME,
  runs_per_query: RUNS,
  model: MODEL,
  results: summary,
  train_pass_rate: passRate(trainSummary),
  validation_pass_rate: passRate(valSummary),
  overall_pass_rate: passRate(summary),
};

writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  train_pass_rate: report.train_pass_rate,
  validation_pass_rate: report.validation_pass_rate,
  overall_pass_rate: report.overall_pass_rate,
  failing: summary.filter((s) => s.pass === false).map((s) => ({ id: s.id, should_trigger: s.should_trigger, trigger_rate: s.trigger_rate })),
  out: OUT,
}, null, 2));
