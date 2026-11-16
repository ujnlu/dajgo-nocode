import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveDomain } from '../scripts/resolve-domain.mjs';

// The audience decides which pack's own vocabulary, compiled tokens, entities and
// workflows a product is built from — a consumer request that resolves a ToB pack gets a
// back-office console's business nouns and permission model, not a storefront's.
//
// Two mechanisms, both measured on a 20-prompt battery (12 consumer, 8 operational) that
// missed 4 and now misses none. All four misses were consumer prompts landing on a ToB
// pack, none in the other direction:
//
//   1. The ToC cue list held 官网/落地页/门户 and three `面向…` forms and nothing a
//      Chinese prompt ordinarily says — 给用户看的, 线上商店, 网上商城. The ToB list held
//      后台/管理系统/运营/工作台, which people do type. So the ToB half fired and the ToC
//      half did not, and an inferred audience is a hard filter: `resolveIndustryPrompt`
//      drops every candidate of the other audience before scoring.
//   2. With no audience inferred, all 416 packs compete and the only tie-break was
//      `industryPack.localeCompare` — and `tob` sorts before `toc` for every pair in the
//      catalogue, so an exact tie went to ToB by spelling.
const audienceOf = async prompt =>
  (((await resolveDomain({ prompt })).selectedPacks ?? [])[0] ?? '').split('/')[0];

test('an ordinary consumer request resolves a consumer pack', async () => {
  for (const prompt of [
    '一个卖手工咖啡豆的线上商店',
    '给用户看的宠物医院预约挂号小站',
    '一个母婴用品的网上商城',
    '给病人用的口腔诊所预约页面',
    // The other half of demoting 课程: a real consumer course request must still land on a
    // consumer pack. It does, on 给学员看 / 报名 / 付款 — whole cues that say who it is for,
    // which is what 课程 never said.
    '给学员看的在线课程报名页面,可以浏览课程、看老师介绍、在线报名付款',
  ]) {
    assert.equal(await audienceOf(prompt), 'toc', prompt);
  }
});

test('an operational request still resolves an operational pack', async () => {
  for (const prompt of [
    '帮我做一个餐厅运营管理后台，管理菜品、订单、预订、桌台和食材库存',
    '仓库出入库和库存盘点管理系统',
    '采购审批流程管理系统',
    // The word that says who it is for outranks the words that say what it holds:
    // 商城 is hedged, 后台 is not.
    '商城后台的订单和商品管理',
    // The direction this battery had no case in. The comment in `resolve-industry-prompt.mjs`
    // recorded 'zero misses in the other direction' — true of the 20 prompts it was measured
    // on, and read afterwards as if the direction itself were safe. It is not: this one
    // inferred `toc` on 课程 alone (the only whole cue in either list — 教务系统 is not
    // 管理系统) and the hard filter dropped `tob/education-course`, which scores 912 here
    // against the consumer pack's 440. A whole pack the catalogue holds, filtered out by one
    // incidental noun, and the run built a five-page student enrolment site instead.
    '一个课外培训机构的教务系统:管理学员档案、课程班级、排课表、考勤记录和学费账单。角色有校长、教务、老师、家长。',
  ]) {
    assert.equal(await audienceOf(prompt), 'tob', prompt);
  }
});

// The half of the fix that is easy to lose. A hedged cue is worth 0.25 and buys a filter
// at any score above zero, so before the floor existed 门诊预约系统 and 医院挂号叫号系统
// both went from `tob/healthcare-clinic` to the generic `toc/professional-landing` on 预约
// and 挂号 alone — one incidental noun filtering an operational request away from every
// operational pack. Below a whole cue the audience stays unset and nothing is excluded.
test('a single hedged noun does not filter the other audience out', async () => {
  for (const [prompt, expected] of [
    ['门诊预约系统', 'tob'],
    ['医院挂号叫号系统', 'tob'],
    ['电商订单履约系统', 'tob'],
  ]) {
    assert.equal(await audienceOf(prompt), expected, prompt);
  }
});

// The tie, which is the one case with no evidence in it at all.
test('an exact cross-audience tie goes to the fallback audience, not to the alphabet', async () => {
  const resolved = await resolveDomain({ prompt: '一个卖手工咖啡豆的线上商店' });
  const [first, second] = resolved.packCandidates ?? [];
  if (first && second && first.score === second.score) {
    assert.ok(first.id.startsWith('toc/'),
      `tie at ${first.score} resolved to ${first.id}; tob sorts before toc by spelling alone`);
  }
  assert.ok(String(resolved.selectedPacks?.[0] ?? '').startsWith('toc/'));
});

// What the audience is actually spent on: the picture the four comps are measured against.