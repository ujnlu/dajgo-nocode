// 一条判据要么有阳性样本证明它会响,要么在 `UNPROVEN` 里挂着号并写明为什么。
//
// 为什么这件事需要一条测试,而不是靠各判据自己的单测:判据函数全绿而门从没响过,是这个
// 仓库反复翻车的形状。`stamped-pack-gate-read-wrong-key` 读 `brief.packs` 而真实键是
// `domain.selectedPacks`;`proof-keys-that-can-never-resolve` 的两处判据键恒为假;
// `receipt-prober-functions-do-not-exist` 让 `receipts.banked` 恒 0。三次的共同点是
// **没有任何一条断言走过「真实入口 → 这个 code 出现」这段路**。
//
// 棘轮是双向的,两边各挡一种腐化:
//  - 实际未证明的判据必须**全部**在 `UNPROVEN` 里 —— 新加一条判据不带样本就红,
//    而不是悄悄让未证明的集合长大。
//  - `UNPROVEN` 里不许留已经证明得了的 —— 补完样本忘了销号,清单就会烂成一张没人信的白名单。
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PRECHECK_SAMPLES } from './positive-samples.mjs';
import { scratchDir } from './paths.mjs';

const SKILL = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SCRIPTS = path.join(SKILL, 'scripts');

/** 这个技能声明过的全部判据码。 */
async function allCodes() {
  const { execSync } = await import('node:child_process');
  const out = execSync(`grep -rhoE 'NOCODE_[A-Z_]+' ${JSON.stringify(SCRIPTS)} || true`,
    { encoding: 'utf8' });
  return [...new Set(out.split('\n').filter(Boolean))].sort();
}

// 还没有阳性样本的判据,每条附一句为什么。这张表**只许变短**。
//
// 三类:浏览器/运行时阶段的(要一个跑起来的产品和一个浏览器,端到端样本比判据本身贵);
// 故障分支(要制造一次真实故障,例如解析器缺失、run root 被移走);以及还没轮到的。
// 「还没轮到」不是一个可以长期停在这里的理由 —— 它是这张表存在的全部意义。
const UNPROVEN = new Map([
  ['NOCODE_ACCEPTANCE_LOCK_STALE', '验收锁阶段,要一份跨轮的锁文件'],
  ['NOCODE_AI_REPAIR_PACKET_MISSING', '修复轮故障分支'],
  ['NOCODE_BUSINESS_RULES_UNWRITTEN', '要一个 scaffold 完的产物'],
  ['NOCODE_CLICK_ON_NON_CONTROL', '浏览器阶段'],
  ['NOCODE_DEAD_LINK', '浏览器阶段'],
  ['NOCODE_DETERMINISTIC_REPAIR_COMPILE_FAILED', '修复轮故障分支'],
  ['NOCODE_DETERMINISTIC_REPAIR_PROOF_UNAVAILABLE', '修复轮故障分支'],
  ['NOCODE_EXPOSED_IMPLEMENTATION_COPY', '要一个 scaffold 完的产物'],
  ['NOCODE_INTERACTION_GAP_LIKELY', '要 selection.json,还没轮到'],
  ['NOCODE_NON_SEMANTIC_CLICK_TARGET', '浏览器阶段'],
  ['NOCODE_REPAIR_LOOP', 'CLI 入口,不经 derivePrecheck —— 由 tests/repair-loop-gate.test.mjs 在真实命令行上证明,含「装错位置就转红」的反证'],
  ['NOCODE_RUN_ROOT_MOVED', '故障分支:要把 run root 中途移走'],
  ['NOCODE_SEMANTIC_PROOF_UNAVAILABLE', '修复轮故障分支'],
  ['NOCODE_TSX_PARSER_UNAVAILABLE', '故障分支:要让 typescript 解析器缺失'],
  ['NOCODE_TSX_SCAN_TRUNCATED', '故障分支:要一棵超过扫描上限的树'],
  ['NOCODE_UNKNOWN_COMMAND', 'CLI 入口,不经 derivePrecheck'],
]);

