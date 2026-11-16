import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readIndexText } from '../packages/shared/scripts/read-index.mjs';
import { promptDeclaresAudience, resolveIndustryPrompt } from '../packages/shared/scripts/resolve-industry-prompt.mjs';

// Declared-only hybrid routing (SOURCES.md): `hybrid` builds two complete
// applications — two scaffolds, two batch chains, two browser QA runs, two
// releases — so an incidental "后台" beside "官网" must not double the run.
// Only a declared dual surface (ToB/ToC terms, or audience section headers)
// authorizes the second application.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function loadCandidates() {
  const index = await readIndexText(
    path.join(repoRoot, 'packages/shared/indexes'),
    'manus-industry-index.jsonl',
  );
  return index.split(/\r?\n/u).filter(Boolean).map(line => JSON.parse(line));
}

test('inferred cues on both sides resolve to one dominant-audience application', async () => {
  const candidates = await loadCandidates();
  const expectations = [
    ['帮我做一个咖啡店官网，带后台管理商品和订单', 'toc'],
    ['做一个健身房的网站，管理员可以在后台上架课程', 'toc'],
    ['做一个学校的课程报名网站，教务后台审批报名', 'toc'],
    ['做一个餐厅点餐网站，包含首页展示和运营看板', 'tob'],
  ];
  for (const [prompt, audience] of expectations) {
    const result = resolveIndustryPrompt({ prompt, candidates });
    assert.equal(result.audience, audience, prompt);
    assert.notEqual(result.status, 'hybrid-match', prompt);
    assert.equal(typeof result.selectedIndustryPack, 'string', prompt);
    assert.equal(result.selectedIndustryPacks, undefined, prompt);
  }
});

test('declared ToB/ToC terms still build both applications', async () => {
  const candidates = await loadCandidates();
  const result = resolveIndustryPrompt({
    prompt: 'ToC: 用户浏览并购买课程。ToB: 运营在后台审核订单和上架课程',
    candidates,
  });
  assert.equal(result.audience, 'hybrid');
  assert.equal(result.status, 'hybrid-match');
  assert.equal(typeof result.selectedIndustryPacks?.toc, 'string');
  assert.equal(typeof result.selectedIndustryPacks?.tob, 'string');
});

test('declared audience section headers still build both applications', async () => {
  const candidates = await loadCandidates();
  const result = resolveIndustryPrompt({
    prompt: [
      '做一个课程平台',
      '用户端：学员浏览课程、报名、查看学习进度',
      '管理端：教务审批报名、上架课程、查看看板',
    ].join('\n'),
    candidates,
  });
  assert.equal(result.audience, 'hybrid');
  assert.equal(result.status, 'hybrid-match');
  assert.equal(typeof result.selectedIndustryPacks?.toc, 'string');
  assert.equal(typeof result.selectedIndustryPacks?.tob, 'string');
});

test('single-audience prompts keep their existing routing', async () => {
  const candidates = await loadCandidates();
  const expectations = [
    ['做一个仓库库存管理系统', 'tob'],
    ['做一个律师事务所官网', 'toc'],
  ];
  for (const [prompt, audience] of expectations) {
    const result = resolveIndustryPrompt({ prompt, candidates });
    assert.equal(result.audience, audience, prompt);
  }
});

test('a single-application decision records the audience cue scores it weighed', async () => {
  const candidates = await loadCandidates();
  const result = resolveIndustryPrompt({
    prompt: '帮我做一个咖啡店官网，带后台管理商品和订单',
    candidates,
  });
  assert.ok(result.audienceScores.toc > 0);
  assert.ok(result.audienceScores.tob > 0);
});

test('a multi-word audience term means the two words together, not one of each somewhere in the document', async () => {
  // A furniture PRD declared no audience at all and was read as declaring both. The
  // check for the term `to b` matched `to` inside "made-to-order" in the opening
  // paragraph and `b` inside "price tier (A/B/C)" forty lines later — 1,443 characters
  // apart — and `to c` matched the same "to" and the "C" two characters further on. Two
  // phantom declarations make `hybrid`, `hybrid` builds two complete applications, and
  // `forge derive` refuses it against either legal payload `audience` with a message
  // quoting the request as saying "hybrid" in so many words. No edit to the payload
  // could settle it, because the words were never in the request.
  const scattered = [
    'Roughly 40% of revenue comes from made-to-order pieces where a customer picks the',
    'frame, then the fabric.',
    'Each product carries a Martindale rub count, price tier (A/B/C), swatch image and',
    'stock status.',
  ].join('\n');
  assert.equal(promptDeclaresAudience(scattered), null,
    'a request that never names an audience declares none');

  // The adjacent form is what the term was always for, and it still reads.
  assert.equal(promptDeclaresAudience('This is a to B operations console.'), 'tob');
  assert.equal(promptDeclaresAudience('This is a to C shopping app.'), 'toc');
  assert.equal(promptDeclaresAudience('这是一个 B端 系统'), 'tob');
  // Including the negation the loose form could never reach: a scattered match found no
  // offsets, and an empty offset list is read as "assume unnegated", so every phantom
  // match was also unrefutable.
  assert.equal(promptDeclaresAudience('记住这个是toc应用，不是tob的'), 'toc');

  // And the routing consequence, which is the cost this defect actually carried:
  // `hybrid` is two scaffolds, two batch chains, two browser QA runs, two releases.
  const candidates = await loadCandidates();
  const resolution = resolveIndustryPrompt({ prompt: scattered, candidates });
  assert.notEqual(resolution.audience, 'hybrid',
    'an undeclared request must not authorize a second application');
});
