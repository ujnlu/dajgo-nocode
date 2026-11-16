#!/usr/bin/env node
// `nocode X` in SKILL.md is shorthand for `node "$NOCODE" X` — resolve the install
// root fresh in every shell, same convention dajgo-forge's own SKILL.md documents and
// the same reason: `$NOCODE` does not survive across separate tool calls.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { commandUsage, unknownCommand, usage } from './scripts/commands.mjs';
import { withTypeableGuidance } from './scripts/lib/typeable-commands.mjs';
import { appSummary } from './scripts/summary.mjs';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { failureCause } from './scripts/lib/failure-cause.mjs';
import { isStage, recordStage, stageRoot } from './scripts/flow-log.mjs';

const [, , command, ...rest] = process.argv;

// Same shape as forge.mjs's own `flag`/`positionals` — space-separated values
// (`--runtime auto`, not `--runtime=auto`), so a flag typed the way forge's own
// SKILL.md and `--help` show it works identically here.
function flag(name, fallback = undefined) {
  const index = rest.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = rest[index + 1];
  return value && !value.startsWith('--') ? value : true;
}

// The two judge modes are separate reports (neither is a release stage). Keeping them
// distinct in the ledger prevents one green score from silently standing in for the other.
const ledgerCommand = command === 'judge'
  ? (flag('business') ? 'judge-business' : 'judge-url')
  : command;

function positionals() {
  const out = [];
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (token.startsWith('--')) {
      const next = rest[index + 1];
      if (next && !next.startsWith('--')) index += 1;
      continue;
    }
    out.push(token);
  }
  return out;
}

function emit(value) {
  process.stdout.write(`${JSON.stringify(withTypeableGuidance(value))}\n`);
  // A failing verdict names itself on stderr, beside the ledger's own summary line. Here
  // rather than in each branch for the reason `stampFlow` is: the branches print three
  // different ways, and a cause said per branch is a cause the next branch forgets. See
  // scripts/lib/failure-cause.mjs for why the name is not added to the JSON instead.
  const cause = failureCause(value, command);
  if (cause) process.stderr.write(`${cause}\n`);
  refreshSummary();
}

// `forge/app-summary.md` is what a *later* session reads instead of the 13.6k-token brief
// that was written for the session that generated the app. Refreshed here rather than at
// each command that changes the contract, for the reason enumerating those points always
// fails: the one that is forgotten is the one that leaves a wrong answer on disk. Every
// command ends at `emit`, so every command leaves it current.
//
// Synchronous, because `emit` is: the file is ~2KB and the guard below reads a digest
// before deciding to write, so a command that changed nothing pays a hash and no write.
// Bookkeeping never fails the command — same rule `recordVerdict` follows.
function refreshSummary() {
  try {
    const root = path.resolve(positionals()[0] ?? '.');
    const contract = path.join(root, 'generated-app/industry/final-app-definition.json');
    if (!existsSync(contract)) return;
    const digest = createHash('sha256').update(readFileSync(contract)).digest('hex').slice(0, 16);
    const target = path.join(root, 'forge/app-summary.md');
    if (existsSync(target) && readFileSync(target, 'utf8').includes(`@${digest} `)) return;
    const summary = appSummary(root);
    if (summary.status !== 'ok') return;
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, `${summary.body}\n`);
  } catch {
    // A run root that is read-only, or a contract mid-write, is not this command's problem.
  }
}

// The verdict `emit` just printed, kept beside the app as well as in the stream.
// `judge` has always written `.manus/visual-judge.json`; `verify` and `smoke` wrote
// nothing, so an acceptance pass over a finished run had no on-disk evidence of either
// and had to rerun them or trust a hand-written summary. Bookkeeping never fails the
// command: see scripts/lib/run-report.mjs.
async function recordVerdict(root, command, result) {
  const { resolveAppRoot } = await import('./scripts/lib/app-root.mjs');
  const { recordRunReport } = await import('./scripts/lib/run-report.mjs');
  await recordRunReport(resolveAppRoot(root), command, result);
}

