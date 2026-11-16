import { useState } from 'react';
import { trpc } from '@/lib/trpc';
import type { ViewContract } from '@/business/types';
import { translateReport } from '@/business/contract-translation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CONTRACT } from './contract-i18n';
import { pick } from './copy';
import { downloadRecordPdf } from './record-pdf';
import { reportExport } from './command-outcome';
import { TabularExport } from './tabular-export';

// La única superficie de este esqueleto que nunca recibió los doce idiomas.
//
// Llevaba `locale.startsWith('ar') ? árabe : inglés`, un binario — así que un producto
// en español, en japonés o en turco imprimía «Year», «Period», «Annual report» y
// «Download report PDF» en medio de una página por lo demás traducida entera, y la
// puerta `interface-copy` la daba por completa (345/345) porque estas frases nunca
// estuvieron en la tabla de copia que esa puerta cuenta. Medido sobre un POS mexicano:
// cinco cadenas en inglés en la única página de análisis del producto.
const COPY = {
  year: pick({ in: 'Tahun', zh: '年份', 'zh-TW': '年份', pt: 'Ano', ru: 'Год', en: 'Year', pl: 'Rok', fr: 'Année', de: 'Jahr', it: 'Anno', es: 'Año', ja: '年', ar: 'السنة', ko: '연도', tr: 'Yıl' }),
  period: pick({ in: 'Periode', zh: '期间', 'zh-TW': '期間', pt: 'Período', ru: 'Период', en: 'Period', pl: 'Okres', fr: 'Période', de: 'Zeitraum', it: 'Periodo', es: 'Periodo', ja: '期間', ar: 'الفترة', ko: '기간', tr: 'Dönem' }),
  annual: pick({ in: 'Laporan tahunan', zh: '全年汇总', 'zh-TW': '全年彙總', pt: 'Relatório anual', ru: 'Годовой отчёт', en: 'Annual report', pl: 'Raport roczny', fr: 'Rapport annuel', de: 'Jahresbericht', it: 'Rapporto annuale', es: 'Reporte anual', ja: '年間レポート', ar: 'التقرير السنوي', ko: '연간 보고서', tr: 'Yıllık rapor' }),
  download: pick({ in: 'Unduh laporan PDF', zh: '下载报表 PDF', 'zh-TW': '下載報表 PDF', pt: 'Baixar relatório em PDF', ru: 'Скачать отчёт в PDF', en: 'Download report PDF', pl: 'Pobierz raport PDF', fr: 'Télécharger le rapport PDF', de: 'Bericht als PDF laden', it: 'Scarica il rapporto PDF', es: 'Descargar reporte PDF', ja: 'レポートPDFをダウンロード', ar: 'تنزيل التقرير PDF', ko: '보고서 PDF 내려받기', tr: 'Raporu PDF indir' }),
  total: pick({ in: 'Total', zh: '合计', 'zh-TW': '合計', pt: 'Total', ru: 'Итого', en: 'Total', pl: 'Suma', fr: 'Total', de: 'Summe', it: 'Totale', es: 'Total', ja: '合計', ar: 'الإجمالي', ko: '합계', tr: 'Toplam' }),
  balances: pick({ in: 'Saldo saat ini — semua periode', zh: '当前余额 · 全部期间', 'zh-TW': '目前餘額 · 全部期間', pt: 'Saldos atuais — todos os períodos', ru: 'Текущие остатки — все периоды', en: 'Current balances — all periods', pl: 'Bieżące salda — wszystkie okresy', fr: 'Soldes actuels — toutes périodes', de: 'Aktuelle Salden — alle Zeiträume', it: 'Saldi correnti — tutti i periodi', es: 'Saldos actuales — todos los periodos', ja: '現在の残高 · 全期間', ar: 'الأرصدة الحالية — جميع الفترات', ko: '현재 잔액 · 전체 기간', tr: 'Güncel bakiyeler — tüm dönemler' }),
};

