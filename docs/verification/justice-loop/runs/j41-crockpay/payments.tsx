// 历史支付 —— 请求 §5「日历选择预设周期（上月、前 2 月、自定义），导出，显示 payout 日期」。
// 通用列表面给的是自由区间；这一页把预设周期放在最前面，一次点击就换掉区间，导出跟着当前
// 区间走，导出的行里带 payout 日期。表格本身仍由通用列表面渲染，筛选与分页不重写。
import { useMemo, useState } from 'react';
import { useRecords, ViewRoot, navigationRolesFor, ReadGate, useActor, viewReachableBy } from '@/business';
import { EntityListView } from '@/components/structures/entity-list-view';
import { viewById } from '@/contract';
import { pick } from '@/components/structures/copy';
import { PRIMARY_ACTION, SECONDARY_ACTION, SURFACE, SURFACE_PAD, PAGE_PAD, PAGE_STACK } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';

type Row = Record<string, unknown> & { id: string };
const iso = (date: Date) => date.toISOString().slice(0, 10);

/** 预设周期：本月、上月、前 2 月、今年 —— 每个都算出确切的起止日，不留给读者自己填。 */
export function presetRange(preset: string, today = new Date()): { from: string; to: string } {
  const year = today.getFullYear();
  const month = today.getMonth();
  if (preset === '本月') return { from: iso(new Date(year, month, 1)), to: iso(new Date(year, month + 1, 0)) };
  if (preset === '上月') return { from: iso(new Date(year, month - 1, 1)), to: iso(new Date(year, month, 0)) };
  if (preset === '前 2 月') return { from: iso(new Date(year, month - 2, 1)), to: iso(new Date(year, month, 0)) };
  if (preset === '今年') return { from: iso(new Date(year, 0, 1)), to: iso(new Date(year, 11, 31)) };
  return { from: '', to: '' };
}

function download(name: string, mime: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; document.body.appendChild(anchor); anchor.click();
  anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function PaymentsViewBody({ view }: { view: NonNullable<ReturnType<typeof viewById>> }) {
  const payments = (useRecords('Payment').data ?? []) as Row[];
  const [preset, setPreset] = useState('前 2 月');
  const [range, setRange] = useState(() => presetRange('前 2 月'));

  const shown = useMemo(() => payments.filter(row => {
    const when = String(row.paidOn ?? '');
    if (range.from && when && when < range.from) return false;
    if (range.to && when && when > range.to) return false;
    return true;
  }), [payments, range]);
  const total = shown.reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
  const rows = () => [['支付参考', '请求', '金额', '结果', '支付日期', 'payout 日期'],
    ...shown.map(row => [String(row.paymentReference ?? ''), String(row.request ?? ''), Number(row.amount ?? 0), String(row.result ?? ''), String(row.paidOn ?? ''), String(row.payoutDate ?? '')])];

  const choose = (name: string) => { setPreset(name); setRange(presetRange(name)); };

  return (
    <ViewRoot viewId="payments" className={cn(PAGE_PAD, PAGE_STACK, 'mx-auto max-w-6xl')}>
      <h1 className="text-2xl font-bold tracking-tight">历史支付</h1>
      <p className="text-base text-muted-foreground">先挑一个周期，再导出：导出的每一行都带 payout 日期，与银行到账口径一致。</p>
      <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-3')} data-period="">
        <div className="flex flex-wrap gap-2">
          {['本月', '上月', '前 2 月', '今年'].map(name => (
            <button key={name} type="button" data-preset={name} aria-pressed={preset === name}
              className={cn(preset === name ? PRIMARY_ACTION : SECONDARY_ACTION)} onClick={() => choose(name)}>{name}</button>
          ))}
          <button type="button" data-preset="自定义" aria-pressed={preset === '自定义'} className={cn(preset === '自定义' ? PRIMARY_ACTION : SECONDARY_ACTION)} onClick={() => setPreset('自定义')}>自定义</button>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm"><span className="font-medium">从</span>
            <input type="date" className="rounded-lg border border-border bg-background px-3 py-2" value={range.from} data-from="" onChange={event => { setPreset('自定义'); setRange({ ...range, from: event.target.value }); }} />
          </label>
          <label className="grid gap-1 text-sm"><span className="font-medium">到</span>
            <input type="date" className="rounded-lg border border-border bg-background px-3 py-2" value={range.to} data-to="" onChange={event => { setPreset('自定义'); setRange({ ...range, to: event.target.value }); }} />
          </label>
          <p className="text-sm text-muted-foreground" data-period-summary="">
            <span data-field-value="">{shown.length}</span> 笔 · 合计 <span data-field-value="">€ {total.toLocaleString('it-IT', { minimumFractionDigits: 2 })}</span>
          </p>
          <span className="ms-auto flex flex-wrap gap-2">
            <button type="button" className={SECONDARY_ACTION} data-export-csv="" onClick={() => download(`pagamenti-${range.from || 'tutto'}-${range.to || 'oggi'}.csv`, 'text/csv;charset=utf-8', '﻿' + rows().map(line => line.join(';')).join('\n'))}>导出 CSV</button>
            <button type="button" className={SECONDARY_ACTION} data-export-excel="" onClick={() => download(`pagamenti-${range.from || 'tutto'}-${range.to || 'oggi'}.xls`, 'application/vnd.ms-excel',
              `<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Pagamenti"><Table>`
              + rows().map(line => `<Row>${line.map(cell => `<Cell><Data ss:Type="${typeof cell === 'number' ? 'Number' : 'String'}">${cell}</Data></Cell>`).join('')}</Row>`).join('')
              + `</Table></Worksheet></Workbook>`)}>导出 Excel</button>
          </span>
        </div>
      </section>
    </ViewRoot>
  );
}

export default function PaymentsView() {
  const view = viewById('payments');
  const { role, visibleViewIds } = useActor();
  if (!view) return null;
  if (!viewReachableBy('payments', role, navigationRolesFor('payments'), visibleViewIds)) {
    return (
      <div role="alert" data-route-denied="true" className="mx-auto max-w-xl p-6 sm:p-8">
        <p>{pick({ zh: '当前角色无权查看此页面。导航中列出的，是这个角色可以打开的页面。', en: 'Your role cannot open this page.', it: 'Il tuo ruolo non può aprire questa pagina.' })}</p>
      </div>
    );
  }
  return (
    <ReadGate entity={view.entities[0]}>
      <PaymentsViewBody view={view} />
      <div className="mx-auto max-w-6xl"><EntityListView view={view} embedded /></div>
    </ReadGate>
  );
}
