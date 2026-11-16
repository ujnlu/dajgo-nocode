// 结构性缺声明的那份账,落到盘上。
//
// ## 为什么这个文件必须存在
//
// R14 造的 `declarationGaps()` 校准得很好——误报率 rollup 12% / formula 15% / category 1% /
// colorField 18%,363 条散在 138/417 个包,67% 的包一条都不报。它报出来的每一条都对。
// 而它报到 **stderr**:`nocode derive` 在一个子进程里把 findings 逐条 `JSON.stringify`
// 写进 stderr,然后那一轮结束。下一次授权迭代是一个新的进程、新的模型回合,它看不见上一轮的
// stderr——那是终端回滚,不是输入。
//
// R14 Lane B 自己诚实地写下了这个上限:`payload-help` 早就详述了 `rollup` 与 `formula`,
// 作者照样在 61 个字段的那份 payload 上只写了 **1 个**声明键。
// **文档已经被证明改变不了行为,而一句 stderr 警告比文档更弱。**
//
// 先例是 `request-gap.mjs`:`forge brief` 的 `REQUEST_GAP` 同样只到 stdout,一次实测的
// 宠物寄养运行因此交付了一个只有一个实体的产品——四个被点名的词没人读。那条断口的修法是把
// 发现**落到盘上**(`forge/request-gap.json`)并让下游命令读回来。这里是同一个修法,
// 用在同一个形状上。
//
// ## 这份记录比 stderr 多出来的那三样东西
//
// 1. **跨轮可见。** 落在 `forge/declaration-gap.json`,和 payload 同一个根。下一次
//    `derive` / `redomain` 开跑时读回来,附在自己的输出里。
// 2. **`attempt`。** 同一处缺口被报到第二轮,说明上一轮的答复没有落到这一处。这件事
//    单轮的 stderr 永远看不见:每一轮的那句警告长得一模一样。
// 3. **`unanswered`。** 上一轮报过、这一轮还在的那几处,单独点名。一份 12 条的清单里
//    答掉了 10 条,读的人要看到剩下的 2 条,而不是重读 12 条。
//
// ## 这份记录不做的事
//
// **不写任何声明进 payload。** 一个 `rollup` 的 `where` 猜错,整列静默变成 0
// (R12-B 为此定过「读不懂当没写」);一个 `category` 猜反,「已取消」渲染成绿色。
// 这份账指的是**哪里缺一句话**,那句话的内容只有作者知道。
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const GAP_FILE = 'forge/declaration-gap.json';

const gapPath = root => path.join(root, GAP_FILE);

const CODE = 'NOCODE_DECLARATION_STRUCTURAL_GAP';

// 一处缺口的身份。
//
// 「同一处」按**位置加声明键**算,不按报出来的那句话算:`because` 里带着计数
// (`3 option(s) and a declared transition graph`),作者补了一个取值就变了字,而那仍然是
// 同一列上同一个没写的键。按句子算身份会把「还没答」误报成「新出现的」,
// 于是 `attempt` 永远停在 1——那正是这个字段唯一的用处被抹掉的方式。
//
// 名字在这里只当标识:报出来给人看、跨轮对齐同一个位置。它不做证据,判据那一侧
// (`structural-declaration.mjs`)一个字段名都不读。
export function gapKey(gap) {
  const where = [gap?.entity, gap?.view, gap?.field, gap?.from, gap?.via]
    .filter(part => String(part ?? '').trim() !== '')
    .join('.');
  return where === '' ? String(gap?.declaration ?? '') : where;
}

/**
 * 这一轮的 findings 折成一份跨轮的账,写盘。
 *
 * 一条缺口都没有时**删掉**那份账并返回 null:作者补上了声明,上一轮的记录不该留在盘上
 * 拦住这一轮。`recordRequestGap` 里那半条同样的规矩(「a clean brief clears a stale
 * file」)是同一个理由——一份可重跑的检查留下的过期结论,比没有结论更糟。
 */
export async function recordDeclarationGap(root, findings = []) {
  const finding = (Array.isArray(findings) ? findings : [])
    .find(entry => entry?.code === CODE);
  if (!finding) return clearDeclarationGap(root);

  const gaps = Array.isArray(finding.gaps) ? finding.gaps : [];
  const previous = await readDeclarationGap(root);
  const before = new Set((previous?.gaps ?? []).map(gapKey));
  // 上一轮报过、这一轮还在的那几处。空集合是好消息:上一轮的缺口全答掉了,
  // 这一轮报的是别的位置。
  const unanswered = gaps.map(gapKey).filter(key => before.has(key));

  const record = {
    schemaVersion: 1,
    // 同一处缺口第几次被报出来。第二轮意味着上一轮的答复没有落到这一处。
    attempt: unanswered.length > 0 ? (previous?.attempt ?? 1) + 1 : 1,
    blocked: finding.severity === 'block',
    ...(finding.acknowledged ? { acknowledged: true } : {}),
    byDeclaration: gaps.reduce((counts, gap) => {
      const key = String(gap?.declaration ?? '');
      if (key) counts[key] = (counts[key] ?? 0) + 1;
      return counts;
    }, {}),
    total: gaps.length,
    ...(unanswered.length > 0 ? { unanswered } : {}),
    // 逐条留下来,不是留一个计数。一份「12 处缺声明」的账没人能动手,
    // 一份「Entity4.status 有 3 个取值和一张转移图、一个 category 都没有」可以。
    gaps,
  };
  await mkdir(path.dirname(gapPath(root)), { recursive: true });
  await writeFile(gapPath(root), `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

export async function readDeclarationGap(root) {
  try {
    const record = JSON.parse(await readFile(gapPath(root), 'utf8'));
    return record && typeof record === 'object' ? record : null;
  } catch {
    // 读不到就是没有账,和这一步之前的行为逐字相同。一份读不出来的记录不该让 derive 报错。
    return null;
  }
}

export async function clearDeclarationGap(root) {
  await rm(gapPath(root), { force: true });
  return null;
}

/**
 * 上一轮的账,附在这一轮 `derive` 自己的输出里。
 *
 * 这是**读回点**:上一轮写盘的那份记录,在这一轮的 stdout 上。stdout 是下一个模型回合读得到
 * 的那一份文档(stderr 不是),所以这一步才是「下一次迭代看得见」这句话真正成立的地方。
 */
export function declarationGapNote(record) {
  if (!record || typeof record !== 'object') return null;
  const gaps = Array.isArray(record.gaps) ? record.gaps : [];
  if (gaps.length === 0) return null;
  return {
    attempt: record.attempt ?? 1,
    byDeclaration: record.byDeclaration ?? {},
    total: record.total ?? gaps.length,
    ...(record.unanswered ? { stillUnanswered: record.unanswered } : {}),
    gaps: gaps.slice(0, 12),
    ...(gaps.length > 12 ? { andMore: gaps.length - 12 } : {}),
    note: '这是**上一次** derive 在同一个根上报出的结构性缺声明,原样带过来 —— 因为上一次'
      + '它只到了 stderr,而 stderr 是那一轮的终端回滚,不是这一轮的输入。'
      + (record.unanswered
        ? ` \`stillUnanswered\` 里那 ${record.unanswered.length} 处上一轮报过、这一轮还在:`
          + '上一轮的答复没有落到它们身上。'
        : ''),
    doNot: '不要为了让这份清单变短而补一个猜的值。`where` 猜错整列静默变 0,'
      + '`category` 猜反「已取消」会渲染成绿色。',
  };
}
