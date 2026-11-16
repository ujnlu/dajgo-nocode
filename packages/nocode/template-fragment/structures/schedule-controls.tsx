import { useEffect, useState, type ReactNode } from 'react';
import type { DomainRecord, ScheduleContract } from '@/business/types';
import { entityContract, recordCan, useRecords } from '@/business';
import { completedThisPeriod, dayKey } from '@shared/recurrence';
import { useRecordCommand } from './command-outcome';
import { pick } from './copy';
import { cn } from '@/lib/utils';
import { FOCUS_RING } from './design-system';
import { LoadFailure } from './load-failure';
export function sortScheduledRecords(records: readonly DomainRecord[], spec: ScheduleContract): readonly DomainRecord[] {
  const priority = (row: DomainRecord) => {
    const index = spec.priorityValues?.indexOf(String(row[spec.frequencyField ?? ''] ?? '')) ?? -1;
    return index < 0 ? (spec.priorityValues?.length ?? 0) : index;
  };
  const dateOrder = (row: DomainRecord) => { const date = dayKey(row[spec.dateField]); return date ? spec.sortBy === 'monthDay' ? date.slice(-2) : date : '9999'; };
  return [...records].sort((a,b) => priority(a)-priority(b) || dateOrder(a).localeCompare(dateOrder(b)));
}
export function CompletionToggle({ entity, record, completion, children }: { children?: ReactNode; entity: string; record: DomainRecord; completion: NonNullable<ScheduleContract['completion']> }) {
  const run = useRecordCommand(entity);
  const [pending,setPending] = useState(false);
  const { data: settings, isError, refetch } = useRecords(completion.settingsEntity ?? '');
  const timezone = String(settings?.[0]?.[completion.timezoneField ?? ''] ?? 'UTC');
  const [now,setNow] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer); }, []);
  if (!recordCan(record,'update') || (!completion.setAction && !completion.clearAction)) return null;
  if (completion.settingsEntity && isError) return <LoadFailure compact onRetry={()=>{void refetch();}} />;
  const checked = completedThisPeriod(record[completion.field], now, timezone);
  const instant = new Date(record[completion.field] as string | number);
  const name = String(record[entityContract(entity)?.primaryField ?? 'name'] ?? '');
  const action = checked ? completion.clearAction : completion.setAction;
  if (!action) return null;
  return <span className="inline-grid grid-cols-[44px_minmax(0,1fr)] items-center gap-x-1 align-middle me-2">
    <label className="inline-flex min-h-11 min-w-11 items-center gap-2 cursor-pointer">
      <input type="checkbox" aria-label={pick({zh:`勾选 ${name}`,ru: `Отметить «${name}» выполненным`, en:`Complete ${name}`, pl: `Zakończ: ${name}`, 'zh-TW': `勾選 ${name}`, ja: `${name}を完了にする`, ko: `${name} 완료로 표시`, es: `Marcar ${name} como completado`, pt: `Marcar ${name} como concluído`, it: `Segna ${name} come completato`, tr: `${name} öğesini tamamlandı olarak işaretle`, de: `${name} als erledigt markieren`, fr: `Marquer ${name} comme terminé`, ar: `وضع علامة اكتمال على ${name}` })} data-completion={record.id} checked={checked} disabled={pending} onChange={async()=>{setPending(true);try{await run(record,action);}finally{setPending(false);}}} className={cn("size-5 accent-[var(--business-status-success-foreground)]", FOCUS_RING)} />
    </label>
    {children && <span>{children}</span>}
    {checked && <time data-completed-at={instant.toISOString()} className="col-start-2 block text-xs font-semibold text-[var(--business-status-success-foreground)]" dateTime={instant.toISOString()}>{instant.toLocaleString(undefined,{timeZone:timezone})}</time>}
  </span>;
}
