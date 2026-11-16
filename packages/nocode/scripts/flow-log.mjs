// One line per command, so "生成慢" is a measurement rather than a guess.
//
// Each command appends its own line to
// `<root>/forge/nocode-flow.log` and prints a one-line summary on stderr, so the split is
// in front of whoever asks the question, on the run that prompted it. Commands can overlap:
// their interval union measures occupied wall time, and their raw sum measures total work.
// The remainder includes model turns, file reads, manual edits, tool waits, and idle time;
// this ledger alone cannot attribute it to any one of those causes.
//
// The line is on stderr rather than in the emitted JSON on purpose: every command in this
// flow prints exactly one JSON document, several of them forge's own verbatim, and a key
// added to that contract is a key some caller's parse did not expect. stderr already
// carries this layer's progress lines and reaches the same tool result.
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const LOG_FILE = 'forge/nocode-flow.log';

// A stage is a command that takes the run root as its first positional. The rest have no
// run to be a stage of, and the ledger has nowhere to go but whatever directory they were
// typed in — `corpus` runs over a scratch dir, `precompute` over this install,
// `prd-payload` over a document, and `doctor` answers "can this install run at all",
// which is a question people ask from anywhere.
//
// Written as a rule rather than an exclusion list that grows: `doctor` was a stage for one
// afternoon, and `node --test` running it twice from a checkout left a `forge/` directory
// and a ledger in the repository root — the same pollution a real run's leftovers are, from
// an instrument that is supposed to be free.
//
// `payload` prints forge's own payload contract and takes no root at all; its first
// positional is `derive` or `extend`, which is exactly the shape that leaves a `forge/`
// directory named after a *verb* — one was created in this repository the first time it
// ran, before this line existed.
//
// `budget` takes a run root and is still not a stage: it reads the ledger, and an
// instrument that appends a line to the thing it is measuring reports its own cost as the
// run's.
const NO_RUN_ROOT = new Set(['doctor', 'prd-payload', 'precompute', 'corpus', 'budget', 'payload']);

export function isStage(command) {
  return Boolean(command) && !NO_RUN_ROOT.has(command);
}

export function logPath(root) {
  return path.join(root, LOG_FILE);
}