// 这条棘轮立起来那一刻就已经在册的 84 条判据。
//
// 它们按各自的单测继续走,不追溯要求补样本 —— 一次性要求会让这条测试当场变成一堵没人翻得
// 过去的墙,而一堵翻不过去的墙的下场是被注释掉。
//
// 这张表是**固化**的,不是每次跑去扫一遍 tests/ 算出来的。那样算等于把「写了单测」当成豁免
// 理由,而这整条棘轮要打破的恰恰是这个等式:`stamped-pack-gate-read-wrong-key` 的单测是绿的,
// 门从没响过。写死之后,新判据即使配了单测也仍然要么补样本、要么进 UNPROVEN 挂号。
//
// 只许变短。删一条的办法是给它补一个阳性样本。
const LEGACY = [
  'NOCODE_ACCEPTANCE_BUSY',
  'NOCODE_ACTION_VALUES_NOT_EXECUTED',
  'NOCODE_AI_REPAIR_COMPILE_FAILED',
  'NOCODE_APPROVAL_STATED_NOT_DECLARED',
  'NOCODE_APPROVER_COLLECTED_AS_TEXT',
  'NOCODE_ASSIGNMENT_STAMPS_RELATION',
  'NOCODE_AUTONUMBER_FORMAT_NOT_AN_OBJECT',
  'NOCODE_CAPABILITIES',
  'NOCODE_CHARTS_NOT_DRAWN',
  'NOCODE_COLOR_TOKEN_KEY',
  'NOCODE_COMMAND_REFERENCE_UNDECLARED',
  'NOCODE_COMMAND_STATE_UNREACHABLE',
  'NOCODE_COMPUTATION_UNDECLARED',
  'NOCODE_DECLARATION_STRUCTURAL_GAP',
  'NOCODE_DEFAULT_ROLE_MISPLACED',
  'NOCODE_DEFAULT_ROLE_TOP_LEVEL',
  'NOCODE_DERIVED_OBJECT_UNREAD',
  'NOCODE_DOCUMENT_ROLES_UNSAID',
  'NOCODE_EVAL_ACCESS_SHAPE',
  'NOCODE_EVAL_LANDING_CONTRADICTS_PROTOCOL',
  'NOCODE_EVAL_LANDING_ROUTE_ABSENT',
  'NOCODE_EVAL_PIN',
  'NOCODE_EVAL_SUBJECT_ID_INVENTED',
  'NOCODE_EVAL_SUBJECT_POSITION_MISBOUND',
  'NOCODE_EXPORT_SURFACE_UNDECLARED',
  'NOCODE_FIELDS_TRUNCATED',
  'NOCODE_FONT_FAMILY_NOT_FETCHED',
  'NOCODE_IDENTITY_FIELD_INFERRED',
  'NOCODE_IDENTITY_FIELD_OVERRIDDEN',
  'NOCODE_INTEGRATION_KIND_CONTRADICTS_SCAFFOLD',
  'NOCODE_LANGUAGES_UNDECLARED',
  'NOCODE_LIFECYCLE_AMBIGUOUS',
  'NOCODE_LINKAGE_ABSENT',
  'NOCODE_MODULE_SHAPED_LABEL',
  'NOCODE_NAVIGATION_UNGROUPED',
  'NOCODE_NAVIGATION_VIEW_UNDECLARED',
  'NOCODE_NO_IMAGE_FIELD',
  'NOCODE_NO_OPEN',
  'NOCODE_OWNERSHIP_SCOPE_MISSING',
  'NOCODE_PAGE_SUBJECT_AMBIGUOUS',
  'NOCODE_PAYLOAD_KEY_UNKNOWN',
  'NOCODE_PAYLOAD_LIST_SHAPE',
  'NOCODE_PAYLOAD_LIST_SHAPE_COERCED',
  'NOCODE_PAYMENT_GATEWAY_UNWIRED',
  'NOCODE_PRD_IS_TABULAR',
  'NOCODE_PRD_NOT_TABULAR',
  'NOCODE_PRD_NO_OBJECT_SECTION',
  'NOCODE_PRD_RAW_PROSE_DOMAIN_ALLOWED',
  'NOCODE_PRD_RAW_PROSE_NO_DOMAIN',
  'NOCODE_PRINTABLE_UNDECLARED',
  'NOCODE_QUERY_DEFINITION_NESTED',
  'NOCODE_QUERY_ID_RENAMED_REFERENCE',
  'NOCODE_RELATION_KEY_MISNAMED',
  'NOCODE_RELATION_TARGET_UNDECLARED',
  'NOCODE_RELATION_TARGET_UNREADABLE',
  'NOCODE_REMINDER_UNDECLARED',
  'NOCODE_REPEATING_IDENTITY_IS_A_RELATION_TARGET',
  'NOCODE_REQUESTED_MODULES_UNSURFACED',
  'NOCODE_REQUEST_FIELDS_UNDECLARED',
  'NOCODE_REQUIRED_CONTACT_UNSEEDED',
  'NOCODE_REQUIRE_FIELDS_DERIVED',
  'NOCODE_RESERVED_FIELD_NAME',
  'NOCODE_ROLLUP_WHERE_INERT',
  'NOCODE_SCHEDULE_AMOUNT_NOT_NUMERIC',
  'NOCODE_SEED_IDENTITY_UNWRITABLE',
  'NOCODE_SEED_PLACEHOLDER_FIELDS',
  'NOCODE_SMOKE_RECEIPT_RANK',
  'NOCODE_SURFACE_KIND_UNDECLARED',
  'NOCODE_TEMPLATE_BEHIND_RENDERER',
  'NOCODE_TENANT_EXPRESSION_ON_NON_SCOPE_FIELD',
  'NOCODE_TENANT_NAMED_RELATION',
  'NOCODE_TOP_LEVEL_KEY_UNREAD',
  'NOCODE_TRANSITIONS_ON_ENTITY',
  'NOCODE_TRANSITION_GRAPH_DEFECT',
  'NOCODE_TRANSITION_REQUIRE_FIELDS_UNSAID',
  'NOCODE_TRANSLATION_SLOTS_INCOMPLETE',
  'NOCODE_TSX_UNPARSABLE_SOURCE',
  'NOCODE_VIEW_QUERY_UNDECLARED',
  'NOCODE_VIEW_VERB_UNDRAWABLE',
  'NOCODE_VIEW_VERB_UNGRANTED',
  'NOCODE_VISUAL_SYSTEM_UNCOMPILABLE',
  'NOCODE_WHERE_CLAUSE_UNREADABLE',
  'NOCODE_WORKFLOW_RECORD_UNWRITABLE',
  'NOCODE_WORKFLOW_VALUES_UNRESOLVABLE',
];

