// Library import & diff — 「从组织库（OL）或系统库（SL）导入物料」, 「保存回退，差异预览」.
// Two halves: the libraries you can import from, and the project library you already
// imported, each line showing snapshot cost / library cost now / the difference between
// them — the request's 「旧值、新值、差异」 three, on the surface where they decide something.
import { useMemo, useState } from 'react';
import type { DomainRecord } from '@/business';
import { useRecords, useCreateRecord, useUpdateRecord } from '@/business';
import { PAGE_PAD, PAGE_STACK, SURFACE, SURFACE_PAD, PRIMARY_ACTION, SECONDARY_ACTION } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';

type Row = Record<string, unknown> & { id: string };
const text = (row: Row, key: string) => String(row[key] ?? '');
const num = (row: Row, key: string) => Number(row[key] ?? 0) || 0;
const money = (value: number) => value.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 });

/** The diff a reader is deciding on. Exported so the arithmetic is testable without the DOM. */
export function diffOf(snapshot: number, current: number) {
  const difference = current - snapshot;
  return {
    difference,
    percent: snapshot === 0 ? null : (difference / snapshot) * 100,
    direction: difference > 0 ? 'up' : difference < 0 ? 'down' : 'same' as const,
  };
}

function LibrarySyncViewBody() {
  const libraryItems = (useRecords('LibraryItem').data ?? []) as Row[];
  const projectItems = (useRecords('ProjectLibraryItem').data ?? []) as Row[];
  const projects = (useRecords('Project').data ?? []) as Row[];
  const { create: importItem } = useCreateRecord('ProjectLibraryItem');
  const { update: updateItem } = useUpdateRecord('ProjectLibraryItem');

  const [source, setSource] = useState('Organization library');
  const [project, setProject] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);

  const targetProject = project || (projects[0]?.id ?? '');
  const available = useMemo(() => libraryItems.filter(row =>
    text(row, 'library') === source
    && (!search.trim() || `${text(row, 'code')} ${text(row, 'name')} ${text(row, 'category')}`
      .toLowerCase().includes(search.trim().toLowerCase()))), [libraryItems, source, search]);

  const mine = useMemo(() => projectItems.filter(row =>
    !targetProject || text(row, 'project') === targetProject), [projectItems, targetProject]);

  // A line is "out of sync" when the library has moved since the snapshot was taken.
  const drifted = mine.filter(row => num(row, 'newCost') !== num(row, 'oldCost'));

  const runImport = async () => {
    if (selected.length === 0) { setNotice('Pick at least one library item.'); return; }
    let added = 0;
    for (const id of selected) {
      const item = libraryItems.find(row => row.id === id);
      if (!item) continue;
      await importItem({
        code: `PL-${text(item, 'code')}`,
        name: text(item, 'name'),
        project: targetProject,
        sourceItem: item.id,
        unit: text(item, 'unit'),
        oldCost: num(item, 'unitCost'),
        newCost: num(item, 'unitCost'),
        markup: 15,
        importedOn: new Date().toISOString().slice(0, 10),
        syncState: 'In sync',
      });
      added += 1;
    }
    setSelected([]);
    setNotice(`Imported ${added} item(s) into the project library.`);
  };

  const saveBack = async (row: Row) => {
    // 「保存回退」: accept the library's current figure as this project's snapshot. The old
    // value is not thrown away silently — it is what the row showed a moment ago, and the
    // notice below says which way it moved.
    const before = num(row, 'oldCost');
    const after = num(row, 'newCost');
    await updateItem(row as unknown as DomainRecord, { oldCost: after, syncState: "Saved back" });
    setNotice(`${text(row, 'code')}: ${money(before)} → ${money(after)} accepted.`);
  };

  return (
    <div className={cn(PAGE_PAD, PAGE_STACK, 'min-w-0')}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Library import &amp; diff</h1>
        <p className="text-base text-muted-foreground">
          Import from the organisation or system library into this project, then read every
          line's snapshot against what the library charges today before you accept it.
        </p>
      </header>

      <section className={cn(SURFACE, SURFACE_PAD, 'min-w-0 space-y-3')}>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex w-full min-w-0 basis-full flex-col gap-1 text-sm sm:w-auto sm:basis-auto">
            <span className="text-muted-foreground">Source library</span>
            <select className="h-9 w-full min-w-0 rounded-md border bg-background px-2 sm:w-auto" value={source}
              onChange={event => { setSource(event.target.value); setSelected([]); }} aria-label="Source library">
              <option>Organization library</option>
              <option>System library</option>
            </select>
          </label>
          <label className="flex w-full min-w-0 basis-full flex-col gap-1 text-sm sm:w-auto sm:basis-auto">
            <span className="text-muted-foreground">Into project</span>
            <select className="h-9 w-full min-w-0 rounded-md border bg-background px-2 sm:w-auto" value={targetProject}
              onChange={event => setProject(event.target.value)} aria-label="Target project">
              {projects.map(row => <option key={row.id} value={row.id}>{text(row, 'name') || text(row, 'code')}</option>)}
            </select>
          </label>
          <label className="flex w-full min-w-0 basis-full flex-col gap-1 text-sm sm:w-auto sm:basis-auto">
            <span className="text-muted-foreground">Search</span>
            <input className="h-9 w-full min-w-0 rounded-md border bg-background px-2 sm:w-auto" value={search}
              onChange={event => setSearch(event.target.value)} placeholder="Concrete, rebar…" aria-label="Search the library" />
          </label>
          <button type="button" className={PRIMARY_ACTION} onClick={runImport} data-run-import>
            Import {selected.length ? `${selected.length} item(s)` : 'selection'}
          </button>
          {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
        </div>

        {/* 窄屏：同一批行画成卡片。列名跟在值旁边，而不是指望读者横向滚一张七列的表。 */}
        <ul className="space-y-2 sm:hidden" data-library-cards>
          {available.map(row => (
            <li key={row.id} className="rounded-md border p-3">
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={selected.includes(row.id)} className="mt-1"
                  aria-label={`Select ${text(row, 'name')}`}
                  onChange={event => setSelected(list => event.target.checked
                    ? [...list, row.id] : list.filter(id => id !== row.id))} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{text(row, 'name')}</span>
                  <span className="block text-xs text-muted-foreground">
                    {text(row, 'code')} · {text(row, 'category')} · per {text(row, 'unit')}
                  </span>
                  <span className="block text-sm tabular-nums">{money(num(row, 'unitCost'))}</span>
                </span>
              </label>
            </li>
          ))}
          {available.length === 0 && (
            <li className="rounded-md border p-3 text-center text-muted-foreground">Nothing in this library matches.</li>
          )}
        </ul>

        <div className="hidden w-full overflow-x-auto sm:block">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left">
              <tr>
                <th className="px-3 py-2 font-medium"><span className="sr-only">Select</span></th>
                <th className="px-3 py-2 font-medium">Code</th>
                <th className="px-3 py-2 font-medium">Item</th>
                <th className="px-3 py-2 font-medium">Category</th>
                <th className="px-3 py-2 font-medium">Unit</th>
                <th className="px-3 py-2 text-right font-medium">Unit cost</th>
              </tr>
            </thead>
            <tbody data-library-rows>
              {available.map(row => (
                <tr key={row.id} className="border-b last:border-0">
                  <td className="px-3 py-2">
                    <input type="checkbox" checked={selected.includes(row.id)}
                      aria-label={`Select ${text(row, 'name')}`}
                      onChange={event => setSelected(list => event.target.checked
                        ? [...list, row.id] : list.filter(id => id !== row.id))} />
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">{text(row, 'code')}</td>
                  <td className="px-3 py-2">{text(row, 'name')}</td>
                  <td className="px-3 py-2 text-muted-foreground">{text(row, 'category')}</td>
                  <td className="px-3 py-2 text-muted-foreground">{text(row, 'unit')}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(num(row, 'unitCost'))}</td>
                </tr>
              ))}
              {available.length === 0 && (
                <tr><td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">Nothing in this library matches.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className={cn(SURFACE, SURFACE_PAD, 'min-w-0 space-y-3')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-medium">Project library</h2>
            <p className="text-sm text-muted-foreground">
              {drifted.length
                ? `${drifted.length} line(s) differ from the library today.`
                : 'Every line matches the library.'}
            </p>
          </div>
          <button type="button" className={SECONDARY_ACTION} onClick={() => setPreviewing(value => !value)}
            aria-pressed={previewing} data-toggle-diff>
            {previewing ? 'Show all lines' : 'Preview differences only'}
          </button>
        </div>

        <ul className="space-y-2 sm:hidden" data-project-library-cards>
          {(previewing ? drifted : mine).map(row => {
            const diff = diffOf(num(row, 'oldCost'), num(row, 'newCost'));
            return (
              <li key={row.id} className="space-y-1 rounded-md border p-3">
                <p className="font-medium">{text(row, 'name')}</p>
                <p className="text-xs text-muted-foreground">{text(row, 'code')} · {text(row, 'syncState')}</p>
                <dl className="grid grid-cols-3 gap-1 text-sm">
                  <div><dt className="text-xs text-muted-foreground">Old</dt>
                    <dd className="tabular-nums">{money(num(row, 'oldCost'))}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">New</dt>
                    <dd className="tabular-nums">{money(num(row, 'newCost'))}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Difference</dt>
                    <dd className={cn('tabular-nums font-medium',
                      diff.direction === 'up' && 'text-destructive',
                      diff.direction === 'down' && 'text-emerald-600 dark:text-emerald-400')}>
                      {diff.difference === 0 ? '—' : `${diff.difference > 0 ? '+' : ''}${money(diff.difference)}`}
                    </dd></div>
                </dl>
                {diff.difference !== 0 && (
                  <button type="button" className={SECONDARY_ACTION} onClick={() => saveBack(row)}
                    aria-label={`Accept the library figure for ${text(row, 'name')}`}>Save back</button>
                )}
              </li>
            );
          })}
          {(previewing ? drifted : mine).length === 0 && (
            <li className="rounded-md border p-3 text-center text-muted-foreground">
              {previewing ? 'No line differs from the library.' : 'Nothing imported into this project yet.'}
            </li>
          )}
        </ul>

        <div className="hidden w-full overflow-x-auto sm:block">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left">
              <tr>
                <th className="px-3 py-2 font-medium">Code</th>
                <th className="px-3 py-2 font-medium">Item</th>
                <th className="px-3 py-2 text-right font-medium">Old value</th>
                <th className="px-3 py-2 text-right font-medium">New value</th>
                <th className="px-3 py-2 text-right font-medium">Difference</th>
                <th className="px-3 py-2 font-medium">State</th>
                <th className="px-3 py-2 font-medium"><span className="sr-only">Save back</span></th>
              </tr>
            </thead>
            <tbody data-project-library>
              {(previewing ? drifted : mine).map(row => {
                const diff = diffOf(num(row, 'oldCost'), num(row, 'newCost'));
                return (
                  <tr key={row.id} className="border-b last:border-0" data-pl-row>
                    <td className="px-3 py-2 font-mono text-xs">{text(row, 'code')}</td>
                    <td className="px-3 py-2">{text(row, 'name')}</td>
                    <td className="px-3 py-2 text-right tabular-nums" data-old-value>{money(num(row, 'oldCost'))}</td>
                    <td className="px-3 py-2 text-right tabular-nums" data-new-value>{money(num(row, 'newCost'))}</td>
                    <td className={cn('px-3 py-2 text-right tabular-nums font-medium',
                      diff.direction === 'up' && 'text-destructive',
                      diff.direction === 'down' && 'text-emerald-600 dark:text-emerald-400')} data-difference>
                      {diff.difference === 0 ? '—' : `${diff.difference > 0 ? '+' : ''}${money(diff.difference)}`}
                      {diff.percent !== null && diff.difference !== 0 && (
                        <span className="ms-1 text-xs font-normal text-muted-foreground">
                          ({diff.percent > 0 ? '+' : ''}{diff.percent.toFixed(1)}%)
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{text(row, 'syncState')}</td>
                    <td className="px-3 py-2">
                      {diff.difference !== 0 && (
                        <button type="button" className={SECONDARY_ACTION} onClick={() => saveBack(row)}
                          data-save-back aria-label={`Accept the library figure for ${text(row, 'name')}`}>
                          Save back
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {(previewing ? drifted : mine).length === 0 && (
                <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">
                  {previewing ? 'No line differs from the library.' : 'Nothing imported into this project yet.'}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default LibrarySyncViewBody;