/** `4.0s`, `14m54s`, `1h04m` — the same string in the file and in the summary. */
export function duration(ms) {
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m${String(Math.round(seconds - minutes * 60)).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}m`;
}

const LINE = /^(\S+)\s+(\S+)\s+(\S+)\s+cmd=([\d.]+)s\s+gap=(-|[\d.]+s)/u;

/**
 * The ledger this root has recorded so far, oldest first.
 *
 * Parsed back out of the same line a person reads, rather than kept in a second machine
 * -readable file beside it: two files are two chances for the ledger and the log to
 * disagree about the run they describe.
 */
export function parseLedger(text) {
  const stages = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = LINE.exec(line.trim());
    if (!match) continue;
    const endedAt = Date.parse(match[1]);
    const ms = Math.round(Number(match[4]) * 1000);
    if (!Number.isFinite(endedAt) || !Number.isFinite(ms)) continue;
    stages.push({ endedAt, command: match[2], status: match[3], ms });
  }
  return stages;
}

/**
 * What the ledger adds up to: the two numbers that answer "did it regress".
 *
 * `commandMs` is the union of command intervals; `rawCommandMs` retains their summed cost.
 * `betweenMs` is everything else — model turns, file reads, hand edits, waits, idle time.
 * They are reported apart because reported
 * together they are the sentence that makes "20 秒生成一个 app" and "花了半小时" both true
 * and mutually contradictory.
 */
// Where the current run starts in a ledger that may hold several.
//
// A run root gets reused — an A/B bench alternating arms in one lane, a `--restart`, a
// second attempt after a refusal — and the ledger appends across all of them. Totals taken
// from the first line then charge the idle time *between* runs to `between`, which is the
// one column this whole file exists to make trustworthy: measured on two arms two hours
// apart, 13.2s of commands and `between 2h00m`, none of it a model turn.
//
// The boundary is structural rather than a threshold on the gap. `brief` is the entry of a
// run by construction — it writes `forge/brief.json`, and nothing that takes this root
// precedes it — so the last `brief` starts the current run. A ledger with no `brief` in it (a `redomain` session,
// a run picked up from `scaffold`) has no boundary to find and is summed whole, which is
// what it was doing before.
function currentRun(stages) {
  const at = stages.map(stage => stage.command).lastIndexOf('brief');
  if (at <= 0) return { from: 0, run: 1 };
  return { from: at, run: stages.filter(stage => stage.command === 'brief').length };
}

// Sort only the timing intervals. The ledger's stage order still determines which gates
// were passed; append order is not a reliable order of starts for concurrent commands.
function commandTiming(stages, { startedAt = -Infinity, endedAt = Infinity } = {}) {
  const intervals = [];
  const ranges = stages.map(stage => ({
    start: Math.max(startedAt, stage.endedAt - stage.ms),
    end: Math.min(endedAt, stage.endedAt),
    command: stage.command,
  })).filter(range => range.end >= range.start).sort((a, b) => a.start - b.start);
  for (const range of ranges) {
    const last = intervals.at(-1);
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else intervals.push({ ...range });
  }
  return {
    commandMs: intervals.reduce((total, interval) => total + interval.end - interval.start, 0),
    rawCommandMs: stages.reduce((total, stage) => total + stage.ms, 0),
    intervals,
  };
}

export function summarize(all) {
  if (all.length === 0) return null;
  const { from, run } = currentRun(all);
  const stages = all.slice(from);
  const { commandMs, rawCommandMs, intervals } = commandTiming(stages);
  const totalMs = intervals.at(-1).end - intervals[0].start;
  return {
    stages: stages.length,
    run,
    commandMs,
    rawCommandMs,
    betweenMs: Math.max(0, totalMs - commandMs),
    totalMs,
    failed: stages.filter(stage => stage.status !== 'ok').length,
    // Which ones, not just how many. `3 failed` sent a reader to reconstruct the answer by
    // arithmetic — subtracting one run's `stages`/`commandMs` from a later verdict's to
    // work out what had run in between — and the ledger knew all along. Distinct commands
    // in the order they first failed: a repair loop retries the same stage, and `derive,
    // derive, derive` names one problem three times.
    failedCommands: [...new Set(
      stages.filter(stage => stage.status !== 'ok').map(stage => stage.command),
    )],
    // 同一个阶段失败了几次 —— 循环的签名。
    //
    // `failedCommands` 去重是对的（三次 derive 是一个问题，不是三个），但去重之后「它在原地
    // 转了多少圈」也跟着没了，而那恰恰是唯一能把「还在推进」和「已经不收敛」分开的数。一次
    // 实测运行里 `verify` 连着失败 5 次、每次跑 6 分钟，findings 的那两项纹丝不动，而 40 多行
    // 日志里没有一行说得出「第 5 次了」。
    //
    // 只留失败 ≥2 次的：第一次失败是信息，第二次开始才是循环。
    repeatedFailures: [...stages.filter(stage => stage.status !== 'ok')
      .reduce((counts, stage) => counts.set(stage.command, (counts.get(stage.command) ?? 0) + 1), new Map())]
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1])
      .map(([command, count]) => ({ command, count })),
  };
}

// The budget, measured end to end rather than asserted stage by stage.
//
// `SKILL.md` used to state the ten-minute budget over `cmd=` alone, and every one of the
// eight delivered runs of one evaluation set answered the same way: the pipeline was inside
// it (1.5-5.7 minutes of commands) and the run was not (11.9-23.7 minutes from `brief` to a
// delivered product, median 19.0). Both sentences were true, and the one that was checked
// was the one nobody was asking about. A budget on `cmd=` cannot be missed by any amount of
// model time, which makes it a measurement of the wrong thing rather than a lenient one.
//
// So this is the number the request's author experiences: the wall clock from the run's own
// `brief` to the first product it could hand over — `gap=` included, because `gap=` is where
// every measured run spent 80-90% of itself. It is read out of the ledger the commands were
// already writing, so nothing has to be instrumented and nothing can be reported that did
// not happen.
export const DELIVERY_BUDGET_MS = 15 * 60 * 1000;

