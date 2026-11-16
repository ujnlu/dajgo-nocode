// SKILL.md 是这个技能唯一一份「无条件付」的文本:每次技能被激活,它整份进上下文,
// 之后每一轮都再付一次。references/ 不是——那些按路由表按需读,所以它们可以长。
//
// 这份文件自己有一节叫「Two searches that cost more than the answer」,讲的正是
// 「一个过大的工具结果会被之后每一轮重复付费」,并说这就是 `brief` 给自己的词表加 cap
// 的原因。它给工具输出加了 cap,没给自己加,于是实测出这条曲线:
//
//   8/26  15.6KB  →  8/28  48.5KB(涨)  →  8/29  12.4KB(人工砍)
//                 →  8/31  34.4KB(又涨) →  8/31  21.8KB(又砍)  →  9/1  25.0KB(又在涨)
//
// 两砍两涨,平均 +3KB/天,两次砍伐的落点还互不相同——说明没有共识数字,只有「有人某天
// 觉得太大了」。这条门就是把那个数字写下来。
//
// 上限不是要把内容赶走,是要在撞线那天强制一次表态:这段新内容是每次都要付的主线判断,
// 还是某个阶段跑过之后才活起来的条件指引?后者属于 references/,而路由表本来就是为它准备的。
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// 26KB。比落这条门时的 24,963 字节高约 4%——够写完一段新内容再决定搬什么,不至于让
// 一次正常的补充当场变红;也近到让「再涨三天」这件事有个可预期的落点。
//
// 2026-09-02,产品所有者授权 +5,000 字节 → 31,624。这条门要求抬数字时写明是哪一段主线,
// 所以写在这里:交付判据这一轮真的多了三条,而且三条都是**每次运行都要读**的,不是某个
// 阶段跑过才活起来的条件指引——
//
//   1. `smoke` 的未登录探针。同一族 blocker 被退回三次(`auth.unauthenticated-admin-access`、
//      `auth.eval-gate-bypass`),每次对整份交付是 0.5x 乘数。「先签到再谈权限」是主线,
//      不是分支。
//   2. `judge` 的两项移动端量度(`legibility`、触控短边)。它们只在 `--viewports` 含
//      mobile 时存在,而「要不要带 mobile」正是运行开始时就要做的决定。
//   3. 「同一个动词在两处判定」这类 D7 家族的说明——真实领域写入与仅改状态的区别。
//
// 2026-09-07,产品所有者授权 +640 字节 → 32,264。同样写明是哪一段主线:`preview` 从
// `fixtures`/`verify` 之后提到 `scaffold` 之后,而这一步带来的是**每次运行都要做**的两件事,
// 不是条件指引——
//
//   1. 交接的时刻变了。以前 URL 是流程走完才出现的东西,现在它在 `scaffold` 收工的下一行;
//      一次实测交付里,代码在 08:51:53 就是好的,地址到 08:57:55 才交出去,中间 6m02s 全是
//      那一轮**可选的** fixture 审校。「什么时候交出地址」从此是主线判断。
//   2. 交接要说两句话。提前的代价是这个地址先服务一个静态门没读过、且一行记录都没有的产品,
//      而满屏空列表和「查询挂了」在屏幕上长得一模一样。`preview` 为此返回 `staticGates` 与
//      `records` 两段,主线必须写明「交出地址时把它们一起说」——`signIn` 那一段是同一个形状
//      的先例(「both have to be said when handing the product over」)。
//
// 论证本身没有进主线:为什么排在前面是顺序而不是依赖、6m02s 与 3m15s 两次实测、以及
// 「行会晚几十秒到」的机制,都写在 `scripts/preview.mjs` 的注释里——代码注释不进上下文。
//
// 抬这个数字不等于放弃它。32,264 之后仍然是硬上限,叙事仍然属于 references/,而
// 「撞线那天强制一次表态」这件事一个字都没变。
// 2026-09-07（第二次），产品所有者授权 +5,000 字节 → 37,264。写明是哪一段主线：这一轮把
// static-product-ui 的判据搬进来之后，**读法**变了，而读法是每次运行都要做的判断——
//
//   1. 每篇 reference 头部有了 Owns / Read when / Never 三行。「先读三行，Never 命中就不往下读」
//      是每次翻开任何一篇之前的动作，只能写在路由表的引言里。
//   2. `derive-payload.md` 从「整读」改成「按码读节」。走 derive 路径的每次运行都在第一个 `derive`
//      前做这个选择；13,000 词整读的代价是之后每一轮都付，所以「读哪一节、不读哪些」是主线。
//   3. `guard-pages` 有了 `sourceAudit`，而它此前在 Branches 表里根本没有一行——手写页是实测里
//      最大的提分路径（一轮重跑 19 题 +2.69），补上它的触发条件与判据落点属于主线。
//   4. `judge --url` 多了 `access` 与 CJK 近竖排两项，judge 那一行要说清它们不 disqualify。
//   5. 字面需求不做近似（embed ≠ link、多文件 ≠ 单选、持久化 ≠ 内存态）——D1 的判据，
//      挂在 `capabilityGap` 那一行；它是每次读请求都要做的判断。
//
// 这五处合计约 1.3KB；其余是所有者给的余量，不是等着被填满的空间。37,264 之后仍然是硬上限。
const SKILL_MD_CEILING = 37_264;

test('SKILL.md 不超过每轮都要付的那份上下文预算', async () => {
  const bytes = (await readFile(path.join(ROOT, 'SKILL.md'))).length;
  assert.ok(
    bytes <= SKILL_MD_CEILING,
    `SKILL.md ${bytes} 字节,超过 ${SKILL_MD_CEILING} 的上限 `
    + `(超出 ${bytes - SKILL_MD_CEILING} 字节)。这份文本每次激活都整份进上下文,`
    + '之后每一轮都再付一次。把「某个阶段跑过之后才活起来」的内容搬进 references/ 并在'
    + '「Progressive context routing」表里加一行——那张表就是为这件事准备的。'
    + '只有在主线判断真的变多时才抬这个数字,并在这里写明是哪一段主线。',
  );
});

test('SKILL.md 指向的每个 reference 都真的存在', async () => {
  // 上一条会把内容往 references/ 赶,这一条保证赶过去之后链接不空。
  // 同一个方向上的历史:build.mjs 的清单曾经漏掉整个 references/,包里一个都没有,
  // 而 SKILL.md 照样列着它们——一张指向空处的路由表读起来和一张有效的完全一样。
  const text = await readFile(path.join(ROOT, 'SKILL.md'), 'utf8');
  const present = new Set(await readdir(path.join(ROOT, 'references')));
  const dangling = [...text.matchAll(/\(references\/([\w.-]+)\)/gu)]
    .map(match => match[1])
    .filter(name => !present.has(name));
  assert.deepEqual([...new Set(dangling)], [],
    `SKILL.md 指向 references/ 里不存在的文件:${[...new Set(dangling)].join(', ')}`);
});
