// 修复轮的收尾指向哪几道门 —— 权威是 SKILL.md 的发布清单，不是每份 reference 自己的记忆。
//
// ## 为什么这件事需要一条测试
//
// SKILL.md 写着「Release is complete when `verify` and `smoke` are green」。两个 `judge` 仍在
// 主线上,但是**报告不是门**:两者都是自评,同一份产物 `judge --url` 自打 98.5、外部评 2.2,而
// `judge --business` 要的运行时收据这条管线不产出(实测 30/30 全 disqualified)。`verify --browser` **不在**这张清单上：它是可选的那道，
// SKILL.md 只在「什么时候该改用 dajgo-forge」和「已知缺口」里提它。
//
// 而 `semantic-repair.md` 的收尾原先写的是「Then rerun `verify --browser`」。一趟运行进了
// 修复分支就只看得到这一句 —— 它是那个位置上唯一一条「下一步做什么」。实测代价：那趟运行
// 30 分钟命令时间里 26 分钟花在四次 `verify --browser` 上（每次约 6.5 分钟），`smoke`、
// `judge --business`、`judge --url` 一次都没跑，而它自己的语义账在第一次之前就已经是
// `proved 17/17, needs-ai 0`。
//
// 这是本仓库反复翻船的那个形状：一个语义（「一轮修完之后该跑什么」）分散在两个文件里，
// 没有唯一权威，改动一端的人看不见另一端。这里的权威是 SKILL.md 那一行，这条测试是它被
// 读回来的唯一位置。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.resolve(here, '..');
const read = file => readFile(path.join(SKILL, file), 'utf8');

// 发布清单那一行里逐字列出的门。散文会被改写，这里读的是反引号里的那几个命令。
async function releaseGates() {
  const line = (await read('SKILL.md')).split('\n')
    .find(text => text.includes('Release is complete when'));
  assert.ok(line, 'SKILL.md 必须还有那一行发布清单——它是这条测试的权威');
  // 只取「…are green」之前那半句。同一行后半句现在还讲 `smoke` 的默认参数,连它一起读会把
  // `smoke` 数两遍 —— 这条测试要的是**门的名单**,不是这一行里出现过的每个反引号。
  const clause = line.slice(0, line.indexOf(' are green'));
  assert.ok(clause.length > 0, '发布清单那一行的句式变了,先确认权威还在哪里');
  return [...clause.matchAll(/`([^`]+)`/gu)].map(match => match[1]);
}

test('发布清单是那两道门，`verify --browser` 与两个 `judge` 都不在其中', async () => {
  const gates = await releaseGates();
  assert.deepEqual(gates, ['verify', 'smoke'],
    '门的数量是这条测试的权威 —— 报告不许悄悄混进来');
});

test('修复轮的收尾把这四道门都说出来', async () => {
  const closing = (await read('references/semantic-repair.md')).split('## Closing the round')[1];
  assert.ok(closing, 'semantic-repair.md 必须还有「Closing the round」这一节');
  for (const gate of await releaseGates()) {
    assert.ok(closing.includes(`\`${gate}\``),
      `修复轮收尾没提 \`${gate}\`——运行在那个位置只看得到这一节`);
  }
});

test('没有哪份 reference 把 `verify --browser` 当成修复轮的收尾动作', async () => {
  for (const file of ['references/semantic-repair.md', 'references/batched-acceptance.md']) {
    const text = await read(file);
    assert.doesNotMatch(text, /(?:Then |then )rerun `verify --browser`/u,
      `${file}：那是一道 6.5 分钟的可选门，且它的渲染器类阻塞项从契约侧修不掉`);
  }
});

test('fixture-review 在讲「计划是改 mode 的唯一办法」的地方，说清附件那一例外', async () => {
  const text = await read('references/fixture-review.md');
  const claim = text.indexOf("the only way to change an entity's `mode`");
  assert.notEqual(claim, -1, 'fixture-review.md 必须还有那句话——这条测试钉的是它的例外');
  // 例外必须紧跟其后，而不是散落在文档别处：读到那句话的人下一步就会去编辑 plan。
  const after = text.slice(claim, claim + 2400);
  assert.match(after, /empty-state/u, '要说出被钉死的那个 mode');
  assert.match(after, /data-mapping\.json|`sources`/u, '要说出唯一有效的那条路：给它一份来源');
});