// What "deliverable" means, in the pipeline's own terms rather than in a self-report: the
// flow's three closing stages, in order, all `ok`. `scaffold` is the product existing,
// `verify` is the static gates passing over it, `smoke` is the live security/persistence
// probe. A run that stops earlier has not delivered, and the budget says `pending` rather
// than passing by omission.
//
// The two judges used to be stages four and five. They are reports — both self-scored (one
// measured `judge --url` 98.5 came back 2.2 externally; `judge --business` needs receipts
// this flow does not produce) — and they cost minutes each, so a sequence that closed on
// `judge-url` made every run pay for them to be called delivered. They are recorded in the
// ledger when run, and they count under `afterDelivery`, not against the fifteen minutes.
const DELIVERY_SEQUENCE = ['scaffold', 'verify', 'smoke'];

// `redomain` *is* a scaffold — `derive --force` plus `scaffold --restart` in one step — and
// a run whose lap begins with one closes the same sequence. Without this the second lap of
// a repaired run never counts as a delivery, so `afterDelivery.redelivered` reads `not
// re-verified` about a run that verified and judged twice, and a run that opened with
// `redomain` on a root scaffolded by an earlier run stays `pending` for ever.
const SCAFFOLD_COMMANDS = new Set(['scaffold', 'redomain']);

/**
 * The first valid delivery is historical; `closed` describes the product now.
 *
 * A rebuild discards all previous gates, even when it fails. A failed gate revokes its
 * earlier pass and everything downstream, so a retry cannot revive obsolete evidence.
 */
function deliveryProgress(stages) {
  let wanted = 0;
  let firstClosedIndex = -1;
  for (let index = 0; index < stages.length; index += 1) {
    const stage = stages[index];
    const step = SCAFFOLD_COMMANDS.has(stage.command)
      ? 0 : DELIVERY_SEQUENCE.indexOf(stage.command);
    if (step === -1) continue;
    if (step === 0) wanted = stage.status === 'ok' ? 1 : 0;
    else if (stage.status !== 'ok') wanted = Math.min(wanted, step);
    else if (step === wanted) wanted += 1;
    if (wanted === DELIVERY_SEQUENCE.length && firstClosedIndex === -1) firstClosedIndex = index;
  }
  return { firstClosedIndex, closed: wanted === DELIVERY_SEQUENCE.length };
}

/**
 * Where this run stands against the complete release sequence, asked *before* the stage that
 * is about to be recorded: `{ closedBefore, closesNow }`.
 *
 * `smoke` is the last stage of the sequence and the only one that can close it, so it is
 * also the only moment at which "this product is deliverable" is a fact rather than a
 * guess — and until now nothing said so at that moment. A measured 蕉庭 run went green on
 * both roots at 12:31 (verify ok ×2, smoke ok ×2) and kept going for another eighteen
 * minutes on landing-page copy and judge scores, because a score reads as a grade to raise
 * and a score is not a verdict about whether to stop. `budget` knew — `deliveredAt`,
 * `afterDelivery` and `redelivered` are all computed from this same walk — but `budget` is
 * a command somebody has to think to type, and the run that needs it is exactly the run
 * that has stopped thinking about the clock.
 *
 * Asked with a hypothetical `ok` stage appended rather than after the fact, because the
 * ledger line for the running command is written when it ends, and this is read while it
 * is still deciding what to print.
 */
export function deliveryState(all, { command = 'smoke' } = {}) {
  const ledger = Array.isArray(all) ? all : [];
  const stages = ledger.slice(currentRun(ledger).from);
  const closedBefore = deliveryProgress(stages).closed;
  return {
    closedBefore,
    closesNow: !closedBefore && deliveryProgress([...stages, { command, status: 'ok' }]).closed,
  };
}

/**
 * `{ verdict, elapsedMs, commandMs, gapMs, deliveredBy, largestGaps }` for the current run,
 * or `null` for a ledger with nothing in it.
 *
 * `verdict` is `ok` under budget, `over` past it, `pending` before the run has delivered
 * anything — and `pending` is never a pass: `elapsedMs` keeps counting, and a pending run
 * already past the budget reports `over`.
 *
 * `largestGaps` names the stage each gap ran *into*, because that is what identifies the
 * turn: the 6.7-minute mean gap of the measured set sits in front of the accepted `derive`,
 * and the 3.8-minute one in front of the second `fixtures`. A report of a slow run that
 * names neither has not been read.
 */
