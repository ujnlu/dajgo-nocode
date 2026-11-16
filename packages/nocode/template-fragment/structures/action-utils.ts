// `view.actions` only ever carries 'create'/'update'/'delete' — forge's own
// view-actions.mjs states this outright: it is the CRUD-verb vocabulary, nothing
// else. A declared custom or workflow-bound command (`{id, label, entity,
// type:'run_workflow', ...}` in CONTRACT.actions) belongs to the *entity*, not to any
// one View's actions list, and a hand-authored forge page is expected to notice it
// and add a button independently — which is exactly the per-page authoring work this
// skill exists to skip, so every generic renderer that shows one entity's records has
// to do the noticing instead, not just the one that happened to be written first.
// Filtered to exclude the CRUD-verb vocabulary — see `CRUD_VERB_ACTION_TYPES` below.
//
// `record` is the second half, and not optional in spirit. A command is declared on the
// *entity*; whether it may run is a fact about the *record*, and a surface that draws
// the declaration without asking the record ships a button whose only outcome is a 400.
// That is what a delivered catalogue did: `Product` declares Publish and Archive, the
// first record was already `Published`, both buttons rendered, and clicking Publish
// answered `400 Invalid action state transition` from a server that does check. Pass the
// record you are drawing for; `availableCommands` decides the rest by the server's own
// rule.
import { CONTRACT } from './contract-i18n';
import { requestConfirm } from './confirm';
import { entityFields } from '@/business';
import type { DomainRecord } from '@/business/types';
import { displayFieldOf } from './field-render';
import { transitionIsIrreversible } from './command-availability';
import { pick } from './copy';
import { availableCommands } from './command-availability';

// The action types that are declarations *about* an entity's CRUD, not commands to run on
// a record. Every one of them names an operation the surfaces here already draw — the
// create dialog, the row's edit button, the delete confirm — so drawing them again as
// record commands is a duplicate at best.
//
// It is never at best. `runAction` on the server executes exactly three things: a
// workflow's `navigate_view`, `update_record` and `set_state` steps, plus an action's own
// `statusField`/`statusValue`. An action of one of these types carries none of them: it is
// `{entity, id, label, type}` and an icon. So the server finds the action, checks the
// permission, walks an empty workflow set, moves no state and returns `{record}` — HTTP
// 200, record unchanged. The client invalidates on success and re-renders the identical
// row. Nothing happens, and nothing reports that nothing happened.
//
// That is what a delivered memorial portal shipped: 逝者管理 drew 编辑 (real) beside 新增
// 逝者纪念档案 and 编辑逝者纪念档案 (both `type: 'create'`/`'update'`, both inert), and the
// 蜡烛与鲜花墙 — an EntityList whose View declares no CRUD verb at all — drew 点亮蜡烛,
// 献上鲜花 and 删除留言, which additionally walked straight past the `view.actions` gate
// every real control here goes through. Creating a tribute is a *different View* in that
// pack, an EntityForm the navigation links to; the entity-level declaration was only ever
// a label for it.
//
// Measured over the 416-pack corpus before this list was widened from two names to seven:
// 210 actions declare one of these types and *zero* of them carry a `workflowId`, a
// `statusValue`, or a `record_command` trigger naming them. There is no working button in
// this set to lose.
//
// Mirrored by `CRUD_VERB_ACTION_TYPES` in `scripts/corpus-audit.mjs`, which must skip the
// same set or it reports every one of them as a capability the renderer failed to surface.
//
// `create_related` was in this list and does not belong: it makes a record on *another*
// entity out of this one (`Quote -> 转销售订单 -> SalesOrder`, carrying `targetEntity` and
// a `fieldMappings`), which is not a verb any surface here already draws. It was grouped
// with the create aliases on the strength of its name, and hiding it swapped a button that
// did nothing for a capability the product did not have at all. `runAction` executes it
// now, so it renders — gated by its own `showWhen`, which is the only gate a command that
// moves no state can have.
export { viewAllows } from './view-actions';

const CRUD_VERB_ACTION_TYPES: ReadonlySet<string> = new Set([
  'create', 'create_record',
  'update', 'update_record',
  'delete', 'delete_record',
]);

export function customActionsFor(
  entity: string,
  record?: DomainRecord | Record<string, unknown> | null,
  allowed: true | readonly string[] = [],
) {
  // The row's own list where the server sent one. `permissions.actions` is per entity and
  // cannot see that a command performing an `ownerOnly` transition is refused on somebody
  // else's record — `recordActionAllowed` delegates to `recordTransitionAllowed` for
  // exactly that, per record, and this is that answer rather than a second copy of it.
  const stamped = (record as { _actions?: readonly string[] } | null | undefined)?._actions;
  const grant = Array.isArray(stamped) ? stamped : allowed;
  const declared = CONTRACT.actions.filter(action => action.entity === entity
    && !CRUD_VERB_ACTION_TYPES.has(action.type)
    && (grant === true || grant.includes(action.id)));
  // No record in hand means nothing to decide against -- a row that has not loaded, a
  // dialog opening on an empty frame. The declarations are returned whole rather than
  // blanked and repopulated a moment later.
  //
  // `CONTRACT.entities` is passed because the entity's own declared `stateField`
  // outranks any inference about which of its machines is the lifecycle -- see
  // `lifecycleMachineFor`. Without it an entity naming one of two lifecycles in the
  // contract would have had the other one driven here.
  return record === undefined
    ? declared
    : availableCommands(declared, record, CONTRACT.stateMachines, CONTRACT.entities);
}