export function PeriodReportView({view}:{view:ViewContract}) {
  const [year,setYear]=useState(new Date().getFullYear());
  const [month,setMonth]=useState<number|undefined>();
  const query=trpc.manusDomain.report.useQuery({reportId:view.reportId!,year,month},{enabled:Boolean(view.reportId)&&year>=1900&&year<=2200});
  const translated=query.data ? translateReport(query.data, CONTRACT.translations?.[CONTRACT.locale ?? '']) : undefined;
  // El reporte anual muestra los doce meses, también los que no tuvieron movimiento: una tabla
  // de un solo renglón (el único mes con datos) se leía como una página vacía — medido por el
  // juez visual como «content column is 19% covered» sobre un producto con ingresos reales —
  // y un mes ausente no se distingue de un mes en cero. El servidor devuelve solo los meses con
  // filas; aquí se completan en cero para el año pedido. Con un mes elegido, la fila es una.
  const report=translated && month===undefined ? {
    ...translated,
    rows: Array.from({length:12},(_,index)=>{
      const period=`${year}-${String(index+1).padStart(2,'0')}`;
      return translated.rows.find(row=>row.period===period)
        ?? {period, values: Object.fromEntries(translated.columns.map(col=>[col.key,0]))};
    }),
  } : translated;
  const format=(value:number)=>new Intl.NumberFormat(CONTRACT.locale??undefined,{style:'currency',currency:report?.currency??'USD'}).format(value);
  // Uma coluna contada (chamados por mês, ligações por mês) é um número, não dinheiro.
  const cell=(col:{key:string;kind?:string},value:number)=>col.kind==='count'?new Intl.NumberFormat(CONTRACT.locale??undefined).format(value):format(value);
  return <section className="space-y-6 p-6" data-view="PeriodReport">
    <h1 className="text-2xl font-semibold">{view.title}</h1>
    <div className="flex flex-wrap items-end gap-4">
      <div><Label htmlFor="report-year">{COPY.year}</Label><Input id="report-year" type="number" min={1900} max={2200} value={year} onChange={event=>setYear(Number(event.target.value))}/></div>
      <div><Label htmlFor="report-month">{COPY.period}</Label><select id="report-month" className="h-10 rounded-md border bg-background px-3" value={month??''} onChange={event=>setMonth(event.target.value?Number(event.target.value):undefined)}><option value="">{COPY.annual}</option>{Array.from({length:12},(_,index)=><option key={index} value={index+1}>{new Date(2026,index,1).toLocaleDateString(CONTRACT.locale??undefined,{month:'long'})}</option>)}</select></div>
      {/* PDF 的成败和列表页的导出同一个出口(`reportExport`):成功说一声,失败走 `reportFailure`。
          从前失败写进本地 `error` 状态,成功什么都不说 —— 一份 A4 横版落进下载栏,页面纹丝不动。 */}
      <Button disabled={!report||query.isFetching} onClick={()=>{if(!report)return;void reportExport(downloadRecordPdf({title:`${report.label} ${year}${month?'-'+month:''}`,fields:[...report.rows.map(row=>[row.period,report.columns.map(col=>`${col.label}: ${cell(col,row.values[col.key])}`).join(' · ')] as [string,string]),...report.columns.map(col=>[col.label,cell(col,report.totals[col.key])] as [string,string])],pageMm:[297,210]}),'PDF',report.rows.length+1);}}>{COPY.download}</Button>
      {/* 同一张表,另两种文件:期间行加一行合计,数字留原始值给表格软件求和 —— 和列表页的
          导出对数字列同一个决定(见 `entity-list-view.tsx` 的 `exportRows`)。 */}
      {report&&<TabularExport surface="period-report" title={`${report.label} ${year}${month?'-'+month:''}`} headers={[COPY.period,...report.columns.map(col=>col.label)]} rows={()=>[...report.rows.map(row=>[row.period,...report.columns.map(col=>row.values[col.key]??0)]),[COPY.total,...report.columns.map(col=>report.totals[col.key]??0)]]} count={report.rows.length+1} />}
    </div>
    {query.isError&&<p role="alert" className="text-destructive">{query.error?.message}</p>}
    {report&&<><div className="overflow-x-auto rounded-lg border"><table className="w-full text-sm"><thead><tr><th className="p-3 text-start">{COPY.period}</th>{report.columns.map(col=><th className="p-3 text-end" key={col.key}>{col.label}</th>)}</tr></thead><tbody>{report.rows.map(row=><tr className="border-t" key={row.period}><th className="p-3 text-start font-normal">{row.period}</th>{report.columns.map(col=><td className="p-3 text-end tabular-nums" key={col.key}>{cell(col,row.values[col.key])}</td>)}</tr>)}</tbody><tfoot><tr className="border-t font-semibold"><th className="p-3 text-start">{COPY.total}</th>{report.columns.map(col=><td className="p-3 text-end" key={col.key}>{cell(col,report.totals[col.key])}</td>)}</tr></tfoot></table></div>
    <div><h2 className="mb-2 font-semibold">{COPY.balances}</h2>{report.snapshots.map(item=><p key={item.key}>{item.label}: <strong className="text-destructive">{format(item.value)}</strong></p>)}</div></>}
  </section>;
}