function onProgress(message) {
  process.stderr.write(`${message}\n`);
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

// The values `scaffold` passes through, refused here rather than three stages away.
//
// Both flags reach `bootstrap-selection.mjs`, which validates them *after* resolving the
// pack and writing the selection -- so a wrong value costs a scaffold's 18-49s to be told
// it was wrong. Neither list is long and neither is guessable: a recorded run typed
// `--database-tool drizzle --runtime node`, which name the ORM this template uses and the
// runtime it runs on, and were rejected one at a time across four round trips.
const SCAFFOLD_VALUES = {
  runtime: ['auto', 'local', 'remote'],
  'database-tool': ['auto', 'local-sqlite', 'execute_sql', 'supabase_execute_sql', 'none'],
};

// `execute_sql` and `supabase_execute_sql` are real values of the flag, and whether there
// is an adapter behind either is a fact about `ProviderAdapters/` -- checked, not asserted.
//
// This block used to refuse both unconditionally, on the grounds that `ProviderAdapters/`
// held only `local-sqlite`. That was true when it was written and is the shape this repo
// keeps paying for: a hardcoded claim about the tree, which goes on being printed after
// the tree changes. `local-sqlite` is no longer the only directory there, and a request
// naming MySQL now selects the MySQL target through `database-request.mjs` without this
// flag ever being typed -- so a refusal keyed on a constant would have blocked the flag
// while the request path sailed past it.
//
// Still said at the moment the flag is typed rather than at preflight: the alternative is
// what the recorded run did -- brief and derive a whole second run root for a database
// this install cannot build.
const PROVIDER_FOR_TOOL = {
  execute_sql: ['mysql', 'MySQL'],
  supabase_execute_sql: ['supabase-postgres', 'Postgres'],
};

async function missingProviderAdapter(value) {
  const named = PROVIDER_FOR_TOOL[value];
  if (!named) return null;
  const [provider, label] = named;
  const { assetPaths } = await import('./scripts/lib/assets.mjs');
  const { access } = await import('node:fs/promises');
  const root = await assetPaths().then(paths => paths.root, () => null);
  if (!root) return null;   // 定位不到资产是另一个问题，不是这一个
  try {
    await access(path.join(root, 'ProviderAdapters', provider));
    return null;
  } catch {
    return { provider, label };
  }
}

async function invalidScaffoldFlag(name, value) {
  if (value === undefined || value === true) return null;
  const allowed = SCAFFOLD_VALUES[name];
  if (allowed.includes(value)) {
    const absent = name === 'database-tool' ? await missingProviderAdapter(value) : null;
    return absent
      ? {
        status: 'blocked',
        stage: 'nocode-scaffold',
        error: `NOCODE_DATABASE_PROVIDER_UNAVAILABLE: \`--database-tool ${value}\` names `
          + `${absent.label}, and this install has no \`ProviderAdapters/${absent.provider}\`. `
          + 'forge accepts the flag and preflight then refuses it — `Database provider is '
          + 'not installable by this Skill` — after the pack has been resolved and the '
          + 'selection written.',
        decide: 'Scaffold on the local provider (omit the flag) and say so in the handover: '
          + 'the entities, roles, lifecycle and rules all come from the request, and the '
          + 'transport does not. A request that genuinely requires ' + absent.label + ' needs '
          + `a provider adapter under \`ProviderAdapters/${absent.provider}\`, which is `
          + 'upstream of this skill.',
      }
      : null;
  }
  return {
    status: 'blocked',
    stage: 'nocode-scaffold',
    error: `NOCODE_FLAG_INVALID: \`--${name} ${value}\` is not one of ${allowed.join(' | ')}.`,
    decide: `Omit the flag for the default (\`auto\`), or pass one of the values above. `
      + '`nocode scaffold --help` prints them with what each one costs.',
  };
}

// The two things a request can ask for that no later command will deliver, said here
// because `brief` is the last cheap moment. Written to stderr beside forge's own blocks —
// `brief`'s stdout is piped into the next command in the documented flow, and a note is
// not a payload. Failing open on purpose: a request this cannot read is not a reason to
// stop a brief that already succeeded.
// The corpus's own label→name agreement, read once and only for `--draft`.
//
// 1,137 entity labels and 11,073 field labels the 416 shipped packs already settled, which
// is what lets 患者 arrive as `Patient` rather than as `Entity1`. Optional on purpose: a
// standalone install with no corpus still drafts, with `Entity<n>` names and a report line
// per invented one, rather than refusing over a dictionary.
// A corpus row whose own name is a placeholder, which a derived pack writes when nobody
// named the entity: 68 of the index's 1,137 label→name pairs read `Capability311`, and
// their labels are 机构管理 / 角色管理 / 区域管理 / 床位管理 / 数据字典 — the vocabulary of
// every back office there is. Adopting one puts `Capability321` in the route table, the
// database and every generated class name, silently and with no report line, because from
// the draft's side it looks exactly like a resolved name. `Entity<n>` plus the report entry
// that says so is the honest answer to a label the corpus never really named.
const PLACEHOLDER_NAME = /^(?:capability|entity|object|model|item|role)\d+$/iu;

async function draftDictionaries() {
  try {
    const { readIndex } = await import('./scripts/lib/assets.mjs');
    const rows = await readIndex('manus-entity-index.jsonl');
    const dictionary = new Map();
    const fieldNames = new Map();
    for (const row of rows) {
      // Not filtered here: `entityNaming` rejects a placeholder-shaped name where the
      // name is actually chosen, so a caller passing its own dictionary is covered too.
      if (row?.label && row?.entity && !dictionary.has(row.label)) dictionary.set(row.label, row.entity);
      for (const field of row?.fields ?? []) {
        if (field?.label && field?.name && !fieldNames.has(field.label)) fieldNames.set(field.label, field.name);
      }
    }
    // The same index one file over, for the same question about a role: 117 distinct
    // labels across the 416 packs, which is what keeps a drafted persona id out of the
    // realm of invention. Read separately so a corpus missing it still drafts entities.
    const roleDictionary = new Map();
    try {
      for (const row of await readIndex('manus-role-index.jsonl')) {
        if (row?.label && row?.roleId && !PLACEHOLDER_NAME.test(row.roleId) && !roleDictionary.has(row.label)) {
          roleDictionary.set(row.label, row.roleId);
        }
      }
    } catch { /* no role index in this install; ids fall back to `role<n>` and are reported */ }
    return { dictionary, fieldNames, roleDictionary };
  } catch {
    return {};
  }
}

async function reportRequestStack(root) {
  try {
    const { readFile } = await import('node:fs/promises');
    const { requestStackNote } = await import('./scripts/request-stack.mjs');
    const note = requestStackNote(await readFile(path.join(root, 'forge/user-prompt.md'), 'utf8'));
    if (!note) return;
    // The one stage that can still open the attachment for free. `derive` is the flow's
    // single authoring turn and it runs next; a column it does not know about is a
    // `redomain` later. See scripts/attachment-columns.mjs for the measurement.
    if (note.attachment) {
      const { attachmentInventory, withAttachmentColumns } = await import('./scripts/attachment-columns.mjs');
      const profiled = await attachmentInventory(root, note.attachment.namedIn);
      note.attachment = withAttachmentColumns(note.attachment, profiled);
    }
    process.stderr.write(`${JSON.stringify({ REQUEST_STACK: note }, null, 2)}\n`);
  } catch {
    // no prompt on disk, or an unreadable one — forge has already said so if it matters.
  }
}

// 请求自己写下的业务规则,在**授权 payload 之前**摆出来。
//
// 这些规则本来就在请求里(这批 PRD 的第 6 章标题就叫「状态、规则、权限与异常」,
// 实测 20 份共 161 条、每份都有、平均 8.1 条),而它们是 rubric 的 D1 逐条问的东西 ——
// 已交付订单不可更改、序列号重复要警告、缺料自动建子工单。
//
// 在这一行存在之前,`statedRules` 只出现在两个太晚的地方:`verify`(产品已经生成完)
// 和 repair 的 packet(更晚)。**作者写 payload 的那一刻看不到它** —— 而那是这些规则
// 还能被写进契约的唯一时刻:`transitions` / `validation` / `unique` / `generatedOnCreate`
// 都只能在 derive 时声明。实测 14 个生成产物里 9 个的 `business-rules.ts` 与模板字节相同,
// 一条属于自己的规则都没有。
//
// 带 `kinds` 的条目已经认出了契约落点(约 28%);没有 kinds 的那些要读懂才知道怎么落,
// 它们是有界 AI 那一轮的输入,不是这里能替作者决定的。
async function reportStatedRules(root) {
  try {
    const request = await readFile(path.join(root, 'forge/user-prompt.md'), 'utf8');
    const { statedRules, classifyRules } = await import('./scripts/lib/stated-rules.mjs');
    const rules = classifyRules(statedRules(request));
    if (rules.length === 0) return;
    const mapped = rules.filter(rule => rule.kinds?.length);
    process.stderr.write(`${JSON.stringify({ STATED_RULES: {
      count: rules.length,
      withContractKey: mapped.length,
      // `workflow` 和 `roles` 不是 derive 独占的:`nocode extend` 的载荷就带 `workflows` /
      // `roles` / `integrations`。此前这句把七个键一并说成「只能在 derive 时声明」,而走行业包
      // 快路的运行根本不经过 derive —— 一份 HR 交付读到这句,通知那一族规则就没有人再去声明。
      why: '请求「状态、规则、权限与异常」一章写下的规则。带 `kinds` 的请落到那个契约键上——'
        + '`transitions` / `validation` / `unique` / `generatedOnCreate` / `terminalLock` 只能在 '
        + 'derive 时声明,scaffold 之后契约就定了;`workflow`(通知/提醒:`record_transitioned` → '
        + '`create_record` 带 `recipients`,配一张 `inbox` 列表 View)和 `roles` 在 scaffold 之后'
        + '仍可经 `nocode extend <root> --stdin` 补上,走行业包快路的运行就在这里补。'
        + '没有 `kinds` 的要读懂才知道怎么落,那是这一轮该想清楚的部分。',
      decide: '契约表达得了的先进契约——那些 `verify` 看得见;契约表达不了的(跨实体不变量、'
        + '需要人判断的守恒)才写进生成应用的 `business-rules.ts`。',
      rules,
    } }, null, 2)}\n`);
  } catch {
    // 请求不在盘上,或读不出来 —— forge 已经说过了。
  }
}

// 请求里写着两个产品时，在 brief 这一轮说出来——那是拆分还免费的最后一刻。
async function reportTwoProductSplit(stdout) {
  try {
    const { splitNote } = await import('./scripts/two-product-split.mjs');
    const text = String(stdout ?? '');
    const start = text.indexOf('{');
    if (start === -1) return;
    const note = splitNote(JSON.parse(text.slice(start)));
    if (note) process.stderr.write(`${JSON.stringify({ NOCODE_SPLIT_BEFORE_AUTHORING: note }, null, 2)}\n`);
  } catch {
    // brief 的输出不是 JSON 就不说话：forge 已经就它自己解析出的东西说过话了。
  }
}

// 解析到的包本身就不是一个领域时，在 brief 这一轮说出来——那是唯一还便宜的时刻。
async function reportStampedPack(root) {
  try {
    const { stampedPackNote } = await import('./scripts/stamped-pack.mjs');
    const note = await stampedPackNote(root);
    if (note) process.stderr.write(`${JSON.stringify({ PACK_IS_A_TABLE_OF_CONTENTS: note }, null, 2)}\n`);
  } catch {
    // 包读不到就不说话：forge 已经就它自己解析出的东西说过话了。
  }
}

async function main() {
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    process.stdout.write(usage());
    return;
  }

  // `nocode <command> --help`, before any branch reads a positional. Without this the
  // flag *was* the positional: `scaffold --help` resolved `--help` to the run root and
  // forge answered `No brief at <cwd>/forge/brief.json`, which is a true sentence about a
  // root nobody meant and no help at all.
  if (rest.includes('--help') || rest.includes('-h')) {
    const help = commandUsage(command);
    if (help) {
      process.stdout.write(help);
      return;
    }
  }

  if (command === 'delivery') {
    const { deliveryCommand } = await import('./scripts/delivery-decision.mjs');
    const result = await deliveryCommand(path.resolve(positionals()[0] ?? '.'), flag('file'),
      { acceptDraft: flag('accept-draft') === true });
    emit(result);
    if (result.status === 'blocked') process.exitCode = 1;
    return;
  }

  // `derive` with no payload source refuses here, before any gate that reads the root:
  // a `--payload` typed from memory used to be forwarded to forge untouched, and forge
  // then waited on stdin for eleven minutes with nothing on either stream saying why.
  if (command === 'derive' && !rest.includes('--stdin') && !rest.includes('--payload')
    && !rest.includes('--frontend-manifest') && !rest.some(token => /^--?h(elp)?$/u.test(token))) {
    emit({
      status: 'refused',
      code: 'NOCODE_DERIVE_NEEDS_PAYLOAD',
      detail: 'derive takes its payload from stdin (--stdin < payload.json) or a file (--payload payload.json); without one, forge waits on stdin indefinitely.',
      next: `nocode derive ${path.resolve(positionals()[0] ?? '.')} --stdin < payload.json`,
    });
    process.exitCode = 1;
    return;
  }

  // 第四次不跑。
  //
  // 位置是这道门的一半意义:它要拦在**两条 verify 路的前面**。往下有两个分派会接走 `verify`
  // —— 客户端那条 `frontendCommand`,和服务端那条 —— 拦在其中任何一条里面,另一条就照跑。
  // 更别说拦进 `verify()` 函数体:那等于跑完 6 分钟再告诉你不该跑,而这道门的全部意义就是
  // **不付那笔钱**。
  //
  // 判据在 `repairLoopStop()`,按代价不按次数,那里写了为什么。
  if (command === 'verify' && !flag('again')) {
    const { repairLoopStop, repairLoopLine, parseLedger, logPath } = await import('./scripts/flow-log.mjs');
    const root = path.resolve(positionals()[0] ?? '.');
    const stop = repairLoopStop(parseLedger(await readFile(logPath(root), 'utf8').catch(() => '')), 'verify');
    if (stop) {
      process.stderr.write(repairLoopLine(stop));
      emit({ status: 'stopped', code: 'NOCODE_REPAIR_LOOP', ...stop, line: repairLoopLine(stop).trim() });
      process.exitCode = 1;
      return;
    }
  }

  // Explicit client-only requests use the same declarative command sequence, with
  // browser-local data instead of invoking the server-only forge compiler.
  if (['derive', 'scaffold', 'fixtures', 'verify', 'preview', 'smoke', 'judge'].includes(command)) {
    const { frontendCommand } = await import('./scripts/frontend-pipeline.mjs');
    const root = path.resolve(positionals()[0] ?? '.');
    const result = await frontendCommand(command, root, {
      manifest: flag('frontend-manifest'), apply: Boolean(flag('apply')),
      port: flag('port') === undefined ? undefined : Number(flag('port')), url: flag('url'), business: Boolean(flag('business')),
      viewports: flag('viewports'),
    });
    if (result) {
      await recordVerdict(root, ledgerCommand, result);
      emit(result);
      if (result.status === 'blocked') process.exitCode = 1;
      return;
    }
  }

  // Attachment profiling only reads the supplied source and writes its profile;
  // it may precede brief. Applying a mapping enters the server compiler instead.
  if (['redomain', 'render', 'extend', 'repair', 'restore', 'compose'].includes(command)
    || (command === 'data' && flag('apply'))) {
    const { readDelivery } = await import('./scripts/delivery-decision.mjs');
    const delivery = await readDelivery(path.resolve(positionals()[0] ?? '.'));
    if (delivery.status !== 'ok' || delivery.delivery !== 'server') {
      emit(delivery.status !== 'ok' ? delivery : { status: 'blocked', code: 'FRONTEND_COMMAND_UNSUPPORTED', detail: 'This command invokes the server compiler. Use the frontend manifest derive/scaffold flow.' });
      process.exitCode = 1;
      return;
    }
  }

  if (command === 'doctor') {
    const { doctor } = await import('./scripts/doctor.mjs');
    emit(await doctor({ verbose: Boolean(flag('verbose')) }));
    return;
  }

  if (command === 'brief') {
    const root = path.resolve(positionals()[0] ?? '.');
    // brief takes stdin, but this process's own stdin is what a passthrough must
    // relay — spawn with inherited stdin instead when --prompt-stdin was passed.
    // Nothing may run before this branch: an earlier `runForge(['brief', ...])` here
    // ran the whole pack resolution a second time against an empty (`stdio: ignore`)
    // stdin, doubling the stage's wall clock and writing a promptless brief the real
    // run then had to overwrite.
    if (flag('prompt-stdin')) {
      const { spawn } = await import('node:child_process');
      const { forgeRoot } = await import('./scripts/lib/assets.mjs');
      const forge = await forgeRoot();
      //
      // stdout is piped rather than inherited, and written through verbatim. The relay
      // that matters is *stdin* — that is what the comment above is about, and it stays
      // inherited. What piping stdout buys is `recordRequestGap` below: forge says which
      // of the request's terms this pack cannot hold, and until now it said it to the
      // terminal and nowhere else, so `scaffold` two commands later had no way to know
      // it had been said. Every byte still reaches the caller in order.
      let briefOut = '';
      await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [path.join(forge, 'forge.mjs'), 'brief', root, '--prompt-stdin'], {
          stdio: ['inherit', 'pipe', 'inherit'],
        });
        // Buffered rather than relayed byte for byte: forge's `next` here names the next
        // command in forge's own spelling, and that is the first instruction of every run.
        // The output is one JSON line and the command takes under a second, so there is no
        // progress for streaming to show — see lib/typeable-commands.mjs.
        child.stdout.on('data', chunk => { briefOut += chunk; });
        child.on('error', reject);
        child.on('close', code => (code === 0 ? resolve() : reject(new Error(`forge brief exited ${code}`))));
      });
      const { withTypeableJsonLines } = await import('./scripts/lib/typeable-commands.mjs');
      process.stdout.write(withTypeableJsonLines(briefOut));
      const { recordRequestGap } = await import('./scripts/request-gap.mjs');
      await recordRequestGap(root, briefOut);
      await reportRequestStack(root);
      await reportStatedRules(root);
      await reportStampedPack(root);
      await reportTwoProductSplit(briefOut);
      return;
    }
    const { runForge } = await import('./scripts/lib/run-forge.mjs');
    const run = await runForge(['brief', root], { cwd: process.cwd() });
    process.stdout.write(run.stdout);
    if (run.stderr) process.stderr.write(run.stderr);
    const { recordRequestGap } = await import('./scripts/request-gap.mjs');
    await recordRequestGap(root, run.stdout);
    await reportRequestStack(root);
    await reportStampedPack(root);
    await reportTwoProductSplit(run.stdout);
    if (run.code !== 0) process.exitCode = 1;
    return;
  }

  // `brief` is not always the last step before `scaffold`. It measures how much of the
  // request the resolved industry pack actually covers, and on a request no pack
  // carries it says so and `forge scaffold` then refuses outright
  // (`REQUIREMENT_DOMAIN_GAP` -> "pack-authoring-required"). A real 59-module hotel
  // operations PRD landed on a 9-entity restaurant pack covering 11% of its nouns and
  // could not be built by this flow at all — the answer is forge's own `derive`, and
  // with no passthrough here the documented five commands had no way to reach it. Same
  // stdin relay as `brief`, for the same reason.
  // The authoring turn, when the request already did the authoring.
  //
  // `derive`'s payload is the one thing in this flow a model still writes, and on a
  // generated PRD it is 44 entities and 791 fields transcribed out of 785KB — the loop that
  // shipped a 12-field cap and lost 客户回访's fields 13 through 23. This reads the
  // document's own tables instead. It writes nothing and touches no root: the payload goes
  // to stdout so the next command in the pipe is `derive` itself, and the report goes to
  // stderr so the pipe stays clean.
  if (command === 'prd-payload') {
    const source = positionals()[0];
    if (!source) {
      process.stderr.write('NOCODE_PRD_PAYLOAD_NO_SOURCE: name the PRD file to compile.\n');
      process.exitCode = 1;
      return;
    }
    const { readFile, writeFile } = await import('node:fs/promises');
    const { prdPayload } = await import('./scripts/prd-payload.mjs');
    const flag = name => {
      const at = rest.indexOf(`--${name}`);
      return at >= 0 ? rest[at + 1] : undefined;
    };
    let text;
    try {
      text = await readFile(path.resolve(source), 'utf8');
    } catch (error) {
      process.stderr.write(`NOCODE_PRD_PAYLOAD_UNREADABLE: ${String(error.message ?? error)}\n`);
      process.exitCode = 1;
      return;
    }
    // `--draft` is the prose half of the same question, and it is a separate flag rather
    // than a fallback: the refusal below is load-bearing (a payload compiled from a
    // document that states no domain would be a domain quietly missing 38 entities), and
    // a draft is a different promise — what the request states outright, so that `derive`
    // can run at t=0 and the authoring turn starts from its warnings instead of producing
    // them. Measured over eight delivered runs: `prd-payload` refused 7 of 7 readable
    // requests, and the gap before each run's first `derive` was 7.9-10.6 minutes.
    const draft = rest.includes('--draft');
    // 登记点 1/2：参数解析。`--allow-raw-prose-domain` 是
    // `NOCODE_PRD_RAW_PROSE_NO_DOMAIN` 那道门的逃逸开关，必须在这里认出来，否则拒绝信息里
    // 写的那条 fix 命令行不认 —— 一个作者读到「加这个开关重跑」、照做、又被同一道门拦住。
    // R16 Lane B 在 `--allow-ambiguous-page-subject` 上正是漏了这一步，撞上了绕不过去。
    // 登记点 2/2 在下面 `prdDraft(...)` 的入参里。
    const allowRawProseDomain = rest.includes('--allow-raw-prose-domain');
    // The language the PRD names for its own interface, when it names one. Neither
    // compiler below defaults `locale` any more: a hardcoded one is read by `derive` as
    // the author's own statement and outranks what `brief` resolved from this same
    // document, which is how a Chinese-language PRD asking for
    // `阿拉伯语和英语双语界面` shipped a console in Chinese. Absent a named one, the key is
    // omitted and brief decides. `--locale` still wins over both.
    const { assetPaths } = await import('./scripts/lib/assets.mjs');
    const { namedLanguages, preferredInterfaceLanguage } = await import(
      path.join((await assetPaths()).scripts, 'generation-locale.mjs'),
    );
    const interfaceLanguages = namedLanguages(text, { interfaceOnly: true });
    // Which of them the product is written in, when the request names several. The
    // decision lives in `generation-locale.mjs` because `locale` is what sets the
    // writing direction, and taking the first row of a constant table shipped one LTR
    // and one RTL console off the same PRD.
    const interfaceLocale = preferredInterfaceLanguage(interfaceLanguages);
    let compiled;
    try {
      if (draft) {
        const { prdDraft } = await import('./scripts/prd-draft.mjs');
        compiled = prdDraft(text, {
          name: flag('name'),
          interfaceLanguages,
          // 登记点 2/2：转发。开关在这里递进 `prdDraft`，那道门才真的能被放行。
          allowRawProseDomain,
          ...(interfaceLocale ? { interfaceLocale } : {}),
          ...(flag('locale') ? { locale: flag('locale') } : {}),
          ...(flag('audience') ? { audience: flag('audience') } : {}),
          ...(await draftDictionaries()),
        });
      } else {
        compiled = prdPayload(text, {
          name: flag('name'),
          ...(interfaceLocale ? { locale: interfaceLocale } : {}),
          ...(flag('locale') ? { locale: flag('locale') } : {}),
          ...(flag('audience') ? { audience: flag('audience') } : {}),
        });
      }
    } catch (error) {
      process.stderr.write(`${String(error.message ?? error)}\n`);
      process.exitCode = 1;
      return;
    }
    const json = `${JSON.stringify(compiled.payload, null, 2)}\n`;
    const out = flag('out');
    if (out) await writeFile(path.resolve(out), json, 'utf8');
    else process.stdout.write(json);
    process.stderr.write(`${JSON.stringify(draft ? {
      ...compiled.report,
      ...(out ? { out: path.resolve(out) } : {}),
      // The loop this exists to make possible, written where the draft is handed over.
      // `derive` costs 0.5-0.6s and reports the whole set — predictable refusals, unread
      // request fields, unevaluable grants, unpresented entities — so running it on the
      // draft turns the authoring turn's *output* into its *input*. Across eight delivered
      // runs the second `derive` of each cost 0.5-1.3 minutes of model time against 7.9-10.6
      // for the first, and the difference is exactly that: the second one had the list.
      next: `nocode derive <root> --stdin < ${out ?? '<draft>'}`
        + '  # then edit the draft against everything derive reports, and derive again',
      warning: 'A draft, not a payload. Every list under `toAuthor` is work this could not '
        + 'do from the request: an invented entity name reaches the route table and the '
        + 'database, a role holding only `read` cannot write anything, and no view, action '
        + 'or workflow is written at all.',
    } : {
      status: 'ok',
      ...compiled.report,
      ...(out ? { out: path.resolve(out) } : {}),
      // Said here rather than discovered later: these are the two slots a payload compiled
      // from a schema cannot fill, and both are reported again by `derive` itself.
      notAuthored: 'entityPresentation — `derive` reports the entities left unpresented. '
        + 'Views and navigation come from §5 and §6 where the document states them; '
        + '`surfaces.unjoined` names every route that could not be joined to a module.',
      next: `nocode derive <root> --stdin < ${out ?? '<payload>'}`,
    }, null, 2)}\n`);
    return;
  }

  // `derive`, and the same thing again on a root that has already been scaffolded.
  //
  // Changing the *domain* after `scaffold` is a three-command chain, and every command in
  // it is a refusal telling you the next one: `derive` refuses the root
  // (`DERIVE_AFTER_SCAFFOLD`), `derive --force` makes `scaffold` refuse
  // (`RUN_IN_PROGRESS`), and `scaffold --restart` moves the whole app aside and hands back
  // a restore list. Nothing about that sequence is a decision -- it is one intention
  // spelled in three refusals, and each refusal costs a model round trip to read and
  // answer.
  //
  // Measured on a delivered run that changed its domain twice (an entity needed an
  // `action`, a field was typed `email` and had to be `text`, a Dashboard named one entity
  // and needed three, and duplicate number plates forced a different `primaryField`): both
  // changes were made by hand-editing `local-packs/<pack>/app-definition.json` instead --
  // which works, and drifts from the payload that produced it -- and each one still cost a
  // `--restart`, a re-authored seed plan, and four `fixtures` invocations. 3.5 minutes of
  // the 27, for two edits that were decided before either was typed.
  //
  // So it is one command. Same payload, same precheck, same `derive`; then the restart
  // this flow already knows how to make cheap, since `restartCost` filters the generated
  // pages off the restore list and `restoreSeedPlan` copies the records back. What it does
  // not do is decide *whether* the domain should change -- `forge extend` still adds a
  // capability in place, and this is for the case where the payload itself was wrong.
  // The payload contract, printed rather than grepped for.
  //
  // `forge payload derive` is a real command with a real answer -- every key, the field
  // `types` list, the two `roles` spellings, and the `actions` / `workflows` / `queries`
  // grammar -- and nothing in this flow could type it: forge is vendored here, not on
  // PATH. So `derive --help` pointed at `references/derive-payload.md` instead, which
  // carries the judgement (what to declare, what refuses, why) and deliberately not the
  // key list. A measured run followed that pointer, did not find the action shape, the
  // `set_state` step, the two role spellings or the legal View `type`s in it, and read
  // `derive-domain.mjs` and `contract-commands.mjs` for them: eight minutes of `rg`
  // before an authoring turn it was meant to precede, one of those greps escaping this
  // install and dying at the shell's two-minute timeout, on a run whose entire pipeline
  // cost two minutes. Both halves are now typeable, and each says the other exists.
  // The `entities` block of a `derive` payload, written from the attachment's own profile.
  //
  // The transcription this replaces is the expensive half of an attachment run: 297 columns
  // across 24 files, hand-named. The measured run hand-wrote a ~50-entry label table for five
  // of those files and let the other nineteen fall back to `column01…column17` — which is
  // exactly what `WARNING_BUCKET_ENTITIES` then reported, on eighteen entities, against an
  // author who was following the instruction. The corpus has 3,423 field labels with agreed
  // names and answers most of this archive outright.
  if (command === 'payload' && positionals()[0] === 'columns') {
    const root = path.resolve(positionals()[1] ?? '.');
    const { readFile } = await import('node:fs/promises');
    const profilePath = path.join(root, 'forge/data-profile.json');
    const profile = await readFile(profilePath, 'utf8').then(JSON.parse).catch(() => null);
    if (!profile) {
      process.stderr.write(`NOCODE_NO_DATA_PROFILE: ${profilePath} is not there — run \`nocode data `
        + '<root> <zip|dir>` first, which is what writes it.\n');
      process.exitCode = 1;
      return;
    }
    const { attachmentEntities } = await import('./scripts/attachment-payload.mjs');
    const { fieldNames } = await draftDictionaries();
    const drafted = attachmentEntities(profile, fieldNames);
    emit({
      entities: drafted.entities,
      YOURS: 'Two keys per entity, and they are the two this cannot know: `name` and `label` are '
        + 'the file stem, and the business calls that ledger something. `primaryField` is the '
        + 'first column and is often not the one that names a record on a list. Everything else '
        + 'is transcription and is done — read `unresolved` and fix what reads wrong, then paste '
        + 'the block into the payload and add the entities the attachment has no file for.',
      unresolved: drafted.unresolved.slice(0, 40),
      ...(drafted.unresolved.length > 40
        ? { unresolvedOmitted: drafted.unresolved.length - 40 }
        : {}),
      skippedEmptyColumns: drafted.skippedEmpty,
      note: 'Columns with no value on any row get no field: a field for one is a column blank on '
        + 'every record. `primaryFieldRepeats` is on every entity here because a ledger repeats '
        + 'by nature — take it off where the file really is one row per thing.',
    });
    return;
  }

  // 写完载荷、还没跑 derive 的那一秒能跑的检查。
  //
  // `derive` 自己也会报这些，但它是**三段拒绝**里的第一段：precheck 报语义、编译报形状
  // （`EXTEND_INVALID`）、`scaffold` 报需求覆盖，每段各要一次往返。语料上量过：记了次数的
  // 32 轮里 derive 全部跑了不止一次。这个命令把能在载荷自己身上判定的那些一次报完。
  //
  // `--payload <file>` 或 `--stdin`。给了 `<root>` 就顺带跑 `derivePrecheck` 的语义那半；
  // 没给也能用——形状检查不需要 root、不需要请求原文。
  if (command === 'payload-lint') {
    const positional = positionals()[0] ?? null;
    const flagAt = rest.indexOf('--payload');
    const file = flagAt >= 0 ? rest[flagAt + 1] : null;
    let payloadText = null;
    if (file) payloadText = await readFile(path.resolve(file), 'utf8');
    else if (rest.includes('--stdin')) payloadText = await readStdin();
    if (payloadText === null) {
      emit({
        status: 'blocked',
        code: 'NOCODE_PAYLOAD_LINT_NEEDS_PAYLOAD',
        detail: 'payload-lint 要一份载荷：`--payload <file>` 或 `--stdin < payload.json`。',
      });
      process.exitCode = 1;
      return;
    }
    let payload = null;
    try {
      payload = JSON.parse(payloadText);
    } catch (error) {
      emit({
        status: 'blocked',
        code: 'NOCODE_PAYLOAD_UNPARSEABLE',
        detail: `载荷不是合法 JSON：${String(error?.message ?? error).slice(0, 200)}`,
      });
      process.exitCode = 1;
      return;
    }
    const { payloadShapeDefects } = await import('./scripts/payload-shape.mjs');
    const findings = payloadShapeDefects(payload);
    // 语义那半要 root：它读 brief 与请求原文。没有 root 就只报形状，并说清楚少了什么，
    // 而不是假装检查全跑过了——「空结果不是干净的结果」。
    let semantic = null;
    if (positional) {
      const root = path.resolve(positional);
      try {
        const { derivePrecheck, refusesRun } = await import('./scripts/derive-precheck.mjs');
        semantic = await derivePrecheck(root, payloadText);
        // 同一个问题不报两遍。形状检查能在没有 root 时就说出来，语义预检说得更细——
        // 两个都在时留下细的那个，读的人少读一条，而且不会以为是两处毛病。
        const covered = new Set(semantic.map(row => row.code));
        const shadowed = new Map([
          ['NOCODE_DEFAULT_ROLE_TOP_LEVEL', 'NOCODE_DEFAULT_ROLE_MISPLACED'],
          ['NOCODE_COLOR_TOKEN_KEY', 'NOCODE_VISUAL_SYSTEM_UNCOMPILABLE'],
        ]);
        for (const [mine, theirs] of shadowed) {
          if (!covered.has(theirs)) continue;
          const at = findings.findIndex(row => row.code === mine);
          if (at >= 0) findings.splice(at, 1);
        }
        findings.push(...semantic);
      } catch (error) {
        semantic = null;
        findings.push({
          severity: 'warn',
          code: 'NOCODE_PRECHECK_UNAVAILABLE',
          detail: `语义预检没能执行：${String(error?.message ?? error).slice(0, 160)}`,
          why: '这是「检查未执行」，不是「检查通过」。',
        });
      }
    }
    const blocking = findings.filter(refusesRun);
    emit({
      status: blocking.length > 0 ? 'blocked' : 'ok',
      checked: semantic === null ? 'shape' : 'shape+semantic',
      ...(semantic === null && positional === null
        ? { note: '没有给 <root>，所以只跑了形状检查。语义那半（请求要的东西declared 了吗、'
          + '协议落点、页面形态）要 `nocode payload-lint <root> --payload <file>`。' }
        : {}),
      findings,
      next: blocking.length > 0
        ? '先修 `block`/`error` 那几条——它们每一条都会让 derive 或 scaffold 拒绝一次。'
        : 'nocode derive <root> --payload <file>',
    });
    if (blocking.length > 0) process.exitCode = 1;
    return;
  }

  if (command === 'payload') {
    const which = positionals()[0] ?? 'derive';
    if (which !== 'derive' && which !== 'extend') {
      emit({
        status: 'blocked',
        code: 'NOCODE_PAYLOAD_UNKNOWN',
        detail: `no payload contract for "${which}" -- this takes \`derive\` or \`extend\`.`,
      });
      process.exitCode = 1;
      return;
    }
    const { forgeRoot } = await import('./scripts/lib/assets.mjs');
    const forge = await forgeRoot();
    const { payloadHelp } = await import(path.join(forge, 'scripts/payload-help.mjs'));
    const help = payloadHelp(which);
    // Whole, on demand. This used to be the only form, and the argument for it is in
    // `scripts/payload-index.mjs` together with the measurement that retired it: 86.7 KB
    // over 44 keys, truncated by the harness on the first call, fetched five times in one
    // authoring turn. `--whole` keeps it one flag away for a reader who wants all of it.
    if (flag('whole') === true) {
      process.stdout.write(`${JSON.stringify(help, null, 2)}\n`);
      return;
    }
    const { payloadIndexResult, selectedKeys } = await import('./scripts/payload-index.mjs');
    const asked = flag('key') ?? flag('keys');
    if (asked !== undefined && asked !== true) {
      const selected = selectedKeys(help, asked);
      emit(selected);
      if (selected.status === 'blocked') process.exitCode = 1;
      return;
    }
    // The whole contract on disk, under the run root when one was given and beside the
    // other scratch documents otherwise — `payload derive` is documented and used without
    // a root, and an index pointing at a file nobody wrote is the failure this borrows its
    // shape from (`forge/data-profile.json`, same fix, same reason).
    const { tmpdir } = await import('node:os');
    const givenRoot = positionals()[1];
    const documentPath = givenRoot
      ? path.resolve(givenRoot, `forge/payload-${which}.json`)
      : path.join(tmpdir(), `nocode-payload-${which}.json`);
    const wrote = await mkdir(path.dirname(documentPath), { recursive: true })
      .then(() => writeFile(documentPath, `${JSON.stringify(help, null, 2)}\n`))
      .then(() => true)
      .catch(() => false);
    // Unwritable destination: the contract still has to reach the reader, so it does,
    // whole. An index is a convenience and must never be the reason an answer is lost.
    if (!wrote) {
      process.stdout.write(`${JSON.stringify(help, null, 2)}\n`);
      return;
    }
    emit(payloadIndexResult(help, { which, documentPath }));
    return;
  }

  if (command === 'derive' || command === 'redomain') {
    const redomain = command === 'redomain';
    const root = path.resolve(positionals()[0] ?? '.');
    const { spawn } = await import('node:child_process');
    const { forgeRoot } = await import('./scripts/lib/assets.mjs');
    const forge = await forgeRoot();
    const forwarded = [
      ...rest.filter(token => token !== String(root) && token !== positionals()[0]
        && token !== '--allow-field-loss' && token !== '--allow-unstated-polarity'
        && token !== '--allow-ambiguous-page-subject'
        && token !== '--allow-uncovered-journey'
        && token !== '--allow-unbound-subject'
        && token !== '--allow-single-language'
        && token !== '--allow-flattened-journey'
        && token !== '--allow-hand-entered-amounts'
        && token !== '--allow-trpc-only-api'
        && token !== '--allow-foreign-platform'
        && token !== '--allow-unwired-payment'
        && token !== '--skip-install'),
      // `--force` is what `derive` calls consent to replace the contract the app is
      // compiled from. Typing `redomain` is that consent, so it is not a second flag to
      // remember; on a root that was never scaffolded the flag is simply unused.
      ...(redomain && !rest.includes('--force') ? ['--force'] : []),
    ];
    // Only a `--stdin` invocation carries a payload to look at; `--help` and friends go
    // straight through untouched, and reading stdin on those would hang waiting for a
    // payload nobody is going to send.
    // `--payload <file>` is the same thing read from a file. It exists because the
    // flag was typed from memory, forwarded to forge untouched, and forge then sat on
    // stdin for eleven minutes with nothing on either stream saying why: a run whose
    // commands total under two minutes lost half its budget to a flag nobody refused.
    const payloadFlagAt = rest.indexOf('--payload');
    const payloadFile = payloadFlagAt >= 0 ? rest[payloadFlagAt + 1] : null;
    const readsStdin = rest.includes('--stdin') || payloadFile !== null;
    if (payloadFlagAt >= 0) {
      forwarded.splice(forwarded.indexOf('--payload'), payloadFile && forwarded.includes(payloadFile) ? 2 : 1);
      if (!forwarded.includes('--stdin')) forwarded.push('--stdin');
    }
    let payloadText = null;
    let cleared = false;
    // 上一轮在同一个根上报出的结构性缺声明,读回来。
    //
    // 这是**读回点**。R14 把 `declarationGaps()` 造出来时它只写 stderr,而 stderr 是那一轮的
    // 终端回滚——下一次授权迭代是一个新进程、新的模型回合,它看不见。所以那份账现在落在
    // `forge/declaration-gap.json`(`scripts/lib/declaration-gap.mjs`),而这一行把它取回来。
    // 先例是 `request-gap.mjs`:`brief` 的 `REQUEST_GAP` 同样只到 stdout,一次实测的宠物寄养
    // 运行因此交付了一个只有一个实体的产品——四个被点名的词没人读。
    //
    // 读回来的那份账走两条出口,因为这条判支有两种结局:
    //   - 拒绝时 → 折进下面那份 `status: 'blocked'` 的 stdout 文档(`carriedFromLastAttempt`)
    //   - 通过时 → 打在 stderr 上,因为普通 `derive` 的 stdout 是 forge 自己那份报告,
    //     它 `inherit` 直通,这个进程没有可折叠的文档。`redomain` 有,所以那条路折进去。
    const {
      declarationGapNote, readDeclarationGap, recordDeclarationGap,
    } = await import('./scripts/lib/declaration-gap.mjs');
    const carriedGap = readsStdin ? declarationGapNote(await readDeclarationGap(root)) : null;
    if (readsStdin) {
      if (payloadFile !== null) {
        if (!payloadFile || payloadFile.startsWith('--')) {
          process.stdout.write(`${JSON.stringify({ status: 'refused', code: 'NOCODE_DERIVE_NEEDS_PAYLOAD', detail: '--payload takes a file path.' }, null, 2)}\n`);
          process.exitCode = 1;
          return;
        }
        payloadText = await readFile(path.resolve(payloadFile), 'utf8');
      } else {
        const chunks = [];
        for await (const chunk of process.stdin) chunks.push(chunk);
        payloadText = Buffer.concat(chunks).toString('utf8');
      }
      // 五个数组键被写成映射时,先还原,再往下走。
      //
      // 不还原的代价是实测出来的:`derive` 不会拒绝一个映射,它会撞进某个 `.map` 里抛一条
      // 裸 `TypeError` —— `declared.map is not a function`、`object is not iterable`、
      // `entityPresentation.some is not a function`。一轮授权会话里连撞三次,每次一个往返,
      // 而三次都不是乱写:`payload derive` 的 `views` 段当时写着 actions「keyed by entity」。
      // 归一化在这一层,forge 收到的永远是文档写的那个形状(见 `payload-list-shapes.mjs`)。
      const { normalizePayloadText } = await import('./scripts/lib/payload-list-shapes.mjs');
      const shaped = normalizePayloadText(payloadText);
      payloadText = shaped.text;
      for (const finding of shaped.findings) {
        process.stderr.write(`\n${JSON.stringify(finding, null, 2)}\n\n`);
      }
      const shapeBlock = shaped.findings.find(finding => finding.severity === 'block');
      if (shapeBlock) {
        process.stdout.write(`${JSON.stringify({
          status: 'blocked',
          code: shapeBlock.code,
          detail: shapeBlock.detail,
          fix: shapeBlock.fix,
        }, null, 2)}\n`);
        process.exitCode = 1;
        return;
      }
      const { derivePrecheck, refusesRun } = await import('./scripts/derive-precheck.mjs');
      // `--allow-field-loss` is consumed here and not forwarded: it is this skill's flag
      // about this skill's check, and `forge derive` would refuse an argument it does not
      // declare. `--allow-unstated-polarity` is the same shape, for the `category` half of
      // the structural declaration gate.
      //
      // `--allow-ambiguous-page-subject` 是第三个同形状的。它必须登记在这里,否则那道门
      // **撞上了就绕不过去** —— block 本身经由通用的 `severity === 'block'` 分支已经生效,
      // 而它 `fix` 里写的那个开关命令行不认,于是一个作者读到「加这个开关重跑」、照做、
      // 又被同一道门拦住。一道拒绝而无法放行的门比没有门更糟:它把一个「结构答不出、
      // 请你决定」变成了一个死胡同。
      //
      // `--allow-uncovered-journey` 是第四个,给「声明够不够」那道门
      // (`NOCODE_CORE_JOURNEY_UNCOVERED`)。**两处**都要登记:这一行(参数解析)和上面
      // 那份转发白名单。R16 Lane B 漏的是转发那一半,所以这里把实测记下来:把上面那一行
      // 摘掉之后,这一版的 `forge derive` **仍然**放它过去(它忽略不认识的参数),exit 0 ——
      // 所以这个开关今天不靠转发白名单也能用。它照样登记在那里,理由是转发白名单是
      // 「这个开关属于 nocode 而不属于 forge」的唯一声明处,而 `--allow-field-loss` 那条
      // 注释里的「`forge derive` would refuse an argument it does not declare」说明这份宽容
      // 不是契约。少登记一处,就是把一道门能不能放行押在下游的宽容上。
      const allowFieldLoss = rest.includes('--allow-field-loss');
      const allowUnstatedPolarity = rest.includes('--allow-unstated-polarity');
      const allowAmbiguousPageSubject = rest.includes('--allow-ambiguous-page-subject');
      const allowUncoveredJourney = rest.includes('--allow-uncovered-journey');
      // 给「行级收窄有没有主体可绑」那道门(`NOCODE_SUBJECT_BINDING_MISSING`)。
      const allowUnboundSubject = rest.includes('--allow-unbound-subject');
      // 第五个同形状的开关,给「请求要了几门语言」那道门(`NOCODE_LANGUAGES_UNDECLARED`)。
      // 同上:转发白名单与这一行两处都要登记。
      const allowSingleLanguage = rest.includes('--allow-single-language');
      // 第六个:给「请求要的是不是一条流程」那道门(`NOCODE_STRUCTURAL_VIEW_GAP`)。
      const allowFlattenedJourney = rest.includes('--allow-flattened-journey');
      // 第七个:给「自动算的钱有没有被声明成算出来的」那道门(`NOCODE_COMPUTED_AMOUNT_MISSING`)。
      const allowHandEnteredAmounts = rest.includes('--allow-hand-entered-amounts');
      // 第八个:给「对外 HTTP 接口存在吗」那道门(`NOCODE_EXTERNAL_API_UNSUPPORTED`)。
      const allowTrpcOnlyApi = rest.includes('--allow-trpc-only-api');
      // 第九个:给「点名的支付网关接上了吗」那道门(`NOCODE_PAYMENT_GATEWAY_UNWIRED`)。
      const allowUnwiredPayment = rest.includes('--allow-unwired-payment');
      // 第十个:给「请求点名的是一个低代码平台吗」那道门(`NOCODE_PLATFORM_STACK_UNSUPPORTED`)。
      const allowForeignPlatform = rest.includes('--allow-foreign-platform');
      const findings = await derivePrecheck(root, payloadText, {
        allowFieldLoss, allowUnstatedPolarity, allowAmbiguousPageSubject,
        allowUncoveredJourney, allowSingleLanguage, allowFlattenedJourney,
        allowUnboundSubject, allowForeignPlatform,
        allowHandEnteredAmounts, allowTrpcOnlyApi, allowUnwiredPayment,
      });
      for (const finding of findings) process.stderr.write(`\n${JSON.stringify(finding, null, 2)}\n\n`);
      // 而这一行是**写盘点**:同一批 findings 里的结构性缺声明,折成一份跨轮的账。
      // 一条缺口都没有时它删掉上一轮那份记录,而不是把过期的结论留在盘上拦住这一轮。
      await recordDeclarationGap(root, findings);
      // A field the payload never declares cannot be recovered downstream: it is absent
      // from the schema, the API and every surface, and every gate after this one measures
      // the product against the payload rather than against the request. So this one stops
      // here instead of reporting into a run that will look clean.
      const blocking = findings.filter(refusesRun);
      if (blocking.length > 0) {
        process.stdout.write(`${JSON.stringify({
          status: 'blocked',
          code: blocking[0].code,
          detail: blocking[0].detail,
          fix: blocking[0].fix,
          // 拒绝的那份文档里就带上逐条清单。一句「有 3 处缺声明」没法动手,
          // 「Entity4.status 有 3 个取值和一张转移图、一个 category 都没有」可以 ——
          // 而这份 stdout 是下一个回合唯一读得到的东西。
          ...(Array.isArray(blocking[0].gaps) ? { gaps: blocking[0].gaps } : {}),
          ...(carriedGap ? { carriedFromLastAttempt: carriedGap } : {}),
        })}\n`);
        process.exitCode = 1;
        return;
      }
      // 通过了,而上一轮报过的缺口这一轮还在(`stillUnanswered`)。这是这份账唯一能说、
      // 而单轮的 stderr 永远说不出的那句话:每一轮的那句警告长得一模一样,所以「第二次
      // 报同一处」在回滚里看不出来。打在 stderr 上是因为下面那份 stdout 是 forge 的报告
      // (普通 `derive` 走 `inherit` 直通,这个进程没有可折叠的文档);`redomain` 有一份,
      // 所以那条路把同一份账折进 `emit()`。
      if (carriedGap?.stillUnanswered) {
        process.stderr.write(`\n${JSON.stringify({
          code: 'NOCODE_DECLARATION_GAP_CARRIED',
          ...carriedGap,
        }, null, 2)}\n\n`);
      }
    }
    // `derive` prints its own report to stdout, and every other command in this flow
    // prints exactly one JSON document. `redomain` has a second half to report, so it
    // captures forge's document and folds it in under `derive` rather than emitting two --
    // a caller piping this into `python3 -c 'json.load(sys.stdin)'` gets `Extra data` on
    // the second one, which is how the shape was found.
    let deriveReport = '';
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.join(forge, 'forge.mjs'), 'derive', root, ...forwarded], {
        // stdin is a pipe only when this process consumed it and has to replay it.
        // stdout is a pipe only for `redomain`, which has its own document to print.
        stdio: [readsStdin ? 'pipe' : 'inherit', redomain ? 'pipe' : 'inherit', 'inherit'],
      });
      if (redomain) child.stdout.on('data', chunk => { deriveReport += chunk; });
      if (readsStdin) {
        child.stdin.end(payloadText);
      }
      child.on('error', reject);
      child.on('close', code => {
        if (code !== 0) process.exitCode = 1;
        // A successful derive is the gap being answered: the domain the pack could not
        // hold is now authored, and `scaffold` has nothing left to ask about. A failed
        // one leaves the finding standing, because nothing was written.
        if (code === 0) cleared = true;
        resolve();
      });
    });
    if (cleared) {
      const { clearRequestGap } = await import('./scripts/request-gap.mjs');
      await clearRequestGap(root);
    }
    if (redomain && cleared) {
      const { scaffold } = await import('./scripts/scaffold.mjs');
      // `restart` unconditionally: this root is scaffolded (that is what `redomain` is
      // for) and forge would refuse anything else. On a root that was never scaffolded
      // there is nothing to move aside and the flag costs nothing.
      const result = await scaffold(root, { onProgress, restart: true, skipInstall: Boolean(flag('skip-install')) });
      const restored = result?.forgeScaffold?.restarted?.seedPlanRestored ?? null;
      // A carried plan describes the *previous* domain, and this is the moment that becomes
      // true. `planStaleness` is the check `fixtures --apply` already runs — imported rather
      // than restated, so the two cannot drift — and running it here moves the finding from
      // after the next seeding round to the command that caused it. On a measured 蕉庭 run
      // the carried plan still set `diningTable` on every Reservation after the entity was
      // dropped; `--review --split` regenerated the shards from it, the positional merge
      // refused the stray key 28 times, and the run answered by hand-writing a script to
      // strip it — while the record counts moved underneath (7 dishes to 4, 6 stores to 3)
      // because a carried plan is not replanned against the domain that replaced it.
      const carriedStaleness = restored?.file && result?.appRoot
        ? await (async () => {
          const { readFile } = await import('node:fs/promises');
          const { planStaleness } = await import('./scripts/fixtures.mjs');
          const readJson = file => readFile(path.join(result.appRoot, file), 'utf8')
            .then(JSON.parse)
            .catch(() => null);
          return planStaleness(
            await readJson('industry/final-app-definition.json'),
            await readJson('industry/fixture-plan.json'),
          );
        })()
        : null;
      let derived = deriveReport.trim();
      try {
        derived = JSON.parse(derived);
      } catch {
        // Not JSON is not a failure: forge said something, and dropping it because it did
        // not parse would hide the one report that names what the payload left open.
      }
      emit({
        ...result,
        ...(derived ? { derive: derived } : {}),
        // 上一轮同一个根上报出的结构性缺声明,折进这一份文档。`redomain` 是这条判支上唯一
        // 有自己 stdout 文档的那一半(普通 `derive` 直通 forge 的报告),所以这里是那份账
        // 进得去下一个模型回合的位置——而不是又一次只有终端看得见的 stderr。
        ...(carriedGap ? { declarationGap: carriedGap } : {}),
        redomain: {
          note: 'The domain was re-derived and the app rebuilt from it in one step. '
            + '`derive --force` + `scaffold --restart` ran here; the previous app is under '
            + `${result?.forgeScaffold?.restarted?.movedTo ?? 'generated-app.interrupted-N'}.`,
          // 一次 redomain 之后端口上那台服务器是必须重起的，而这一点在实测里没人知道：
          // 它的 cwd 跟着被改名的目录走，于是继续服务归档里的数据库。见 `stopRecordedPreview`。
          preview: result?.stoppedPreview
            ? `${result.stoppedPreview.url ?? `pid ${result.stoppedPreview.pid}`} was stopped — `
              + 'the app it served has moved aside. `nocode preview <root>` again after seeding; '
              + 'a server left running would have kept reading the archived database.'
            : 'no preview was recorded as running on this root. If one is up anyway, restart it: '
              + 'its working directory followed the archived app and its database went with it.',
          ...(carriedStaleness ? { planStaleness: carriedStaleness } : {}),
          ...(restored
            ? { seedPlan: restored }
            : {
              seedPlan: 'nothing to carry over — the previous run had authored no records, '
                + 'so the fresh plan is the one to fill.',
            }),
        },
        // Carrying records forward changes what the next command is. `fixtures --apply`
        // plans the entities that have none, and every entity that came over already has
        // some — so on a carried plan it answers `not-required: already authored` and the
        // round trip buys nothing. `verify` is the one that says whether those records
        // still fit: its `fixtures` gate names each column the re-derived contract added
        // that no carried record fills, and `--review` is how they get filled.
        next: carriedStaleness
          ? `nocode fixtures ${positionals()[0] ?? '.'} --apply --replan — the carried plan `
            + 'answers for the domain this run replaced, and `--review` cannot repair that: '
            + 'the merge is positional, so a key the new contract no longer declares is '
            + 'refused rather than dropped, and a column it added is absent from every '
            + 'carried record. `--replan` generates the records again from the contract on '
            + 'disk. Re-author them after it, not before.'
          : restored?.file
          ? `nocode verify ${positionals()[0] ?? '.'} — the carried records are already on `
            + 'disk, so there is nothing left to plan. If its `fixtures` gate names a column '
            + `the new domain added, \`nocode fixtures ${positionals()[0] ?? '.'} --review\` `
            + 'writes them into `industry/planning-response.json` for you to fill, and '
            + `\`nocode fixtures ${positionals()[0] ?? '.'} --apply --reviewed\` lands them.`
          : `nocode fixtures ${positionals()[0] ?? '.'} --apply, then nocode verify `
            + `${positionals()[0] ?? '.'}`,
      });
      if (result.status !== 'ok') process.exitCode = 1;
    }
    return;
  }

  // One section of the brief, rather than the brief.
  //
  // `forge/brief.md` is ~11k tokens and a tool result stays in the context of every turn
  // after it, so re-reading it costs the first read again. Its own header offers the way
  // out — "One section: `forge facts <root> --section <name>`" — and that command is wrong
  // twice over here: nothing on PATH is called `forge`, and `forge facts` queries the
  // precomputed *pack* corpus rather than the brief, so on a derived pack (the expensive
  // path, and the one that writes the longest briefs) it answers `no precomputed bundle`
  // and nothing else. Measured on a real derived run before this branch existed.
  //
  // The fallback a run takes without it is the sources. Measured on one: ~7,800 lines
  // across 25 files, ~100k tokens, for facts the brief already carried — the hook
  // signatures it opened `records.ts`, `actor.tsx` and `markers.tsx` for are printed in
  // *What the scaffold leaves you*, a section it had already read whole.
  // The attachment a user handed over, turned into the product's records.
  //
  // `forge data` has existed all along and nothing in this skill named it. A measured run
  // was given a 24-file archive in the request, found no step that mentioned it, hand-wrote
  // a 550-line Python script to transcribe a sample of it into the fixture plan, and
  // learned twelve minutes later — from `scaffold`'s own ATTACHMENT_NOT_PROFILED warning,
  // which only fires for files already sitting under the run root — that one command
  // imports every row without any of them entering the model's context. It then spent six
  // more minutes on the mapping. That is the gap this branch closes; SKILL.md's flow block
  // and `brief`'s attachment note are the other two halves.
  //
  // Passthrough, with one thing done to the output: the profile's `files` array carries
  // every column and three sample rows per file, which on that archive was ~16k tokens,
  // truncated by the harness, and did not contain the answer — the run paid for three
  // copies of it. The whole document goes to `forge/data-profile.json` and what is printed
  // is the index plus the parts that are decision-shaped: the rules, the mapping shape and
  // the contract's own entities. Reading one file's columns out of a file on disk is a
  // targeted read; re-running the profile to see them again is 16k tokens a second time.
  if (command === 'data') {
    const args = positionals();
    const root = path.resolve(args[0] ?? '.');
    const forwarded = flag('apply') ? [root, '--apply'] : [root, ...args.slice(1)];
    // The mapping, on stdin, for a harness that cannot write a file.
    //
    // `data` asks for `industry/data-mapping.json` and every other authoring step in this
    // flow takes `--stdin` instead — `derive`, `extend`, `redomain`. A measured run on a
    // 24-file archive got as far as a correct mapping, could only edit files through a
    // line-oriented patch tool, and the mapping is one line of JSON: it could create the
    // file once and could not amend it after the first refusal, so the run ended there with
    // the import unwritten. Nothing about the import needed a file; the file was the whole
    // obstacle.
    if (flag('apply') && flag('stdin')) {
      const mapping = await new Promise((resolve, reject) => {
        let text = '';
        process.stdin.setEncoding('utf8');
        process.stdin.on('data', chunk => { text += chunk; });
        process.stdin.on('end', () => resolve(text));
        process.stdin.on('error', reject);
      });
      try {
        JSON.parse(mapping);
      } catch (error) {
        process.stderr.write(`NOCODE_DATA_MAPPING_NOT_JSON: ${String(error?.message ?? error)}\n`);
        process.exitCode = 1;
        return;
      }
      const { mkdir, writeFile } = await import('node:fs/promises');
      const target = path.join(root, 'generated-app/industry/data-mapping.json');
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, mapping);
      process.stderr.write(`wrote ${target} from stdin\n`);
    }
    if (!flag('apply') && !args[1]) {
      process.stderr.write('NOCODE_DATA_NO_ATTACHMENT: `nocode data <root> <zip|dir>` profiles the '
        + 'file, `nocode data <root> --apply` imports it once the mapping is written.\n');
      process.exitCode = 1;
      return;
    }
    const { runForge, parseForgeJson } = await import('./scripts/lib/run-forge.mjs');
    const { compactProfile, receiptStaleNote } = await import('./scripts/data-profile.mjs');
    const run = await runForge(['data', ...forwarded], { cwd: process.cwd() });
    if (run.stderr) process.stderr.write(run.stderr);
    const profile = parseForgeJson(run.stdout);
    const stale = receiptStaleNote(profile);
    if (stale) {
      emit({ ...profile, NOCODE_RECEIPT_STALE: stale });
      process.exitCode = 1;
      return;
    }
    // The columns the import just filled, put back on the surfaces a prediction took them
    // off of. The measurement and the guardrails are in `scripts/data-profile.mjs`; what
    // matters here is the ordering — this runs after the rows are on disk and before the
    // result is printed, so a run reads what came back in the same breath as what landed.
    if (flag('apply') && run.code === 0 && profile) {
      const { resyncImportedColumns, restoredColumnNote } = await import('./scripts/data-profile.mjs');
      const projection = await resyncImportedColumns(root);
      const note = restoredColumnNote(projection);
      if (note) process.stderr.write(`${note}\n`);
      // The narrowing, said again at the moment the rows land. `data <root> <dir>` says it
      // when the profile is taken, and that is a turn or three before the import — this is
      // the receipt a run reads to answer "did the whole archive reach the product", and
      // answering it from a profile that quietly covers five of twenty-four files is how a
      // delivered console ends up with a page per surviving ledger and nothing said so.
      const columnProfile = await readFile(path.join(root, 'forge/data-profile.json'), 'utf8')
        .then(text => JSON.parse(text))
        .catch(() => null);
      const narrowedFrom = columnProfile?.narrowedFrom ?? null;
      // 同一口气里的第三句:哪几列有值却没进来。narrowing 说的是整份文件,这一句说的是
      // 文件里的列 —— 「我原来有购买链接的,现在没了」正是后者,而在这之前没有任何一处说过它。
      const { droppedColumnNote } = await import('./scripts/data-profile.mjs');
      const mapping = await readFile(path.join(root, 'generated-app/industry/data-mapping.json'), 'utf8')
        .then(text => JSON.parse(text))
        .catch(() => null);
      const notImported = droppedColumnNote(mapping, columnProfile);
      if (notImported) process.stderr.write(`NOCODE_COLUMNS_NOT_IMPORTED: ${notImported.detail}\n`);
      emit({
        ...profile,
        ...(projection ? { surfaceProjection: projection } : {}),
        ...(narrowedFrom ? { NOCODE_ATTACHMENT_NARROWED: narrowedFrom } : {}),
        ...(notImported ? { NOCODE_COLUMNS_NOT_IMPORTED: notImported } : {}),
      });
      return;
    }
    const compact = compactProfile(profile);
    // Fail open: an output this cannot compact is forwarded exactly as forge wrote it.
    if (!compact) {
      process.stdout.write(run.stdout);
      if (run.code !== 0) process.exitCode = 1;
      return;
    }
    // `forge/` is made here, not assumed. `writeFile` does not create it, the failure was
    // swallowed, and what got emitted still said "Every column name and sample row is in
    // `forge/data-profile.json`, whole" — about a file that was not on disk. A run that
    // believes that sentence writes its `fieldMap` without ever seeing a column name.
    // Reproduced by running `nocode data <root> <dir>` in a root whose `forge/` did not
    // exist yet: the profile was emitted, the file was not written, and nothing said so.
    const profileFile = path.join(root, 'forge/data-profile.json');
    // What this profile drops relative to the one it is about to overwrite. `brief` writes
    // the first one from the attachment the request named, so the comparison exists from
    // the first `data` call onward, and it is the only thing in the flow that can see a
    // narrowing: every gate after this reads the surviving profile and agrees with it.
    const { narrowedProfileNote } = await import('./scripts/data-profile.mjs');
    const previous = await readFile(profileFile, 'utf8').then(JSON.parse).catch(() => null);
    const narrowedFrom = narrowedProfileNote(previous, profile);
    if (narrowedFrom) {
      process.stderr.write(`NOCODE_ATTACHMENT_NARROWED: ${narrowedFrom.detail}\n`);
    }
    const wrote = await mkdir(path.dirname(profileFile), { recursive: true })
      .then(() => writeFile(
        profileFile,
        `${JSON.stringify(narrowedFrom ? { ...profile, narrowedFrom } : profile, null, 2)}\n`,
      ))
      .then(() => true)
      .catch(() => false);
    // Unwritable root: the columns still have to reach the reader, so the whole profile
    // does, uncompacted. The one thing this must not do is send them to a file that is
    // not there.
    if (!wrote) {
      process.stdout.write(run.stdout);
      if (run.code !== 0) process.exitCode = 1;
      return;
    }
    emit(narrowedFrom ? { ...compact, NOCODE_ATTACHMENT_NARROWED: narrowedFrom } : compact);
    if (run.code !== 0) process.exitCode = 1;
    return;
  }

  // The counterpart to `facts`: `facts` answers from the brief written while the app was
  // being generated, this answers from the contract as it stands now. A session that did
  // not build this app reads this one — it is 2.3k tokens against the brief's 13.6k, and it
  // carries the four things the brief has no section for: who may do what, which commands
  // and state machines exist, which row-scoping rule empties a page, and what this run
  // pruned. `emit` keeps it current on disk at `forge/app-summary.md`; this prints it.
  if (command === 'summary') {
    const root = path.resolve(positionals()[0] ?? '.');
    const result = appSummary(root);
    emit(result);
    if (result.status !== 'ok') process.exitCode = 1;
    return;
  }

  // 这个仓库反复要求、却从来没有命令产出过的那份文件。SKILL.md 的 "Hand those over with
  // the URL" 和多处「say so in the handover」都指着它,而生成的 app 里那三份 README 是模板
  // 自己的开发者文档,只字不提这个产品。全部原料已经在盘上,写它不需要一次 AI 调用。
  // 写盘而不是只打印:交付物里得**有这个文件**,这正是 D3「交付可复现」丢分的地方。
  if (command === 'handover') {
    const root = path.resolve(positionals()[0] ?? '.');
    const { handover } = await import('./scripts/handover.mjs');
    const result = await handover(root);
    if (result.status === 'ok' && flag('print') !== true) {
      writeFileSync(result.path, `${result.body}\n`);
      if (result.envExample) writeFileSync(result.envExample.path, `${result.envExample.body}\n`);
      emit({ status: 'ok', path: result.path, accounts: result.accounts, disclosures: result.disclosures,
        ...(result.envExample ? { envExample: result.envExample.path } : {}),
        next: '把这份文件和 URL 一起交出去。没有它,评审打不开这个产品。' });
      return;
    }
    emit(result.status === 'ok' ? { status: 'ok', body: result.body } : result);
    if (result.status !== 'ok') process.exitCode = 1;
    return;
  }

  if (command === 'facts') {
    const root = path.resolve(positionals()[0] ?? '.');
    const { briefSection } = await import('./scripts/brief-section.mjs');
    const section = flag('section');
    const result = await briefSection(root, {
      section: typeof section === 'string' ? section : undefined,
    });
    emit(result);
    if (result.status === 'blocked') process.exitCode = 1;
    return;
  }

  if (command === 'scaffold') {
    const root = path.resolve(positionals()[0] ?? '.');
    // What `brief` found and nothing has acted on, carried into this command's own result
    // so it travels with the step that consumes it instead of living only in the terminal
    // scrollback of a command two stages back.
    //
    // Reported, never refused. A refusal was built here and removed after measurement:
    // eight of ten ordinary ToC requests tripped it, so the flag to get past it would have
    // been typed every time. scripts/request-gap.mjs carries the calibration table and why
    // the false positives cannot be filtered out without taking the true ones with them.
    const { readRequestGap, gapNote } = await import('./scripts/request-gap.mjs');
    const requestGap = await readRequestGap(root);
    // The one refusal on this command, and it is a different shape from the request gap
    // above: `stampedPackNote` fires on **1 of the 416 shipped packs**, so the flag below
    // is not something a run types every time — it is something no run has typed yet.
    //
    // `brief` has said this already. Saying it there was not enough: the note lands two
    // commands and one model turn before the decision it is about, and the pack it names
    // (`tob/smart-eldercare-platform`, 69 of 78 entities stamped out of a PRD's section
    // headings) still resolves at 77% coverage — high enough for `scaffold` to build 69
    // near-identical tables named after menu items. The run this was written for did
    // choose `derive` instead, and `stamped-pack.mjs`'s own header says what that was:
    // 「那是运气不是提示」. This is the prompt.
    if (!rest.includes('--allow-stamped-pack')) {
      const { stampedPackNote } = await import('./scripts/stamped-pack.mjs');
      const stamped = await stampedPackNote(root).catch(() => null);
      if (stamped) {
        emit({
          status: 'blocked',
          stage: 'stamped-pack',
          code: 'NOCODE_PACK_IS_A_TABLE_OF_CONTENTS',
          ...stamped,
          fix: '`nocode derive <root> --stdin < domain.json` — author the domain from the '
            + 'request itself (references/derive-payload.md), then scaffold the same root. '
            + '`--allow-stamped-pack` builds it anyway, and what it builds is the table of '
            + 'contents.',
        });
        process.exitCode = 1;
        return;
      }
    }
    // A command flag cannot override the request or a frozen delivery decision.
    const { readDelivery } = await import('./scripts/delivery-decision.mjs');
    const delivery = await readDelivery(root);
    if (delivery.status !== 'ok' || delivery.delivery !== 'server') {
      emit(delivery.status !== 'ok' ? delivery : { status: 'blocked', code: 'DELIVERY_MODE_MISMATCH' });
      process.exitCode = 1;
      return;
    }
    for (const name of ['runtime', 'database-tool']) {
      const problem = await invalidScaffoldFlag(name, flag(name));
      if (problem) {
        emit(problem);
        process.exitCode = 1;
        return;
      }
    }
    const { scaffold } = await import('./scripts/scaffold.mjs');
    const result = await scaffold(root, {
      onProgress,
      skipInstall: Boolean(flag('skip-install')),
      databaseTool: flag('database-tool'),
      runtime: flag('runtime'),
      packScope: Boolean(flag('pack-scope')),
      restart: Boolean(flag('restart')),
    });
    const emitted = requestGap ? { ...result, requestGap: gapNote(requestGap) } : result;
    // Recorded because of what a `--restart` carries: `authoredFilesRestored`,
    // `businessRulesRestored` and `seedPlanRestored` name files this run did not
    // generate but kept. Nothing else on disk says so — a carried file is copied back by
    // a pipeline command, so it is indistinguishable by timestamp from one the pipeline
    // wrote, and an acceptance pass looking for hand-authored content would find none.
    await recordVerdict(root, 'scaffold', emitted);
    emit(emitted);
    if (result.status !== 'ok') process.exitCode = 1;
    return;
  }

  // Re-run the generic render over the contract already on disk.
  //
  // `scaffold` composes forge's compiler with this skill's render, and forge refuses a
  // second scaffold on a root it has already written (`RUN_IN_PROGRESS`, whose recovery
  // is `--restart` and a 20-file restore list). That is the right answer for the
  // compiler and the wrong one for the render, which is a pure function of the contract
  // and cheap to repeat -- `restore` below has been calling it standalone all along.
  //
  // What made the gap cost something: `pages/SignIn.tsx` is a seam the render reads *at
  // render time*. A run that wrote that file after scaffolding found its second scaffold
  // refused, hand-wired `main.tsx` to render the page itself, put it outside
  // `<ActorProvider>` -- where `useSignInGate()` throws -- and spent thirteen minutes
  // screenshotting a blank page. The generated `App.tsx` had the wiring right and the
  // way to ask for it did not exist. It does now, and references/sign-in.md names it.
  if (command === 'render') {
    const root = path.resolve(positionals()[0] ?? '.');
    const { resolveAppRoot } = await import('./scripts/lib/app-root.mjs');
    const { renderApp } = await import('./scripts/render-app.mjs');
    const rendered = await renderApp(resolveAppRoot(root), { onProgress });
    emit({ status: 'ok', rendered, next: `nocode verify ${positionals()[0] ?? '.'}` });
    return;
  }

  // `forge extend` adds an entity, field, View or command the pack lacked, and it is the
  // repair SKILL.md names first for a generated page that is wrong — the alternative it
  // exists to prevent is hand-authoring the page, which costs the waiver this whole flow
  // is built on. It was unreachable: forge is vendored here, not on PATH, so every
  // sentence pointing at `forge extend` pointed at a command this CLI cannot type, and
  // the only rule this skill states as a prohibition had no way out.
  //
  // Same "forward the instruction, then do this layer's own half" shape as `restore`:
  // forge regenerates `@/contract` and stops, because in forge's flow a person authors
  // the page next. Here there is no page to author, so a View added and never re-rendered
  // is a View in the contract with no route to it.
  if (command === 'extend') {
    const root = path.resolve(positionals()[0] ?? '.');
    const raw = await readStdin();
    if (!raw.trim()) {
      process.stderr.write('NOCODE_EXTEND_NO_PAYLOAD: nothing arrived on stdin. `extend` takes the '
        + 'same payload shape `derive` does — references/derive-payload.md — carrying only the '
        + 'entity, field, View or command that is missing. `nocode redomain` is the answer when '
        + 'the domain itself is wrong rather than short.\n');
      process.exitCode = 1;
      return;
    }
    try {
      JSON.parse(raw);
    } catch (error) {
      process.stderr.write(`NOCODE_EXTEND_INVALID_JSON: ${error.message}\n`);
      process.exitCode = 1;
      return;
    }
    const { runForge, parseForgeJson } = await import('./scripts/lib/run-forge.mjs');
    const run = await runForge(['extend', root, '--stdin'], { input: raw });
    const extended = parseForgeJson(run.stdout);
    if (run.code !== 0 || !extended || extended.status !== 'ok') {
      // forge's refusal is the most useful thing this command produces on a bad payload,
      // and it names the way out in forge's own spelling — see lib/typeable-commands.mjs.
      const { withTypeableCommands } = await import('./scripts/lib/typeable-commands.mjs');
      process.stdout.write(withTypeableCommands(run.stdout));
      if (run.stderr) process.stderr.write(withTypeableCommands(run.stderr));
      process.exitCode = 1;
      return;
    }
    const { resolveAppRoot } = await import('./scripts/lib/app-root.mjs');
    const { renderApp } = await import('./scripts/render-app.mjs');
    const { routedByRender } = await import('./scripts/lib/extend-report.mjs');
    onProgress('re-rendering so the added View is routed and drawn');
    const rendered = await renderApp(resolveAppRoot(root), { onProgress });
    emit({
      status: 'ok',
      // forge's `addTheseRoutes` + "add them yourself" is replaced by what the re-render did.
      extended: routedByRender(extended),
      rendered,
      // `extend-contract.mjs` writes the app's own contract (`industry/domain-contract.json`,
      // `client/src/contract.ts`, `server/manus-domain/plan.ts`) and never the local pack the
      // scaffold is rebuilt from. So this addition lives in the generated app only, and any
      // command that rebuilds from the pack drops it silently.
      //
      // Measured on a two-product 宴庭 run: `extend` added a Timeline and a Chart (14 views),
      // `surface-kind`'s own `next` said to rerun `scaffold`, that refused with
      // RUN_IN_PROGRESS, and `scaffold --restart` came back with 12 — the two new views gone,
      // with nothing in any output saying they had been. The run then spent two more restarts
      // and an edit to `selection.json` before reaching `redomain`, which is what it needed
      // from the start. `surface-kind`'s `next` no longer says `scaffold`; this says why.
      persistence: 'This addition is in the generated app only — `extend` does not write the '
        + 'local pack. `scaffold --restart` and `redomain` rebuild from that pack, so both drop '
        + 'it. Nothing else needs to run now: the View is routed and drawn, so go to `verify`. '
        + 'To make it survive a later rescaffold, carry the same `views` entry in the derive '
        + 'payload and run `nocode redomain <root> --stdin` instead of extending again.',
      next: `nocode verify ${positionals()[0] ?? '.'}`,
    });
    return;
  }

  if (command === 'repair') {
    const root = path.resolve(positionals()[0] ?? '.');
    const { applySemanticRepair, prepareSemanticRepair } = await import('./scripts/semantic-repair.mjs');
    if (!rest.includes('--stdin')) {
      const packet = await prepareSemanticRepair(root);
      emit(packet);
      if (packet.status === 'blocked') process.exitCode = 1;
      return;
    }
    const raw = await readStdin();
    let response;
    try {
      response = JSON.parse(raw);
    } catch (error) {
      emit({ status: 'blocked', code: 'NOCODE_AI_REPAIR_INVALID_JSON', detail: error.message });
      process.exitCode = 1;
      return;
    }
    try {
      const result = await applySemanticRepair(root, response);
      emit(result);
      if (result.status !== 'compiled') process.exitCode = 1;
    } catch (error) {
      emit({ status: 'blocked', code: 'NOCODE_AI_REPAIR_REJECTED', detail: error.message });
      process.exitCode = 1;
    }
    return;
  }

  if (command === 'evidence') {
    const root = path.resolve(positionals()[0] ?? '.');
    const manifestFile = flag('manifest');
    const requirementId = flag('requirement');
    const testFile = flag('test');
    const receipts = String(flag('receipts', '')).split(',').map(value => value.trim()).filter(Boolean);
    if (manifestFile !== undefined
      ? typeof manifestFile !== 'string' || requirementId !== undefined || testFile !== undefined || receipts.length > 0
      : typeof requirementId !== 'string' || typeof testFile !== 'string' || receipts.length === 0) {
      emit({ status: 'blocked', code: 'NOCODE_SEMANTIC_EVIDENCE_ARGUMENTS',
        detail: 'evidence requires --manifest <json> OR --requirement <id> --test <file> --receipts <comma-list>' });
      process.exitCode = 1;
      return;
    }
    try {
      const { resolveAppRoot } = await import('./scripts/lib/app-root.mjs');
      const { recordSemanticEvidence, recordSemanticEvidenceBatch, semanticProofReport } = await import('./scripts/lib/semantic-proof.mjs');
      const appRoot = resolveAppRoot(root);
      const recorded = manifestFile
        ? await recordSemanticEvidenceBatch(appRoot, JSON.parse(await readFile(path.resolve(manifestFile), 'utf8')), { onWait: onProgress })
        : await recordSemanticEvidence(appRoot, { requirementId, testFile, receipts }, { onWait: onProgress });
      const proof = await semanticProofReport(appRoot);
      emit({ status: 'ok', recorded, semanticProof: proof?.summary ?? null });
    } catch (error) {
      emit({ status: 'blocked', code: 'NOCODE_SEMANTIC_EVIDENCE_FAILED', detail: error.message });
      process.exitCode = 1;
    }
    return;
  }

  // `forge restore` gives back a View that prompt-scope pruning removed and regenerates
  // `@/contract` — and then tells the caller to add routes to App.tsx and author the
  // pages, because that is forge's flow. In dajgo-nocode there are no pages to author and
  // App.tsx is generated, so following forge's instruction verbatim leaves the restored
  // Views in the contract and unreachable in the product.
  //
  // Measured: a ToC run lost three of five form Views to pruning; `forge restore` brought
  // them back and the landing page still showed one section, because nothing had re-run
  // `renderApp`. `scaffold`'s own `promptScopePruned` block points at `forge restore` as
  // the way back, so the way back has to actually arrive somewhere — this is the same
  // "forward the instruction, then do this layer's own half" shape as `derive`.
  if (command === 'restore') {
    const args = positionals();
    const root = path.resolve(args[0] ?? '.');
    const entities = args.slice(1);
    if (entities.length === 0) {
      process.stderr.write('NOCODE_RESTORE_NO_ENTITIES: name at least one entity whose pruned View '
        + 'should come back — `scaffold`\'s `promptScopePruned.prunedViewIds` says which are missing.\n');
      process.exitCode = 1;
      return;
    }
    const { runForge, parseForgeJson } = await import('./scripts/lib/run-forge.mjs');
    const run = await runForge(['restore', root, ...entities]);
    const restored = parseForgeJson(run.stdout);
    if (run.code !== 0 || !restored || restored.status !== 'ok') {
      const { withTypeableCommands } = await import('./scripts/lib/typeable-commands.mjs');
      process.stdout.write(withTypeableCommands(run.stdout));
      if (run.stderr) process.stderr.write(withTypeableCommands(run.stderr));
      process.exitCode = 1;
      return;
    }
    const { resolveAppRoot } = await import('./scripts/lib/app-root.mjs');
    const { renderApp } = await import('./scripts/render-app.mjs');
    // Remembered here rather than inferred later: the next `scaffold --restart` — which is
    // what `redomain` runs — prunes the same Views again, and nothing in the payload, the
    // contract or the pack records that somebody asked for them back. `scaffold` replays
    // this list before its render pass; see scripts/restored-views.mjs.
    const { rememberRestored } = await import('./scripts/restored-views.mjs');
    await rememberRestored(root, entities);
    onProgress('re-rendering routes so the restored Views are reachable');
    const rendered = await renderApp(resolveAppRoot(root), { onProgress });
    emit({
      status: 'ok',
      restored: restored.restored,
      rendered,
      next: `nocode verify ${positionals()[0] ?? '.'}`,
    });
    return;
  }

  // The composition pass. Same shape as `derive`: a model reads something the pack ships
  // (there, the request; here, `industry/visual-recommendation.json`) and hands back
  // structure, which is then applied deterministically. Optional — an app that never runs
  // it renders exactly as it does today.
  if (command === 'compose') {
    // The briefing half, same shape as `fixtures --review`: what there is to decide, the
    // pack's own sentence about each pair, and the closed vocabulary an answer may use.
    if (flag('review')) {
      const root = path.resolve(positionals()[0] ?? '.');
      const { composeReview } = await import('./scripts/compose.mjs');
      const result = await composeReview(root);
      emit(result);
      if (result.status === 'blocked') process.exitCode = 1;
      return;
    }
    const root = path.resolve(positionals()[0] ?? '.');
    const raw = await readStdin();
    if (!raw.trim()) {
      process.stderr.write('COMPOSE_NO_PAYLOAD: nothing arrived on stdin. Read '
        + '`industry/visual-recommendation.json` and pass back an object keyed by '
        + '"<role> × <kind>" (or "<kind>"), each with `density` and/or `emphasis`.\n');
      process.exitCode = 1;
      return;
    }
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch (error) {
      process.stderr.write(`COMPOSE_INVALID_JSON: ${error.message}\n`);
      process.exitCode = 1;
      return;
    }
    const { compose } = await import('./scripts/compose.mjs');
    const result = await compose(root, payload, { onProgress });
    emit(result);
    if (result.status !== 'ok') process.exitCode = 1;
    return;
  }

  if (command === 'fixtures') {
    const root = path.resolve(positionals()[0] ?? '.');
    const { fixtures } = await import('./scripts/fixtures.mjs');
    const result = await fixtures(root, {
      onProgress,
      apply: Boolean(flag('apply')),
      // Two halves of one pass: `--review` stops after writing the plan and says what to
      // look for; `--apply --reviewed` applies the reviewed file instead of regenerating
      // one over it.
      review: Boolean(flag('review')),
      reviewed: Boolean(flag('reviewed')),
      // One file per entity, reviewed in parallel: the plan's cost is output tokens and
      // no entity's records depend on another's.
      split: Boolean(flag('split')),
      // Every entity's shard, not only the ones a quality check named. The review is scoped
      // to named problems by default because a measured 81-entity pass spent 24 minutes of
      // model time on shards nothing had flagged; this is the spelling for a request that
      // says the values themselves are wrong.
      all: Boolean(flag('all')),
      // The supported spelling of what a measured run did with `rm industry/fixture-plan.json`:
      // generate the records again against the contract that is on disk now, after a domain
      // change the carried plan predates.
      replan: Boolean(flag('replan')),
      // Not a default switch. A replan cannot regenerate an imported row, so it drops one;
      // this says that dropping them is the decision, and the refusal it lifts names the
      // two commands that put them back.
      allowImportLoss: Boolean(flag('allow-import-loss')),
    });
    emit(result);
    // `incomplete` is an apply whose plan was written and whose database did not end up
    // holding it — rows the plan declares are still missing after the replay read it back.
    // It exits nonzero for the same reason `blocked` does: the caller asked for records and
    // does not have them, and a zero here is how the recovery path came to be trusted while
    // it was doing nothing.
    if (['blocked', 'incomplete'].includes(result.status)) process.exitCode = 1;
    return;
  }

  if (command === 'preview') {
    const root = path.resolve(positionals()[0] ?? '.');
    const { preview } = await import('./scripts/preview.mjs');
    // The two flags a split request needs, and the only typed way to say it: both roots
    // with the same `--data-dir`, the second one `--no-seed`. A run that cannot type this
    // hand-writes a shell script around `pnpm start`, which is what the measured 苔庭 run
    // did before it lost the port and served a stale build.
    const dataDir = flag('data-dir');
    emit(await preview(root, {
      onProgress,
      dataDir: typeof dataDir === 'string' ? path.resolve(dataDir) : null,
      seed: flag('no-seed') !== true,
      preferredPort: flag('port') === undefined ? undefined : Number(flag('port')),
      // 默认交给宿主 app 开（`browser.deferredTo: 'host'`，先调它的 open_in_browser 工具）；
      // `--open` 直接开系统浏览器；`--no-open` 是批处理和二号根（两产品共后端）用的。
      open: flag('no-open') === true ? false : flag('open') === true ? true : 'host',
    }));
    return;
  }

  if (command === 'open') {
    // The fallback behind `preview`'s host handoff: the host's `open_in_browser` tool was
    // absent or failed, so the system browser gets the same address.
    const root = path.resolve(positionals()[0] ?? '.');
    const { openPreview } = await import('./scripts/preview.mjs');
    const url = flag('url');
    emit(await openPreview(root, { url: typeof url === 'string' ? url : null }));
    return;
  }

  // The one number the ten-minute budget was always about, and the one it never measured.
  //
  // Reads the ledger and reports; it is not a stage and writes nothing, so asking the
  // question costs the run nothing. Exits 1 past the target so a harness can gate on it
  // without parsing the document — and `pending` past the target is already `over`, because
  // a run that has not delivered yet has not stopped spending either.
  if (command === 'budget') {
    const root = path.resolve(positionals()[0] ?? '.');
    const { budgetReport, budgetLine, DELIVERY_BUDGET_MS } = await import('./scripts/flow-log.mjs');
    const minutes = Number(flag('target-minutes'));
    const targetMs = Number.isFinite(minutes) && minutes > 0 ? minutes * 60 * 1000 : DELIVERY_BUDGET_MS;
    const budget = await budgetReport(root, { targetMs });
    if (!budget) {
      emit({
        status: 'unmeasured',
        detail: `No forge/nocode-flow.log under ${root}, so nothing here has a start time. `
          + 'Every command that takes a run root writes one; run the flow from `brief`.',
      });
      return;
    }
    emit({ status: budget.verdict, ...budget, line: budgetLine(budget) });
    if (budget.verdict === 'over') process.exitCode = 1;
    return;
  }

  if (command === 'verify') {
    const root = path.resolve(positionals()[0] ?? '.');
    const { verify } = await import('./scripts/verify.mjs');
    const result = await verify(root, { onProgress, browser: Boolean(flag('browser')) });
    await recordVerdict(root, 'verify', result);
    emit(result);
    if (result.status === 'blocked') process.exitCode = 1;
    return;
  }

  // The repair for what `verify` reports as `capabilities.unguarded`. Separate from
  // `verify` and never run by it: this writes a person's own page files, and a check that
  // silently edits the thing it is checking is a check nobody can trust the green from.
  if (command === 'guard-pages') {
    const root = path.resolve(positionals()[0] ?? '.');
    const apply = Boolean(flag('apply'));
    const { resolveAppRoot } = await import('./scripts/lib/app-root.mjs');
    const { readPageSources } = await import('./scripts/verify.mjs');
    const { guardPage } = await import('./scripts/guard-pages.mjs');
    const { pageGuards } = await import('./scripts/capability-coverage.mjs');
    const { auditPageSources } = await import('./scripts/lib/tsx-ast.mjs');
    const appRoot = resolveAppRoot(root);
    let contract = null;
    try {
      contract = JSON.parse(await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8'));
    } catch {
      process.stderr.write('NOCODE_GUARD_PAGES_NO_CONTRACT: no industry/final-app-definition.json to read '
        + 'the Views from — run this on a scaffolded app root.\n');
      process.exitCode = 1;
      return;
    }
    const pages = await readPageSources(appRoot, contract);
    const guarded = [];
    const skipped = [];
    const refused = [];
    for (const page of pages) {
      const result = guardPage(page.source, { viewId: page.viewId });
      const entry = { file: page.file, why: result.why };
      if (result.status === 'skipped') { skipped.push(entry); continue; }
      if (result.status === 'refused') { refused.push(entry); continue; }
      if (apply) await writeFile(path.join(appRoot, page.file), result.source);
      guarded.push(entry);
    }
    // The source audit rides on the same read: every page here that does not hand its
    // render to `ViewRenderer` is one the author wrote, and the three rules below are the
    // ones the shared renderer is calibrated clean on (tests/authored-page-audit.test.mjs) —
    // a `<div onClick>` with no role/tabIndex/keyboard path, `href="#"`, and copy that says
    // 「演示数据」 / "mock data" to the reader. Report-only: `guard-pages` never refuses to
    // guard a page over them, and `verify` does not run them.
    const authored = pages.filter(page => !pageGuards(page.source).rendersThroughRenderer);
    const audit = authored.length > 0 ? auditPageSources(authored, { runtimeCwd: appRoot }) : null;
    emit({
      status: refused.length > 0 ? 'warn' : 'ok',
      applied: apply,
      guarded,
      ...(refused.length > 0 ? { refused } : {}),
      skipped: skipped.length,
      ...(audit ? {
        sourceAudit: {
          status: audit.status,
          pages: audit.scannedFiles,
          findings: audit.findings,
          ...(audit.warnings.length > 0 ? { warnings: audit.warnings } : {}),
          ...(audit.status !== 'ok' ? { note: '审计没有跑完：零发现不等于干净' }
            : audit.findings.length === 0 ? { note: '三条规则在这些手写页上一条都没报' } : {}),
        },
      } : {}),
      next: apply
        ? `nocode verify ${positionals()[0] ?? '.'}`
        : 'nothing was written — rerun with --apply to write these files',
      ...(refused.length > 0
        ? { note: 'A refused page is left exactly as it was. Guard it by hand in the shape '
          + 'references/changing-generated-code.md gives.' }
        : {}),
    });
    return;
  }

  if (command === 'smoke') {
    const root = path.resolve(positionals()[0] ?? '.');
    const url = flag('url');
    if (typeof url !== 'string') {
      process.stderr.write('nocode smoke needs --url <url>: start `nocode preview <root>` first and pass the URL it returns.\n');
      process.exitCode = 1;
      return;
    }
    const { smoke } = await import('./scripts/smoke.mjs');
    const result = await smoke(root, {
      url,
      // 3 flows ≈ 60s against 88–110s for 5; the door, tamper and invariant probes run once
      // whatever `--max` says, so the sample is the only thing this trims.
      max: Number(flag('max') ?? 3),
      budgetMs: Number(flag('budget') ?? 90_000),
      // 封顶的逃生阀。见 `SMOKE_BUDGET_CEILING_MS`:它记的是「我知道这一轮可能被杀光」这个决定。
      allowLongRun: Boolean(flag('allow-long-smoke')),
      // 关键操作录屏,默认开。`--no-video` 关掉——录制在 1-2s 量级,但一台内存吃紧的机器上
      // 少一份写盘就少一个变量。
      video: !flag('no-video'),
      onProgress,
    });
    // The one moment "this is deliverable" is a fact, said at the moment it becomes one.
    //
    // `smoke` closes the release sequence (`scaffold → verify → smoke`), so a non-blocked
    // result here on a root whose scaffold and verify are green *is* the hand-over point.
    // This block used to hang off `judge --url`, which made every run pay two self-scored
    // reports — minutes each — before anything said "hand it over"; the block and its
    // three sentences live in `lib/delivered-block.mjs`, where a test can execute them.
    // `smoke`'s own verdict is passed as the residue source: it is the report that knows
    // whether the database still holds values it wrote.
    if (result.status !== 'blocked') {
      const { deliveryState, logPath, parseLedger } = await import('./scripts/flow-log.mjs');
      const { readFile } = await import('node:fs/promises');
      const ledger = await readFile(logPath(positionals()[0] ?? '.'), 'utf8')
        .then(parseLedger)
        .catch(() => []);
      const state = deliveryState(ledger, { command: 'smoke' });
      const { deliveredBlock } = await import('./scripts/lib/delivered-block.mjs');
      const block = deliveredBlock(state, [], result);
      if (block) result.delivered = block;
    }
    await recordVerdict(root, 'smoke', result);
    emit(result);
    // `blocked` is a product finding and exits 1; `skip` is this contract having no flow
    // to press, which is a statement about the contract and not a failure of the product.
    if (result.status === 'blocked') process.exitCode = 1;
    return;
  }

  if (command === 'judge') {
    const root = path.resolve(positionals()[0] ?? '.');
    // The business half, which needs no browser and therefore no `--url`. `verify` is
    // its observation: every measurement it grades is a gate that already ran, so this
    // re-reads rather than re-derives, and a stored `verify` JSON re-grades identically.
    //
    // Under `judge` rather than as its own command because both answer "how good is
    // this product" on the same 0-100 scale with the same severity weights, and two
    // scores a reader has to be told are comparable should share the verb that produced
    // them. What they do not share is an observation: visual needs a running page,
    // business needs a compiled one.
    if (flag('business')) {
      const { verify, verifyEvidenceIsCurrent } = await import('./scripts/verify.mjs');
      const { scoreBusiness } = await import('./scripts/lib/business-score.mjs');
      const {
        currentCheckingBuild, readRunReport, reportIsCurrent,
      } = await import('./scripts/lib/run-report.mjs');
      const { resolveAppRoot } = await import('./scripts/lib/app-root.mjs');
      const appRoot = resolveAppRoot(root);
      // `verify` costs ~26s and this grades nothing it does not already produce, so a
      // run that just verified should not pay for it twice. What it must never do is
      // grade a stale observation silently — a rerun that returns the same numbers in a
      // fraction of the time, having looked at nothing, is the failure mode that makes a
      // green result worthless.
      //
      // So the report is reused only while it is provably newer than the product it
      // describes: `contract.ts` is what every gate reads and what `scaffold`, `extend`
      // and `redomain` all rewrite, so a report older than it describes a product that
      // no longer exists. Either way the answer says which happened and when it was
      // observed — a cached grade is labelled, never passed off as fresh.
      const { stat } = await import('node:fs/promises');
      const recorded = flag('fresh') ? null : await readRunReport(appRoot, 'verify');
      let reuse = null;
      if (recorded?.verdict && recorded.recordedAt) {
        const contractAt = await stat(path.join(appRoot, 'client/src/contract.ts'))
          .then(info => info.mtime.toISOString()).catch(() => null);
        const checkedBy = await currentCheckingBuild();
        if (reportIsCurrent(recorded, { contractAt, checkedBy })
            && await verifyEvidenceIsCurrent(appRoot, recorded.verdict)) reuse = recorded;
      }
      if (reuse) onProgress(`reusing verify from ${reuse.recordedAt} (--fresh to re-run it)`);
      const verdict = reuse ? reuse.verdict : await verify(root, { onProgress, browser: false });
      if (!await verifyEvidenceIsCurrent(appRoot, verdict)) {
        const { checkerIdentityProblem } = await import('./scripts/lib/observation-evidence.mjs');
        const checker = await checkerIdentityProblem();
        const unscored = { status: 'blocked', verdict: 'unscored', score: null,
          why: checker
            ? `The checker's own identity could not be computed, so no verify can be current until it is fixed: ${checker}`
            : 'Complete current verify evidence is unavailable; refresh verify before scoring.' };
        await recordVerdict(root, 'judge-business', unscored);
        emit(unscored);
        process.exitCode = 1;
        return;
      }
      const { requirementTraceReport } = await import('./scripts/lib/requirement-trace.mjs');
      const trace = await requirementTraceReport(appRoot);
      const smokeReport = await readRunReport(appRoot, 'smoke');
      const contractAt = await stat(path.join(appRoot, 'client/src/contract.ts'))
        .then(info => info.mtime.toISOString()).catch(() => null);
      const currentSmoke = reportIsCurrent(smokeReport, { contractAt, checkedBy: await currentCheckingBuild() })
        ? smokeReport.verdict : null;
      // The compiled contract, for the one dimension that cannot be read off the gate's own
      // sentence: which of the columns `fixtures` reported as unfilled are ones the server
      // computes on every read. Those hold no seeded value by design and print a value on the
      // page, and counting them as empty columns made a numerically-correct console this
      // gate's only `major` — with a repair note that would have had somebody seed a static
      // number into a recomputed column. Read here rather than inside `scoreBusiness`, which
      // touches no disk so that a stored `verify` JSON re-grades identically.
      const contract = await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8')
        .then(async source => {
          const { extractContract } = await import('./scripts/render-app.mjs');
          return extractContract(source);
        })
        .catch(() => null);
      const scored = scoreBusiness(verdict, {
        requirementTrace: trace?.summary ?? null,
        semanticProof: trace?.semanticProof ?? null,
        smoke: currentSmoke,
        contract,
        // The trace already holds every row and its proof verdict; the blocker used to
        // report only how many of them were unproven. Same object, no second read.
        requirementRows: trace?.report?.requirements ?? null,
      });
      scored.requirements = trace
        ? {
          ...trace.summary,
          reportPath: trace.reportPath,
          semanticProof: trace.semanticProof,
          semanticProofPath: trace.semanticProofPath,
        }
        : { status: 'unavailable', why: 'no requirement coverage or compiled contract to trace' };
      scored.observed = reuse
        ? { source: 'verify report', at: reuse.recordedAt, reused: true }
        : { source: 'verify', at: new Date().toISOString(), reused: false };
      await recordVerdict(root, 'judge-business', scored);
      emit({ ...scored, appRoot: verdict.appRoot ?? root, verifyStatus: verdict.status });
      // Same rule the visual pass follows: a disqualifying finding is not a low score,
      // it is a product that should not be handed over on this number.
      if (scored.disqualifying.length > 0) process.exitCode = 1;
      return;
    }
    const url = flag('url');
    if (typeof url !== 'string') {
      process.stderr.write('nocode judge needs --url <url>: start `nocode preview <root>` first and pass the URL it returns.\n');
      process.exitCode = 1;
      return;
    }
    const { judge, trimForPrinting, writeReport } = await import('./scripts/visual-judge.mjs');
    const viewports = String(// desktop,mobile is the smallest set that reaches every disqualifying finding (see
    // `judge --help`); measured 2026-09-07: four viewports 4m00s, three 87s, and 0 product
    // defects found across five products — so the default is the cheap pair, and
    // `--viewports desktop,tablet,mobile,compactMobile` is the opt-in.
    flag('viewports', 'desktop,mobile'))
      .split(',').map(name => name.trim()).filter(Boolean);
    const shots = flag('shots');
    const result = await judge(root, {
      url,
      viewports,
      shotsDir: typeof shots === 'string' ? path.resolve(shots) : undefined,
      onProgress,
      ...(flag('budget') ? { budgetMs: Number(flag('budget')) } : {}),
    });
    if (result.status !== 'blocked') result.reportPath = await writeReport(result.appRoot, result);
    // The renderer's own regression check. Off unless asked for, because a baseline is only
    // meaningful against the app it was recorded on — see scripts/lib/renderer-baseline.mjs.
    const baselineFlag = flag('baseline');
    if (typeof baselineFlag === 'string' && result.status !== 'blocked') {
      const { readFile, writeFile, mkdir } = await import('node:fs/promises');
      const { baselineOf, compareToBaseline } = await import('./scripts/lib/renderer-baseline.mjs');
      const file = path.resolve(baselineFlag);
      if (flag('record')) {
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, `${JSON.stringify(baselineOf(result), null, 2)}\n`, 'utf8');
        result.baseline = { recorded: file, views: baselineOf(result).views.length };
      } else {
        const recorded = await readFile(file, 'utf8').then(JSON.parse).catch(() => null);
        result.baseline = { file, ...compareToBaseline(result, recorded) };
        // `ok` is the only status that exits zero. A run that could not compare — no baseline
        // on disk, or a different set of pages than the one recorded — has not passed; it has
        // not been checked, and exiting zero on it is the same false green as a browser pass
        // that returns `ok` with an empty result list.
        if (result.baseline.status !== 'ok') process.exitCode = 1;
      }
    }
    // `judge --url` is a report, not a stage: the release sequence closes at `smoke` (see
    // `flow-log.mjs`), and the "this is deliverable" block is printed there. What stays
    // here is the half with teeth. A page that 404s, throws, prints `undefined` at a
    // reader, or scrolls sideways at 390px is not a page an average can vote on;
    // `scoreApp` names them, and this run exits 1 on any of them — a product carrying one
    // is not one to hand over, whatever `smoke` said. `fill` and `whitespace` findings stay
    // reported with their weight and do not change the exit code: "hand it over *with*
    // these said out loud" is a decision somebody can make about a sparse page, and is not
    // a decision anybody can make about a 404.
    //
    // 块本身抽在 `lib/delivered-block.mjs` 里：留在这条判支上，它只有跑一整趟带浏览器的
    // `judge` 才会被执行一次。
    const { notDeliverableBlock } = await import('./scripts/lib/delivered-block.mjs');
    const notDeliverable = result.status === 'ok'
      ? notDeliverableBlock(result.disqualifying)
      : null;
    if (notDeliverable) {
      process.exitCode = 1;
      result.notDeliverable = notDeliverable;
    }
    await recordVerdict(root, 'judge-url', result);
    // Trimmed on the way out, never on the way to disk: `writeReport` above already wrote
    // the whole verdict, and this is the copy that sits in every turn after this one.
    emit(trimForPrinting(result));
    if (result.status === 'blocked') process.exitCode = 1;
    return;
  }

  if (command === 'precompute') {
    const { precompute } = await import('./scripts/precompute.mjs');
    emit(await precompute({ onProgress }));
    return;
  }

  if (command === 'corpus') {
    const { runCorpus, writeReport } = await import('./scripts/corpus-audit.mjs');
    const out = flag('out');
    const only = flag('pack');
    const summary = await runCorpus({
      concurrency: Number(flag('jobs') ?? 8),
      scratch: flag('scratch') ?? undefined,
      only: only ? only.split(',') : undefined,
      // One line per pack would be 416 lines of progress; the useful signal is the
      // packs that did not compile, plus a heartbeat often enough to show it is alive.
      onProgress: ({ done, total, record }) => {
        if (record.status !== 'passed') onProgress(`fail ${record.pack} (${record.stage}) ${record.error ?? ''}`);
        else if (done % 25 === 0 || done === total) onProgress(`audited ${done}/${total}`);
      },
    });
    if (out) {
      await writeReport(summary, out);
      onProgress(`wrote ${out}`);
    }
    emit({ ...summary, results: out ? `${summary.results.length} records in ${out}` : summary.results });
    if (summary.failed > 0) process.exitCode = 1;
    return;
  }

  process.stderr.write(unknownCommand(command));
  process.exitCode = 1;
}

