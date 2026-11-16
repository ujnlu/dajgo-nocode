// Whether a declared command may run on the record in front of you, decided by the same
// rule the server decides it by.
//
// A generated furniture catalogue shipped `Product` with two commands -- Publish
// (-> Published) and Archive (-> Archived) -- and `customActionsFor` returned both for
// every record whatever its state. The first record in the catalogue was already
// `Published`. Clicking Publish reached `repository.ts`, which looks the target up in
// the state machine and refuses an edge the machine does not declare, and the product
// answered `400 Invalid action state transition` into the console.
//
// The server was right. The button was wrong, and it was wrong because it could not see
// what the server could: the compiled contract shipped `{id, label, entity, type}` for
// every action and dropped the workflow's `set_state` steps entirely. `stateEffects`
// carries that fact now, and the predicate below is a deliberate mirror of the server's
// check -- same wildcard handling, same already-in-that-state refusal -- so a command
// that renders is a command that runs.
//
// The mirror only runs one way. This hides what it can *prove* illegal and offers
// everything else: a command that moves no state, a record that has not loaded, a target
// naming a field with no machine behind it. The last is a contract defect that
// `unreachableCommandTargets` reports statically, and hiding it here would swap a loud
// 400 for a button that quietly does not exist.
import type {
  ActionContract, DomainRecord, EntityContract, StateMachineContract, TransitionContract,
} from '@/business/types';

// Whether a record is in a state the action declares itself available for. Absent means
// available: this narrows a command, it never invents a condition the contract did not
// write. Mirrors `showWhenMatches` in the generated server's `contract-runtime.ts`, which
// refuses the same call — a control the client hides is not a permission.
export function showWhenMatches(
  showWhen: ActionContract['showWhen'],
  record: DomainRecord | Record<string, unknown> | null | undefined,
): boolean {
  if (!showWhen || typeof showWhen.field !== 'string' || !Array.isArray(showWhen.values)) return true;
  if (showWhen.values.length === 0 || !record) return true;
  return showWhen.values.includes(String((record as Record<string, unknown>)[showWhen.field]));
}

// The machine that *is* this entity's lifecycle, when it declares more than one.
//
// `Product` compiles to two machines: `category` (Sofa/Chair/Table -- a taxonomy, no
// transitions) declared first, and `publishState` carrying the real lifecycle. Taking
// the first match returned the taxonomy, `useTransitions` saw `lifecycle: false` and
// returned nothing, and four of five roles rendered a Product with no lifecycle controls
// at all. A field with transitions is a lifecycle; a field with only options is a
// taxonomy; when an entity has both, the lifecycle wins.
//
// Asked for a machine by name, that is the one returned -- a badge over a taxonomy is a
// real thing to draw, it is just not something to drive.
//
// Three readings, in this order, matching `stateMachineFor` in `@/business` and
// `resolveActionStateMachine` in the generated server. A named field wins outright. Then
// the entity's own declared `stateField`, because an inference that outranks the author's
// declaration cannot be overridden -- an entity carrying two lifecycles, one of them
// named in the contract, would have had the *other* one driven here. Only with nothing
// declared does the transitions-carrying machine beat the taxonomy beside it.
export function lifecycleMachineFor(
  machines: readonly StateMachineContract[],
  entity: string,
  field?: string,
  entities: readonly EntityContract[] = [],
): StateMachineContract | null {
  const candidates = machines.filter(machine => machine.entity === entity
    && (field ? machine.field === field : true));
  if (field) return candidates[0] ?? null;
  const declared = entities.find(candidate => candidate.name === entity)?.stateField;
  const named = declared ? candidates.find(machine => machine.field === declared) : undefined;
  return named ?? candidates.find(machine => machine.lifecycle) ?? candidates[0] ?? null;
}

// The server's own test, in the client's words. `repository.ts` finds a transition whose
// `to` is the target and whose `from` either includes the record's current state or is
// the `*` wildcard, then refuses when the record is already in the target state.
export function transitionIsLegal(
  machine: StateMachineContract,
  current: string,
  to: string,
): boolean {
  if (current === to) return false;
  return machine.transitions.some(transition => transition.to === to
    && (transition.from.includes('*') || transition.from.includes(current)));
}

