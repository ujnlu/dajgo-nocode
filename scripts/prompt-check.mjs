#!/usr/bin/env node
// Local prompt probe: run a PRD through discovery -> planning -> scaffold without
// packaging, deploying, or a model in the loop, then audit what the contract
// actually promises against what the PRD asked for.
//
//   node scripts/prompt-check.mjs <prd.md> [--out <dir>] [--keep]
//
// The planning batch is normally authored by the generation AI. Here it is filled
// deterministically: the probe tests the machinery and the contract it produces,
// not the prose. Exit code is 1 when the audit finds PRD leaves the contract does
// not actually cover.
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BOOTSTRAP = path.join(SKILL_ROOT, 'packages/shared/scripts/bootstrap-selection.mjs');
const MAX_PLANNING_REPAIRS = 3;

function argument(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

// Run a workflow command and parse its JSON result. These commands exit nonzero on
// a blocked status while still printing the result, so the payload is read out of
// the error's stdout rather than lost to "Command failed".
function runJson(executable, args, options = {}) {
  try {
    return JSON.parse(execFileSync(executable, args, {
      encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options,
    }));
  } catch (error) {
    const stdout = String(error?.stdout ?? '');
    const start = stdout.indexOf('{');
    if (start >= 0) {
      try {
        return JSON.parse(stdout.slice(start));
      } catch { /* fall through to the raw failure below */ }
    }
    throw new Error(`${path.basename(args[0])} failed: ${String(error?.stderr ?? error?.message ?? error).trim().slice(0, 2000)}`);
  }
}

async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

// ---------------------------------------------------------------------------
// Deterministic planning-batch authoring
// ---------------------------------------------------------------------------

function fixtureValue({ entity, field, slot, referenceDate }) {
  const label = field.label ?? field.name;
  const seed = `${entity}-${slot}`;
  const date = (offset) => {
    const parsed = new Date(`${referenceDate ?? '2026-01-01'}T09:00:00.000Z`);
    parsed.setUTCDate(parsed.getUTCDate() - offset * 3);
    return parsed;
  };
  switch (field.type) {
    case 'image': return `https://example.invalid/${entity.toLowerCase()}-${slot}.jpg`;
    case 'url': return `https://example.invalid/${entity.toLowerCase()}/${slot}`;
    case 'number': return slot * 17;
    case 'date': return date(slot).toISOString().slice(0, 10);
    case 'datetime': case 'createdTime': return date(slot).toISOString();
    case 'relation': return `${String(field.relationEntity ?? 'record').toLowerCase()}-1`;
    case 'select': {
      const options = field.options ?? [];
      const option = options[(slot - 1) % Math.max(1, options.length)];
      return typeof option === 'object' ? option?.value : option ?? `${label}-${slot}`;
    }
    case 'status': {
      const options = field.options ?? [];
      return options[(slot - 1) % Math.max(1, options.length)]?.value ?? `state-${slot}`;
    }
    default: return `${label}·${seed}`;
  }
}

function authorPlanningResponse(rows, { salt = 0 } = {}) {
  const hintsByEntity = new Map();
  for (const row of rows) {
    if (row.kind === 'fixture-record' && row.fieldHints) {
      hintsByEntity.set(row.entity, { fields: row.fieldHints, referenceDate: row.referenceDate });
    }
  }
  return rows.map(row => {
    if (row.kind === 'page-family') {
      const facet = String(row.viewId ?? 'view').split('-').slice(-1)[0];
      // Rows sharing a family must agree on the family-level fields, so those are
      // derived from familyId while the per-View fields stay keyed to the View.
      const family = String(row.familyId ?? `family-${row.viewId}`).replace(/^family-/u, '');
      return {
        ...row,
        name: `${family} 业务族`,
        pageJob: `完成 ${family} 的主任务`,
        topology: `${family}：标识区 + 主记录区 + 统计侧栏`,
        responsiveTransformation: `桌面多栏在移动端折叠为单列，${family} 主区优先`,
        componentStrategy: `以业务组件承载 ${family} 记录，未覆盖交互用基础组件补齐`,
        industrySignature: `${family} 的行业视觉签名`,
        businessQuestion: `${facet} 当前呈现了哪些可行动的信息？`,
        primaryResult: `${facet} 的记录集合与计数即时可见`,
        primaryDecision: `决定在 ${facet} 上继续浏览还是提交内容`,
        primaryAction: `在 ${facet} 上执行主操作`,
        decisionSignals: [`${facet} 记录数量`, `${facet} 最近更新时间`],
      };
    }
    if (row.kind !== 'fixture-record') return row;
    const hints = hintsByEntity.get(row.entity);
    const slot = Number(String(row.slot).split('-')[1] ?? 1) + salt;
    const generated = {};
    for (const field of hints?.fields ?? []) {
      generated[field.name] = fixtureValue({
        entity: row.entity, field, slot, referenceDate: hints?.referenceDate ?? row.referenceDate,
      });
    }
    // Prefilled slot values (states the plan already assigned) keep their identity.
    return { ...row, record: { ...generated, ...(row.record ?? {}) } };
  });
}

async function settlePlanning(result, log) {
  let current = result;
  for (let attempt = 0; attempt <= MAX_PLANNING_REPAIRS; attempt += 1) {
    if (current.status !== 'planning-required' && current.status !== 'planning-repair-required') return current;
    const target = current.repairTarget
      ?? current.allowedWrites?.find(file => file.endsWith('.jsonl'));
    if (!target) return current;
    if (current.status === 'planning-repair-required') {
      log(`  规划修复 ${attempt}: ${current.diagnostic ?? '(未命名)'}`);
    }
    const rows = (await readFile(target, 'utf8')).trim().split(/\r?\n/u)
      .filter(Boolean).map(line => JSON.parse(line));
    const authored = authorPlanningResponse(rows, { salt: attempt * 100 });
    await writeFile(target, `${authored.map(row => JSON.stringify(row)).join('\n')}\n`);
    const command = current.afterAuthoringCommand ?? current.retryCommand;
    const parts = command.match(/"[^"]*"|\S+/gu).map(part => part.replace(/^"|"$/gu, ''));
    current = runJson(parts[0], parts.slice(1));
  }
  return current;
}

// ---------------------------------------------------------------------------
// Coverage audit
// ---------------------------------------------------------------------------

const STOPWORDS = new Set([
  '支持', '展示', '使用', '提供', '可以', '需要', '包含', '当前', '至少', '必须', '所有', '进行',
  'the', 'and', 'with', 'from', 'into', 'view', 'page', 'data', 'management',
]);

// Independent of the pipeline's own scorer on purpose: an auditor that shares the
// mapper's tokenizer would agree with it by construction.
function tokens(value) {
  const normalized = String(value ?? '').toLowerCase();
  const found = new Set(normalized.match(/[a-z][a-z0-9-]{2,}|[\p{Script=Han}]{2,}/gu) ?? []);
  for (const chunk of normalized.match(/[\p{Script=Han}]{2,}/gu) ?? []) {
    for (let index = 0; index < chunk.length - 1; index += 1) found.add(chunk.slice(index, index + 2));
  }
  return new Set([...found].filter(token => !STOPWORDS.has(token)));
}

function overlap(left, right) {
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  return shared;
}

function contractSearchText(definition) {
  const app = definition?.app ?? definition ?? {};
  const byKey = new Map();
  for (const view of app.views ?? []) {
    byKey.set(`view:${view.id}`, [view.id, view.title, view.label, view.type].filter(Boolean).join(' '));
  }
  for (const entity of app.entities ?? []) {
    byKey.set(`entity:${entity.name}`, [entity.name, entity.label].filter(Boolean).join(' '));
    for (const field of entity.fields ?? []) {
      byKey.set(`field:${entity.name}.${field.name}`, [field.name, field.label, entity.label].filter(Boolean).join(' '));
    }
  }
  for (const action of app.actions ?? []) {
    byKey.set(`action:${action.id}`, [action.id, action.label, action.type].filter(Boolean).join(' '));
  }
  for (const workflow of app.workflows ?? []) {
    byKey.set(`workflow:${workflow.id}`, [workflow.id, workflow.label].filter(Boolean).join(' '));
  }
  return byKey;
}

const EXPLICIT_LEAF = /^(?:module-[a-z0-9-]+|prompt-[a-f0-9]{12})$/u;
const UNGROUNDED_KINDS = new Set(['infrastructure', 'visual-constraint']);

// A PRD clause that names its own page or back-office module. When one of these
// maps to a view whose id and title share nothing with it, the contract has no
// surface for it -- the mapper reached for the first view in the app instead.
const NAMES_A_SURFACE = /(?:管理页|列表页|表单页|详情页|登录页|[一-鿿]{2,6}管理(?![员])|后台|仪表盘|工作台|控制台|\b(?:admin|dashboard|console|back[- ]?office)\b)/iu;

// Mutation verbs and the action types that can satisfy them. A leaf that says
// "delete" mapped to a create action is not covered, however valid the key is.
const MUTATION_INTENT = [
  { verb: /删除|移除|下架|\bdelete\b|\bremove\b/iu, types: new Set(['delete', 'remove']) },
  { verb: /编辑|修改|更新|\bedit\b|\bupdate\b/iu, types: new Set(['update', 'edit', 'upsert', 'update_status', 'transition']) },
  { verb: /新增|新建|创建|上传|提交|添加|\bcreate\b|\badd\b|\bupload\b|\bsubmit\b/iu, types: new Set(['create', 'upsert', 'submit']) },
];

function actionTypes(definition) {
  const app = definition?.app ?? definition ?? {};
  return new Map((app.actions ?? []).map(action => [`action:${action.id}`, String(action.type ?? '')]));
}

export function auditRequirementCoverage(coverage, definition) {
  const searchText = contractSearchText(definition);
  const types = actionTypes(definition);
  const missingSurface = [];
  const wrongAction = [];
  let audited = 0;
  let weak = 0;
  for (const requirement of coverage?.requirements ?? []) {
    if (requirement.decision !== 'accepted') continue;
    if (!EXPLICIT_LEAF.test(requirement.id ?? '')) continue;
    if (UNGROUNDED_KINDS.has(requirement.kind)) continue;
    audited += 1;
    const leafTokens = tokens(requirement.text);
    const keys = requirement.contractKeys ?? [];
    const viewKeys = keys.filter(key => key.startsWith('view:'));
    const bestView = viewKeys.reduce(
      (best, key) => Math.max(best, overlap(leafTokens, tokens(searchText.get(key) ?? key))), 0,
    );
    if (viewKeys.length > 0 && bestView === 0) weak += 1;
    if (NAMES_A_SURFACE.test(requirement.text) && viewKeys.length > 0 && bestView === 0) {
      missingSurface.push({ text: requirement.text, keys: viewKeys });
    }
    const intent = MUTATION_INTENT.find(item => item.verb.test(requirement.text));
    if (intent) {
      const actionKeys = keys.filter(key => key.startsWith('action:'));
      const satisfied = actionKeys.some(key => intent.types.has(types.get(key) ?? ''));
      if (actionKeys.length > 0 && !satisfied) {
        wrongAction.push({
          text: requirement.text,
          keys: actionKeys.map(key => `${key} (type=${types.get(key) ?? '?'})`),
        });
      }
    }
  }
  return { audited, weak, missingSurface, wrongAction };
}

// ---------------------------------------------------------------------------

async function main() {
  const args = process.argv.slice(2);
  const promptFile = args.find(arg => !arg.startsWith('--') && args[args.indexOf(arg) - 1] !== '--out');
  if (!promptFile) {
    throw new Error('Usage: prompt-check.mjs <prd.md> [--out <dir>] [--keep]');
  }
  const keep = args.includes('--keep');
  const outArgument = argument(args, '--out');
  const outDir = outArgument
    ? path.resolve(outArgument)
    : await mkdtemp(path.join(tmpdir(), 'dajgo-prompt-check-'));
  if (outArgument) await mkdir(outDir, { recursive: true });
  const log = message => process.stdout.write(`${message}\n`);

  log(`\n■ 输入\n  PRD  ${path.resolve(promptFile)}\n  工作目录 ${outDir}`);

  const prompt = await readFile(path.resolve(promptFile), 'utf8');
  log('\n■ 发现与脚手架');
  let result = runJson(process.execPath, [
    BOOTSTRAP,
    '--references', path.join(SKILL_ROOT, 'packages/shared/indexes'),
    '--prompt-stdin',
    '--industry-packs-root', path.join(SKILL_ROOT, 'packages/shared/IndustryPacks'),
    '--database-tool', 'auto', '--runtime', 'auto', '--through-scaffold',
    '--prompt-output', 'requirements/user-prompt.md',
    '--output-dir', outDir,
  ], { input: prompt });
  log(`  bootstrap: ${result.status}`);
  if (result.selectedIndustryPack) log(`  行业包: ${result.selectedIndustryPack}`);

  result = await settlePlanning(result, log);
  log(`  规划: ${result.status}`);
  if (result.status !== 'ready' && result.status !== 'planning-batch-applied') {
    log(`  诊断: ${result.diagnostic ?? result.reason ?? JSON.stringify(result).slice(0, 400)}`);
  }

  const appRoot = result.apps?.[0]?.appRoot ?? path.join(outDir, 'generated-app');
  const industry = path.join(appRoot, 'industry');
  if (!existsSync(industry)) {
    log('\n■ 结论\n  脚手架未产出契约，无法审计。');
    process.exitCode = 1;
    return;
  }

  const definition = await readJson(path.join(industry, 'final-app-definition.json'));
  const coverage = await readJson(path.join(industry, 'requirement-coverage.json'));
  const app = definition?.app ?? definition;
  log('\n■ 契约产物');
  log(`  视图 ${(app.views ?? []).length} / 实体 ${(app.entities ?? []).length} / 动作 ${(app.actions ?? []).length} / 角色 ${Object.keys(app.roles?.roles ?? {}).length}`);
  for (const view of app.views ?? []) {
    log(`    · ${view.id}  ${view.title ?? ''}${view.authRequired ? '  [需登录]' : ''}`);
  }
  log(`  动作: ${(app.actions ?? []).map(action => action.id).join(', ') || '(无)'}`);

  const preflightFile = path.join(outDir, 'selection.json.preflight-report.json');
  if (existsSync(preflightFile)) {
    const preflight = await readJson(preflightFile);
    log('\n■ 预检');
    log(`  status=${preflight.status}  blockers=${(preflight.blockers ?? []).length}`);
    for (const blocker of preflight.blockers ?? []) log(`    · ${blocker.code} ×${blocker.count ?? 1}`);
  }

  const audit = auditRequirementCoverage(coverage, definition);
  log('\n■ PRD 覆盖审计');
  log(`  受审需求 ${audit.audited} 条`);

  if (audit.missingSurface.length > 0) {
    log(`\n  ✗ PRD 命名的页面/模块在契约里没有对应视图 (${audit.missingSurface.length})`);
    for (const finding of audit.missingSurface) {
      log(`      ${finding.text.slice(0, 44)}`);
      log(`        被映射到 → ${finding.keys.join(', ')}`);
    }
  }
  if (audit.wrongAction.length > 0) {
    log(`\n  ✗ PRD 要求的写操作，映射到的动作类型无法满足 (${audit.wrongAction.length})`);
    for (const finding of audit.wrongAction) {
      log(`      ${finding.text.slice(0, 44)}`);
      log(`        被映射到 → ${finding.keys.join(', ')}`);
    }
  }
  log(`\n  ⚠︎ 与所映射视图零词面重叠的需求: ${audit.weak} 条（含中英文命名差异，仅供参考）`);

  const blocking = audit.missingSurface.length + audit.wrongAction.length;
  log('\n■ 结论');
  if (blocking === 0) {
    log('  契约为每一条可验证的 PRD 叶子提供了语义匹配的视图与动作。');
  } else {
    log(`  ${blocking} 条 PRD 需求被标记为 accepted，但契约里没有能满足它的 surface 或动作。`);
    log('  当前所有 gate 只校验"键存在且属于契约"，不校验语义，因此不会报错——');
    log('  这些功能会一路通过发布，直到部署后才发现缺失。');
    process.exitCode = 1;
  }
  log(`\n  应用根目录: ${appRoot}`);
  log(`  继续实现: node "${path.join(SKILL_ROOT, 'dajgo.mjs')}" next-batch "${appRoot}"\n`);

  if (!keep && !outArgument) await rm(outDir, { force: true, recursive: true });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
