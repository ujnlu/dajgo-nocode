// Scope breakdown — the WBS the request asks for in two places: 「支持多层级范围」 and
// 「每个范围（scope）独立数据，不可跨范围编辑」. A scope tree the reader can open and close,
// with each node's cost rolled up from the BOQ lines beneath it *and* from its children,
// because a parent scope's cost is not stored anywhere: it is the sum of what is under it.
import { useMemo, useState } from 'react';
import { useRecords, useCreateRecord } from '@/business';
import { PAGE_PAD, PAGE_STACK, SURFACE, SURFACE_PAD, PRIMARY_ACTION, SECONDARY_ACTION } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';

type Row = Record<string, unknown> & { id: string };
const text = (row: Row, key: string) => String(row[key] ?? '');
const num = (row: Row, key: string) => Number(row[key] ?? 0) || 0;
const money = (value: number) => value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

/** A node's own BOQ cost, its children's, and the two added up. Exported so the tests can
 *  ask the arithmetic directly rather than through the DOM. */
export function rollUp(
  nodes: { id: string; code: string; parent: string }[],
  lines: { scope: string; cost: number }[],
): Record<string, { own: number; total: number; depth: number }> {
  const ownOf: Record<string, number> = {};
  for (const line of lines) ownOf[line.scope] = (ownOf[line.scope] ?? 0) + line.cost;
  const childrenOf: Record<string, string[]> = {};
  for (const node of nodes) (childrenOf[node.parent] ??= []).push(node.id);
  const out: Record<string, { own: number; total: number; depth: number }> = {};
  const walk = (id: string, depth: number): number => {
    const own = ownOf[id] ?? 0;
    const total = own + (childrenOf[id] ?? []).reduce((sum, child) => sum + walk(child, depth + 1), 0);
    out[id] = { own, total, depth };
    return total;
  };
  for (const node of nodes) if (!node.parent || !nodes.some(other => other.id === node.parent)) walk(node.id, 0);
  return out;
}

