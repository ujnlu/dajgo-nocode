// 一次失败的写,除了知道它失败了,还欠一个「再来一次」。
//
// 读那一侧早就有:`LoadFailure` 画着一个重试按钮。写这一侧一直只有 `toast.error(...)` ——
// 网络抖一下,删除、状态推进、命令全都只留下一句「操作失败」,刚才那一下要怎么再做一遍,
// 在使用者自己脑子里。一份交付被验收记成「为网络失败提供明确、可控的重试状态」。
//
// 修法的关键不在 toast 上而在类型上:一个已经创建出来的 Promise 重放不了。所以想要重试
// 按钮的调用点必须交出一个可以再调一次的 thunk,而这个文件钉的就是「调用点真的交了」——
// 少一个 `() =>`,那一处就安静地退回没有重试的老样子,而屏幕上看不出区别。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const STRUCTURES = path.join(ROOT, 'template-fragment', 'structures');

test('thunk 给重试按钮,已发生的结果不给', async () => {
  const source = await readFile(path.join(STRUCTURES, 'command-outcome.ts'), 'utf8');
  const body = source.slice(source.indexOf('export function reportFailure'));
  assert.match(body, /work: Promise<unknown> \| \(\(\) => Promise<unknown>\)/u,
    '两种形状要在签名里分开:一次可重放的调用,和一份已经发生完的报告');
  assert.match(body, /action: \{ label: COPY\.retry, onClick: \(\) => reportFailure\(retryable\) \}/u,
    'thunk 那条路要真的画出按钮,而且重试再失败时按钮还在');
  // 收窄必须落在 `work` 自己身上。写成 `retryable ? retryable() : work`,编译器看不出
  // 第二个分支里的 `work` 已经不是联合类型了——这条是本轮真的红过一次的地方。
  assert.match(body, /const started = typeof work === 'function' \? work\(\) : work;/u,
    '判别要落在被判别的那个值上,否则 tsc 认不出 .catch');
});

test('每一处写调用都交了可重放的 thunk', async () => {
  const files = (await readdir(STRUCTURES)).filter(name => /\.tsx?$/u.test(name));
  const bare = [];
  for (const name of files) {
    if (name === 'command-outcome.ts') continue;
    const source = await readFile(path.join(STRUCTURES, name), 'utf8');
    for (const [index, line] of source.split('\n').entries()) {
      if (!line.includes('reportFailure(')) continue;
      // 判据是「交的是不是一个可重放的 thunk」,不是「那个 thunk 两边有没有空格」。
      // `reportFailure(()=>remove(row))` 与 `reportFailure(() => remove(row))` 是同一件事,
      // 而钉住带空格的写法会在任何一次压缩风格的改动后判红一段一个字没变的规则。
      if (/reportFailure\(\s*\(\s*\)\s*=>/u.test(line)) continue;
      // 批量操作的「12 条成功 3 条失败」是一份报告不是一次调用:重放它只会把成功的那 12 条
      // 再删一遍。它交 Promise 是对的,所以这里放行 —— 放行的是这一个形状,不是这一个文件。
      if (line.includes('reportFailure(Promise.reject(')) continue;
      bare.push(`${name}:${index + 1}  ${line.trim()}`);
    }
  }
  assert.deepEqual(bare, [],
    `这些写失败还是没有重试按钮,屏幕上看不出来:\n${bare.join('\n')}`);
});
