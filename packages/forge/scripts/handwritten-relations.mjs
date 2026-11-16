// 一个字段在手填另一个实体的名字。
//
// 「将患者、订单、付款、收据、供应商与报告绑定到同一交易记录,避免当前各模块各自手填、无法
// 对账」—— 一份医疗实验室交付的验收意见,同一份评审在另一条上把它的后果读了出来:「本次无法
// 从一个业务记录完成到最终财务核对,跨页需要大量重新选择和手填」,以及「JUDGE-PAY-901 只能在
// 付款与日历读取,后续页面没有承接该记录的明确下一步」。
//
// 缺的不是渲染器的能力:详情页和详情弹窗都画 `RelatedRecords`,一条记录的上下游只要**在契约
// 里连着**就走得到。断的是契约本身 —— 收据上的「患者」是一个 `text`,不是一个指向 `Patient`
// 的关系,于是那条收据和那个患者之间没有任何一个系统看得见的连接:列表连不上、详情走不过去、
// 对账对不了,而每一道静态门都是绿的,因为一个 `text` 字段完全合法。
//
// 判据只认一种形状,因为只有这一种是机器能确证的:**这个字段的名字或标签里,写着另一个实体的
// 名字**。`Receipt.patientName`、`SalesOrder.customer「客户」`、`DiningTable.reservationNo
// 「关联预约」` —— 作者已经说出了它指向谁,只是用了错的类型。
//
// 语料标定(416 个包,10,099 个字段):命中 **29 个,0.29%**,分布在 11 个包里。抽样里
// `SalesOrder.customer -> Customer`、`Assignment.student「反馈学员」-> Student`、
// `DiningTable.reservationNo「关联预约」-> Reservation`、`SalesOrder.sourceQuote「来源报价」
// -> Quote` 都是真的;`AuditLog.resource -> Resource`(日志记的是资源**类型名**)和
// `OnboardingTask.ownerRole -> Position` 是噪声。约三分之二真阳性,而基数低到不会淹没报告。
//
// 所以是**报告,不是闸门**。一个字段确实可以有意存别人的名字(审计日志、快照、导入原文),
// 而把那种情况判成失败会让一份合法的载荷过不去 —— 这是 `capability-coverage` 和
// `REQUEST_GAP` 已经踩过两次的那条线。报在 `derive` 阶段是因为那是它还能被一个键改掉的时刻:
// scaffold 之后同一句话要付一次 `redomain`。

const RELATIONAL = field => field?.relationEntity ?? field?.relation?.entity ?? null;

// 只看这两种。一个 `number`/`date`/`status` 字段名里带实体名是另一回事(数量、日期、状态),
// 而手填一个名字用的一定是文本。
const TEXTUAL = new Set(['text', 'longText']);

// 一个实体名要多长才值得拿去匹配。
//
// 三个字母的实体名(`Bed`、`Tag`、`Job`)会在半个语料里撞上无关字段 —— `budget` 里有 `bed`。
// 四是标定出来的:降到三,命中从 29 涨到 200 以上,新增的几乎全是子串巧合。
const MIN_NAME_LENGTH = 4;

// 中文标签按整词匹配,两个字就够:`预约`、`患者`、`床位` 都是两个字,而它们出现在另一个字段的
// 标签里几乎总是在说同一件事。拉丁标签不走这条(它们和 `name` 一样会撞),只走上面的实体名。
const NON_ASCII = /[^\x00-\x7F]/u;

/**
 * 每一处「本该是关系、写成了文本」的字段。
 *
 * `[{ entity, field, label, target }]`,按声明序。空数组是常态。
 */
export function handwrittenRelations(entities) {
  const list = Array.isArray(entities) ? entities.filter(entity => entity?.name) : [];
  if (list.length < 2) return [];
  const found = [];
  for (const entity of list) {
    // 这个实体已经指向的目标不再报:作者既然连了一条,同一个目标上的第二个文本字段多半是
    // 有意的冗余(下单时的联系人姓名、快照)。
    const already = new Set((entity.fields ?? []).map(RELATIONAL).filter(Boolean));
    for (const field of entity.fields ?? []) {
      if (RELATIONAL(field) || !TEXTUAL.has(field?.type)) continue;
      const haystack = `${field.name ?? ''} ${field.label ?? ''}`.toLowerCase();
      const target = list.find(candidate => {
        if (candidate === entity || already.has(candidate.name)) return false;
        if (candidate.name.length >= MIN_NAME_LENGTH
          && haystack.includes(candidate.name.toLowerCase())) return true;
        const label = String(candidate.label ?? '').trim();
        return label.length >= 2 && NON_ASCII.test(label) && haystack.includes(label.toLowerCase());
      });
      if (target) {
        found.push({
          entity: entity.name,
          field: field.name,
          label: field.label ?? field.name,
          target: target.name,
        });
      }
    }
  }
  return found;
}
