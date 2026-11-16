// 请求要「系统自动算出来」的钱,而契约把它留成了一个人手填的数字。
//
// 实测:一份停车场产品的 `amountDue` 是普通 `number` 列,评审记的是「停车费用未自动计算,
// `amountDue` 需手填」;同一形状在报价毛利、佣金 VAT、利润率、绩效奖金上各出现一次。
// 手填的金额不是「少了个便利功能」——它让这条业务规则**根本不存在**:任何人都能把
// 应付款写成任意数,而产品对此没有意见。
//
// 求值器早就在(`formula` / `rollup` / `derived`,见 `manus-domain/types.ts` 与
// `rollup-fields.ts`),缺的从来不是运行时,是**没有人在 derive 时把这些列声明成算出来的**。
// 这道门问的就是这一句:请求说了「自动计算金额」,而整个 payload 一条计算列都没有。
//
// 标定(20 份 PRD 盲测段):命中 7/20 —— `01` 剩余余额、`04` 毛利、`08` 佣金与 VAT、
// `10` 利润率、`12` 折扣与到期日、`13` 按车型与时长的停车费、`16` 绩效与奖金。
// 逐条读过,7/7 都是真需求,0 误报。
//
// 判据要求「自动」「计算」「金额」三类词**同句**出现。少一类都不行:
//   - 只有「金额」→ 每份 PRD 都有钱,会命中 20/20
//   - 只有「计算」→ 「计算工期」不是钱
//   - 只有「自动」→ 「自动发送邮件」与金额无关
const AUTO = /(自动|系统|按.{0,8}(规则|费率|单价|公式)|根据.{0,10}(计算|核算))/;
const CALC = /(计算|核算|算出|结算|求和|汇总|累计|calculate|compute)/;
const MONEY = /(金额|费用|费率|价格|总价|单价|合计|总额|应付|应收|折扣|税|佣金|工资|薪酬|余额|amount|price|total|fee|cost)/;

/** 请求里那些「自动算钱」的句子。 */
export function computedAmountSentences(request) {
  return String(request || '')
    .split(/[\n。；;]/)
    .map(sentence => sentence.trim())
    .filter(sentence => AUTO.test(sentence) && CALC.test(sentence) && MONEY.test(sentence));
}

const fieldsOf = entity => (Array.isArray(entity?.fields) ? entity.fields : []);

/** 一个字段是不是「产品自己算出来的」。三种拼法都认——少认一种就会误报。 */
export function isComputedField(field) {
  const type = String(field?.type ?? '').toLowerCase();
  if (type === 'formula' || type === 'rollup') return true;
  if (field?.derived === true) return true;
  if (String(field?.formula ?? field?.formulaExpression ?? '').trim() !== '') return true;
  return field?.rollup != null && typeof field.rollup === 'object';
}

export const COMPUTED_AMOUNT_CODE = 'NOCODE_COMPUTED_AMOUNT_MISSING';
export const COMPUTED_AMOUNT_ESCAPE_FLAG = '--allow-hand-entered-amounts';

export function computedAmountFinding(request, payload, { allowHandEnteredAmounts = false } = {}) {
  const sentences = computedAmountSentences(request);
  if (!sentences.length || allowHandEnteredAmounts) return null;
  const entities = Array.isArray(payload?.entities) ? payload.entities : [];
  const computed = entities.flatMap(entity => fieldsOf(entity)
    .filter(isComputedField)
    .map(field => `${entity?.name ?? '?'}.${field?.name ?? '?'}`));
  // 门槛是「一条都没有」。哪一列该算是业务判断,这道门不替作者做;
  // 但「一条都没有」不是业务判断,那是这条规则整个缺席。
  if (computed.length) return null;
  return {
    severity: 'block',
    code: COMPUTED_AMOUNT_CODE,
    detail: `请求有 ${sentences.length} 句要求系统自动算出金额,而这份 payload 的 `
      + `${entities.length} 个实体里没有任何一列声明为算出来的`
      + '(`formula` / `rollup` / `derived` 都没有)。',
    why: '一个手填的金额不是「少了个便利功能」,它让这条业务规则根本不存在:任何人都可以把'
      + '应付款写成任意数,产品对此没有意见。一份交付出去的停车场产品把 `amountDue` 留成'
      + '普通数字列,评审记的是「停车费用未自动计算,需手填」;报价毛利、佣金与 VAT、'
      + '利润率、绩效奖金各出现过同一形状。求值器一直都在,缺的是 derive 时没人把这些列'
      + '声明成算出来的。',
    fix: '把这些金额列声明成产品自己算的:同一条记录内部用 `formula`(如 `单价 * 数量 - 折扣`),'
      + '跨实体求和用 `rollup`(`{entity, via, aggregate, field}`)。声明之后表单不再问这一列,'
      + '读时计算。若这个产品确实要求人工录入金额(例如照抄一张外部票据),'
      + `用 \`${COMPUTED_AMOUNT_ESCAPE_FLAG}\` 重跑,把它记成一个**决定**。`
      + '不要为了过这道门给无关实体加一列汇总 —— 那是绕过,不是实现。',
    requestedComputations: sentences.slice(0, 4).map(sentence => sentence.slice(0, 80)),
  };
}
