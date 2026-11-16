// Two things a request asks for that no command in this flow will deliver, said at `brief`.
//
// From one acceptance review of a delivered fitness console:
//
//   「当前技术形态是 React/Vite/Express/SQLite，并非需求指定的 Bootstrap 5、PHP 与
//     Netlify JAMstack」
//   「当前只有 3 个练习、2 个食物，距离 1323 个练习导入要求很远」
//
// Neither is a defect in what shipped. `scaffold` emits one template and no flag changes it,
// and a generator that produced 1,323 exercise names would be inventing 1,320 facts about
// the business — `recordCountFor` is bounded by real vocabulary supply on purpose. What was
// missing is that nobody said so until a reviewer counted.
//
// The stack half is detected from the request's own vocabulary rather than from a stack
// declaration, because that request has none. It writes `password_hash()`, `uniqid()` and
// 「上传目录需配置 .htaccess 阻止 PHP 执行」 — a document authored against PHP and Apache, in
// three places that read as implementation notes.
//
// Calibrated over the 13 requests on disk: 4 fire (the same fitness prompt, four roots) and
// 9 stay silent. The narrowing history is the useful part of that number — see the mini-program
// test below.

import assert from 'node:assert/strict';
import test from 'node:test';
import { forgeFile, repoFile } from './paths.mjs';
import { attachmentFiles, bulkDataExpectations, requestStackNote, stackMismatches } from '../scripts/request-stack.mjs';

const named = request => stackMismatches(request).map(entry => entry.stack);

test('a request authored against another stack is recognised by its own vocabulary', () => {
  // The fitness request, reduced to the three lines that give it away. None of them is a
  // stack declaration.
  const request = '创建管理员时密码使用 password_hash() 哈希。见证图片使用 uniqid() 生成唯一文件名。'
    + '上传目录需配置 .htaccess 阻止 PHP 执行。前端使用 Bootstrap 5，部署到 Netlify。';
  assert.deepEqual(named(request).sort(), ['Bootstrap', 'PHP', '静态托管 / JAMstack']);
  // The evidence is quoted back, because "your request names PHP" is not believable without it.
  const note = requestStackNote(request);
  assert.ok(note.stack.requestNames.find(entry => entry.stack === 'PHP').evidence.includes('password_hash('));
  assert.match(note.stack.builds, /React \+ Vite/u);
});

test('a request that names no foreign stack says nothing', () => {
  for (const request of [
    '做一个理发店预约管理系统，管理员管理理发师和服务项目',
    '客户信息包含姓名、年龄、联系方式、状态',
    '产品需要响应式布局，适配手机、平板和电脑',
  ]) {
    assert.deepEqual(named(request), [], `误报：「${request}」`);
    assert.equal(requestStackNote(request), null);
  }
});

test('a platform word inside a feature name is not a request to build that platform', () => {
  // The only false positive this file produced, and then the one its first repair produced.
  // A 785 KB hotel PRD names 小程序 53 times — every one of them the page 「小程序设置」, a
  // settings screen for a mini-program integration — and satisfied the first narrowing with
  // 「小程序设置端到端」, where 端到端 is the test-plan phrase and not a client.
  for (const request of ['小程序设置 | 预订管理下的独立叶子', '小程序设置端到端验收', '小程序预订配置的业务字段']) {
    assert.deepEqual(named(request), [], `误报：「${request}」`);
  }
  // And the ask it must still catch.
  assert.deepEqual(named('需要开发一个微信小程序'), ['原生移动端']);
  assert.deepEqual(named('移动端用 Flutter 实现'), ['原生移动端']);
});

test('a stated volume is an import, and a product decision is not', () => {
  assert.deepEqual(bulkDataExpectations('需要导入1323个练习到练习库'), [{ count: 1323, phrase: '导入1323' }]);
  assert.equal(bulkDataExpectations('批量导入 5,000 条商品')[0].count, 5000);
  assert.equal(bulkDataExpectations('seed 1200 exercises')[0].count, 1200);
  // Below the floor is a demo the generator already sizes itself, through `recordCountFor`.
  for (const request of ['导入3个套餐', '预置 12 条示例订单', '初始化 5 个门店']) {
    assert.deepEqual(bulkDataExpectations(request), [], `误报：「${request}」`);
  }
});