/** 走真实入口跑一次,回全部 finding 的 code。 */
async function codesFrom(sample) {
  const { derivePrecheck } = await import('../scripts/derive-precheck.mjs');
  const root = await scratchDir('nocode-sample-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), sample.request ?? '一个内部管理台。', 'utf8');
  const findings = await derivePrecheck(root, JSON.stringify(sample.payload));
  return findings.map(finding => finding.code);
}

for (const sample of PRECHECK_SAMPLES) {
  test(`${sample.code} 在真实入口上真的响`, async () => {
    const codes = await codesFrom(sample);
    assert.ok(codes.includes(sample.code),
      `样本没能让它响 —— 判据函数可能是对的,而喂给它的键是错的,或者它根本没有被 `
      + `derivePrecheck 调用。这条样本说的是「${sample.note}」。这一轮实际报出来的是:\n  `
      + `${codes.join('\n  ') || '(一条都没有)'}`);
  });
}

test('每条判据要么有样本,要么在 UNPROVEN 里挂号', async () => {
  const proven = new Set(PRECHECK_SAMPLES.map(sample => sample.code));
  const tested = new Set(LEGACY);
  const codes = await allCodes();
  const unaccounted = codes.filter(code =>
    !proven.has(code) && !UNPROVEN.has(code) && !tested.has(code));
  assert.deepEqual(unaccounted, [],
    '这些判据既没有阳性样本,也没有在 UNPROVEN 里挂号。新加一条判据时,'
    + '在 positive-samples.mjs 里补一份能让它响的最小输入 —— 那份输入同时也是它的文档。');
});

test('UNPROVEN 只许变短:里面不许留已经证明得了的', async () => {
  const proven = new Set(PRECHECK_SAMPLES.map(sample => sample.code));
  const stale = [...UNPROVEN.keys()].filter(code => proven.has(code));
  assert.deepEqual(stale, [],
    '这些已经有样本了,从 UNPROVEN 里删掉 —— 一张留着过期条目的白名单很快就没人信了');
  const codes = new Set(await allCodes());
  const gone = [...UNPROVEN.keys()].filter(code => !codes.has(code));
  assert.deepEqual(gone, [], '这些判据码已经不存在了,从 UNPROVEN 里删掉');
});

test('存量清单只许变短', async () => {
  const proven = new Set(PRECHECK_SAMPLES.map(sample => sample.code));
  const codes = new Set(await allCodes());
  assert.deepEqual(LEGACY.filter(code => proven.has(code)), [],
    '这些已经有阳性样本了,从 LEGACY 里删掉 —— 存量清单是要还的债,不是永久豁免');
  assert.deepEqual(LEGACY.filter(code => !codes.has(code)), [],
    '这些判据码已经不存在了,从 LEGACY 里删掉');
  // 债务上限。补完样本要把这个数一起改小,这样「还了多少」在 diff 里看得见。
  assert.ok(LEGACY.length <= 84, `存量只许变短,现在是 ${LEGACY.length}`);
});
