import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readIndexText } from '../packages/shared/scripts/read-index.mjs';
import { resolveIndustryPrompt } from '../packages/shared/scripts/resolve-industry-prompt.mjs';

// Near-miss pack selection (SOURCES.md): a natural prompt whose vocabulary
// almost matches a pack's required keywords must select that pack instead of
// falling back to the generic operations suite — the fallback builds a much
// larger, wrong-scoped product.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function loadCandidates() {
  const index = await readIndexText(
    path.join(repoRoot, 'packages/shared/indexes'),
    'manus-industry-index.jsonl',
  );
  return index.split(/\r?\n/u).filter(Boolean).map(line => JSON.parse(line));
}

test('a natural library prompt selects the library pack, not the ops fallback', async () => {
  const candidates = await loadCandidates();
  const result = resolveIndustryPrompt({
    prompt: '做一个简单的图书借阅管理系统：管理员维护图书清单，登记借出和归还，查看逾期记录',
    candidates,
  });
  assert.equal(result.selectedIndustryPack, 'tob/library-circulation-archive');
  assert.notEqual(result.confidence, 'fallback');
});

test('near-miss loosening does not flip unrelated domains or generic prompts', async () => {
  const candidates = await loadCandidates();
  const expectations = [
    ['帮我做一个管理系统', 'tob/operations-backoffice', 'fallback'],
    ['汽配供应商报价和采购订单管理后台', 'tob/operations-backoffice', null],
    ['数字纪念馆平台，家属创建纪念页、上传照片、留言追思', 'toc/digital-memorial-portal', null],
    ['实验室设备预约与使用登记系统', 'tob/lab-lims-operations', null],
  ];
  for (const [prompt, pack, confidence] of expectations) {
    const result = resolveIndustryPrompt({ prompt, candidates });
    assert.equal(result.selectedIndustryPack, pack, prompt);
    if (confidence) assert.equal(result.confidence, confidence, prompt);
  }
});

test('one required hit plus supporting hits reaches eligibility; zero required does not', () => {
  const candidate = {
    id: 'sample-domain',
    audience: 'tob',
    name: 'Sample domain',
    requiredKeywords: ['样本域', '样本仓'],
    keywords: ['样本域', '样本仓', '过期提醒'],
    prioritySignals: [],
    negativeKeywords: [],
    minHits: 2,
  };
  const nearMiss = resolveIndustryPrompt({
    prompt: '做一个样本域管理后台，登记记录并查看过期提醒',
    candidates: [candidate],
  });
  assert.equal(nearMiss.selectedIndustryPack, 'tob/sample-domain');

  const supportingOnly = resolveIndustryPrompt({
    prompt: '做一个管理后台，查看过期提醒',
    candidates: [candidate],
  });
  assert.equal(supportingOnly.confidence, 'fallback');
});

// Reachability ratchet: a pack whose requiredKeywords contain no short,
// naturally-typed term can never be selected from an ordinary prompt. The
// original 13-pack debt was cleared with domain vocabulary on 2026-08-19;
// the list stays empty — every pack must be reachable from natural prompts.
test('naturally unreachable packs do not grow beyond the known debt list', async () => {
  const KNOWN_UNREACHABLE = new Set([]);
  const candidates = await loadCandidates();
  const cjk = value => /[一-鿿]/u.test(value);
  const natural = term => (cjk(term) ? term.length <= 4 : term.split(/\s+/u).length <= 2);
  const unreachable = candidates
    .filter(row => (row.requiredKeywords ?? []).length > 0)
    .filter(row => !(row.requiredKeywords ?? []).some(natural))
    .map(row => row.id);
  const unexpected = unreachable.filter(id => !KNOWN_UNREACHABLE.has(id));
  assert.deepEqual(unexpected, [], `new naturally-unreachable packs: ${unexpected.join(', ')}`);
});
