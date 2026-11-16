import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { sharedFile } from './paths.mjs';

// `sharedFile()` 而不是 `../../../assets/…`：仓库检出里那条相对路径对，装好的技能里全错
// （语料在 `vendor/dajgo-forge/` 下面）。理由见 `tests/paths.mjs` 顶部。
const resolveIndustryPrompt = async prompt => {
  const module = await import(pathToFileURL(await sharedFile('scripts', 'resolve-industry-prompt.mjs')));
  return module.resolveIndustryPrompt(prompt);
};

// `requirementAudience` 在一道**纯 ToC 个人预算题**上判成了 `tob`，于是产出了带角色切换和
// CSV/Excel 导出的后台。查清判定输入之后，根因不是「白名单少一个词」，而是判定本身就是
// 一张词表：
//
//   `inferAudienceProfile` → `cueScore(prompt, TOB_CUES)` vs `cueScore(prompt, TOC_CUES)`
//   TOB_CUES = [后台, 管理系统, 运营, 工作台, 审批, 库存, 工单, 调度, 看板, crm, erp, admin, operation]
//
// 实测两道对照题（脚本 `cueScore` 直读）：
//
//   frappe-light-c-only-02（纯 ToC 个人预算）  tob=1    toc=0.25  → tob   ✗ 判错
//   light-web-b-plus-c-03（公开门面+登录后台）  tob=2    toc=2.5   → toc
//
// 那个 tob=1 的唯一来源是 `调度`，出现在第 22 行「提醒**调度**：集成 APScheduler…」——
// 一句 cron 实现细节。toc=0.25 的唯一来源是 `展示`，出现在第 23 行「**展示**最近的提醒
// 记录」——一句「把记录显示出来」。两个词都不在讲这个产品卖给谁，而请求第 4 行写着
// 「本产品是一个**个人预算管理应用**」、第 7 行写着「主要用户为**个人用户**」。
//
// 一个 0.25 权重的偶发名词翻掉了整个产品面。往 TOB_CUES 里删 `调度`、或往 TOC_CUES 里
// 加「个人」，都只是把第 12 个猜测器挪一格——下一道题换个词照样翻。
//
// 真修是换判据：读请求**自己声明的访问契约**。`public-surface.mjs` 的
// `requestsPublicSurface` 已经是这件事的结构读法（它读的是「无需登录/公开区域/访客可以」
// 这类**对访问权的声明**，不是行业名词），实测：
//
//   frappe-light-c-only-02  → []                                  声明了 0 个免登录面
//   light-web-b-plus-c-03   → [无需登录, 公开区域, 公众访客, 访客可以]  声明了 4 个
//
// 判据方向也因此必须反过来：**声明了免登录公开面的那道题才有公开面**，没声明的那道题是
// 单一登录面产品——而单一登录面 + 「个人用户」不等于后台。纪律（SKILL.md:75-77）：
// 「一个公开门面 + 一个登录后台是一个产品」，所以 b+c 那道**仍然是 toc**，不许被这次改动
// 拽成 tob。两边都要对。
// 语料内联，不读 /tmp 下的评测冻结件：那批文件只在本机存在，装好的技能里没有，
// 而一条在接收方那里必红的测试比没有测试更糟（同 `tests/paths.mjs` 的理由）。
//
// 两份夹具各自只保留**这条判据真正读的那句话**加上翻掉结论的那个偶发名词，
// 没有行业名、题号、实体名或分数进入断言。
//
// 纯 ToC：声明「无特殊权限要求，所有用户功能相同」——没有权限结构。
// 那句 `提醒调度` 就是原请求里把结论翻成 tob 的全部证据（TOB_CUES 命中 `调度`，权重 1），
// 而 `展示` 只有 0.25。
const FLAT_SINGLE_USER = [
  '## 1. 产品定位',
  '本产品是一个个人预算管理应用，帮助用户管理计划账单、跟踪交易、监控支出。',
  '',
  '## 2. 用户、场景与交付形态',
  '主要用户为个人用户，用于日常预算管理。',
  '',
  '## 6. 状态、规则、权限与异常',
  '- 提醒调度：集成 APScheduler 在应用运行时定期执行提醒检查。',
  '- 提醒历史：在设置页面展示最近的提醒记录。',
  '- 权限：无特殊权限要求，所有用户功能相同。',
].join('\n');

// 公开门面 + 登录后台：声明了免登录的公开区域。仍然是**一个** toc 产品。
const PUBLIC_FACE_PLUS_BACK_OFFICE = [
  '## 1. 产品定位',
  '系统划分为面向公众的公开区域和供管理员使用的管理后台。',
  '',
  '## 2. 用户、场景与交付形态',
  '- 公众访客：任何访问网站的访客，可搜索、查看、提交内容。',
  '- 管理员：通过安全登录进入后台，管理所有内容。',
  '',
  '## 6. 状态、规则、权限与异常',
  '**权限**',
  '- 公共区域完全开放，无需登录。',
  '- 管理后台所有页面均需登录后方可访问。',
].join('\n');

test('声明了「无权限区分」的单人产品不得被一句 cron 细节判成 tob', async () => {
  const resolved = await resolveIndustryPrompt({ prompt: FLAT_SINGLE_USER });
  assert.notEqual(resolved.audience, 'tob',
    '请求自己声明了「无特殊权限要求，所有用户功能相同」——没有权限结构就没有后台；'
    + '而它却被一个 0.25 对 1 的偶发名词（提醒调度）判成了后台产品');
});

test('真的声明了免登录公开面的那道题仍然是 toc —— 不许被一起改坏', async () => {
  const resolved = await resolveIndustryPrompt({ prompt: PUBLIC_FACE_PLUS_BACK_OFFICE });
  assert.equal(resolved.audience, 'toc',
    '公开门面 + 登录后台是一个 toc 产品（SKILL.md:75-77）；这条是防回归的对照组');
});

test('判定不再由那张词表单独决定 —— 一个偶发行业名词翻不动结论', async () => {
  // 同一份请求，只在末尾追加一句纯实现细节。若结论跟着翻，判据仍然是词表。
  const before = (await resolveIndustryPrompt({ prompt: FLAT_SINGLE_USER })).audience;
  const after = (await resolveIndustryPrompt({
    prompt: `${FLAT_SINGLE_USER}\n- 运营调度：工单看板由 admin 审批。\n`,
  })).audience;
  assert.equal(after, before,
    '追加一句纯实现细节就改变了产品面 —— 判定还是那张 TOB_CUES 词表，不是访问契约声明');
});

test('什么都没声明的请求不会被这条判据凭空派一个面', async () => {
  // 判据必须只在请求真的说了话时才说话。既没有免登录声明、也没有「无权限区分」声明的
  // 请求应当照旧落回原有的线索打分，而不是被默认成 toc —— 否则这就是把猜测洗成声明。
  const silent = '## 1. 产品定位\n做一个库存管理系统，支持工单与审批。\n';
  const resolved = await resolveIndustryPrompt({ prompt: silent });
  assert.equal(resolved.audience, 'tob',
    '一个只讲库存/工单/审批、没有任何访问契约声明的请求应当仍由原有线索判成 tob；'
    + '被新判据改写说明它在没有证据时也开口了');
});