export function deliveryBudget(all, { targetMs = DELIVERY_BUDGET_MS, now = Date.now() } = {}) {
  if (!Array.isArray(all) || all.length === 0) return null;
  const { from } = currentRun(all);
  const stages = all.slice(from);
  const startedAt = Math.min(...stages.map(stage => stage.endedAt - stage.ms));
  const deliveredIndex = deliveryProgress(stages).firstClosedIndex;
  const deliveredAt = deliveredIndex === -1 ? null : stages[deliveredIndex].endedAt;
  const window = deliveredAt === null ? stages : stages.slice(0, deliveredIndex + 1);
  const lastEnd = Math.max(...stages.map(stage => stage.endedAt));
  const elapsedMs = (deliveredAt ?? Math.max(now, lastEnd)) - startedAt;
  // What happened *after* the product was first handed over, which used to be dropped on
  // the floor: `window` ends at the delivering `smoke`, so a run that read a later judge's
  // findings and went round again — `redomain`, a second `restore`, a second seeding, then
  // verify/preview/smoke/judge a second time — reported the first lap and called it the
  // run. Measured on a 59-module hotel console: `ok · prompt→app 10m17s of 15m00s`, on a
  // session whose wall clock was 24 minutes, half of it spent after that line was true.
  // The person who waited is not measuring laps, and a report they cannot reconcile with
  // their own clock is the instrument being wrong rather than the run being fine.
  const after = deliveredAt === null ? [] : stages.slice(deliveredIndex + 1);
  const sessionMs = (deliveredAt === null ? Math.max(now, lastEnd) : Math.max(lastEnd, deliveredAt))
    - startedAt;
  const { commandMs, rawCommandMs, intervals } = commandTiming(window);
  const gaps = [];
  for (let index = 1; index < intervals.length; index += 1) {
    const gap = intervals[index].start - intervals[index - 1].end;
    if (gap > 0) gaps.push({ beforeMs: gap, stage: intervals[index].command });
  }
  const afterTiming = commandTiming(after, { startedAt: deliveredAt ?? startedAt, endedAt: lastEnd });
  return {
    // Against the whole session, not the first lap. `elapsedMs` is still time-to-first-
    // deliverable — the number the budget was calibrated on and the one runs compare — but
    // a verdict drawn from it alone passes a 24-minute run because minute 10 was green
    // once. That is the same failure this budget was created to fix, one lap further out:
    // the sentence stayed true while it stopped being the answer to the question.
    verdict: Math.max(elapsedMs, sessionMs) > targetMs
      ? 'over'
      : (deliveredAt === null ? 'pending' : 'ok'),
    targetMs,
    elapsedMs,
    sessionMs,
    commandMs,
    rawCommandMs,
    gapMs: Math.max(0, elapsedMs - commandMs),
    stages: window.length,
    deliveredBy: deliveredAt === null ? null : DELIVERY_SEQUENCE.join(' → '),
    // `null` when the run stopped at its first delivery, so the common case reads exactly
    // as it did. When it is not null it is the honest remainder of the wall clock.
    afterDelivery: after.length === 0 ? null : {
      ms: sessionMs - elapsedMs,
      stages: after.length,
      commandMs: afterTiming.commandMs,
      rawCommandMs: afterTiming.rawCommandMs,
      ran: [...new Set(after.map(stage => stage.command))].join(' → '),
      // Whether the second lap closed the complete release sequence again. `false` is the worse
      // shape of the two: time was spent and the product was never re-verified after it.
      redelivered: deliveryProgress(after).closed,
    },
    largestGaps: gaps.sort((a, b) => b.beforeMs - a.beforeMs).slice(0, 3)
      .map(gap => `${duration(gap.beforeMs)} before ${gap.stage}`),
  };
}

/** 同一个阶段连着失败到第几次就不再让它跑。三次是尝试,第四次是重复。 */
export const REPAIR_LOOP_LIMIT = 3;

