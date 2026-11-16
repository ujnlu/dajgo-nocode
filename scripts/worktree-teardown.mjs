import { execFileSync } from 'node:child_process';
import { existsSync, statSync, readdirSync } from 'node:fs';
import path from 'node:path';

// 并行修复的拆台步骤。扇入(worktree + fix/* 分支 -> integration/* -> use-no-code)一直有人
// 做,拆台没人做,一轮 40 多个任务过后累积到 56 个分支、36 个 worktree,其中 46 个分支的内容
// 已经完整并进主干。2026-09-04 用户问「为什么这么乱」。
//
// 这个脚本只回收「证明得了是墓碑」的东西,判据三条全部要满足,少一条就留着:
//   1. 分支已经是 use-no-code 的祖先(内容全在主干里,删了不丢代码)
//   2. 工作区没有未提交改动(排除 node_modules) —— 那 5 个工作区里放着 2056 行主干没有的
//      红灯测试,从没 git add 过,撤 worktree 就是删文件
//   3. 最近 STALE_MINUTES 分钟内没有文件写入 —— 分支已合、工作区干净也可能只是那个 agent
//      刚提交完还要回来
//
// 默认 dry-run。加 --apply 才真的动手。
const TRUNK = process.env.TEARDOWN_TRUNK ?? 'use-no-code';
const STALE_MINUTES = Number(process.env.TEARDOWN_STALE_MINUTES ?? 30);
const APPLY = process.argv.includes('--apply');

function git(args, cwd = process.cwd()) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function gitOk(args, cwd = process.cwd()) {
  try {
    execFileSync('git', args, { cwd, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function listWorktrees() {
  const worktrees = [];
  let current = null;
  for (const line of git(['worktree', 'list', '--porcelain']).split('\n')) {
    if (line.startsWith('worktree ')) {
      current = { dir: line.slice('worktree '.length), branch: null };
      worktrees.push(current);
    } else if (line.startsWith('branch ') && current) {
      current.branch = line.slice('branch refs/heads/'.length);
    }
  }
  return worktrees;
}

function dirtyCount(dir) {
  try {
    return git(['status', '--porcelain'], dir)
      .split('\n')
      .filter((line) => line && !line.includes('node_modules')).length;
  } catch {
    return -1;
  }
}

// mtime 判据要看源码,不看整棵树:node_modules 和构建产物的时间戳说明不了 agent 是否在写。
function newestSourceMtime(dir, relative = '', depth = 0) {
  const root = path.join(dir, relative);
  if (depth > 6 || !existsSync(root)) return 0;
  let newest = 0;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
    const child = path.join(relative, entry.name);
    if (entry.isDirectory()) {
      newest = Math.max(newest, newestSourceMtime(dir, child, depth + 1));
    } else if (entry.isFile()) {
      newest = Math.max(newest, statSync(path.join(dir, child)).mtimeMs);
    }
  }
  return newest;
}

const mainWorktree = listWorktrees()[0]?.dir ?? process.cwd();
const staleBefore = Date.now() - STALE_MINUTES * 60_000;
const removable = [];
const kept = [];

// 只回收「按任务开的」worktree。判据是分支名前缀:扇入流程建的分支叫 fix/* feat/* codex/*,
// justice 循环按题开的叫 justice-* rerun-* fable-*;而 agents/mcp 这类是长期驻留的工作区,分支
// 已并入、工作区干净、也没人在写,三条判据全中却不该撤 —— 它不是这一轮任务的台子。
// 2026-09-07 实测:前缀表只有前三个时,75 个 worktree 全被判成长期工作区,一个都撤不了。
// 命名换了要同步这张表,或用 --prefix=<名> 临时追加。
const EXTRA_PREFIXES = process.argv
  .filter((arg) => arg.startsWith('--prefix='))
  .map((arg) => arg.slice('--prefix='.length).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const TASK_BRANCH = new RegExp(`^(?:(?:fix|feat|codex)/|(?:justice|rerun|fable)-${EXTRA_PREFIXES.length ? `|(?:${EXTRA_PREFIXES.join('|')})` : ''})`);

for (const worktree of listWorktrees().slice(1)) {
  const { dir, branch } = worktree;
  if (!branch) {
    kept.push([dir, '(detached) 不归这套流程管']);
    continue;
  }
  if (!TASK_BRANCH.test(branch)) {
    kept.push([dir, `${branch} 是长期工作区,不按任务回收`]);
    continue;
  }
  if (!gitOk(['merge-base', '--is-ancestor', branch, TRUNK], mainWorktree)) {
    kept.push([dir, `${branch} 未并入 ${TRUNK}`]);
    continue;
  }
  const dirty = dirtyCount(dir);
  if (dirty !== 0) {
    kept.push([dir, `${dirty} 个未提交改动`]);
    continue;
  }
  const newest = newestSourceMtime(dir);
  if (newest > staleBefore) {
    const minutes = Math.round((Date.now() - newest) / 60_000);
    kept.push([dir, `${minutes} 分钟前还在写`]);
    continue;
  }
  removable.push(worktree);
}

const removableDirs = new Set(removable.map((worktree) => worktree.dir));
const occupied = new Set(
  listWorktrees()
    .filter((worktree) => worktree.branch && !removableDirs.has(worktree.dir))
    .map((worktree) => worktree.branch),
);

const deletableBranches = git(['branch', '--format=%(refname:short)'], mainWorktree)
  .split('\n')
  .filter((branch) => TASK_BRANCH.test(branch))
  .filter((branch) => gitOk(['merge-base', '--is-ancestor', branch, TRUNK], mainWorktree))
  .filter((branch) => !occupied.has(branch));

console.log(`主干 ${TRUNK} · 静止判据 ${STALE_MINUTES} 分钟 · ${APPLY ? '执行' : 'dry-run'}\n`);
console.log(`可撤 worktree ${removable.length} 个:`);
for (const { dir, branch } of removable) console.log(`  ${dir}  [${branch}]`);
console.log(`\n保留 ${kept.length} 个:`);
for (const [dir, why] of kept) console.log(`  ${dir}  —— ${why}`);
console.log(`\n可删分支 ${deletableBranches.length} 个:`);
for (const branch of deletableBranches) console.log(`  ${branch}`);

if (!APPLY) {
  console.log('\n加 --apply 执行。');
  process.exit(0);
}

// `--force`,因为上面已经按 `git status --porcelain` 证过没有未提交改动:git 自己的
// `worktree remove` 把被忽略的文件(node_modules、.manus 产物)也算「untracked」,不带
// `--force` 时 69 个台子在第 20 个上整批中断(2026-09-07 实测)。一个撤不掉不该拦住其余的。
const failed = [];
for (const { dir } of removable) {
  try {
    git(['worktree', 'remove', '--force', dir], mainWorktree);
    console.log(`已撤 ${dir}`);
  } catch (error) {
    failed.push([dir, String(error?.stderr ?? error?.message ?? error).trim().split('\n')[0]]);
  }
}
for (const [dir, why] of failed) console.log(`未撤 ${dir}  —— ${why}`);
// -d 不是 -D:未并入的分支会被 git 自己拒绝,这就是最后一道安全网。
if (deletableBranches.length) {
  git(['branch', '-d', ...deletableBranches], mainWorktree);
  console.log(`已删 ${deletableBranches.length} 个分支`);
}
console.log('\n评测产物目录(/private/tmp/nocode-<lane>-<instance>)不是 worktree,git 管不到,');
console.log('要单独 rm -rf。这个脚本不碰它们:里面可能有还没归档的 intake 或报告。');
