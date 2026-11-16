// Funnel drop-off — the one number the generic dashboard cannot express: the ratio between
// two adjacent steps. Reads visitor_clicks, counts distinct sessions per step, and shows
// both the step-to-step conversion and the drop-off, per variant.
import { useMemo, useState } from 'react';
import { useRecords, ViewRoot } from '@/business';
import { SURFACE, SURFACE_PAD, PAGE_PAD, PAGE_STACK, SECONDARY_ACTION } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';

type Row = Record<string, unknown> & { id: string };
const STEPS: [string, string][] = [['landing_view', 'Landing view'], ['step_name', 'Name'], ['step_zip', 'ZIP'], ['step_dob', 'Date of birth'], ['step_beneficiary', 'Beneficiary'], ['step_keyword', 'Safety keyword'], ['submitted', 'Submitted'], ['thankyou_view', 'Thank-you view'], ['cta_call', 'CTA · call'], ['cta_sms', 'CTA · SMS'], ['cta_callback', 'CTA · callback']];

/** Sessions that reached each step, and the drop-off from the step before it. */
export function funnelRows(events: readonly Record<string, unknown>[]): { step: string; label: string; sessions: number; fromPrevPct: number | null; dropPct: number | null; fromTopPct: number }[] {
  const counts = new Map<string, Set<string>>();
  for (const event of events) {
    const step = String(event.step ?? '');
    if (!counts.has(step)) counts.set(step, new Set());
    counts.get(step)!.add(String(event.sessionId ?? event.id ?? Math.random()));
  }
  const top = counts.get('landing_view')?.size ?? 0;
  let previous: number | null = null;
  return STEPS.map(([step, label]) => {
    const sessions = counts.get(step)?.size ?? 0;
    const fromPrevPct = previous === null || previous === 0 ? null : Math.round((sessions / previous) * 1000) / 10;
    const row = { step, label, sessions, fromPrevPct, dropPct: fromPrevPct === null ? null : Math.round((100 - fromPrevPct) * 10) / 10, fromTopPct: top === 0 ? 0 : Math.round((sessions / top) * 1000) / 10 };
    previous = sessions;
    return row;
  });
}

export default function FunnelView() {
  const events = (useRecords('FunnelEvent').data ?? []) as Row[];
  const variants = (useRecords('Variant').data ?? []) as Row[];
  const [only, setOnly] = useState<string>('');
  const filtered = useMemo(() => only ? events.filter(event => String(event.variant ?? '') === only) : events, [events, only]);
  const rows = useMemo(() => funnelRows(filtered), [filtered]);
  const worst = rows.filter(row => row.dropPct !== null).sort((left, right) => (right.dropPct ?? 0) - (left.dropPct ?? 0))[0];
  return (
    <ViewRoot viewId="funnel" className={cn(PAGE_PAD, PAGE_STACK, 'mx-auto max-w-4xl')}>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Funnel drop-off</h1>
        <div className="ms-auto flex flex-wrap gap-2">
          <button type="button" className={cn(SECONDARY_ACTION, only === '' && 'border-primary')} onClick={() => setOnly('')} data-funnel-filter="all">All variants</button>
          {variants.map(variant => <button key={variant.id} type="button" className={cn(SECONDARY_ACTION, only === variant.id && 'border-primary')} onClick={() => setOnly(variant.id)} data-funnel-filter={String(variant.slug ?? '')}>{String(variant.name ?? '')}</button>)}
        </div>
      </div>
      <p className="text-base text-muted-foreground">Sessions that reached each step of the funnel, and how many were lost between one step and the next.</p>
      {worst && <p className={cn(SURFACE, 'px-4 py-3 text-sm')} data-worst-step="">Biggest drop-off: <strong>{worst.label}</strong> — {worst.dropPct}% of the previous step do not reach it.</p>}
      <section className={cn(SURFACE, SURFACE_PAD, 'overflow-x-auto')}>
        <table className="w-full min-w-[36rem] text-sm">
          <thead><tr className="border-b border-border text-start text-xs uppercase tracking-wide text-muted-foreground">
            <th className="py-2 text-start">Step</th><th className="py-2 text-end">Sessions</th><th className="py-2 text-end">From previous</th><th className="py-2 text-end">Drop-off</th><th className="py-2 text-end">From landing</th><th className="py-2 ps-4">Share</th>
          </tr></thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.step} className="border-b border-border/60" data-funnel-step={row.step}>
                <td className="py-2 font-medium">{row.label}</td>
                <td className="py-2 text-end tabular-nums" data-sessions={String(row.sessions)}>{row.sessions}</td>
                <td className="py-2 text-end tabular-nums">{row.fromPrevPct === null ? '—' : `${row.fromPrevPct}%`}</td>
                <td className="py-2 text-end tabular-nums font-semibold" data-drop={row.dropPct === null ? '' : String(row.dropPct)} style={{ color: (row.dropPct ?? 0) >= 25 ? '#c41e2a' : undefined }}>{row.dropPct === null ? '—' : `${row.dropPct}%`}</td>
                <td className="py-2 text-end tabular-nums">{row.fromTopPct}%</td>
                <td className="w-40 py-2 ps-4"><div className="h-2 rounded-full bg-muted"><div className="h-full rounded-full" style={{ width: `${row.fromTopPct}%`, background: '#1e3a5f' }} /></div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </ViewRoot>
  );
}
