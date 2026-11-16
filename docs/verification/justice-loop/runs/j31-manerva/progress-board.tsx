// Timeline & progress — 「Sprint依赖，关键路径，里程碑确认，进度滑块」 and 「移动端时间线为主」.
// A gantt drawn from the sprint dates, the dependency arrows read off `dependsOn`, the
// critical path computed rather than declared, and a slider that writes the completion
// figure back to the record.
import { useMemo, useState } from 'react';
import type { DomainRecord } from '@/business';
import { useRecords, useUpdateRecord, useActor } from '@/business';
import { PAGE_PAD, PAGE_STACK, SURFACE, SURFACE_PAD, PRIMARY_ACTION, SECONDARY_ACTION } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';

type Row = Record<string, unknown> & { id: string };
const text = (row: Row, key: string) => String(row[key] ?? '');
const num = (row: Row, key: string) => Number(row[key] ?? 0) || 0;
const day = 24 * 60 * 60 * 1000;

/** The longest chain of dependent sprints — the critical path, computed from the graph
 *  rather than trusted from a column. Exported for the tests. */
export function criticalPath(sprints: { id: string; dependsOn: string; days: number }[]): string[] {
  const byId = new Map(sprints.map(sprint => [sprint.id, sprint]));
  const memo = new Map<string, { length: number; chain: string[] }>();
  const walk = (id: string, seen: Set<string>): { length: number; chain: string[] } => {
    if (memo.has(id)) return memo.get(id)!;
    if (seen.has(id)) return { length: 0, chain: [] };   // a cycle is not a path
    const sprint = byId.get(id);
    if (!sprint) return { length: 0, chain: [] };
    const next = new Set(seen).add(id);
    const upstream = sprint.dependsOn && byId.has(sprint.dependsOn)
      ? walk(sprint.dependsOn, next) : { length: 0, chain: [] };
    const answer = { length: upstream.length + sprint.days, chain: [...upstream.chain, id] };
    memo.set(id, answer);
    return answer;
  };
  let best: { length: number; chain: string[] } = { length: 0, chain: [] };
  for (const sprint of sprints) {
    const answer = walk(sprint.id, new Set());
    if (answer.length > best.length) best = answer;
  }
  return best.chain;
}

