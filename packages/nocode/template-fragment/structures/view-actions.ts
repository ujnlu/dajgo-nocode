// 视图声明的 CRUD 动词,以及它的两种拼法。
//
// 自己一个文件、不 import 任何东西:`action-utils.ts` 在模块顶层就去够 `@/contract`,
// `node --test` 导不进来。这条规则是纯函数,而它修的正是一个规则缺陷,所以要对着出货的代码断言,
// 不是对着它的正则。`action-utils.ts` 再导出它,调用点的 import 一行都不用改。

/**
 * Does this View let you do `verb` — asked of a list that spells the verb two ways.
 *
 * The set above has held both spellings all along, because a custom command has to be told
 * apart from a CRUD verb however the contract wrote it. Twenty call sites across five
 * surfaces then asked `view.actions.includes('update')` — the bare spelling only — so one
 * renderer knew both vocabularies in one file and one of them everywhere else.
 *
 * What that ships. `forge`'s `view-actions.mjs` fills an empty list in with
 * `['create','update','delete']` and leaves a View that declared its own actions exactly as
 * written, and the payload contract's own spelling for those declarations is
 * `create_record` / `update_record` (`payload-help.mjs`, and `contract-defects.mjs` treats
 * the two as one family). So a contract that authored its Views shipped pages with **no
 * create control and no edit control at all** — measured on a two-View console whose roles
 * grant create/update/delete, whose server executes all four, and whose every static gate
 * passed: `verify` came back `ok`, and the product could not add or change a record.
 * Nothing downstream could report it either — `__hasCreate` matches `/create|add|submit/`
 * and the browser pass reads the raw ids, so both saw a create the page did not draw.
 *
 * A custom command id is not a CRUD verb and never matches here: `confirm-reservation`
 * contains none of these strings, and matching is on the whole entry, not a substring.
 */
export function viewAllows(
  view: { readonly actions?: readonly string[] } | null | undefined,
  verb: 'create' | 'update' | 'delete',
): boolean {
  const actions = view?.actions ?? [];
  return actions.includes(verb) || actions.includes(`${verb}_record`);
}