// The attachment half, and the line it has to hold: a file handed over reads almost exactly
// like a file format the product should accept, and the two call for opposite actions.
// `nocode data` imports the first without a row entering a prompt; the second is a feature.
test('a file handed over is not the same as a file format the product accepts', () => {
  // Real, from the run this check was written for. The zip is named in the first sentence.
  assert.deepEqual(
    attachmentFiles('请基于档案-原始备份.zip中的历史费用、库存、设备数据生成运营管理系统'),
    ['请基于档案-原始备份.zip'],
    '中文散文里文件名没有分隔符，带上前缀是有意的：漏检才是代价',
  );
  // 带目录的绝对路径整条抽出来，不是只抽文件名。
  //
  // 这里的前缀不是它溯源的那条真实输入（那次是一条 macOS 家目录路径）：`scripts/validate.mjs`
  // 的 `forbiddenText` 禁止仓库里**任何文本文件**出现那种前缀，这条用例把 `npm run validate`
  // 和 `npm run build` 一起弄红过。被测的是「有分隔符时整条留下」，任何绝对路径都问得出来。
  //
  // 「任何文本文件」包括这条注释自己：第一版修复在这里写出了那个模式本身，于是同一道门又红了
  // 一次——解释一条禁令时把禁令的内容抄下来，就是再犯一次。
  assert.deepEqual(
    attachmentFiles('原始数据在 /data/inbox/档案-原始备份.zip 里'),
    ['/data/inbox/档案-原始备份.zip'],
  );
  assert.deepEqual(attachmentFiles('见 a.csv、b.xlsx 和 a.csv'), ['a.csv', 'b.xlsx'], '去重');

  // The feature half, written the way every request writes it: a bare format word, no
  // filename. Same sentence as the run that also carried a real attachment.
  for (const request of [
    '支持用户通过图片上传、cvs、excel上传进行批量信息录入',
    'users can upload CSV or Excel files to bulk import records',
    '需要改 package.json 和 composer.json，并配置 .htaccess',
    '单价（2.18）4,414.59，购买数量（1.19）',
    '购买链接 https://item.jd.com/100140251976.html',
  ]) {
    assert.deepEqual(attachmentFiles(request), [], `误报：「${request}」`);
  }
});

test('an attachment alone is enough to make brief say something', () => {
  const note = requestStackNote('数据在 archive.zip');
  assert.ok(note?.attachment, '只有附件、没有栈错配和批量volume时也要出声');
  assert.match(JSON.stringify(note.attachment), /nocode data/u, '必须点名那条命令');
  assert.equal(requestStackNote('做一个内部审批系统'), null, '什么都没有就闭嘴');
});

// 最贵的一次沉默。这份 PRD 的验收标准第 1、2、6 条写的是 Frappe 自己的命令，产品交付的是
// React + tRPC + SQLite —— 域建得再对也满足不了。评审把它记成 P0，并因此把严格度调高：
// 同一个产品「只看页面覆盖」68 分，计入这条之后 52 分。
test('验收标准写着别的平台的命令时，brief 就说出来', () => {
  const prd = [
    '1. `bench --site mymoka.localhost migrate` 干净通过，所有 DocType/Workflow/Notification/Role',
    '   由 app 源码或 fixtures 声明。',
    '4. 通知：至少三类在 Email Queue / Notification Log 中可见。',
  ].join('\n');
  const [found, ...rest] = stackMismatches(prd);
  assert.equal(rest.length, 0, '一份文档只报一个外部栈');
  assert.match(found.stack, /Frappe/u);
  // 报的是文档自己写下的那几个词，而不是一个这份文档从没写过的平台名。
  assert.deepEqual(found.evidence.map(word => word.toLowerCase()).sort(),
    ['bench --site', 'doctype', 'email queue']);
});

