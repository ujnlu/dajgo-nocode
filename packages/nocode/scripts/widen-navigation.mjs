// 导航名单与授权漂移 —— 把「有 read 授权、却被导航名单挡在门外、而且没有别的可达页面画出这个
// 实体」的角色补进那条导航条目。
//
// 为什么是缺陷而不是设计：`viewReachableBy` 的第一步是「条目有 roles 名单且不含我 → 拒绝」，
// 名单永远压过授权（记忆 nav-entry-roles-always-redundant）。`navigation-access` 门把这种条目
// 数成「有权却进不去」，`business-score.mjs` 据此算 roleLocked（可达 ≤ 授权的一半即
// disqualified，`judge --business` 直接 0 分）。实测 2026-09-07 一份医养产物：assessor 29/84、
// warehouse 24/84、finance 36/84，三个 blocker；auditor 对入住实体有 read，HTTP 能读到
// 10 行，页面却是「无权访问」。
//
// 语料标定（417 个包，按同一口径）：252 个包有漂移，1991 个角色里 391 个 ≤50%，其中大量是
// super_admin 0/8 —— 管理员一页都进不去。这不是行业意图，是生成器写名单时的噪声。
//
// 只放 `uncovered` 那一类。`shadowed`（同实体已有别的页面可达，只是别的角色的视角）保留：
// 「一个角色看一张板、不看两张」是合法设计，而且 `roleReach` 本来就不数它。判定直接复用
// `navigationAccess()`，不另起一套算法 —— 两套实现对同一问题给两个答案，正是审计与映射器
// 当年互相打架的形状。
//
// 接在 nocode `scaffold` 里 forge scaffold 与通用面补全之后：改 `industry/final-app-definition.json`
// 的 `navigation[].roles`，再用 forge 自己导出的 `recompileFromContract` 重编 contract.ts /
// plan.ts / domain-contract.json，所以每一道读合同的门看到的都是同一份。plan.ts 不含 navigation，
// 服务端授权不受影响 —— 放宽的是菜单，不是 read 本身；read 早就授出去了。
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { extractContract } from './render-app.mjs';
import { navigationAccess, visibilityGrants } from './navigation-access.mjs';
import { forgeRoot } from './lib/assets.mjs';

/**
 * 纯函数：在 `definition.app.navigation` 上就地补角色，返回改了哪些条目。
 *
 * @param {object} definition `industry/final-app-definition.json` 的对象
 * @param {object} compiledContract `client/src/contract.ts` 解出来的合同
 * @param {Record<string, readonly string[]>} visibility `visibilityGrants(definition)`
 */
export function widenedNavigation(definition, compiledContract, visibility = {}) {
  const app = definition?.app ?? definition ?? {};
  const navigation = Array.isArray(app.navigation) ? app.navigation : [];
  const report = navigationAccess(compiledContract, visibility);
  const additions = new Map();
  for (const row of report.roles ?? []) {
    for (const viewId of row.uncovered ?? []) {
      if (!additions.has(viewId)) additions.set(viewId, new Set());
      additions.get(viewId).add(row.role);
    }
  }
  const changes = [];
  for (const entry of navigation) {
    const wanted = additions.get(entry?.view);
    // 没有名单的条目对谁都开着，轮不到这里；有名单才有「挡」。
    if (!wanted || !Array.isArray(entry.roles) || entry.roles.length === 0) continue;
    const added = [...wanted].filter(role => !entry.roles.includes(role));
    if (added.length === 0) continue;
    entry.roles = [...entry.roles, ...added];
    changes.push({ view: entry.view, added });
  }
  const before = (report.roles ?? []).map(row => ({
    role: row.role, reach: row.reach, uncovered: (row.uncovered ?? []).length,
  }));
  return { changes, before };
}

/**
 * 读 root 上的合同与定义，补名单，写回并重编。没有可补的就什么都不写。
 */
export async function widenNavigationToReaders(appRoot, { onProgress } = {}) {
  const definitionPath = path.join(appRoot, 'industry/final-app-definition.json');
  const definition = await readFile(definitionPath, 'utf8').then(JSON.parse).catch(() => null);
  const contract = await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8')
    .then(extractContract).catch(() => null);
  if (!definition || !contract) return null;
  const { changes, before } = widenedNavigation(definition, contract, visibilityGrants(definition));
  if (changes.length === 0) return { changes: [], before };
  await writeFile(definitionPath, `${JSON.stringify(definition, null, 2)}\n`);
  const forge = await forgeRoot();
  const { recompileFromContract } = await import(path.join(forge, 'scripts/extend-contract.mjs'));
  const regenerated = await recompileFromContract(appRoot, definition);
  const roles = new Set(changes.flatMap(change => change.added));
  onProgress?.(`navigation widened: ${changes.length} entr(y/ies) now admit `
    + `${[...roles].join(', ')} — each held read on the page's entity and no other reachable `
    + 'page painted it; see result.navigationWidened');
  return {
    changes,
    before,
    regenerated: regenerated?.regenerated ?? [],
    why: 'a role that may read an entity and has no page to read it on is `roleLocked` to '
      + '`judge --business`; the read grant is the authority, the navigation list is a menu.',
  };
}