// The ledger, at the one place every command passes through on its way out.
//
// Wrapping the dispatch rather than each branch is the whole of why it stays correct:
// the branches print their result three different ways — `emit`, forge's stdout relayed
// verbatim, a payload on stdout with the report on stderr — and a stage recorded per
// branch is a stage the next branch forgets to record. By here the exit code is the
// status, so a blocked `verify` and a refused `derive` are in the ledger as the round
// trips they actually cost.
const startedAt = Date.now();

async function stampFlow() {
  // A help request runs no stage; an unknown command has no run root; and a command that
  // takes no root would put the ledger in whatever directory it was typed in.
  if (!commandUsage(command) || !isStage(command)) return;
  if (rest.includes('--help') || rest.includes('-h')) return;
  const endedAt = Date.now();
  const line = await recordStage(stageRoot(positionals()), {
    command: ledgerCommand,
    status: process.exitCode ? 'fail' : 'ok',
    ms: endedAt - startedAt,
    endedAt,
  });
  process.stderr.write(`${line}\n`);
}

main()
  .catch(error => {
    const message = String(error?.message ?? error);
    if (/^[A-Z][A-Z0-9_]{3,}: /.test(message)) {
      process.stderr.write(`${message}\n`);
    } else {
      process.stderr.write(`${error?.stack ?? message}\n`);
    }
    process.exitCode = 1;
  })
  .then(stampFlow);
