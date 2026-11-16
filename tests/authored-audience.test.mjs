// Who the product is for, when a keyword score and an author disagree.
//
// `forge derive` exists for the case where no catalogue pack carries the domain, so the
// author writes it out. The resolved audience is `cueScore` over keyword lists, computed
// to rank the packs that are now not being used — and it used to outrank the author.
//
// Reported from a real run: a customer table-booking app — 顾客订座, 我的订座, a rule
// reading 「顾客仅能读取和操作手机号属于自己的订座」 — scored `tob` on words like 门店
// and 审批, and `derive` refused the author's `"audience": "toc"`. Its two remedies were
// to accept `tob` for a consumer product, or reword the request until the classifier
// agreed. This skill already records what the second costs.

import assert from 'node:assert/strict';
import test from 'node:test';

import { localPackAudienceDecision } from '../packages/shared/scripts/bootstrap-selection.mjs';
import { promptDeclaresAudience } from '../packages/shared/scripts/resolve-industry-prompt.mjs';

test('a scored audience is not a declared one', () => {
  // Only a literal toB/toC/B端/C端 counts as the request saying so.
  assert.equal(promptDeclaresAudience('这是一个 toC 的订座应用'), 'toc');
  // `B端`/`C端` is how it is almost always written, and the uppercase form used to miss:
  // `containsTerm` matches a Latin term case-insensitively but falls back to a bare
  // `includes()` for one carrying a CJK character.
  assert.equal(promptDeclaresAudience('B端 门店管理后台'), 'tob');
  assert.equal(promptDeclaresAudience('b端 门店管理后台'), 'tob');
  assert.equal(promptDeclaresAudience('C端 小程序'), 'toc');
  assert.equal(promptDeclaresAudience('to b 的运营平台'), 'tob');
  assert.equal(promptDeclaresAudience('既有 toB 后台也有 toC 小程序'), 'hybrid');

  // The reported prompt: every word of it is business vocabulary, and none of it is a
  // declaration. This is the case the gate used to treat as authoritative.
  assert.equal(
    promptDeclaresAudience('管理门店信息、餐桌桌台状态和餐段容量，顾客在线订座后由门店审批确认'),
    null,
  );
  assert.equal(promptDeclaresAudience(''), null);
  assert.equal(promptDeclaresAudience(undefined), null);
});

test('derive refuses a declaration, and only a declaration', async () => {
  const source = await import('node:fs/promises')
    .then(fs => fs.readFile(new URL('../packages/forge/scripts/derive-domain.mjs', import.meta.url), 'utf8'));

  // The refusal is now keyed on what the prompt *says*, not on what was scored from it.
  assert.match(source, /const declaredInPrompt = \(await promptAudience\(root\)\) \?\? null;/u);
  assert.match(source, /if \(payload\.audience && declaredInPrompt && payload\.audience !== declaredInPrompt\)/u);
  // And the message no longer offers rewording the request as a remedy.
  assert.doesNotMatch(source, /reword the prompt if/u);
});

test('an authored pack outranks a scored audience, but not a declared one', () => {
  const decide = (resolvedAudience, declaredInPrompt, localPackAudience) =>
    localPackAudienceDecision({ resolvedAudience, declaredInPrompt, localPackAudience });

  // The reported run: the cues scored `tob`, the request declared nothing, the author
  // wrote a `toc` pack. The author wins, and `scaffold` stops refusing the pair.
  assert.deepEqual(decide('tob', null, 'toc'), { audience: 'toc', adopted: true });

  // The request said `toB` outright and the pack says `toc`. Two declarations in
  // conflict is the author's to settle, not this function's to pick a side in.
  const conflict = decide('tob', 'tob', 'toc');
  assert.match(conflict.conflict, /^LOCAL_PACK_AUDIENCE_MISMATCH/u);
  assert.match(conflict.conflict, /the request says tob in so many words/u);
  assert.match(conflict.conflict, /only you can say which/u);
  assert.equal(conflict.audience, undefined);

  // Nothing resolved at all: the pack is the only answer there is.
  assert.deepEqual(decide(null, null, 'toc'), { audience: 'toc', adopted: true });
  // Agreement is not a decision.
  assert.deepEqual(decide('toc', null, 'toc'), { audience: 'toc', adopted: false });
  assert.deepEqual(decide('toc', 'toc', 'toc'), { audience: 'toc', adopted: false });
  // `hybrid` means the request asked for both, and a pack for one of them is part of it.
  assert.deepEqual(decide('hybrid', null, 'toc'), { audience: 'hybrid', adopted: false });
});