test('bench 这个词单独出现不算 —— 它还是工作台、长椅和数据库基准', () => {
  for (const text of [
    '每个工位配一张 workbench，另配 bench 座位若干。',
    '性能基准用 benchmark 跑，结果写进报告。',
  ]) {
    assert.deepEqual(stackMismatches(text), [], `不该命中：${text}`);
  }
});

// ── 请求要的运行期能力,这个流程做不出来 ────────────────────────────────────────────────
//
// 和上面两条同一个形状:不是产品的缺陷,是「要的」和「这个流程会建的」之间的错位,而不说
// 出来的代价是没人发现,直到验收自己发现。一份交付的车辆控制台把「差异化语音提示」建成了
// 一列 `status`,四个取值、有种子、能搜——每一道静态门都绿,验收判「语音提示只是数据字段」。
test('a capability the request asks for and this flow does not build is named at brief', async () => {
  const { capabilityGaps, requestStackNote } = await import('../scripts/request-stack.mjs');

  const prd = '不同车辆类型采用差异化语音提示：VIP使用礼貌语气，员工使用简短标准提示，'
    + '免确认车辆静音或最小化提示。';
  const found = capabilityGaps(prd);
  assert.equal(found.length, 1, '这份请求只要了一个这类能力');
  assert.match(found[0].capability, /语音/u);
  assert.deepEqual(found[0].evidence, ['语音提示']);

  // brief 的那一块要真的挂上去,并且说清「记录 ≠ 执行」。
  const note = requestStackNote(prd);
  assert.ok(note?.capabilityGap, 'brief 要把它打印出来');
  assert.match(note.capabilityGap.detail, /column/u);
  assert.match(note.capabilityGap.decide, /continue the fast path/iu,
    '能力识别用于验真和交付披露，不能让 nocode 降级、退出或切换生成器');
  assert.doesNotMatch(note.capabilityGap.decide, /wrong skill|stop before scaffold|dajgo-forge/u);
});

test('动态创建的账号必须能由服务端认证，不能退化成静态评测身份', async () => {
  const { capabilityGaps } = await import('../scripts/request-stack.mjs');
  const prd = 'SUPER 可以创建客户和员工账号；新账号保存后必须能使用创建时的凭据登录。';
  const found = capabilityGaps(prd);
  assert.ok(found.some(entry => /动态账号|身份/u.test(entry.capability)),
    '账号生命周期不是一张 Users 表，也不是预置 evalAccess 账号');
});

test('普通登录和用户资料 CRUD 不会误报动态账号能力', async () => {
  const { capabilityGaps } = await import('../scripts/request-stack.mjs');
  for (const ordinary of [
    '支持管理员登录后台',
    '用户资料包含姓名、邮箱、状态，管理员可以编辑资料',
    '设置多角色分级权限',
  ]) assert.equal(capabilityGaps(ordinary).some(entry => /动态账号|身份/u.test(entry.capability)), false,
    ordinary);
});

test('the word has to name the doing of it, not a column that records it', async () => {
  const { capabilityGaps } = await import('../scripts/request-stack.mjs');
  // 每一条都是这个流程**真的会建**的东西:一个字段、一列状态、一张表。对它们出声,这条规则
  // 就会在每份请求上响一次,和被撤掉的那道 REQUEST_GAP 闸门是同一个死法。
  for (const said of ['语音留言字段', '支付状态', '打印日期', '门禁记录表', '短信模板管理', '离线时间']) {
    assert.deepEqual(capabilityGaps(said), [], `「${said}」是一列,不是一个能力`);
  }
});

// 一份点名要造 ChatGPT / Claude.ai / Lovable 的请求。实测过的那一份交出去是一个能用的运营
// 控制台，而请求里的六件事一件都没建 —— 当时 `capabilityGaps` 对整份请求返回 `[]`，一个字
// 都没说，D1 因此失掉的分在交付时没有任何人被提醒过。
test('AI 原生请求的四类能力都被点名', async () => {
  const { capabilityGaps } = await import('../scripts/request-stack.mjs');
  const request = '构建一个类似 ChatGPT/Claude.ai/Lovable.dev 的生产级 AI SaaS 平台。功能：编程助手、'
    + '研究型 AI 对话、语音交互、文件上传、积分制使用系统、用户体系（游客(5积分)、OTP 注册、'
    + '首次登录奖励(10积分)、积分用完强制登录）、管理员后台可安全管控用户/积分。'
    + '代码体验：左侧代码 + 右侧实时预览的分屏模式。';
  const named = capabilityGaps(request).map(entry => entry.capability);
  for (const family of ['大模型对话', '语音识别', 'OTP', '在线运行']) {
    assert.ok(named.some(name => name.includes(family)), `${family} 没有被点名：${named.join(' / ')}`);
  }
});

