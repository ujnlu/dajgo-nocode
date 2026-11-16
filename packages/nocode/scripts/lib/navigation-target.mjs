// 一条导航条目指向哪个 View —— 两种拼法，一个读者。
//
// `industry/final-app-definition.json` 保留产业包自己写下的拼法，而语料里两种都在用：
// 417 个包，329 个写 `view`，**88 个写 `viewId`**（1,993 条条目里的 356 条）。两种都不是
// 笔误 —— forge 自己每一处读导航都写 `entry.view ?? entry.viewId`
// （`route-reachability.mjs`、`contract-defects.mjs`、`restore-prompt-scope.mjs` 两处），
// 而编译进 `client/src/contract.ts` 的那份投影一律归一到 `view`。
//
// 所以只写 `.view` 的代码，一旦读的是**原始定义**而不是投影，就对那 88 个包整片失效，
// 并且是静默的：找不到条目从来不是报错，是「这个产品没有这条导航」。实测两处，都读
// `final-app-definition.json`：
//
//   1. `semantic-proof.mjs` 的 `exists('navigation:<id>')` 恒为假。于是 completeness 一族
//      的需求永远停在 `needs-ai`，`judge --business` 逢 `needsAi > 0` 即 disqualified，而
//      AI 修复轮**在结构上无路可走** —— `contractPatch` 没有 `navigation` 这个键，实测答复
//      被退回 `unknown contract patch key: navigation`；改答 `views` 又被退回
//      `view … already exists`。一次交付在这条闭环上花掉 13m49s，产出为零。
//   2. `smoke.mjs` 的 `navAdmits` 找不到条目就返回 `true`（「没有条目 = 人人可达」），于是
//      被导航挡住的 (角色, 视图) 组合照样进流程排序 —— 正是那个函数自己的注释里记着的
//      失败：把顾客送进理发师的面板去按新建。
//
// 标定（`assets/manus-web-dev/IndustryPacks`，417 个包）：认了第二种拼法之后，那 356 条
// 条目**全部**指向本包真实存在的 View，0 条悬空。所以这不是放宽判据，是补上一半的读者。
//
// 加一族拼法要改的地方就是这一个函数 —— 新读者从这里拿，不要再各自写 `??`。

/**
 * 条目指向的 View id，两种拼法都认；不是非空字符串就返回 `null`。
 *
 * @param {{view?: unknown, viewId?: unknown} | null | undefined} entry
 * @returns {string | null}
 */
export function navigationTarget(entry) {
  const target = entry?.view ?? entry?.viewId;
  return typeof target === 'string' && target !== '' ? target : null;
}

/** 指向 `viewId` 的所有条目。一条都没有和「有一条但不限角色」是两件事，调用方自己分。 */
export function navigationEntriesFor(navigation, viewId) {
  if (!Array.isArray(navigation)) return [];
  return navigation.filter(entry => navigationTarget(entry) === viewId);
}
