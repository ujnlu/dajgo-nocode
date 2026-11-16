// Feed — 「卡片替代通知面板，按角色过滤，快速操作按钮」 and 「卡片状态：已读/未读，持久化直到
// 用户处理」. Read state is a column on the record, not a browser preference: the request says
// it persists until the user handles it, and a value in localStorage would not survive the
// reader moving to the site office's tablet.
import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import type { DomainRecord } from '@/business';
import { useRecords, useUpdateRecord, useActor } from '@/business';
import { PAGE_PAD, PAGE_STACK, SURFACE, SURFACE_PAD, PRIMARY_ACTION, SECONDARY_ACTION } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';

type Row = Record<string, unknown> & { id: string };
const text = (row: Row, key: string) => String(row[key] ?? '');

/** Does this card belong in front of this role?
 *
 *  `audience` holds what a person picked from a closed list — 「Project manager」,
 *  「Administrator」 — while a role is an id: `pm`, `admin`. Comparing the two directly is
 *  never equal for exactly those two, and the page a project manager opens is empty.
 *  So the role's own label counts too, and each `/`-separated part of it.
 *  Exported so the rule is testable on its own. */
const flatten = (value: string) => value.toLowerCase().replace(/[^a-z]/gu, '');
export function cardIsFor(audience: string, role: string, label = ''): boolean {
  const mine = new Set([flatten(role), ...label.split('/').map(flatten)].filter(Boolean));
  if (mine.has('admin')) mine.add('administrator');
  if (mine.has('administrator')) mine.add('admin');
  if (mine.has('pm')) mine.add('projectmanager');
  if (mine.has('projectmanager')) mine.add('pm');
  const wanted = audience.split(/[,、;]/u).map(flatten).filter(Boolean);
  return wanted.length === 0 || wanted.includes('all') || wanted.some(one => mine.has(one));
}

function CardFeedViewBody() {
  const cards = (useRecords('FeedCard').data ?? []) as Row[];
  const projects = (useRecords('Project').data ?? []) as Row[];
  const { update: updateCard } = useUpdateRecord('FeedCard');
  const actor = useActor();
  const role = actor?.role ?? 'visitor';

  const [filter, setFilter] = useState<'unread' | 'all'>('unread');
  const [notice, setNotice] = useState<string | null>(null);

  const roleLabel = String((actor as { label?: string } | null)?.label ?? '');
  const mine = useMemo(() => cards.filter(row => cardIsFor(text(row, 'audience'), role, roleLabel)),
    [cards, role, roleLabel]);
  const unread = mine.filter(row => text(row, 'readState') !== 'Read' && text(row, 'readState') !== 'Handled');
  const shown = filter === 'unread' ? unread : mine;

  const projectName = (id: string) => {
    const row = projects.find(other => other.id === id);
    return row ? (text(row, 'name') || text(row, 'code')) : '';
  };

  const mark = async (row: Row, state: 'Read' | 'Handled' | 'Unread') => {
    await updateCard(row as unknown as DomainRecord, { readState: state });
    setNotice(`${text(row, 'title')} marked ${state.toLowerCase()}.`);
  };

  return (
    <div className={cn(PAGE_PAD, PAGE_STACK)}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Feed</h1>
        <p className="text-base text-muted-foreground">
          What needs you, as {role}. A card stays here until you handle it — marking it read is
          recorded on the card itself, so it is the same on every device you sign in from.
        </p>
      </header>

      <div className={cn(SURFACE, SURFACE_PAD, 'flex flex-wrap items-center gap-3')}>
        <div className="flex gap-2" role="group" aria-label="Filter cards">
          <button type="button" className={filter === 'unread' ? PRIMARY_ACTION : SECONDARY_ACTION}
            aria-pressed={filter === 'unread'} onClick={() => setFilter('unread')} data-filter-unread>
            Needs me ({unread.length})
          </button>
          <button type="button" className={filter === 'all' ? PRIMARY_ACTION : SECONDARY_ACTION}
            aria-pressed={filter === 'all'} onClick={() => setFilter('all')} data-filter-all>
            All ({mine.length})
          </button>
        </div>
        {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
      </div>

      <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-4 sm:grid-cols-3')} data-feed-summary>
        <div>
          <p className="text-2xl font-semibold tabular-nums">{unread.length}</p>
          <p className="text-sm text-muted-foreground">Waiting on you</p>
        </div>
        <div>
          <p className="text-2xl font-semibold tabular-nums">
            {mine.filter(row => text(row, 'readState') === 'Handled').length}
          </p>
          <p className="text-sm text-muted-foreground">Handled</p>
        </div>
        <div>
          <p className="text-2xl font-semibold tabular-nums">{mine.length}</p>
          <p className="text-sm text-muted-foreground">Addressed to {role}</p>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-card-feed>
        {shown.map(row => {
          const state = text(row, 'readState') || 'Unread';
          const handled = state === 'Handled';
          const route = text(row, 'targetRoute');
          return (
            <article key={row.id} className={cn(SURFACE, SURFACE_PAD, 'flex flex-col gap-2',
              state === 'Unread' && 'border-primary/60')} data-feed-card data-read-state={state}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-base font-medium">{text(row, 'title')}</h2>
                <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs',
                  state === 'Unread' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>
                  {state}
                </span>
              </div>
              {text(row, 'project') && (
                <p className="text-xs text-muted-foreground">{projectName(text(row, 'project'))}</p>
              )}
              <p className="text-sm text-muted-foreground">{text(row, 'body')}</p>
              <div className="mt-auto flex flex-wrap gap-2 pt-2">
                {route && (
                  <Link href={route} className={SECONDARY_ACTION} data-card-open>
                    {text(row, 'quickAction') || 'Open'}
                  </Link>
                )}
                {!handled && (
                  <button type="button" className={PRIMARY_ACTION} onClick={() => mark(row, 'Handled')}
                    data-card-handle>Handle</button>
                )}
                {state === 'Unread' ? (
                  <button type="button" className={SECONDARY_ACTION} onClick={() => mark(row, 'Read')}
                    data-card-read>Mark read</button>
                ) : (
                  <button type="button" className={SECONDARY_ACTION} onClick={() => mark(row, 'Unread')}
                    data-card-unread>Mark unread</button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {mine.length > 0 && (
        <section className={cn(SURFACE, SURFACE_PAD, 'space-y-2')} data-feed-by-project>
          <h2 className="text-lg font-medium">By project</h2>
          <p className="text-sm text-muted-foreground">
            Where the cards addressed to {role} are sitting.
          </p>
          <ul className="divide-y">
            {[...new Set(mine.map(row => text(row, 'project')))].map(id => {
              const forProject = mine.filter(row => text(row, 'project') === id);
              const waiting = forProject.filter(row => text(row, 'readState') === 'Unread').length;
              return (
                <li key={id || 'none'} className="flex items-baseline justify-between gap-3 py-2">
                  <span>{projectName(id) || 'No project'}</span>
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {waiting} waiting · {forProject.length} total
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {shown.length === 0 && (
        <p className={cn(SURFACE, SURFACE_PAD, 'text-center text-muted-foreground')}>
          {filter === 'unread' ? 'Nothing is waiting on you.' : 'No cards are addressed to this role.'}
        </p>
      )}
    </div>
  );
}

export default CardFeedViewBody;