// 标定的另一半。这五句是语料里**同形不同义**的原句，逐条读过：它们不是需求，而这一族第一次
// 写出来的版本在每一句上都响过。
test('AI 四族躲开语料里同形不同义的句子', async () => {
  const { capabilityGaps } = await import('../scripts/request-stack.mjs');
  for (const [said, why] of [
    ['Windows 单文件可执行程序', '交付形态，不是代码运行器'],
    ['搜索框可执行脚本', 'XSS 检查'],
    ['应用存储的数据不应包含可执行代码', '同上，安全断言'],
    ['预留 PayPal、Stripe、Klarna 沙箱接口', '支付沙箱凭证，不是代码沙箱'],
    ['来源未提供可用于评测的沙箱邮件凭证', '邮件沙箱凭证，同上'],
    ['输入区域缺失，但存在其他变通方式（如语音输入）', '评分档里的变通方式，不是需求'],
    ['注册流程完整，用户资料可编辑', '普通 ToB 散文，101 份里 8 份都有'],
    ['避免未经调整的组件库或通用 AI 模板感', '评分表样板，`AI` 裸词在 101 份里 101 命中'],
    ['打印预览页面可导出 PDF', '打印预览不是代码预览'],
  ]) {
    // 只问新加的这四族。「预留 Stripe 沙箱接口」会命中「在线支付 / 收单」—— 那是另一族的
    // 真命中，把它一并断言成空会把一条对的规则判红。
    const named = capabilityGaps(said)
      .map(entry => entry.capability)
      .filter(name => /大模型对话|语音识别|OTP|在线运行/u.test(name));
    assert.deepEqual(named, [], `「${said}」应当静默 —— ${why}`);
  }
});

test('the capability list stays silent on the request corpus', async () => {
  // 和 STACKS 同一条标定纪律。56 条请求里唯一命中的是 `sn-09`
  // 「帮我给这个安保系统写一段车牌识别的正则表达式」——一条 `should_trigger: false` 的近似
  // 反例,根本不会走到 brief。真正会进这个流程的请求,一条都没响。
  const { capabilityGaps } = await import('../scripts/request-stack.mjs');
  const { readFile } = await import('node:fs/promises');
  // 语料按技能自己的解析层找,不按开发检出的相对路径:装好的包里 forge 在 `vendor/` 下面,
  // 爬两级出去的路径在那里全错(见 package-completeness.test.mjs)。
  const evals = JSON.parse(await readFile(await forgeFile('evals', 'evals.json'), 'utf8'));
  const triggers = JSON.parse(await readFile(await forgeFile('evals', 'trigger-evals.json'), 'utf8'));
  const requests = [
    ...evals.evals.map(entry => entry.prompt ?? ''),
    ...triggers.queries.filter(query => query.should_trigger !== false).map(query => query.query ?? ''),
  ];
  const noisy = requests.filter(request => capabilityGaps(request).length > 0);
  assert.deepEqual(noisy, [], `这些请求会被误判为要一个流程做不出的能力：${noisy.join(' / ')}`);
});