// 单向门问一句，其余的照旧一按就走。
//
// 「"批准请假、办理转院、办理退住、编辑、删除"五个操作并排出现，视觉权重接近。误触可能改变
// 真实业务状态。」——一份养老控制台的验收评审。删除早就有 `window.confirm`；把一位老人推进
// 「已退住」的那一下没有，而那一步比删除还难撤回：删除至少还能重新建一条。
//
// 只在**契约说回不去**的那些推进上问（`transitionIsIrreversible`：目标状态没有任何出边），
// 不是每一步都问。一个每步都要确认的看板，等于没有确认——读的人学会闭着眼按下去。
//
// 和删除用同一个形状：两个同样不可逆的操作用两种不同的问法是更坏的答案。那个形状现在是
// 产品自己的对话框而不是 `window.confirm`（见 `confirm.tsx`），所以这里返回的是一个
// Promise —— 一个画在 React 树里的对话框答不出同步的 `boolean`，调用点跟着变成 `await`。
export async function confirmIrreversibleTransition(
  machine: Parameters<typeof transitionIsIrreversible>[0] | null | undefined,
  to: string,
  subject?: unknown,
): Promise<boolean> {
  if (!machine || !transitionIsIrreversible(machine, to)) return true;
  const named = String(subject ?? '').trim();
  return requestConfirm(pick({
    zh: `确定把${named ? `「${named}」` : '这条记录'}推进到「${to}」吗？契约里没有从这个状态回来的路。`,
    'zh-TW': `確定把${named ? `「${named}」` : '這條記錄'}推進到「${to}」嗎？契約裡沒有從這個狀態回來的路。`,
    pt: `Mover ${named ? `"${named}"` : 'este registro'} para "${to}"? Não há caminho de volta.`,
    ru: `Перевести ${named ? `«${named}»` : 'эту запись'} в состояние «${to}»? Обратного пути в контракте нет.`,
    en: `Move ${named ? `"${named}"` : 'this record'} to "${to}"? Nothing in the contract comes back from there.`, pl: `Przenieść ${named ? `„${named}”` : 'ten rekord'} do „${to}”? Z tego stanu nie ma w kontrakcie drogi powrotnej.`,
    ar: `نقل ${named ? `«${named}»` : 'هذا السجل'} إلى «${to}»؟ لا يوجد في العقد طريق للعودة من هناك.`,
    ja: `${named ? `「${named}」` : 'このレコード'}を「${to}」に進めますか？契約上、そこから戻る経路はありません。`,
    fr: `Déplacer ${named ? `« ${named} »` : 'cet enregistrement'} vers « ${to} » ? Rien dans le contrat n’en revient.`,
    de: `${named ? `„${named}“` : 'Diesen Datensatz'} nach „${to}“ verschieben? Der Vertrag kennt keinen Weg zurück.`,
    it: `Spostare ${named ? `«${named}»` : 'questo record'} su «${to}»? Nel contratto non c’è un ritorno.`,
    es: `¿Mover ${named ? `«${named}»` : 'este registro'} a «${to}»? Nada en el contrato vuelve de ahí.`,
    ko: `${named ? `"${named}"` : '이 레코드'}을(를) "${to}"(으)로 옮길까요? 되돌아올 경로가 없습니다.`,
    tr: `${named ? `"${named}"` : 'Bu kayıt'} "${to}" durumuna taşınsın mı? Geri dönüş yolu yok.`,
  }));
}

// 一条自定义命令把记录推进一扇单向门时,问的和迁移按钮同一句。
//
// 「处理结果」是一条 run_workflow 命令,它的 set_state 把结果推进「已处理」—— 契约里没有从那儿
// 回来的路,和迁移按钮上的同一条边。可迁移按钮走 `confirmIrreversibleTransition`,命令按钮
// 一按就走:同一扇门两种问法,而请求写的是「处理前弹出与系统风格一致的确认框」。判据仍旧是
// 契约(`stateEffects` 里有没有一步落在无出边的状态上),不是每条命令都问。
export async function confirmIrreversibleCommand(
  entity: string,
  action: { readonly id: string; readonly stateEffects?: readonly { readonly field: string; readonly to: string }[] },
  record?: DomainRecord | null,
): Promise<boolean> {
  for (const effect of action.stateEffects ?? []) {
    const machine = CONTRACT.stateMachines.find(candidate => candidate.entity === entity && candidate.field === effect.field);
    if (!machine || !transitionIsIrreversible(machine, effect.to)) continue;
    const primary = CONTRACT.entities.find(candidate => candidate.name === entity)?.primaryField;
    return confirmIrreversibleTransition(machine, effect.to, primary && record ? record[primary] : undefined);
  }
  return true;
}

/**
 * What a row's own control is called, for a reader who cannot see which row it is in.
 *
 * Every list surface here draws 编辑 and 删除 per record, and the visible word is the same
 * on every one of them — which is correct on screen, where the row says which record it
 * is, and useless to a screen reader, which announces a list of twenty-three buttons all
 * called 编辑. An acceptance review of a delivered console filed exactly that: 「23个按钮
 * 都只读作"编辑"，无法判断对应月份」, under 识别优于记忆 and again under 无障碍.
 *
 * The record's own identity is the discriminator and it is already on screen beside the
 * button, so this adds nothing visible and no copy to translate: the verb the caller
 * already renders, plus the primary field it already shows.
 */
export function recordActionName(
  verb: string, entity: string, record: DomainRecord,
): string {
  // What a screen reader announces is the record's name, not its code: 「删除 · 王芳」
  // says which row this button is on and 「删除 · CAN-0009」 does not.
  const projected = entityFields(entity)
    .filter(field => Object.prototype.hasOwnProperty.call(record, field.name));
  const named = displayFieldOf(entity, projected);
  const identity = String(record[named?.name ?? 'id'] ?? '').trim();
  return identity ? `${verb} · ${identity}` : verb;
}