/**
 * 这一轮该不该停 —— `null` 表示接着跑,否则是一份说得出理由的拒绝。
 *
 * 判据是**代价**,不是次数。这一条是被数据逼出来的:一次实测运行里 `derive` 连着失败 8 次
 * 然后成功,全程 4 分钟 —— 8 次失败一共花了不到 2 秒,那是这条流水线正常的收敛过程,一刀切
 * 「失败三次就停」会把它砍在第四次上。同一次运行里 `verify` 失败 5 次,每次 6 分 28 秒,两项
 * findings 从第一次到第五次一个数都没动 —— 那是循环。
 *
 * 两者的区别不在次数,在于**重试本身贵不贵**:便宜的重试是在逼近答案,昂贵的重试是在重放
 * 同一个答案。所以门槛是「这个阶段光失败就烧掉的时间」超过交付预算的三分之一(5 分钟)。
 * 按上面那次的数:derive 1.6 秒,不拦;verify 三次就是 19 分钟,第四次拦下。
 *
 * `spentMs` 只数失败那几次的 `cmd=`,不数它们之间的模型时间:这道门问的是「这条命令自己
 * 烧掉了多少」,而模型时间已经由 `overBudgetClause` 在每一行上说了。
 */
export function repairLoopStop(all, command, {
  limit = REPAIR_LOOP_LIMIT,
  costFloorMs = DELIVERY_BUDGET_MS / 3,
} = {}) {
  if (!Array.isArray(all) || all.length === 0) return null;
  const stages = all.slice(currentRun(all).from)
    .filter(stage => stage.command === command && stage.status !== 'ok');
  if (stages.length < limit) return null;
  const spentMs = stages.reduce((total, stage) => total + stage.ms, 0);
  if (spentMs < costFloorMs) return null;
  return { command, failures: stages.length, spentMs, limit, costFloorMs };
}

/** 拒绝,写成人读的一段话 —— 说清为什么停、以及停下来之后该做什么。 */
export function repairLoopLine(stop) {
  if (!stop) return null;
  return `NOCODE_REPAIR_LOOP: ${stop.command} 在这一轮已经失败 ${stop.failures} 次,`
    + `光这条命令自己就烧掉 ${duration(stop.spentMs)}。第 ${stop.limit} 次之后不再自动重跑 —— `
    + `连着三次读到同一批发现,第四次读到的还是它。\n`
    + `现在该做的是交付已经成立的部分,并把剩下的发现原样报出来(哪几条、为什么改不动),`
    + `而不是再跑一遍 ${stop.command}。\n`
    + `确实需要再跑一次就加 --again;那是一次性的,不解除这道门。\n`;
}

/**
 * The budget for a run root, read off the ledger its own commands wrote. `null` when the
 * root has no ledger — a `budget` on a directory nothing has run in has nothing to report,
 * and inventing a start time for it would be the one thing this must never do.
 */
export async function budgetReport(root, options = {}) {
  const text = await readFile(logPath(root), 'utf8').catch(() => null);
  if (text === null) return null;
  return deliveryBudget(parseLedger(text), options);
}

/** The budget, as the one line a person reads. */
export function budgetLine(budget) {
  if (!budget) return null;
  const head = `prompt→app ${duration(budget.elapsedMs)} of ${duration(budget.targetMs)}`
    + ` (${duration(budget.commandMs)} commands, ${duration(budget.gapMs)} outside commands)`;
  // The repair lap is in the line, not only in the document: the line is what gets pasted
  // into a report, and a run whose second half is missing from it reads as a fast run.
  const lap = budget.afterDelivery
    ? ` · +${duration(budget.afterDelivery.ms)} after it`
      + ` (${budget.afterDelivery.ran}${budget.afterDelivery.redelivered ? '' : ', not re-verified'})`
      + ` · ${duration(budget.sessionMs)} in all`
    : '';
  if (budget.verdict === 'ok') return `nocode budget · ok · ${head}${lap}`;
  if (budget.verdict === 'pending') return `nocode budget · not delivered yet · ${head}${lap}`;
  return `nocode budget · OVER · ${head}${lap}`
    + (budget.largestGaps.length > 0 ? ` · largest: ${budget.largestGaps.join(', ')}` : '');
}