// 请求限定了「谁能进来」，而这个流程的门是一个身份选择器 —— 且有一个载荷键本可以答它。
//
// 实测（行政成本控制台）：请求写着「仅开放指定人员账号登录权限，暂不设置多角色分级权限，
// 避免非相关人员接触合同等敏感数据」，验收把「指定账号访问限制」判为**硬门禁失败**，理由是
// 本地运行时直接打开 /dashboard 就是演示管理员。两件事都是真的，而且都不是新闻：身份选择器
// 就是这个流程造的东西，`evalAccess` 就是把「标识 + 口令」摆到它前面、由服务端校验的那个键。
// 没有人在它是答案的那一刻说出它的名字。
test('请求限定登录范围时被认出来', async () => {
  const { restrictedAccessAsked } = await import('../scripts/request-stack.mjs');
  assert.deepEqual(
    restrictedAccessAsked('权限与登录：仅开放指定人员账号登录权限，暂不设置多角色分级权限。'),
    ['仅开放指定人员账号'],
  );
  assert.ok(restrictedAccessAsked('账号由管理员开通，不开放公开注册').length > 0);
  assert.ok(restrictedAccessAsked('邀请制，仅内部员工可用').length > 0);
});

// 要和普通的登录措辞分开——几乎每份 ToB 请求都带一句。它们说的是角色，或者说的是「有个登录」，
// 都不是「不是所有人都能进」。
test('普通登录措辞不触发', async () => {
  const { restrictedAccessAsked } = await import('../scripts/request-stack.mjs');
  for (const ordinary of [
    '支持管理员登录后台',
    '用户使用手机号和验证码登录',
    '需要登录才能查看数据',
    '设置多角色分级权限，管理员可以查看全部',
  ]) {
    assert.deepEqual(restrictedAccessAsked(ordinary), [], `不该命中：${ordinary}`);
  }
});

test('这条判据在请求语料上同样保持沉默', async () => {
  const { restrictedAccessAsked } = await import('../scripts/request-stack.mjs');
  const { readFile } = await import('node:fs/promises');
  const evals = JSON.parse(await readFile(await forgeFile('evals', 'evals.json'), 'utf8'));
  const triggers = JSON.parse(await readFile(await forgeFile('evals', 'trigger-evals.json'), 'utf8'));
  const requests = [
    ...evals.evals.map(entry => entry.prompt ?? ''),
    ...triggers.queries.filter(query => query.should_trigger !== false).map(query => query.query ?? ''),
  ];
  const noisy = requests.filter(request => restrictedAccessAsked(request).length > 0);
  assert.deepEqual(noisy, [], `这些请求会被误判为限定了登录范围：${noisy.join(' / ')}`);
});

// —— 操作级二次验证 ————————————————————————————————————————————————
//
// 和这张清单其余各条同一种东西:产品会把它记下来,而不是执行它。一份医疗实验室 PRD 要
// 「PIN 不可被系统保存,2 分钟无操作重新输入 PIN」「所有编辑操作记录 PIN」,交付出来的是一个
// `PIN verification` 事件类型和几条播种的审计行 —— 没有输入框,没有服务端校验,没有超时。
// 验收判「业务 PIN 完全未实现」,并且专门写明静态审计样例里的那个值不能算实现,权限与安全 0/5。
//
// `evalAccess` 答不了这道题:它把口令放在门口、只问一次,而这里问的是登录之后、每次危险
// 操作之前再验一遍。所以它属于这张清单,而不属于 `RESTRICTED_ACCESS`。
test('a request asking for an operation-level PIN is named as a capability this flow records', async () => {
  const { capabilityGaps } = await import('../scripts/request-stack.mjs');
  const found = capabilityGaps(
    '密码和PIN分离安全：PIN不可被系统保存，2分钟无操作需重新输入PIN。所有编辑操作记录PIN、日期和时间。',
  ).find(entry => entry.capability.includes('PIN'));
  assert.ok(found, 'PIN 复核要被点名');
  assert.ok(found.evidence.length > 0);

  // 另一种写法：登录之后凭 PIN 保护日常操作。
  assert.ok(capabilityGaps('实验室工作人员凭PIN码登录保护日常操作。')
    .some(entry => entry.capability.includes('PIN')));
  assert.ok(capabilityGaps('删除等敏感操作需要二次确认授权。')
    .some(entry => entry.capability.includes('PIN')));
});

