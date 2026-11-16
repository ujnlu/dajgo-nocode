/**
 * 用户可见的文案里印出内部标识 —— D2.2 / D8.6 那两条(0.3 与 0.5)。
 *
 * 「活动流 / 通知 / 历史」这三个表面共同的毛病是同一个:存进库里的那个字符串被原样拼进给人读的
 * 一句话。三个成因各自修过一次,而修法都是**在渲染前过一道解析器**:
 *
 *   - 操作者:`record-detail-dialog.tsx` 的 `actorName`(`staff-admin` → `Staff admin`,
 *     不透明的 `account:Staff:7` 一个字都不印)。活动流与历史两处共用它。
 *   - 动作:同文件的 `historyLabel`(`transition:` / `approval:` 两个前缀之后才是人话,
 *     契约的 `actions[].label` 是第一手答案)。
 *   - 关联:`field-render.tsx` 按 `relationEntity` 收标签索引,导出侧走 `useRelationResolver`。
 *
 * 这道门是第四处,守的是**状态**那一侧,也是这一族里唯一还在原样打印的那一处:
 * `record-notifications.ts` 把 `stateOf()` 读回来的值直接拼进通知正文,于是手机上弹出来的是
 * `订单 · SO-0007  当前状态: pending_dispatch`。
 *
 * 为什么状态这一侧比另外三侧更该守:通知是**唯一**一个读者在产品之外读到的表面。屏幕上的
 * `pending_dispatch` 旁边至少还有一整页的上下文,而一条推送弹出来的时候读者手边什么都没有,
 * 那个词认不出来就是认不出来。
 *
 * ---------------------------------------------------------------------------------------
 * 判据:一个印给人看的状态词,必须先过 `optionLabel` 或 `stateLabel`。
 *
 * 这两个名字不是挑的,是 `business/records.ts` 自己定的分工,而且它把「什么时候用哪一个」写成了
 * 一条可判定的规则(第 1196–1204 行):**实体和字段在手上就用 `optionLabel`**,因为一个包自己
 * 写的 `optionLabels` 排在任何词表之前;两者不在手上(状态药丸的八个调用点里有四个、看板列头)
 * 才退到 `stateLabel`。所以这道门问的不是「有没有调某个函数」,而是「这一处知不知道自己在印哪个
 * 字段」——知道却走了 `stateLabel` 同样是缺陷,那段注释记着实测:`Caja.estado` 把 `Pendiente`
 * 改称「Pendiente de apertura」,于是采购页的同一个值被贴上了收银台起的名字,两个契约都对,
 * 是那次查找错了。
 *
 * 三条都不能自动补,理由同一个:认不出来的状态**不许编**。`optionLabel` 最后落回
 * `stateLabel(value)`,而那一层只把 slug 读通顺(`pending_dispatch` → `Pending dispatch`),
 * 不替产品发明「待派送」。这是整个仓库的同一条规矩 —— `historyLabel` 的注释写着「认不出来的
 * 仍然原样印」,`actorName` 对不透明标识返回 `null`。一道门若替产品选词,它拦下的那个假问题
 * 会换成一个更贵的真问题。
 */

/** 印给人看的状态词必须先过的那两道解析器。见上:知道字段用前者,不知道才用后者。 */
export const STATE_RESOLVERS = ['optionLabel', 'stateLabel'];

/**
 * 一处会把值送到读者眼前的调用 —— 通知构造器与它的正文。
 *
 * `new Notification(title, { body })` 两个位置都印在系统通知里,所以两个位置都要查。
 */
const NOTIFICATION_CALL = /new Notification\(([^;]*?)\)\s*;/gsu;

/** `${...}` 里插进去的那个表达式。 */
const INTERPOLATIONS = /\$\{([^}]*)\}/gu;

/**
 * 一个模板串里插值的那些表达式,原样返回(不含 `${}`)。
 *
 * 只看插值:模板串里的字面量部分是文案,不可能是一个内部标识。
 */
export function interpolatedExpressions(source) {
  return [...String(source ?? '').matchAll(INTERPOLATIONS)].map(match => match[1].trim());
}

/**
 * 一个表达式读的是不是「原始状态值」。
 *
 * `state` / `row.state` / `record[machine.field]` 这一族是 `stateOf()` 的返回值本身,而
 * `stateWord(...)` / `optionLabel(...)` / `stateLabel(...)` 是过了解析器之后的词。
 */
export function readsRawState(expression) {
  const text = String(expression ?? '').trim();
  if (text === '') return false;
  // 已经过了解析器 —— 无论包在哪一层,只要这一句里出现了解析器的名字就算解析过。
  if (STATE_RESOLVERS.some(name => text.includes(`${name}(`))) return false;
  // 本文件把那一道包成了 `stateWord`,它自己就是解析器的调用点。
  if (text.includes('stateWord(')) return false;
  // 原始状态那一族:裸的 `state`、`row.state`,以及直接从记录里按状态字段取值。
  return /^(state|[A-Za-z_$][\w$]*\.state)$/u.test(text)
    || /\[\s*machine\.field\s*\]/u.test(text)
    || /^stateOf\(/u.test(text);
}

/**
 * 通知里印出没解析过的状态值。
 *
 * `source` 是 `record-notifications.ts` 的全文。返回问题数组,空数组表示这一处是干净的。
 */
export function notificationStateProblems(source) {
  const problems = [];
  const text = String(source ?? '');
  for (const call of text.matchAll(NOTIFICATION_CALL)) {
    const args = call[1];
    for (const expression of interpolatedExpressions(args)) {
      if (!readsRawState(expression)) continue;
      problems.push({
        where: 'new Notification(...)',
        expression,
        what: 'a push notification prints the stored state value instead of the product\'s own word',
        detail: `\`${expression}\` reaches the notification body unresolved, so a reader whose `
          + 'record moved gets `Now in: pending_dispatch` — a word only the database reads. A '
          + 'notification is the one surface read *outside* the product: on screen an '
          + 'unreadable state at least sits beside a page of context, and in a push there is '
          + `none. Route it through \`${STATE_RESOLVERS[0]}(entity, field, state)\` — both are `
          + 'in hand here (`row.entity` and `machine.field`), and a pack\'s own `optionLabels` '
          + `outrank any vocabulary, which is why it is not \`${STATE_RESOLVERS[1]}\`: that one `
          + 'searches every entity for a label and is the wrong answer when the field is known '
          + '(measured: `Caja.estado` renaming `Pendiente` put the till\'s word on the '
          + 'purchases page). Nothing is invented for a state nobody labelled — `optionLabel` '
          + 'falls back to reading the slug, which is the same restraint `historyLabel` and '
          + '`actorName` already hold.',
      });
    }
  }
  return problems;
}