/** The one line, given this stage and the ledger it lands in. */
export function summaryLine(stage, totals) {
  const head = `nocode flow · ${stage.command} ${stage.status} ${duration(stage.ms)}`;
  if (!totals || totals.stages <= 1) return `${head} · stage 1 · ${LOG_FILE}`;
  const names = (totals.failedCommands ?? []).slice(0, 4).join(', ');
  const rest = (totals.failedCommands ?? []).length - 4;
  const failed = totals.failed > 0
    ? `, ${totals.failed} failed (${names}${rest > 0 ? ` +${rest} more` : ''})`
    : '';
  // The run number is said out loud so a ledger holding several is not read as one long
  // run — and so a bench that meant to start clean can see that it did not.
  const run = totals.run > 1 ? ` (run ${totals.run} in this root)` : '';
  // `since brief` rather than `total`: the same number, named for what it measures. A
  // reader who sees `3.2s in commands` beside `19m` cannot conclude the pipeline was fast
  // *and* the run was fast, which is the pair of sentences this ledger exists to separate.
  return `${head} · ${totals.stages} stages${failed}: ${duration(totals.commandMs)} in commands, `
    + `${duration(totals.betweenMs)} between them · ${duration(totals.totalMs)} since brief${run} `
    + `${overBudgetClause(totals)}· ${LOG_FILE}`;
}

/**
 * 超预算时，在每一行里说出来 —— 一行，不在别处。
 *
 * 这个判决 `deliveryBudget()` 一直算得出来，`verify` 也一直把它放进自己的 JSON。但那份 JSON
 * 是这条流水线里最大的一块输出，读它的人拿到的是中间被砍掉一万多字符的版本 —— 一次实测运行
 * 里预算字段就落在 `...[14267 chars omitted]...` 那一段里。于是一个跑了 3h19m、超出 15 分钟
 * 预算 13 倍的运行，打了四十多行流水线日志，没有一行提过预算。
 *
 * 信息早就有了，缺的是把它放在每一轮都活得下来的那一行上。所以这里不新算任何东西：`totalMs`
 * 就是行里已经在报的 `since brief`，`repeatedFailures` 就是上面那个计数。
 *
 * 两句话分开说，因为它们是两件事：超时说的是「已经花了多少」，反复失败说的是「还在不在前进」。
 * 一个跑了很久但每轮都在推进的运行不该被叫停；一个跑了很久、同一个阶段第 5 次失败的运行该。
 */
function overBudgetClause(totals) {
  if (!totals || !(totals.totalMs > DELIVERY_BUDGET_MS)) return '';
  const over = `· OVER the ${duration(DELIVERY_BUDGET_MS)} budget`
    + ` (${duration(totals.betweenMs)} of it outside commands) `;
  const worst = (totals.repeatedFailures ?? [])[0];
  if (!worst) return over;
  // 「第 N 次」是这句话的全部重量。三次是一条线：两次可能是修好了上一个、撞见下一个，
  // 三次开始说明这一轮读到的东西和上一轮一样，而重跑一遍不会让它变。
  const loop = worst.count >= 3
    ? `, and that is a repair loop rather than progress — deliver what works and report what does not`
    : '';
  return `${over.trimEnd()} · ${worst.command} has failed ${worst.count}×${loop} `;
}

const HEADER = '# nocode flow — one line per command. `cmd=` is this pipeline; `gap=` is the\n'
  + '# turn before it (model, edits, reads). A slow run is diagnosed by which column grew.\n';

/**
 * Append this stage and return the line to print. Never throws: a ledger that can fail a
 * command is a worse instrument than no ledger, and this one is measuring the command.
 */
export async function recordStage(root, stage) {
  try {
    const file = logPath(root);
    const previous = await readFile(file, 'utf8').catch(() => '');
    const stages = parseLedger(previous);
    const last = stages[stages.length - 1];
    const startedAt = stage.endedAt - stage.ms;
    const gap = last ? Math.max(0, startedAt - last.endedAt) : null;
    const line = `${new Date(stage.endedAt).toISOString()} ${stage.command} ${stage.status} `
      + `cmd=${(stage.ms / 1000).toFixed(1)}s gap=${gap === null ? '-' : `${(gap / 1000).toFixed(1)}s`}\n`;
    await mkdir(path.dirname(file), { recursive: true });
    await appendFile(file, previous ? line : HEADER + line, 'utf8');
    return summaryLine(stage, summarize([...stages, stage]));
  } catch {
    // Unwritable root, read-only disk, a `doctor` typed somewhere with no forge/ to make.
    // The stage still ran; say what it cost and drop the ledger.
    return `nocode flow · ${stage.command} ${stage.status} ${duration(stage.ms)}`;
  }
}

/** The run root a stage belongs to — its first positional, the way every branch reads it. */
export function stageRoot(positionals) {
  return path.resolve(positionals[0] ?? '.');
}