// 普通登录散文几乎每份 ToB 请求都带,一条都不能碰 —— 这条清单只在请求真的要了这个能力时出声。
test('ordinary login prose does not raise the PIN capability', async () => {
  const { capabilityGaps } = await import('../scripts/request-stack.mjs');
  for (const prose of [
    '支持管理员登录后台',
    '用户使用手机号和验证码登录',
    '需要登录才能查看订单',
    '设置多角色分级权限',
    '支持修改支付密码',
    '记录所有操作日志',
  ]) {
    assert.equal(
      capabilityGaps(prose).some(entry => entry.capability.includes('PIN')),
      false,
      `「${prose}」不该命中`,
    );
  }
});

// 「这一期不要后端」—— 请求划的交付边界,和它选的框架是两回事。
//
// 这条是从一份评分报告倒推出来的:PRD 写着「仅构建前端,不包含后端…使用模拟/本地JSON数据」,
// 交付的是 React + Vite + Express + SQLite + tRPC,评审把它记在**乘数**上 —— 其余八项加权
// 0.567,乘 0.47,最终 0.266。`brief` 当时对这句话一个字都没说。
test('请求排除服务端时，brief 说得出这句话', async () => {
  const { deliveryBoundaryAsked, requestStackNote } =
    await import('../scripts/request-stack.mjs');
  const prd = '本项目为第一阶段：仅构建前端，不包含后端、Supabase、身份验证、数据库表、'
    + 'API路由、服务器函数；使用模拟/本地JSON数据，所有内容应看起来功能齐全。';
  // 原话回给读者,不是复述:审阅者要能在自己的文档里找到它。
  assert.deepEqual(deliveryBoundaryAsked(prd), ['仅构建前端', '不包含后端']);

  const note = requestStackNote(prd);
  assert.ok(note?.deliveryBoundary, '这是那一句必须在十五分钟之前说的话');
  // 说出这个流程照样会建的那套东西 —— 「不包含后端」的对面。
  assert.deepEqual(note.deliveryBoundary.modes, ['frontend-only', 'server']);
  // 以及为什么它和外来渲染栈不一样:那种可以照建并在交付说明里讲清楚,这种不行。
  assert.equal(note.deliveryBoundary.status, 'needs-decision');
  assert.match(note.deliveryBoundary.decide, /DeliveryDecision/u);
});

// 裸的「无后端」不算,因为仓库自己的 evals 里就有一句「拒绝无后端的 toast 演示」——
// 那是一条门禁描述,不是一份请求。按连续片段匹配,不按词。
test('普通请求和门禁描述都不触发交付边界', async () => {
  const { deliveryBoundaryAsked } = await import('../scripts/request-stack.mjs');
  for (const quiet of [
    '做一个内部审批系统',
    '家庭记账应用，记录支出、分类、预算和月度报告',
    '前端页面要做本地化，支持中英文',
    '交付门禁拒绝死控件、错误目的地和无后端的toast演示。',
  ]) assert.deepEqual(deliveryBoundaryAsked(quiet), [], quiet);
});

// 两条既有词表够不着的能力,各自的原因不同。
test('票据/短信的内容解析，和只会发短信的那条词表不是一回事', async () => {
  const { capabilityGaps } = await import('../scripts/request-stack.mjs');
  const named = text => capabilityGaps(text).map(gap => gap.capability);
  // 「短信 / 邮件发送」建模的是发出去;这里要的是把收到的短信粘进来解析。
  assert.ok(named('用户粘贴银行短信，自动提取金额生成待审阅的支出')
    .includes('票据 / 短信 内容解析录入'));
  // 「扫码 / 摄像头 / OCR」列了票据、发票、单据,唯独没有收据。
  assert.ok(named('上传收据图片，识别收据金额和商户').includes('票据 / 短信 内容解析录入'));
  // 发一条通知短信仍然只是发短信,不该被这条新词表抢走。
  assert.ok(!named('审批通过后给申请人发送短信通知').includes('票据 / 短信 内容解析录入'));
});