// 一扇单向门：推过去就回不来了。
//
// 「"批准请假、办理转院、办理退住、编辑、删除"五个操作并排出现，视觉权重接近。误触可能改变
// 真实业务状态。」——一份养老控制台的验收评审。删除早就有确认（`window.confirm`），而把一位
// 老人推进「已退住」的那一下没有：一次点击、200、状态变了，没有任何一步问过。
//
// 契约自己就能回答哪些是单向门，不用猜：目标状态没有任何出边，就没有回来的路。自环
// （`to === from`）不算出边——`transitionIsLegal` 本来就拒绝 current === to。任何一条
// `from: ["*"]` 的边都让每个状态都有出路，所以带通配的机器里没有单向门，这也是对的。
//
// 只回答「可逆吗」，不决定画多重的按钮。看板上那圈边框是这份文件为
// `state-transition:<view>:missing-control` 争来的（拖拽在触屏上根本不触发），推翻它要另一份
// 证据，不是这一份。
export function transitionIsIrreversible(
  machine: StateMachineContract,
  to: string,
): boolean {
  return !machine.transitions.some(transition => transition.to !== to
    && (transition.from.includes('*') || transition.from.includes(to)));
}

// The commands to draw for this record. Order is preserved: this filters, it never
// reorders or renames, so a surface keeps whatever sequence the contract declared.
//
// `stateEffects` is a *walk*, not a set of independent checks. A command can move more
// than one column -- two workflows bound to one action, or one workflow whose steps
// `set_state` twice -- and `repository.ts` writes the record between steps
// (`current = persistActionUpdate(...)`) and looks the next transition up from what it
// has just written. So each move is judged from where the previous one left the record,
// and the command is offered only when the whole walk completes.
//
// Judging every move against the arriving record was wrong in both directions at once,
// and an independent review reproduced both against the shipped code:
//
//   Draft -> Review -> Published        the server completes it; the button was hidden,
//                                       because `Draft -> Published` is not an edge
//   Draft -> Review, Draft -> Rejected  the button was drawn, because both edges leave
//                                       `Draft`; the server ran the first and then
//                                       refused `Review -> Rejected` with the same 400
//                                       this fix began from
//
// The simulation is per column, keyed by the machine's own field, so an interleaved move
// on a second machine neither resets the first walk nor is judged from the middle of it.
// The list has to arrive in the server's execution order for any of this to hold;
// `actionStateEffects` builds it that way, sorted the way `compileActions` sorts
// `action.workflows`.
// 这条命令在这条记录上是不是什么都不会改。
//
// 严格相等,外加把 `null` 和 `undefined` 当同一件事 —— 一个契约里写 `null` 的字段在记录里
// 常常干脆不存在。不做跨类型的宽松比较:那个方向上的一次误判会藏起一条真的会改东西的命令,
// 而这里宁可多画一个按钮,也不能少画一个。
function writesNothing(
  action: ActionContract,
  record: DomainRecord | Record<string, unknown>,
): boolean {
  const writes = action.writeEffects ?? [];
  if (writes.length === 0) return false;
  return writes.every(write => {
    const current = (record as Record<string, unknown>)[write.field];
    if (current === null || current === undefined) return write.to === null || write.to === undefined;
    return current === write.to;
  });
}

export function availableCommands<T extends ActionContract>(
  actions: readonly T[],
  record: DomainRecord | Record<string, unknown> | null | undefined,
  machines: readonly StateMachineContract[],
  entities: readonly EntityContract[] = [],
): readonly T[] {
  if (!record) return actions;
  // 服务端逐行盖的那份名单，只要这一行带着它。
  //
  // `customActionsFor` 已经按 `_actions` 筛过一次 —— **但只在它拿到了记录的时候**。卡片那条
  // 路上它拿不到:`entity-list-view` 和 `entity-view-adapters` 都以
  // `customActionsFor(entity, undefined, permissions.actions)` 备好命令声明，再把每一行交给
  // 这个函数，而 `permissions.actions` 是**按实体**的一个答案，看不见任何关于这一行的事。
  //
  // 于是同一个产品的两种布局对同一条命令给出不同答案:表格行按行级名单收窄，卡片按实体级授权
  // 放行。一份验收把它记成了 blocker —— 技师在结果行上按下唯一可见的下一步，服务端答
  // `403 Role technician is not an approver for Result`。审批门、`ownerOnly` 的迁移、走不到
  // 的生命周期目标,这三样服务端都是逐行判的,而逐行的答案只在 `_actions` 里。
  //
  // 没有这个戳的记录照旧不筛(乐观更新、刚建出来还没回读的行):这仍然是一道只收窄、不发明条件
  // 的规则。
  const stamped = (record as { _actions?: unknown })._actions;
  const rowGrant = Array.isArray(stamped)
    ? new Set(stamped.filter((id): id is string => typeof id === 'string'))
    : null;
  return actions.filter(action => {
    if (rowGrant && !rowGrant.has(action.id)) return false;
    // The action's own availability rule, before its state effects. `showWhen: {field,
    // values}` is the only gate on a command that moves no state, which is exactly where
    // the `stateEffects` walk below has nothing to say: `operations-backoffice` declares
    // 转销售订单 available on an accepted quote and it rendered on every quote, because
    // this field reached neither the contract nor this function.
    if (!showWhenMatches(action.showWhen, record)) return false;
    const effects = action.stateEffects ?? [];
    // 不动状态的命令没有边可判 —— 导出、通知、只做跳转的工作流。但「不动状态」不等于
    // 「不动记录」:一条只写字段的命令有它自己的判据,而这里此前一律放行。
    //
    // 于是每一行同时画出「标记已付」和「取消已付」两个互斥命令,点了还看不出变化。写字段的
    // 那半边现在由 `writeEffects` 携带(见 `contract-commands.mjs` 的 `actionWriteEffects`):
    // 只有当这条命令做的事**全部**是写字面值、且每一个值都已经等于记录当前的值时,才收起它。
    // 一次什么都不会改的点击,和迁移到自己已经在的状态是同一回事,而后者早就被拒了。
    //
    // 拿不到 `writeEffects` 的命令(含 `$now`、混了 `create_record`、根本不写字段)照常放行:
    // 这仍然是一道只收窄、不发明条件的规则,和这个文件开头写下的立场一致。
    if (effects.length === 0) return !writesNothing(action, record);
    const walked = new Map<string, string>();
    return effects.every(effect => {
      const machine = lifecycleMachineFor(
        machines, String(action.entity ?? ''), effect.field, entities,
      );
      // Nothing to evaluate against. The server refuses this one and the static gate
      // names it; both are better than a command that silently vanishes.
      if (!machine) return true;
      const walkedValue = walked.get(machine.field);
      const value = walkedValue ?? (record as Record<string, unknown>)[machine.field];
      if (typeof value !== 'string') return true;
      if (!transitionIsLegal(machine, value, effect.to)) return false;
      walked.set(machine.field, effect.to);
      return true;
    });
  });
}

