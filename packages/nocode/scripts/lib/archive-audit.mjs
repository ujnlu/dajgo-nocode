// 归档打出来之后再量一遍归档本身 —— 不量源目录，不量 dist 树。
//
// 2026-09-07 的那个 36MB 包，`find -type d -name playwright-core` 在 dist 上数出 1，
// `treeSize` 报 34MB，而 `unzip -v` 说 `node_modules` 占了 70.8MB 解压 / 17.9MB 压缩：
// `zip -r` 跟着一条修剪没认出的软链走进构建机自己的树、撞上 node_modules 的环、归档了
// 21 层。每一道量源目录的门都是绿的，因为它们量的不是 zip 读的那棵树。
//
// 所以这道门只认归档条目：`unzip -Z` 列出来的东西，就是收件人解开会得到的东西。它不问
// 副本是怎么进来的 —— 软链、硬拷贝、dereference 跟进环、以后某种还没见过的形状 —— 只问
// 「里面有没有」。上游修剪（`package-tree.mjs`）和 zip 前的软链门（`build.mjs`）关的是
// 已知的路径；这里关的是结果，两层缺一不可：只有上游会漏新形状，只有这里就不知道该修哪。
import { execFileSync } from 'node:child_process';

/**
 * 归档不该有的东西，逐条点名。空数组就是通过。
 *
 * @param {string} archive zip 路径
 * @param {{ ceilingBytes: number, playwrightVersion: string, archiveBytes: number }} expect
 * @returns {string[]} 问题句子，每条自带数字
 */
export function auditArchive(archive, { ceilingBytes, playwrightVersion, archiveBytes }) {
  const problems = [];
  // `-Z` 是 zipinfo 模式：每行以权限打头，符号链接是 `l`。`-Z1` 只给路径。
  //
  // `maxBuffer` 必须显式给：Node 默认 1MiB，而 2026-09-07 那个 21 层的坏归档有 10781 条、
  // 列表 1.04MB —— 这道门第一次对着它要拦的东西跑，就 ENOBUFS 崩在了列表这一步，异常路径
  // 又不删 zip，坏包照样留在 dist 里。列不出来本身就是一条问题，走同一条删包的路。
  const list = args => execFileSync('unzip', [...args, archive], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  let entries;
  let paths;
  try {
    entries = list(['-Z']).split('\n');
    paths = list(['-Z1']).split('\n').filter(Boolean);
  } catch (error) {
    return [`the archive could not be listed (${String(error?.code ?? error?.message ?? error)}); an archive this gate cannot read is not one it can pass`];
  }

  const links = entries.filter(line => /^l/u.test(line));
  if (links.length > 0) {
    problems.push(`${links.length} symlink entr${links.length === 1 ? 'y' : 'ies'} in the archive; a link in a shipped package can only point at the machine that built it`);
  }
  const nested = paths.filter(entry => /\/node_modules\/[^/]+\/node_modules\//u.test(entry) || /\/node_modules\/node_modules\//u.test(entry));
  if (nested.length > 0) {
    const deepest = Math.max(...nested.map(entry => (entry.match(/node_modules\//gu) ?? []).length));
    problems.push(`${nested.length} entr${nested.length === 1 ? 'y' : 'ies'} under a nested node_modules (deepest ${deepest} levels); the resolver walks *up* from the importing file and never reads them`);
  }
  const playwright = paths.filter(entry => /\/node_modules\/playwright-core\/package\.json$/u.test(entry));
  if (playwright.length !== 1) {
    problems.push(`playwright-core appears ${playwright.length} time(s); exactly one copy is what browser QA resolves`);
  } else {
    let shipped = null;
    try {
      shipped = JSON.parse(execFileSync('unzip', ['-p', archive, playwright[0]], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })).version;
    } catch { shipped = null; }
    if (shipped !== playwrightVersion) {
      problems.push(`shipped playwright-core is ${shipped ?? 'unreadable'}, assets/manus-web-dev/package.json declares ${playwrightVersion}; the copy came from whatever this machine had installed, not from the declaration`);
    }
  }
  if (archiveBytes > ceilingBytes) {
    problems.push(`archive is ${archiveBytes} bytes, over the ${ceilingBytes} ceiling; measured content is ~14.4MB, and every prior overshoot was duplicated node_modules`);
  }
  return problems;
}
