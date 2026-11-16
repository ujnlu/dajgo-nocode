import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

function emptyReport() {
  return {
    schemaVersion: 2,
    contextTokens: null,
    inputTokens: 0,
    outputTokens: 0,
    creditsUsed: null,
    toolCalls: 0,
    commandRuns: 0,
    subprocessRuns: 0,
    failedCommands: 0,
    repairCycles: 0,
    browserQaRuns: 0,
    modelCalls: 0,
    expensiveModelCalls: 0,
    authoredFiles: 0,
    templateMaterializedFiles: 0,
    byStage: {},
    events: [],
  };
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function normalizedReport(report) {
  const empty = emptyReport();
  return {
    ...empty,
    ...report,
    byStage: report?.byStage && typeof report.byStage === 'object' ? report.byStage : {},
    events: Array.isArray(report?.events) ? report.events : [],
  };
}

export async function readCostReport(appRoot) {
  try {
    return normalizedReport(
      JSON.parse(await readFile(path.join(appRoot, '.manus/cost-report.json'), 'utf8')),
    );
  } catch (error) {
    if (error?.code === 'ENOENT') return emptyReport();
    throw error;
  }
}

export async function recordCostEvent(appRoot, event, platformUsage = {}) {
  const report = await readCostReport(appRoot);
  const isCommand = event.type === 'command';
  const isRepair = event.type === 'repair';
  const isBrowserQa = event.type === 'browser-qa';
  const isModel = event.type === 'model';
  const countsAsToolCall = ['browser-qa', 'command', 'model', 'operation', 'repair'].includes(event.type);
  const stage = String(event.stage ?? 'unknown');
  const previousStage = report.byStage[stage] ?? {
    calls: 0,
    commandRuns: 0,
    modelCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    creditsUsed: 0,
  };
  const eventCredits = finite(platformUsage.creditsUsed);
  const next = {
    ...report,
    schemaVersion: 2,
    contextTokens: Number.isFinite(platformUsage.contextTokens)
      ? platformUsage.contextTokens
      : report.contextTokens,
    inputTokens: finite(report.inputTokens) + finite(platformUsage.inputTokens),
    outputTokens: finite(report.outputTokens) + finite(platformUsage.outputTokens),
    creditsUsed: Number.isFinite(platformUsage.creditsUsed)
      ? finite(report.creditsUsed) + eventCredits
      : report.creditsUsed,
    toolCalls: finite(report.toolCalls) + (countsAsToolCall ? 1 : 0),
    commandRuns: finite(report.commandRuns) + (isCommand ? 1 : 0),
    subprocessRuns: finite(report.subprocessRuns) + finite(event.subprocessCount, isCommand ? 1 : 0),
    failedCommands: finite(report.failedCommands) + (isCommand && event.status === 'failed' ? 1 : 0),
    repairCycles: finite(report.repairCycles) + (isRepair ? 1 : 0),
    browserQaRuns: finite(report.browserQaRuns) + (isBrowserQa ? 1 : 0),
    modelCalls: finite(report.modelCalls) + (isModel ? 1 : 0),
    expensiveModelCalls: finite(report.expensiveModelCalls)
      + (isModel && event.modelClass === 'expensive' ? 1 : 0),
    authoredFiles: finite(report.authoredFiles) + finite(event.authoredFiles),
    templateMaterializedFiles: finite(report.templateMaterializedFiles)
      + finite(event.templateMaterializedFiles),
    byStage: {
      ...report.byStage,
      [stage]: {
        ...previousStage,
        calls: finite(previousStage.calls) + 1,
        commandRuns: finite(previousStage.commandRuns) + (isCommand ? 1 : 0),
        modelCalls: finite(previousStage.modelCalls) + (isModel ? 1 : 0),
        inputTokens: finite(previousStage.inputTokens) + finite(platformUsage.inputTokens),
        outputTokens: finite(previousStage.outputTokens) + finite(platformUsage.outputTokens),
        creditsUsed: finite(previousStage.creditsUsed) + eventCredits,
      },
    },
    events: [...report.events, { ...event, at: new Date().toISOString() }].slice(-200),
  };
  const target = path.join(appRoot, '.manus/cost-report.json');
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

export function compactCostSummary(report) {
  return {
    creditsUsed: report.creditsUsed,
    contextTokens: report.contextTokens,
    inputTokens: report.inputTokens,
    outputTokens: report.outputTokens,
    toolCalls: report.toolCalls,
    commandRuns: report.commandRuns,
    subprocessRuns: report.subprocessRuns,
    failedCommands: report.failedCommands,
    repairCycles: report.repairCycles,
    browserQaRuns: report.browserQaRuns,
    modelCalls: report.modelCalls,
    expensiveModelCalls: report.expensiveModelCalls,
    authoredFiles: report.authoredFiles,
    templateMaterializedFiles: report.templateMaterializedFiles,
  };
}

export function executionBudgetProblems(report, executionProfile, nextEvent = {}) {
  const budgets = executionProfile?.budgets ?? {};
  const problems = [];
  // Aggregate token, file, tool, command, and model budgets are observability targets.
  // They must never interrupt a valid build or coerce a lower-quality product. Only
  // repeated identical stage work remains a hard loop breaker.
  const stageLimit = budgets.stageInvocationLimits?.[nextEvent.stage];
  if (Number.isInteger(stageLimit)) {
    const stageCalls = (report?.events ?? []).filter(
      event => event?.stage === nextEvent.stage
        && event?.status === 'passed'
        && (!nextEvent.inputDigest || event?.inputDigest === nextEvent.inputDigest),
    ).length;
    if (stageCalls >= stageLimit) {
      problems.push(`${nextEvent.stage} stage invocations ${stageCalls}/${stageLimit}`);
    }
  }
  return problems;
}