function ScopeBreakdownViewBody() {
  const scopes = (useRecords('ScopeNode').data ?? []) as Row[];
  const boq = (useRecords('BoqItem').data ?? []) as Row[];
  const projects = (useRecords('Project').data ?? []) as Row[];
  const { create: createScope } = useCreateRecord('ScopeNode');

  const [project, setProject] = useState('');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [draftName, setDraftName] = useState('');
  const [draftParent, setDraftParent] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const projectOf = (row: Row) => text(row, 'project');
  const shown = useMemo(
    () => project ? scopes.filter(row => projectOf(row) === project) : scopes,
    [scopes, project]);

  const costs = useMemo(() => rollUp(
    shown.map(row => ({ id: row.id, code: text(row, 'code'), parent: text(row, 'parentScope') })),
    boq.map(row => ({ scope: text(row, 'scopeNode'), cost: num(row, 'totalCost') })),
  ), [shown, boq]);

  // Depth-first, so a child always renders under its parent and the indent means something.
  const ordered = useMemo(() => {
    const childrenOf: Record<string, Row[]> = {};
    for (const row of shown) (childrenOf[text(row, 'parentScope')] ??= []).push(row);
    for (const list of Object.values(childrenOf)) list.sort((a, b) => num(a, 'sortOrder') - num(b, 'sortOrder'));
    const roots = shown.filter(row => {
      const parent = text(row, 'parentScope');
      return !parent || !shown.some(other => other.id === parent);
    });
    const out: { row: Row; depth: number }[] = [];
    const walk = (row: Row, depth: number) => {
      out.push({ row, depth });
      if (collapsed.includes(row.id)) return;
      for (const child of childrenOf[row.id] ?? []) walk(child, depth + 1);
    };
    for (const root of roots.sort((a, b) => num(a, 'sortOrder') - num(b, 'sortOrder'))) walk(root, 0);
    return out;
  }, [shown, collapsed]);

  const hasChildren = (id: string) => shown.some(row => text(row, 'parentScope') === id);
  const grandTotal = ordered.filter(entry => entry.depth === 0)
    .reduce((sum, entry) => sum + (costs[entry.row.id]?.total ?? 0), 0);

  const addScope = async () => {
    if (!draftName.trim()) { setNotice('Name the scope first.'); return; }
    const siblings = shown.filter(row => text(row, 'parentScope') === draftParent);
    const parentRow = shown.find(row => row.id === draftParent);
    const prefix = parentRow ? `${text(parentRow, 'code')}.` : 'S';
    await createScope({
      code: `${prefix}${siblings.length + 1}`,
      name: draftName.trim(),
      project: project || projectOf(shown[0] ?? ({} as Row)),
      parentScope: draftParent || '',
      level: parentRow ? num(parentRow, 'level') + 1 : 1,
      estimatedCost: 0,
      sortOrder: siblings.length + 1,
    });
    setDraftName('');
    setNotice(`Added ${prefix}${siblings.length + 1}.`);
  };

  return (
    <div className={cn(PAGE_PAD, PAGE_STACK)}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Scope breakdown</h1>
        <p className="text-base text-muted-foreground">
          Every scope holds its own data and its own cost. A parent's figure is the sum of the
          lines under it — open a level to see where the money sits.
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
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">New scope under</span>
          <select className="h-9 rounded-md border bg-background px-2" value={draftParent}
            onChange={event => setDraftParent(event.target.value)} aria-label="Parent scope">
            <option value="">(top level)</option>
            {shown.map(row => <option key={row.id} value={row.id}>{text(row, 'code')} · {text(row, 'name')}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Scope name</span>
          <input className="h-9 rounded-md border bg-background px-2" value={draftName}
            onChange={event => setDraftName(event.target.value)} placeholder="Second floor slab" aria-label="Scope name" />
        </label>
        <button type="button" className={PRIMARY_ACTION} onClick={addScope} data-add-scope>Add scope</button>
        {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
      </div>

      <div className={cn(SURFACE, 'w-full overflow-x-auto')}>
        <table className="w-full min-w-[32rem] text-sm">
          <thead className="border-b bg-muted/40 text-left">
            <tr>
              <th className="px-3 py-2 font-medium">Scope</th>
              <th className="px-3 py-2 font-medium">Level</th>
              <th className="px-3 py-2 text-right font-medium">Own cost</th>
              <th className="px-3 py-2 text-right font-medium">Rolled up</th>
            </tr>
          </thead>
          <tbody data-scope-tree>
            {ordered.map(({ row, depth }) => {
              const cost = costs[row.id] ?? { own: 0, total: 0, depth };
              const open = !collapsed.includes(row.id);
              return (
                <tr key={row.id} className="border-b last:border-0" data-scope-row data-depth={depth}>
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-2" style={{ paddingInlineStart: `${depth * 1.25}rem` }}>
                      {hasChildren(row.id) ? (
                        <button type="button" className="h-5 w-5 rounded border text-xs leading-none"
                          aria-expanded={open} aria-label={open ? `Collapse ${text(row, 'code')}` : `Expand ${text(row, 'code')}`}
                          onClick={() => setCollapsed(list => open ? [...list, row.id] : list.filter(id => id !== row.id))}>
                          {open ? '−' : '+'}
                        </button>
                      ) : <span className="inline-block h-5 w-5" />}
                      <span className="font-mono text-xs text-muted-foreground">{text(row, 'code')}</span>
                      <span>{text(row, 'name')}</span>
                    </span>
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{depth + 1}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{cost.own ? money(cost.own) : '—'}</td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums" data-rolled-up>{money(cost.total)}</td>
                </tr>
              );
            })}
            {ordered.length === 0 && (
              <tr><td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">No scopes yet for this project.</td></tr>
            )}
          </tbody>
          <tfoot className="border-t bg-muted/30">
            <tr>
              <td className="px-3 py-2 font-medium" colSpan={3}>Project total</td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums" data-grand-total>{money(grandTotal)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

export default ScopeBreakdownViewBody;
