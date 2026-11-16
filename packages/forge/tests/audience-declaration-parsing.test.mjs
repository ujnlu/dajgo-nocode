// The literal "toB"/"toC" a request declares, parsed the way Chinese actually writes it.
//
// A dinner-reservation request wrote "记住这个是toc应用，不是tob的" — "remember this is a
// toC app, not toB" — in the body, and closed with an unrelated "toB：生成" line. The
// product it built was a back-office console: 客人管理, 订单记录, 经营数据, 设置中心, none
// of which the derived contract declared anywhere. Two bugs compounded to get there,
// both in how a bare Latin term is matched against surrounding Chinese text:
//
//   1. `toc` glued directly to Chinese characters on either side — `是toc应用`, ordinary,
//      unremarkable Chinese — never matched at all. The boundary check required a
//      non-letter on each side and treated a CJK character as a letter, so the *only*
//      declaration this file ever saw was the isolated `toB：生成` line, where the colon
//      happens to satisfy the same broken check.
//   2. Even where `不是tob的` was matched at all, `不是` ("is not") — the single most
//      ordinary way to negate something in Chinese — was missing from the negation
//      vocabulary, which held only imperative markers (不得/不能/禁止/不要/不允许/不可,
//      all "must not"). A plain declarative "is not" fell through all of them.
//
// Both are fixed at the source (`resolve-industry-prompt.mjs`, shared with the rest of
// the corpus), not patched around in forge's own layer — every prompt that writes a
// Latin acronym flush against Chinese text, or negates one with 不是/并非/而非, benefits.

import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveDomain } from '../scripts/resolve-domain.mjs';

const RESTAURANT_TOC_PROMPT = '创建一个面向消费者的餐厅订座应用，记住这个是toc应用，不是tob的。'
  + '要求：- 应用名称：苔庭。- 定位：上海城市庭院式晚餐小馆。- 整体视觉采用酒红、米白、赭金。'
  + '- 首页必须包含品牌介绍、真实菜品推荐、营业时间、可订时段和明确的订座入口，不能出现空白内容区'
  + '或通用 SaaS 数据看板。- 导航包含：首页、今晚菜单、我要订座、我的订座。'
  + '- 用户使用手机号和验证码登录。'
  + '- 用户可以浏览菜品、提交订座、查看自己的订座，并在权限和订单状态允许时修改或取消自己的订座。'
  + '- 菜品至少包含名称、分类、简介、价格、图片和推荐时段。'
  + '- 订座至少包含称呼、手机号、日期、时段、人数、座位偏好、忌口或备注、订座状态。'
  + '- 使用本地化业务文案；不得展示 UUID、实体内部名称、字段内部名称或英文系统操作。\n\ntoB：生成';

test('an explicit toC declaration glued straight onto Chinese text is seen at all', async () => {
  const result = await resolveDomain({ prompt: '记住这个是toc应用，做一个消费者点餐小程序' });
  assert.equal(result.audience, 'toc');
  assert.equal(result.audienceDeclared, true);
});

test('a plain "不是X" negates the term the same way an imperative marker does', async () => {
  // No trailing marker line here — the only audience token in the prompt is the negated
  // one, so a resolver that still counted it would report `tob`.
  const declares = await resolveDomain({ prompt: '这是一个消费者点餐应用，不是tob的后台系统' });
  assert.notEqual(declares.audience, 'tob');
});

test('the exact reported prompt: both audiences are now visible, and the conflict is said', async () => {
  const result = await resolveDomain({ prompt: RESTAURANT_TOC_PROMPT });
  // Before the fix `audience` was silently `tob`, from the one declaration the boundary
  // check could see. Now both are visible and the honest answer is that they conflict —
  // resolving a false single answer would be worse than saying so.
  assert.equal(result.audience, 'hybrid');
  assert.equal(result.matchStatus, 'hybrid-match');
  assert.equal(result.confidence, 'review-required');
  assert.ok(result.audienceConflict, 'the conflict is not silently dropped');
  assert.match(result.audienceConflict.detail, /declares both toB and toC/u);
  assert.deepEqual(result.audienceConflict.scores, { toc: 100, tob: 100 });
});

test('a request that only ever declares one audience carries no conflict', async () => {
  const result = await resolveDomain({ prompt: '记住这个是toc应用，做一个消费者点餐小程序' });
  assert.equal(result.audienceConflict, null);
});

test('a PRD self-audit saying an audience is absent does not declare it', async () => {
  const toc = await resolveDomain({
    prompt: '# ToC 官网\n这是一个面向 C端 的产品。\n原文自检：全文无 `B端` / `toB` / `to b`。',
  });
  assert.equal(toc.audience, 'toc');
  assert.equal(toc.audienceConflict, null);

  const tob = await resolveDomain({
    prompt: '# ToB 工作台\n这是一个面向 B端 的产品。\n原文自检：全文无 `C端` / `toC` / `to c`。',
  });
  assert.equal(tob.audience, 'tob');
  assert.equal(tob.audienceConflict, null);

  const prose = await resolveDomain({
    prompt: '这是一个 C端 官网；无「看板 / 后台 / 工作台」等 tob 线索词。',
  });
  assert.equal(prose.audience, 'toc');
  assert.equal(prose.audienceConflict, null);
});

test('two genuine, unnegated declarations still resolve hybrid, unaffected by the fix', async () => {
  // Neither mention is glued to Chinese text and neither is negated — the ordinary
  // hybrid case the explicit-declaration path has always handled. The boundary and
  // negation fixes touch how a term is *found*, not what happens once two are.
  const result = await resolveDomain({
    prompt: '这是一个 toB 管理后台，同时也有一个 toC 的客户端小程序，两端共用同一套数据',
  });
  assert.equal(result.audience, 'hybrid');
  assert.ok(result.audienceConflict);
});
