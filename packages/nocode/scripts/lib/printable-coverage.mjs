// 「请求要把一条记录变成一份可打印的东西,契约里有没有一张版式」。
//
// 列表级的导出渲染器出厂就有 —— 每张 EntityList 都带 导出 CSV / 导出 Excel / 导出 PDF,
// 轮次文档里多次记着「渲染器出厂就有」并给到 0.85–1.0。缺的是另一半:**单张记录的排版**
// —— 报价单、合同、收据、发票、证书、标签、工单、结算单。它由 `documents` 声明
// (`RecordDocumentActions` 读每张版式的 `entity`,在那条记录自己的面上列出来),
// 而整页报告由 `reports` + 一个 `systemResource: "report"` 的视图声明。
//
// 代价量得到:180 份轮次文档的扣分行里「导出」出现 21 次,其中反复出现的一类是
// 「PDF 是**列表级导出**,能带走参数与结果,但不是单张带 logo 的排版报价单」(D1 0.3)、
// 「报告页是图表,无整页 PDF」(D1 0.7)。两处都不是实现缺失,是没人声明。
//
// 触发面:98 份语料里 18 份点名了单据类产物(生成/导出/下载/打印 + 报价单/合同/收据/
// 发票/证书/标签/工单/结算单/检验报告)。report-only:请求真的只要列表导出时,
// 这条不该拦任何东西。
const PRINTABLE = /(生成|导出|下载|打印|出具)[^。；\n]{0,14}(报价单|合同|收据|回执|凭证|发票|证书|证明|标签|工单|派工单|保单|结算单|对账单|装箱单|检验报告|巡检报告|报告\s*PDF|PDF\s*报告|PDF\/A)/u;
const PRINTABLE_NOUN_FIRST = /(报价单|合同|收据|回执|凭证|发票|证书|证明|标签|工单|保单|结算单|对账单|装箱单)[^。；\n]{0,10}(PDF|打印|下载|导出)/u;
// 否定句同样不是需求：「不自动执行银行付款、自动生成完整会计总账或巴西税务发票」在 PT COMEX
// 的 §1.5 里，句首那个「不」管到句尾，而只认「不做/不提供」的词表读不出来。
const OUT_OF_SCOPE = /(不做|不实现|不提供|暂不|后续|二期|三期|不纳入|out of scope|不(?:自动|再|另)?(?:执行|生成|建设|负责|支持|管理|采集|开放|承担|替代))/u;

export function printableCoverage(request, payload) {
  const asked = String(request ?? '').split(/\r?\n/u)
    .map(line => line.trim())
    .filter(line => (PRINTABLE.test(line) || PRINTABLE_NOUN_FIRST.test(line)) && !OUT_OF_SCOPE.test(line));
  if (asked.length === 0) return null;
  const app = payload?.app ?? payload ?? {};
  const documents = Array.isArray(app.documents) ? app.documents : [];
  const reports = Array.isArray(app.reports) ? app.reports : [];
  const entities = (Array.isArray(app.entities) ? app.entities : []).map(entity => entity?.name).filter(Boolean);
  return { asked, documents: documents.length, reports: reports.length, entities };
}

export function printableGapFinding(request, payload) {
  const coverage = printableCoverage(request, payload);
  if (!coverage) return null;
  if (coverage.documents > 0 || coverage.reports > 0) return null;
  if (coverage.entities.length === 0) return null;
  return {
    severity: 'warn',
    code: 'NOCODE_PRINTABLE_UNDECLARED',
    detail: `请求有 ${coverage.asked.length} 句点名了「把一条记录变成一份单据」，而这份 payload 的 `
      + '`documents` 与 `reports` 都是空的。列表页的 导出 CSV / Excel / PDF 是渲染器出厂就有的，'
      + '它带走的是**一页表格**；请求要的那份东西是**一条记录的排版**，两者不能互相顶替。',
    asked: coverage.asked.slice(0, 6),
    ...(coverage.asked.length > 6 ? { andMore: coverage.asked.length - 6 } : {}),
    fix: '每一种单据写一条 `documents`：`{ "id": "receipt", "entity": "<实体>", "label": "收据", '
      + '"kind": "receipt", "fields": [{ "label": "金额", "field": "amount", "currency": "BRL" }], '
      + '"summary": [{ "label": "说明", "field": "note" }] }` —— `summary` 是**行的列表**，'
      + '写成一句字符串时渲染器 500。没有任何视图需要点名它：`RecordDocumentActions` 会在 '
      + '`entity` 匹配的那条记录自己的面上把它列出来。整页报告用 `reports` 加一个 '
      + '`systemResource: "report"` 的视图。',
    doNot: '不要用列表的「导出 PDF」去顶一张报价单：验收会逐字看有没有抬头、单号、逐行金额与合计。'
      + '请求真的只要列表导出时，这条是 report-only，不做就是对的。',
  };
}