// A transition as a surface actually drew it. `useTransitions` returns the record's
// outgoing edges each marked with whether this actor may take it, and `LifecycleStepper`
// renders the refused ones as unclickable -- so `allowed: false` is a state the reader
// can see and cannot reach.
export type DrawnTransition = Pick<TransitionContract, 'to'> & { readonly allowed?: boolean };

// The commands left after removing the ones the lifecycle stepper on this same surface
// already offers.
//
// The delivered catalogue drew `[Archive, Archive]` on a published product, `[Publish,
// Publish]` on a draft and `[Restore, Publish]` on an archived one -- every state offering
// its one real move twice, once as a stepper pill and once as a custom command bound to a
// workflow whose only step was that transition. Nothing was broken: both controls worked,
// both reached the same state, and the static gate had no complaint because both were
// legal. It just read as two different things to do.
//
// Semantics, not labels. `[Restore, Publish]` is the pair that makes this concrete: two
// different words, one edge (`Archived -> Published`), and a label comparison would have
// kept both while dropping the honestly-named duplicates. So the test is the effect --
// same column, same target state -- and a command survives it unless *every* effect it
// declares is matched.
//
// Three things keep this from deleting a real control:
//
//   - `stateOnly`. A command that also creates a record, writes another field or
//     navigates is not the pill beside it however its state move lines up. `wf-accept-quote`
//     is `[set_state -> Accepted, create_record CustomOrder]`; hiding it because a pill
//     reaches `Accepted` would silently remove the only control that makes the order.
//   - `allowed !== false`. A pill this actor may not take is not an alternative route.
//     The two go through different server checks -- `transition` enforces the role's
//     transition permissions, `action` does not -- so a role that may run the command and
//     not the transition keeps its button.
//   - the machine. Only effects on the column the stepper is driving can be duplicates of
//     it; a command that also moves a second machine is left alone.
//
// The stepper's list is passed in rather than recomputed because the question is what this
// surface *drew*. A dialog that withholds the stepper from a read-only role passes `[]`
// here and every command stays, which is the whole of the rule: nothing is hidden except
// behind something visible.
export function withoutDrawnTransitions<T extends ActionContract>(
  actions: readonly T[],
  drawn: readonly DrawnTransition[],
  machine: StateMachineContract | null | undefined,
): readonly T[] {
  if (!machine) return actions;
  const reachable = new Set(drawn.filter(transition => transition.allowed !== false)
    .map(transition => transition.to));
  if (reachable.size === 0) return actions;
  return actions.filter(action => {
    if (action.stateOnly !== true) return true;
    // Exactly one move, because a pill is exactly one edge. A command walking
    // `Draft -> Review -> Published` matched both pills on a surface that drew both and
    // vanished -- deleting the only control that performs the walk in one click, on the
    // reasoning that two clicks elsewhere reach the same place. Two clicks are not this
    // control.
    const effects = action.stateEffects ?? [];
    if (effects.length !== 1) return true;
    const [effect] = effects;
    return !(effect.field === machine.field && reachable.has(effect.to));
  });
}

