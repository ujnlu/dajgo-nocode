// 聚合面的「导出 CSV / 导出 Excel」——一对按钮，三个面共用。
//
// 列表页早就有三件套(CSV / Excel / PDF,见 `entity-list-view.tsx`),而首页、图表页和
// 期间报表一个导出按钮都没有 —— 期间报表只有 PDF。读者在图表上看到「按状态计数」的六根
// 柱子,想把那六个数放进自己的表格里,唯一的办法是往下翻到内嵌列表,导出全部记录,再自己
// 重新汇总一遍。聚合面正在汇总的那份数据本身才是它该交出去的文件。
//
// 与列表同一条路:`buildCsv` / `downloadCsv` 与 `downloadXlsx`(后者在没选 `export.xlsx`
// 能力的产品里被 `render-app.mjs` 换成不依赖 SheetJS 的桩,导入路径不变),同一组
// `data-*` 标记(`smoke.mjs` 的 `EXPORT_BUTTONS` 按 `data-export-capability` 找按钮),
// 成功与失败同一个出口(`reportExport`)。行由调用方给:图表给桶,报表给期间行加合计行,
// 首页给它正在汇总的那批记录 —— 这个文件不知道行是什么,只负责把它们变成文件并说一声。
//
// 没有 `disabled`:导出中用 `aria-busy` 和文案表达。浏览器审计等一个可交互元素,
// `disabled` 的按钮它等不到,五秒后整页作废(见 `disabled-control-kills-browser-audit`)。
import { useState } from 'react';
import { Download } from 'lucide-react';
import { CONTRACT } from './contract-i18n';
import { buildCsv, csvDelimiter, csvFilename, downloadCsv } from './csv-export';
import { downloadXlsx } from './xlsx-export-engine';
import { reportExport } from './command-outcome';
import { pick } from './copy';
import { SECONDARY_ACTION } from './design-system';

const COPY = {
  exportCsv: pick({ in: 'Ekspor CSV', zh: '导出 CSV', 'zh-TW': '匯出 CSV', pt: 'Exportar CSV', ru: 'Экспорт в CSV', en: 'Export CSV', pl: 'Eksportuj CSV', fr: 'Exporter en CSV', de: 'CSV exportieren', it: 'Esporta CSV', es: 'Exportar CSV', ja: 'CSVを書き出す', ar: 'تصدير CSV', ko: 'CSV 내보내기', tr: 'CSV dışa aktar' }),
  exportXlsx: pick({ in: 'Ekspor Excel', zh: '导出 Excel', 'zh-TW': '匯出 Excel', pt: 'Exportar Excel', ru: 'Экспорт в Excel', en: 'Export Excel', pl: 'Eksportuj do Excela', fr: 'Exporter Excel', de: 'Excel exportieren', it: 'Esporta Excel', es: 'Exportar Excel', ja: 'Excel を出力', ar: 'تصدير Excel', ko: 'Excel 내보내기', tr: 'Excel dışa aktar' }),
  exportingXlsx: pick({ in: 'Menyiapkan Excel…', zh: '正在生成 Excel…', 'zh-TW': '正在產生 Excel…', pt: 'Preparando Excel…', ru: 'Готовим Excel…', en: 'Preparing Excel…', pl: 'Przygotowywanie pliku Excel…', fr: 'Préparation Excel…', de: 'Excel wird erstellt…', it: 'Preparazione Excel…', es: 'Preparando Excel…', ja: 'Excel を作成中…', ar: 'جارٍ إعداد Excel…', ko: 'Excel 생성 중…', tr: 'Excel hazırlanıyor…' }),
};

export type TabularRows = readonly (readonly unknown[])[];

/** 今天的日期,和列表页文件名同一个后缀。 */
const stamp = () => new Date().toISOString().slice(0, 10);

/**
 * 两个按钮。`rows` 是函数:行在点击时才算,导出的永远是屏幕此刻的那份。
 * 一行都没有时不画 —— 空表格的导出是一个只有表头的文件,即「惰性控件」加一个下载。
 */
export function TabularExport({ title, headers, rows, count, surface }: {
  readonly title: string;
  readonly headers: readonly string[];
  readonly rows: () => TabularRows;
  readonly count: number;
  /** 标在两个按钮上的 `data-export-surface`,让采集器分得清是哪个面在导出。 */
  readonly surface: 'dashboard' | 'chart' | 'period-report';
}) {
  const [exportingXlsx, setExportingXlsx] = useState(false);
  if (count <= 0) return null;
  const exportCsv = () => {
    void reportExport(() => {
      const csv = buildCsv(headers, rows(), csvDelimiter(String(CONTRACT.locale ?? '')));
      downloadCsv(csvFilename(title, stamp()), csv);
    }, 'CSV', count);
  };
  const exportXlsx = async () => {
    if (exportingXlsx) return;
    setExportingXlsx(true);
    try {
      await reportExport(downloadXlsx(`${title}-${stamp()}`, headers, rows()), 'Excel', count);
    } finally {
      setExportingXlsx(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2" data-tabular-export={surface}>
      <button
        type="button"
        data-business-utility="true"
        data-export-capability="export.csv"
        data-export-surface={surface}
        onClick={exportCsv}
        className={SECONDARY_ACTION}
      >
        <Download className="me-1.5 size-4" aria-hidden="true" />
        {COPY.exportCsv}
        {` (${count})`}
      </button>
      <button
        type="button"
        data-business-utility="true"
        data-export-capability="export.xlsx"
        data-export-surface={surface}
        aria-busy={exportingXlsx || undefined}
        onClick={() => { void exportXlsx(); }}
        className={SECONDARY_ACTION}
      >
        <Download className="me-1.5 size-4" aria-hidden="true" />
        {exportingXlsx ? COPY.exportingXlsx : COPY.exportXlsx}
        {` (${count})`}
      </button>
    </div>
  );
}