function ProgressBoardViewBody() {
  const sprints = (useRecords('Sprint').data ?? []) as Row[];
  const projects = (useRecords('Project').data ?? []) as Row[];
  const boq = (useRecords('BoqItem').data ?? []) as Row[];
  const { update: updateSprint } = useUpdateRecord('Sprint');
  const actor = useActor();

  const [project, setProject] = useState('');
  const [drafts, setDrafts] = useState<Record<string, number>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const shown = useMemo(() => (project ? sprints.filter(row => text(row, 'project') === project) : sprints)
    .slice().sort((a, b) => text(a, 'startDate').localeCompare(text(b, 'startDate'))), [sprints, project]);

  const span = useMemo(() => {
    const starts = shown.map(row => Date.parse(text(row, 'startDate'))).filter(Number.isFinite);
    const ends = shown.map(row => Date.parse(text(row, 'endDate'))).filter(Number.isFinite);
    if (starts.length === 0 || ends.length === 0) return null;
    const from = Math.min(...starts);
    const to = Math.max(...ends);
    return { from, to, days: Math.max(1, Math.round((to - from) / day)) };
  }, [shown]);

  const path = useMemo(() => criticalPath(shown.map(row => ({
    id: row.id,
    dependsOn: text(row, 'dependsOn'),
    days: Math.max(1, Math.round((Date.parse(text(row, 'endDate')) - Date.parse(text(row, 'startDate'))) / day) || 1),
  }))), [shown]);

  const nameOf = (id: string) => {
    const row = sprints.find(other => other.id === id);
    return row ? text(row, 'name') : '';
  };

  const commit = async (row: Row) => {
    const value = drafts[row.id];
    if (value === undefined) return;
    await updateSprint(row as unknown as DomainRecord, { percentComplete: value });
    setDrafts(current => { const next = { ...current }; delete next[row.id]; return next; });
    setNotice(`${text(row, 'name')} is now ${value}% complete.`);
  };

  const confirmMilestone = async (row: Row) => {
    await updateSprint(row as unknown as DomainRecord, { confirmedBy: actor?.role ?? 'pm', percentComplete: 100 });
    setNotice(`Milestone ${text(row, 'name')} confirmed.`);
  };

  return (
    <div className={cn(PAGE_PAD, PAGE_STACK)}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Timeline &amp; progress</h1>
        <p className="text-base text-muted-foreground">
          Sprints across the programme, the chain each one waits on, and the longest of those
          chains — the critical path. Move a slider to record what is actually done.
        </p>
      </header>

      <div className={cn(SURFACE, SURFACE_PAD, 'flex flex-wrap items-end gap-3')}>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Project</span>
          <select className="h-9 rounded-md border bg-background px-2" value={project}
            onChange={event => setProject(event.target.value)} aria-label="Filter by project">
            <option value="">All projects</option>
            {projects.map(row => <option key={row.id} value={row.id}>{text(row, 'name') || text(row, 'code')}</option>)}
          </select>
        </label>
        <p className="text-sm text-muted-foreground" data-critical-path>
          Critical path: {path.length ? path.map(nameOf).filter(Boolean).join(' → ') : 'no dependent chain yet'}
        </p>
        {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
      </div>

      <section className={cn(SURFACE, SURFACE_PAD, 'space-y-3')} data-gantt>
        <h2 className="text-lg font-medium">Timeline</h2>
        {span ? shown.map(row => {
          const start = Date.parse(text(row, 'startDate'));
          const end = Date.parse(text(row, 'endDate'));
          const offset = Number.isFinite(start) ? ((start - span.from) / day) / span.days * 100 : 0;
          const width = Number.isFinite(start) && Number.isFinite(end)
            ? Math.max(2, ((end - start) / day) / span.days * 100) : 4;
          const onPath = path.includes(row.id);
          return (
            <div key={row.id} className="grid grid-cols-1 items-center gap-1 sm:grid-cols-[minmax(9rem,14rem)_1fr] sm:gap-3" data-gantt-row>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{text(row, 'name')}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {text(row, 'dependsOn') ? `after ${nameOf(text(row, 'dependsOn'))}` : 'no dependency'}
                  {onPath && <span className="ms-1 font-medium text-destructive">· critical</span>}
                </p>
              </div>
              <div className="relative h-6 rounded bg-muted/50">
                <div className={cn('absolute inset-y-0 rounded', onPath ? 'bg-destructive/70' : 'bg-primary/60')}
                  style={{ insetInlineStart: `${offset}%`, width: `${width}%` }}
                  data-gantt-bar data-critical={onPath ? 'yes' : 'no'}
                  title={`${text(row, 'startDate')} → ${text(row, 'endDate')}`}>
                  <span className="sr-only">{text(row, 'name')}: {text(row, 'startDate')} to {text(row, 'endDate')}</span>
                </div>
              </div>
            </div>
          );
        }) : <p className="text-sm text-muted-foreground">No sprint carries dates yet.</p>}
      </section>

      <section className={cn(SURFACE, SURFACE_PAD, 'space-y-4')}>
        <h2 className="text-lg font-medium">Progress</h2>
        {shown.map(row => {
          const value = drafts[row.id] ?? num(row, 'percentComplete');
          const estimate = num(row, 'plannedQty');
          const actual = num(row, 'actualQty');
          return (
            <div key={row.id} className="space-y-2 border-b pb-4 last:border-0 last:pb-0" data-progress-row>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">{text(row, 'name')}</p>
                <p className="text-sm text-muted-foreground">
                  BOQ estimate {estimate || '—'} · recorded {actual || '—'}
                  {text(row, 'confirmedBy') && <span className="ms-2">· confirmed by {text(row, 'confirmedBy')}</span>}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <input type="range" min={0} max={100} step={5} value={value} className="h-2 w-full min-w-0 max-w-md"
                  aria-label={`Completion for ${text(row, 'name')}`} data-progress-slider
                  onChange={event => setDrafts(current => ({ ...current, [row.id]: Number(event.target.value) }))} />
                <span className="w-12 text-right text-sm tabular-nums" data-progress-value>{value}%</span>
                <button type="button" className={SECONDARY_ACTION} disabled={drafts[row.id] === undefined}
                  onClick={() => commit(row)} data-save-progress>Save</button>
                {text(row, 'milestone') === 'true' || row.milestone === true ? (
                  <button type="button" className={SECONDARY_ACTION} onClick={() => confirmMilestone(row)}
                    data-confirm-milestone>Confirm milestone</button>
                ) : null}
              </div>
            </div>
          );
        })}
        {shown.length === 0 && <p className="text-sm text-muted-foreground">No sprints for this project.</p>}
      </section>
    </div>
  );
}

export default ProgressBoardViewBody;