// 同一个词，两个按钮。
//
// 上面那条减法只拿掉「整个工作流就是这一步状态移动」的命令（`stateOnly`），理由写在
// `types.ts` 里：一个还顺手写别的字段的命令，跟旁边那颗药丸不是同一个操作。语义上对，读者那
// 边不对——一张交付出去的合同审批看板，每张卡上都是「业务方提交 · 编辑」一行，下面再一个
// 「业务方提交」。四张卡，四对。两个控件写着同一个词，人分不出该按哪一个。
//
// 所以这条减法按**标签**来，不按语义：药丸和命令的字面完全相同、且走的是同一条边时，去掉
// 药丸留下命令。留命令而不是留药丸，是因为它做得更多——药丸只改状态，会把工作流那半悄悄跳过。
// 字面不同的两个控件仍然都画（`types.ts` 那句话继续成立）：不同的词就是不同的承诺，读者能分。
//
// `labelOf` 由调用方传进来：药丸的字面是 `@/business` 的 `transitionLabel` 算的（`label` 为空
// 或等于目标状态时回落到状态名），而这个文件只 import 类型，不能去碰 `@/contract`。
export function withoutSupersededTransitions<T extends DrawnTransition>(
  drawn: readonly T[],
  actions: readonly ActionContract[],
  machine: StateMachineContract | null | undefined,
  labelOf: (step: T) => string,
): readonly T[] {
  if (!machine) return drawn;
  const named = new Set<string>();
  // 命令走到这个状态、**并且还做了别的事**（建记录、审批门、盖字段、通知）：那条边上的药丸
  // 不论叫什么都是一条丢东西的近路。实测一份企业管理台：报价上的「生成采购订单」画了两次——
  // 药丸和命令字面相同，可 `entity-list-view` 没接这条减法，两个都在；按到药丸的那次，报价
  // 推进到「已生成采购订单」，采购模块里一条订单也没有。按标签减只救得了同名的那一对；
  // 「确认入职」旁边的「录用建档」（`set_state` + `create_record Employee`）字面不同，
  // 药丸照样把建档那半跳过。所以边被非 `stateOnly` 的命令盖住的，一律去药丸留命令。
  // `stateOnly` 的命令仍按字面：它和药丸做的是同一件事，留哪个都不丢，`withoutDrawnTransitions`
  // 那一头会把命令收起来。
  const covered = new Set<string>();
  for (const action of actions) {
    const label = String(action.label ?? '').trim();
    for (const effect of action.stateEffects ?? []) {
      if (effect.field !== machine.field) continue;
      if (label !== '') named.add(`${label}\u0000${effect.to}`);
      if (action.stateOnly !== true) covered.add(effect.to);
    }
  }
  if (named.size === 0 && covered.size === 0) return drawn;
  return drawn.filter(step => !covered.has(step.to)
    && !named.has(`${String(labelOf(step) ?? '').trim()}\u0000${step.to}`));
}

// The transitions to draw *on one record*, when the surface has many records and hooks
// are not available per row.
//
// `useTransitions` in `@/business` answers the same question and is a hook, so it can be
// called once per surface and never once per card. A board's whole subject is the
// lifecycle and its cards are the records, so the one surface that most needs this
// answer is the one that cannot ask for it. This is that function's body with the
// permission list passed in rather than read from a hook -- same filter on `from`, same
// four-name grant match as `recordTransitionAllowed` on the server, same rule that a
// refused step is returned marked rather than dropped.
//
// `from` carrying `*` is honoured here and is not in `useTransitions`: `transitionIsLegal`
// above already treats it as the wildcard the server treats it as, and a machine that
// declares one had every step withheld on this surface while the server accepted them.
export function recordTransitions(
  machine: StateMachineContract | null | undefined,
  record: DomainRecord | Record<string, unknown> | null | undefined,
  allowedTargets: readonly string[] | true,
): readonly (TransitionContract & { readonly allowed: boolean })[] {
  if (!machine || !machine.lifecycle || !record) return [];
  const current = (record as Record<string, unknown>)[machine.field];
  if (typeof current !== 'string') return [];
  return machine.transitions
    .filter(transition => transition.to !== current
      && (transition.from.includes('*') || transition.from.includes(current)))
    .map(transition => ({
      ...transition,
      allowed: allowedTargets === true
        || [transition.id, transition.label, transition.action, transition.to]
          .some(name => typeof name === 'string' && name.length > 0 && allowedTargets.includes(name)),
    }));
}
