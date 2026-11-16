import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { forgeFile } from './paths.mjs';

const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skill = readFileSync(path.join(skillRoot, 'SKILL.md'), 'utf8');

// The routing table is the only index of what is not read on every run, so the things
// worth holding are its bindings — which files it names — not the prose around it.
function section(heading) {
  const lines = skill.split('\n');
  const start = lines.findIndex(l => l.trim() === heading);
  assert.notEqual(start, -1, `SKILL.md has no ${heading}`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(l => /^## /.test(l));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

const routing = section('## Progressive context routing');
const rows = routing
  .split('\n')
  .filter(l => l.startsWith('|') && !/^\|\s*-+/.test(l) && !/\|\s*Active decision\s*\|/.test(l));
const routed = new Set(
  [...routing.matchAll(/\]\(references\/([^)]+)\)/g)].map(m => m[1]),
);

test('every reference the routing table names exists on disk', () => {
  assert.ok(routed.size > 0, 'the routing table names no reference at all');
  for (const file of routed) {
    assert.ok(
      existsSync(path.join(skillRoot, 'references', file)),
      `routing table points at references/${file}, which does not exist`,
    );
  }
});

test('every reference on disk is reachable from the routing table', () => {
  // A reference nothing routes to is a file that is never read: the failure mode
  // progressive disclosure introduces, and the one this table exists to prevent.
  const onDisk = readdirSync(path.join(skillRoot, 'references')).filter(f => f.endsWith('.md'));
  const orphans = onDisk.filter(f => !routed.has(f));
  assert.deepEqual(orphans, [], `unrouted reference files: ${orphans.join(', ')}`);
});

test('every routing row states the decision that activates it, and where to read', () => {
  assert.ok(rows.length > 0, 'the routing table has no rows');
  for (const row of rows) {
    const cells = row.split('|').slice(1, -1).map(c => c.trim());
    assert.equal(cells.length, 2, `row is not two cells: ${row}`);
    assert.ok(cells[0].length > 20, `row states no decision: ${row}`);
    assert.match(cells[1], /\]\(references\//, `row routes nowhere: ${row}`);
  }
});

test('the doctor stop-gate is in the always-read part of SKILL.md, not behind a route', () => {
  // Moving this one behind a routing row would mean it is read only after the failure
  // it exists to prevent.
  const beforeRouting = skill.slice(0, skill.indexOf('## Progressive context routing'));
  assert.match(beforeRouting, /If it reports `not-ready`, stop/);
  assert.match(
    section('## Prohibitions'),
    /Do not hand-author the product instead/,
    'the prohibition lost its text when its long form moved',
  );
});

test('references are packaged, so a routed read resolves in an installed skill', () => {
  // The routing table is only true if the files ship with the skill; they did not
  // before this table existed.
  const build = readFileSync(path.join(skillRoot, 'build.mjs'), 'utf8');
  const own = build.match(/for \(const own of \[([^\]]+)\]\)/);
  assert.ok(own, 'build.mjs no longer copies a fixed list of own files');
  assert.match(own[1], /'references'/, 'build.mjs does not package references/');
});

// The bootstrap block is the first thing a run executes, and it only resolves the install
// locations it lists. It listed two -- `~/.dajgo` and `~/.claude` -- while dajgo-forge's
// own SKILL.md has listed four since the same defect was fixed there, and a real run
// installed at `~/.verdent/skills/dajgo-nocode` got `SKILL_ROOT not found` on the first
// command in the file. What that run did next is the cost: it hard-coded the absolute
// install path into every one of the ~25 commands that followed, so the transcript is
// portable to no other machine and the documented `nocode X` shorthand never applied.
test('the bootstrap block resolves every install location this skill ships to', () => {
  const bootstrap = skill.slice(0, skill.indexOf('NOCODE="$SKILL_ROOT'));
  assert.ok(bootstrap.length > 0, 'SKILL.md no longer sets NOCODE from SKILL_ROOT');
  assert.match(bootstrap, /SKILL_ROOT="\$\{SKILL_ROOT:-/u, 'no default is established');
  for (const home of ['.dajgo', '.verdent', '.codex', '.claude']) {
    assert.match(
      bootstrap,
      new RegExp(`\\$HOME/${home.replace('.', '\\.')}/skills/dajgo-nocode`, 'u'),
      `the chain never tries $HOME/${home}, so an install there cannot be found`,
    );
  }
  assert.match(bootstrap, /export SKILL_ROOT=<install dir>/u, 'no failure is reported');
});

// A row is active when its stage has run, not when the request mentions its subject.
//
// The two rows that used to break this named the request's content: "The request asks for
// a sign-in entry" and "the navigation shell ... is in question". A PRD specifying
// 登录/注册 and a dashboard satisfies both at minute one — and both are decisions taken
// after `scaffold`, on a product that already routes `/sign-in` and already drew a shell.
// A measured run read both files before authoring its `derive` payload, used neither, and
// carried them in every turn afterwards.
//
// So the rule is asserted rather than written down: a row whose left cell names no stage
// and no command output is a row a run can talk itself into at any moment.
const STAGE = /`(doctor|brief|prd-payload|derive|scaffold|render|restore|compose|fixtures|preview|verify|judge)`/u;

// The rows that are genuinely about an intent rather than a stage. Both are read *before*
// doing a thing rather than after a command reports one, so neither can name a stage --
// and both open with "You are about to", which is the tell that the trigger is an action
// this run is choosing, not a sentence in somebody's PRD.
const INTENT = /^You are about to |^That renderer change |^需要中文的/u;

test('every routing row is keyed on a stage, not on what the request happens to say', () => {
  const undated = [];
  for (const row of rows) {
    const decision = row.split('|').slice(1, -1)[0].trim();
    // A continuation row (`…and …`) inherits the stage of the row above it.
    if (decision.startsWith('…')) continue;
    if (STAGE.test(decision) || INTENT.test(decision)) continue;
    undated.push(decision);
  }
  assert.deepEqual(undated, [],
    `these rows fire on request text rather than on a stage: ${undated.join(' / ')}`);
});

test('the two rows that misfired name the stage that makes them real', () => {
  const cell = name => rows
    .map(row => row.split('|').slice(1, -1))
    .find(cells => cells[1].includes(`references/${name}`))?.[0]?.trim();

  const signIn = cell('sign-in.md');
  assert.ok(signIn, 'the sign-in row is gone');
  assert.match(signIn, /`scaffold`/u, 'the sign-in row is live again before scaffold has run');
  // The door exists by then, so the decision is whether to change it.
  assert.match(signIn, /change|redesign/iu, 'the sign-in row reads as "build one" again');

  const shell = cell('generated-shell.md');
  assert.ok(shell, 'the generated-shell row is gone');
  assert.match(shell, /`preview`/u, 'the shell row is live again before anything is on screen');
});

// The second half of the same cost. Both greps below were run in one recorded session and
// neither reached its answer: 14k tokens of `selection.json`/`prompt-resolution.json`, and
// 10k tokens of this skill's own install, each truncated by the harness before the end.
test('SKILL.md says which two searches to answer another way, and with what', () => {
  const searches = section('## Two searches that cost more than the answer');
  assert.ok(searches.trim(), 'the search-discipline section is gone');

  // Naming the trap without naming the answer is how a rule gets routed around.
  assert.match(searches, /forge\/brief\.md/u, 'no cheaper answer named for the run-root grep');
  assert.match(searches, /--help/u, 'no cheaper answer named for the install grep');
  for (const trap of ['selection.json', 'prompt-resolution.json']) {
    assert.ok(searches.includes(trap), `${trap} is not named as a file to keep out of a grep`);
  }
});

test('the cheaper answer this points at is a file scaffold actually writes', async () => {
  // `forge/brief.md` is worth pointing at only for as long as something writes it. Read
  // from the vendored compiler when there is one and from the sources otherwise, so this
  // holds in the repo and in an install without asserting which layout it is looking at.
  const candidates = [
    path.join(skillRoot, 'vendor', 'dajgo-forge', 'scripts', 'stages.mjs'),
    await forgeFile('scripts', 'stages.mjs'),
  ];
  const stagesPath = candidates.find(candidate => existsSync(candidate));
  assert.ok(stagesPath, `no scaffold stage to check against: looked in ${candidates.join(', ')}`);
  assert.match(readFileSync(stagesPath, 'utf8'), /forge\/brief\.md/u,
    'SKILL.md sends every run to a file the scaffold stage no longer writes');
});

// 发布门从四道减到两道:`verify` + `smoke`。两个 `judge` 先是留在主线上降级成**报告**,后来
// 整个搬出主线:流程块里列着它们,运行就照着清单跑 —— 实测一趟 smoke 已绿的交付又花了几分钟
// 跑四视口的 `judge --url`,拿到一个 99 分,而没有人要那个数。现在它们只在 Branches 里。
//
// 为什么减:两个 judge 都是**自评**。同一份产物 `judge --url` 自打 98.5,外部评 2.2 —— 它还跨
// 视图取平均,把坏页抹平,所以那个数不能拿来做决定。`judge --business` 的判据要运行时收据,而
// 这条管线不产出收据:实测 30/30 全 disqualified,352 条 needs-ai 里 232 条只是缺一张收据。
// 一道恒定失败的门等于没有门,而它每次都要花掉分钟级的预算。
//
// 为什么 `smoke` 留下:它是唯一看得见「声明了、画出来了、授权了、按下去了、返回 200、什么都
// 没变」那一族的门。一次实测运行跳过它,交付了 5 个编辑弹窗打不开的列表页,外部评分把这一条
// 同时计进三处、约 1.8 分 —— 而 smoke 的三条判据各自都会拦下它。默认 3 条流程约 60 秒(实测 52s);
// 门与篡改探针不受 `--max` 影响,只有抽样的流程数被缩了。
test('the main line names two release gates and keeps judge out of it', () => {
  const main = skill.slice(0, skill.indexOf('## Branches'));
  const branches = skill.slice(skill.indexOf('## Branches'));
  for (const command of ['verify ./app', 'smoke ./app']) {
    assert.ok(main.includes(command), `the release path dropped ${command}`);
  }
  // 两个 judge 不在流程块里:列在那里就会被当成步骤跑。它们的行在 Branches。
  assert.ok(!main.includes('judge ./app'), 'a judge command is back on the main line');
  for (const command of ['judge ./app --url', 'judge ./app --business']) {
    assert.ok(branches.includes(command), `Branches lost ${command}`);
  }
  assert.doesNotMatch(main, /A green `judge` is the finish line/u,
    'one judge still claims it can close a release by itself');
  assert.match(main, /Release is complete when `verify` and `smoke` are green/u,
    'the completion rule must name exactly the two gates it is decided by');
  assert.match(main, /`judge --business` and `judge --url` are reports, not gates/u,
    '两个 judge 仍在主线上,所以必须逐字说清它们不是门 —— 否则读的人会当门跑');
  // 冒烟超时的成因要写在它旁边,而且要写对。这一句原来断的是「把 --max 提上去」是那个成因;
  // 2026-09-07 一次 49 实体 / 11 角色的交付证否了它:`--max` 没动过、`--budget` 用的默认值,
  // 两趟 smoke 仍然分别在 180s 和 120s 被外层砍掉。主线现在说的是它**不是**成因,而真正的
  // 形状是 `--budget` 只闸「还准不准开下一条」——所以这里断的仍是这个词组必须在场,断的是
  // 「主线得对这个最容易被当成成因的东西表态」,不是断它是成因。
  assert.match(main, /raising `--max`/u, 'smoke 的超时成因没有写在主线上');
  // 2026-09-07 之前这里断的是 judge 行要点名 320px 视口(compactMobile)。现在默认视口是
  // `desktop,mobile`,320px 刻意不在默认里:`visual-score.mjs` 只把 mobile(390px)上的横向溢出
  // 判 blocker,320px 上同一发现是 major,所以 `desktop,mobile` 已是覆盖全部 disqualifying 的
  // 最小集合。实测:四视口 4m00s、两视口 62s,五个产物上两者抓到的产品缺陷都是 0。四视口是
  // 显式选择,不再由 SKILL.md 的主行推荐。这里断的是行里必须说出默认视口,读的人才知道少了什么。
  assert.match(branches, /desktop,mobile/u, 'the judge row does not name its default viewports');
  assert.doesNotMatch(branches, /judge \.\/app --url <url> --viewports desktop,tablet,mobile,compactMobile/u,
    'the judge row recommends the four-viewport pass again; that is the opt-in, not the default');
});

// 一次检查超时,不该让整趟运行停在那里。
//
// 实测那次:运行把 `smoke --max` 提上去要「更大覆盖」,撞了单次命令上限,然后停在那里等 ——
// 而 `smoke` 自己是有时间盒的(90 秒,跑不满会报「有几条没走到」)。真正卡住运行的不是工具,
// 是「必须让它变绿才能往下走」这个读法。
//
// 那 90 秒后来被证明不是这条命令的盒子。2026-09-07 一次 49 实体 / 11 角色的交付:`--max`
// 与 `--budget` 都用默认值,两趟 smoke 分别在 180s、120s 被外层 shell 砍掉,零流程收据。
// 原因是 `--budget` 在每条 flow **开始前**检查,两个边界探针又在钟外,所以真实墙钟是
// `探针 + 收据 + budget + 最后一条 flow`。主线写 90s 会被读成「给 90 秒就够」,而调用方
// 正是照它把外层超时设成了 180s —— 所以这里钉的数字换成外层该给的那个:400000ms。
//
// 所以主线必须同时说出两件事:每样检查有多长的盒子,以及**超出盒子是一个结果不是一次重试**。
// 只写前者会被读成「等它跑完」,只写后者读的人不知道多久算超。
test('主线写明每样检查的时间盒，以及超时之后往下走而不是重跑', () => {
  const main = skill.slice(0, skill.indexOf('## Branches'));
  assert.match(main, /time-boxed and a box exceeded is a result, not a retry/u,
    '超时的处置方式没有写在主线上 —— 读的人会默认「等它绿」');
  // 具体的秒数要在场:一个没有数字的「时间盒」判断不了什么时候算超。
  assert.match(main, /`smoke` 400000ms, `verify` 180s/u, '时间盒没有给出具体的数');
  assert.match(main, /take the next step/u, '没说超时之后该做什么');
  // `judge` 没有时间盒,而它现在是报告 —— 这一点必须说出来,否则它是唯一能无限拖住运行的命令。
  assert.match(main, /a green `smoke` is the hand-over point/u, '主线要说清交付点在 smoke，不在 judge');
});