test('PWA 不只是「离线可用」四个字', async () => {
  const { capabilityGaps } = await import('../scripts/request-stack.mjs');
  const named = text => capabilityGaps(text).map(gap => gap.capability);
  const pwa = 'PWA / 离线壳（manifest、service worker）';
  // 模板是一个 Vite + React 的 SPA:没有 manifest,没有 service worker,没有安装入口。
  assert.ok(named('需要渐进式Web应用（PWA），支持添加到主屏').includes(pwa));
  assert.ok(named('注册 service worker 做离线缓存').includes(pwa));
  assert.ok(!named('做一个内部审批系统').includes(pwa));
});

// 深色界面：请求点名要，而这套栈做不出来。
//
// `compile-theme.mjs` 通篇按浅色底解对比度，语料 417 个包里 `colorScheme` /
// `prefers-color-scheme` 出现 0 次 —— 没有键能声明它，也没有编译路径能兑现它。一份土耳其
// 经销商销售交付的 D2 判词是「把登录页和核心产品带进请求要的深色 BTA 视觉语言」，而交接
// 说明里一个字都没提。看不出是「没做」还是「就长这样」的事，只写在文件里等于没写。
test('请求要深色界面时，交付说明里会说这件事没做', async () => {
  const { capabilityGaps } = await import('../scripts/request-stack.mjs');
  // 祈使的三种常见说法。语料里**描述**一个已经是暗色的应用的散文不该命中 —— 那一版被
  // 语料静默门当场打回，判据因此要求前面跟着一个动词。
  assert.equal(capabilityGaps('做一个深色主题的经销商销售系统')[0]?.capability, '深色界面 / 深色主题');
  assert.equal(capabilityGaps('界面改成深色模式')[0]?.capability, '深色界面 / 深色主题');
  assert.equal(capabilityGaps('we want a dark mode console')[0]?.capability, '深色界面 / 深色主题');
});

test('「深色布料」不是在要深色界面', async () => {
  const { capabilityGaps } = await import('../scripts/request-stack.mjs');
  // 一条按词命中的规则最容易在这里翻车 —— 「深色」后面跟的是货，不是界面。
  assert.deepEqual(capabilityGaps('记录深色布料与浅色布料的库存'), []);
  assert.deepEqual(capabilityGaps('夜间配送时段的排班'), [], '「夜间」不等于「夜间模式」');
  // 这一条来自请求语料本身:它在**描述**一个已经是暗色的应用，不是在要一个。
  assert.deepEqual(capabilityGaps('用户贴了一张土耳其语暗色主题 dajgo-forge 生成应用的截图'), []);
});

// PRD 通知表的渠道栏写法「邮件+站内」「Email Queue」,和「面试前 1 天提醒」这种相对日期的
// 定时提醒。一份 HR 交付六行通知需求一条都没响,验收时邮件触达就没人说它没做。
test('通知表的渠道栏与相对日期提醒被认成能力缺口', async () => {
  const { capabilityGaps } = await import('../scripts/request-stack.mjs');
  const names = request => capabilityGaps(request).map(entry => entry.capability);
  assert.ok(names('| 新投递创建 | 职位负责人（HR） | 邮件+站内 |').includes('短信 / 邮件发送'));
  assert.ok(names('通知：三类在 Email Queue / Notification Log 中可见').includes('短信 / 邮件发送'));
  assert.ok(names('| 面试前 1 天提醒 | 面试官 | 邮件（Days Before） |').includes('定时 / 周期自动触发'));
  // 站内通知自己是一张可以建模成记录的收件箱,不是发不出去的东西。
  assert.ok(!names('审批通过后给申请人一条站内通知').includes('短信 / 邮件发送'));
});

// 「换一套 CSS」和「换一个产品」此前说同一句话,而这张表自己把后者称作最贵的一次漏报。
// 下面这批钉住那条分界:哪些命中会在 `derive` 阶段拦下来,哪些只是交付说明里多一句。
test('低代码平台会 block,渲染栈不会', async () => {
  const { platformStackFinding, platformMismatches, PLATFORM_STACK_CODE } =
    await import('../scripts/request-stack.mjs');
  const prd = '本系统基于 Frappe 框架开发，数据模型以 DocType 定义，部署后执行 bench migrate。';
  const finding = platformStackFinding(prd);
  assert.equal(finding.severity, 'block');
  assert.equal(finding.code, PLATFORM_STACK_CODE);
  assert.deepEqual(platformMismatches(prd)[0].evidence, ['Frappe', 'DocType', 'bench migrate']);
  // 渲染栈那几条照旧只进 note —— 照建加一句交付说明,读者看到的页面仍然是对的。
  for (const text of ['用 Bootstrap 5 做响应式布局', '前端用 Next.js 的 app router',
    '后端用 Django REST framework', '交付一个 Flutter 应用', '开发一个微信小程序']) {
    assert.equal(platformStackFinding(text), null, `不该 block:${text}`);
  }
});

