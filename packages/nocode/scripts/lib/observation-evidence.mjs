import path from 'node:path';
import { lstat, readdir, realpath } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assetPaths, forgeRoot } from './assets.mjs';

// 检查器身份算不出来时,说出是哪条路径。
//
// `machineChecker()` 把 forge.mjs、scripts、templates 和整棵 assets/manus-web-dev(含 node_modules)
// 哈希成一个身份;遍历中任何一处抛错(悬空 symlink、自指的 symlink 环、socket)它都吞成 `null`,
// 于是 verify 与 judge --business 只答一句「refresh verify before scoring」—— 而刷新永远无效。
// 实测:主树 `assets/manus-web-dev/node_modules/node_modules -> ../node_modules` 一条自指链接,
// 让同一台机器上每个 worktree 的 verify 都被挡,花了十分钟才从 `contentIdentity` 的 catch 里
// 把它挖出来(那一类环现在被 `contentIdentity` 当事实哈希掉而不再抛)。这里用同样的遍历再走
// 一遍,把第一处失败原样报出来;算得出来时返回 null。
export async function checkerIdentityProblem() {
  let roots;
  try {
    const forge = await forgeRoot();
    roots = [path.join(forge, 'forge.mjs'), path.join(forge, 'scripts'), path.join(forge, 'templates'), (await assetPaths()).root];
  } catch (error) {
    return `checker roots could not be resolved: ${error?.message ?? error}`;
  }
  return walkForProblem(roots);
}

export async function walkForProblem(roots) {
  async function visit(file, ancestors) {
    let info;
    try { info = await lstat(file); } catch (error) { return `${file}: ${error?.code ?? error}`; }
    if (info.isSymbolicLink()) {
      // Mirrors `contentIdentity`: inside `node_modules` a dangling or looping link is a
      // hashed fact; anywhere else it is the unreadable input that fails the identity closed.
      const inDependencyTree = file.split(path.sep).includes('node_modules');
      let target;
      try { target = await realpath(file); } catch (error) {
        return inDependencyTree && (error?.code === 'ENOENT' || error?.code === 'ELOOP') ? null : `dangling symlink ${file} (${error?.code ?? error})`;
      }
      if (ancestors.has(target)) return inDependencyTree ? null : `cyclic symlink ${file} -> ${target}`;
      return visit(target, new Set([...ancestors, target]));
    }
    if (info.isDirectory()) {
      let names;
      try { names = (await readdir(file)).sort(); } catch (error) { return `${file}: ${error?.code ?? error}`; }
      for (const name of names) { const problem = await visit(path.join(file, name), ancestors); if (problem) return problem; }
      return null;
    }
    if (info.isFile()) return null;
    return `unsupported input ${file}`;
  }
  for (const root of roots) { const problem = await visit(root, new Set()); if (problem) return problem; }
  return null;
}

// 这张名单是「这份报告完整吗」的判据的一半，另一半是 `verify` 里真的会产出的门。
// 少登记一个，`validObservation` 就把整份报告读成不完整，`judge --business` 对**每一个**
// 产品答 `unscored`「Complete current verify evidence is unavailable」—— 而 `verify` 自己
// 是绿的，读起来像评分器坏了。实测：`visual-theme`（声明了 `visualSystem` 的产品才产出）
// 加进 `verify.mjs` 时没有加到这里，一份四门本来全绿的产物因此打不出业务分。
// 在 `verify` 里新增一道自有门时，这一行必须同时改。
// 导出是为了让测试引用这份清单本身,而不是抄一份快照 —— 上一次加 `visual-theme` 时,
// `score-evidence-integrity` 里那份手抄的列表没跟上,4 条判据全红。
// 又一次:`assignment-reachability` 加进 `verify.mjs` 时漏了这一行,
// `verify-machine-evidence` 当场红。这条注释已经写着「必须同时改」,还是漏了 ——
// 所以 `tests/own-gates-registered.test.mjs` 现在直接比 `verify.mjs` 里 import 的门与这份清单。
export const OWN_GATES = ['seeding', 'document-language', 'interface-copy', 'click-targets', 'navigation-access', 'surface-kind', 'row-visibility', 'product-tests', 'visual-theme', 'relation-access', 'assignment-reachability', 'numeric-references', 'critical-path-tests', 'delivery-secrets', 'database-target'];
const WAIVABLE = ['projection', 'authorship', 'photographs'];
async function tools() {
  return import(pathToFileURL(path.join(await forgeRoot(), 'scripts/lib/machine-evidence.mjs')).href);
}
export async function nocodeObservationKey(appRoot) {
  try {
    const { contentIdentity, digest } = await tools();
    const own = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
    const checker = await contentIdentity([path.join(own, 'scripts'), path.join(own, 'nocode.mjs'), path.join(own, 'template-fragment'), (await assetPaths()).root]);
    const inputs = await contentIdentity([
      ...['client', 'server', 'shared', 'industry', 'package.json', 'pnpm-lock.yaml', 'tsconfig.json', 'vite.config.ts', 'node_modules/.modules.yaml', 'node_modules/.bin/vitest', '.manus/capability-plan.json', '.manus/semantic-evidence.json', '.manus/tabular-data-summary.json', '.manus/forge-contract-baseline.json'].map(name => path.join(appRoot, name)),
      ...[appRoot, path.dirname(appRoot)].flatMap(root => ['brief.json', 'user-prompt.md'].map(name => path.join(root, 'forge', name))),
    ], { optional: true });
    return checker && inputs ? digest(['nocode-observation-v2', checker, inputs]) : null;
  } catch { return null; }
}
function payload(verdict) {
  const { observationEvidence, browserQa, ...rest } = verdict;
  return rest;
}
export async function sealObservation(appRoot, verdict, inputKey) {
  const { digest } = await tools();
  const current = await nocodeObservationKey(appRoot);
  if (!inputKey || current !== inputKey) return null;
  return { version: 2, complete: true, inputKey, digest: digest(payload(verdict)),
    gates: verdict.results.map(row => row.gate), capabilitiesDigest: digest(verdict.capabilities) };
}
export async function validObservation(appRoot, verdict) {
  try {
    const { digest, completeRows, STATIC_GATES } = await tools();
    const proof = verdict?.observationEvidence;
    const waived = verdict.notApplicableByDesign?.gates ?? [];
    if (!Array.isArray(waived) || waived.some(gate => !WAIVABLE.includes(gate))) return false;
    const expected = [...STATIC_GATES.filter(gate => !waived.includes(gate)), ...OWN_GATES];
    // A partially waived gate can also have reinstated findings.
    for (const gate of waived) if (verdict.results?.some(row => row.gate === gate)) expected.push(gate);
    return Boolean(proof?.version === 2 && proof.complete === true && proof.inputKey
      && verdict.capabilities && typeof verdict.capabilities === 'object'
      && completeRows(verdict.results, expected)
      && digest(proof.gates) === digest(verdict.results.map(row => row.gate))
      && proof.capabilitiesDigest === digest(verdict.capabilities)
      && proof.digest === digest(payload(verdict))
      && proof.inputKey === await nocodeObservationKey(appRoot));
  } catch { return false; }
}
