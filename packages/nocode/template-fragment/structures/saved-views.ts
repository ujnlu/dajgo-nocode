// 一份筛选,存下来下次还能用。
//
// 验收判「灵活性与效率 1/4:无批量操作、保存视图和角色化快捷入口」。批量操作是另一半;
// 这一半是:读者每天早上都要把同一组筛选重新点一遍,而产品从不记得他昨天在看什么。
//
// **存在浏览器里,不在库里,而且这是个决定不是将就。** 一份筛选是这个人此刻的读法,不是
// 这条业务数据的一部分:把它写进库要一张表、一次迁移、一套授权,并且会把「我想怎么看」
// 变成别人读得到的东西。localStorage 的代价是换台机器就没了 —— 对一份筛选而言这是对的代价。
//
// 取值一律 try/catch:无痕窗口、被禁站点数据、以及某些取 `localStorage` 本身就抛的场合,
// 三种都存在,而一个存不下筛选的浏览器仍然要能把列表画出来。

/** 存下来的一条:一个名字,加上这一页真的有的那几个筛选。 */
export type SavedView = {
  readonly name: string;
  /** 搜索框里的字。 */
  readonly search: string;
  /** 被选中的生命周期状态,`null` = 不按状态筛。 */
  readonly state: string | null;
};

/** 一页最多存几条。超过就顶掉最旧的 —— 一个存了四十条的下拉框没有人用得动。 */
const LIMIT = 8;
const VERSION = 'v1';

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

function storageOf(injected?: StorageLike): StorageLike | null {
  if (injected) return injected;
  // 取 `localStorage` 这个属性本身就可能抛(缩略图抓取、预览、禁用站点数据的浏览器)。
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/**
 * 键按 View 和实体分开 —— 两张列表的「我的筛选」不该串。带版本前缀,
 * 这样以后改了形状,旧值是被忽略而不是被误读成新形状。
 */
export function savedViewsKey(viewId: string, entity: string): string {
  return `dajgo.savedViews.${VERSION}.${viewId}.${entity}`;
}

/** 读出来的一律过一遍形状检查:存进去的是我们写的,读出来的不一定。 */
export function readSavedViews(key: string, injected?: StorageLike): SavedView[] {
  const storage = storageOf(injected);
  if (!storage) return [];
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
      .map(entry => ({
        name: String(entry.name ?? '').trim(),
        search: typeof entry.search === 'string' ? entry.search : '',
        state: typeof entry.state === 'string' && entry.state.trim() !== '' ? entry.state : null,
      }))
      .filter(entry => entry.name !== '')
      .slice(0, LIMIT);
  } catch { return []; }
}

/**
 * 存一条。同名覆盖 —— 「再存一次」的意思是「按现在这样记」,不是又长出一条同名的。
 * 返回存完之后的整份清单,调用方拿它直接渲染,不必再读一次。
 */
export function writeSavedView(
  key: string, entry: SavedView, injected?: StorageLike,
): SavedView[] {
  const name = entry.name.trim();
  if (name === '') return readSavedViews(key, injected);
  const next = [
    { ...entry, name },
    ...readSavedViews(key, injected).filter(saved => saved.name !== name),
  ].slice(0, LIMIT);
  const storage = storageOf(injected);
  // 存不下就把**之前那份**还回去,不是把没存成的这份当存成了。
  // 返回 `next` 是第一版的写法,而它会让界面上冒出一条刷新就消失的记录 —— 一个控件
  // 声称做成了一件它没做成的事,正是这个渲染器到处在防的那类缺陷。
  try { storage?.setItem(key, JSON.stringify(next)); } catch { return readSavedViews(key, injected); }
  return next;
}

/** 删一条,返回删完之后的整份清单。 */
export function removeSavedView(key: string, name: string, injected?: StorageLike): SavedView[] {
  const next = readSavedViews(key, injected).filter(saved => saved.name !== name);
  const storage = storageOf(injected);
  try { storage?.setItem(key, JSON.stringify(next)); } catch { return readSavedViews(key, injected); }
  return next;
}

/** 当前这套筛选是不是什么都没筛 —— 空的没什么可存的。 */
export function isEmptyFilter(search: string, state: string | null): boolean {
  return search.trim() === '' && (state === null || state.trim() === '');
}