test('逃生 flag 是唯一的出路,而且真的让路', async () => {
  const { platformStackFinding, PLATFORM_STACK_ESCAPE_FLAG } = await import('../scripts/request-stack.mjs');
  const prd = '所有单据以 DocType 建模。';
  assert.ok(platformStackFinding(prd));
  assert.equal(platformStackFinding(prd, { allowForeignPlatform: true }), null);
  assert.ok(platformStackFinding(prd).fix.includes(PLATFORM_STACK_ESCAPE_FLAG),
    'fix 要把逃生 flag 写出来 —— 拦下来却不说怎么继续,等于让人去读源码');
});

test('`kind` 不许在逐键重建里掉队', async () => {
  const { stackMismatches } = await import('../scripts/request-stack.mjs');
  // 实测踩过:`stackMismatches` 内部 `.map(({ name, test }) => …)` 解构时丢了 `kind`,
  // 于是 note 与门都读不到它,两处静默失效而没有任何一条断言会红。
  assert.equal(stackMismatches('用 Frappe 的 DocType')[0].kind, 'platform');
  assert.equal(stackMismatches('用 Bootstrap 5')[0].kind, undefined);
});

test('note 把这一类标成待决策,渲染栈不标', async () => {
  const { requestStackNote } = await import('../scripts/request-stack.mjs');
  const platform = requestStackNote('数据模型以 DocType 定义，执行 bench migrate 迁移。');
  assert.equal(platform.stack.status, 'needs-decision');
  assert.match(platform.stack.detail, /--allow-foreign-platform/u);
  const rendering = requestStackNote('用 Bootstrap 5 做响应式布局');
  assert.equal(rendering.stack.status, undefined);
  assert.doesNotMatch(rendering.stack.detail, /--allow-foreign-platform/u);
});

// 一道 block 级的门,它的价值全在「不该响的时候不响」。这条把标定钉在包里带得走的那份语料上。
//
// 另一半标定在仓库里跑过一次,不写成测试是因为 `docs/` 在装好的技能里根本不存在
// (见 `paths.mjs` 的 `repoFile`:认不出的前缀一律拒绝,而不是静默按仓库根拼回去):
// `docs`/`bench`/`temp` 下 31 份真实请求原文,platform 命中 **0** 份 —— 其中四份目录名带
// `frappe`(`frappe-light-b-plus-c-05-rosesms` 等),那是 benchmark 的系列名而不是 PRD 的
// 内容,四份都不命中。放宽这条正则而误伤它们,代价是拦下本来交付得了的产品。
test('包里带得走的那份语料,一条都不 block', async () => {
  const { readFile } = await import('node:fs/promises');
  const { platformMismatches } = await import('../scripts/request-stack.mjs');
  const strings = [];
  const walk = node => {
    if (typeof node === 'string') { strings.push(node); return; }
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node && typeof node === 'object') Object.values(node).forEach(walk);
  };
  for (const name of ['evals.json', 'trigger-evals.json']) {
    walk(JSON.parse(await readFile(await repoFile(`new-sKills/evals/${name}`), 'utf8')));
  }
  const long = strings.filter(text => text.length > 20);
  assert.ok(long.length >= 200, `语料太少,标定说明不了什么:${long.length} 条`);
  const hits = long.filter(text => platformMismatches(text).length > 0);
  assert.deepEqual(hits.map(text => text.slice(0, 60)), [],
    '这些语料串会被 block —— 先确认它们真的在要那个平台');
});
