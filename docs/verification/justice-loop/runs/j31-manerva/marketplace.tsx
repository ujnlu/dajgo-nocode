// Marketplace — 「供应商展示物品，视觉搜索，无内部消息，通过WhatsApp联系」 and the visitor's
// 「浏览市场」. Visual search without a vector index is an honest thing: every listing carries
// the tags that describe what its photograph shows, and picking a listing finds the others
// that look like it. No message box anywhere — the contact route is WhatsApp, as asked.
import { useMemo, useState } from 'react';
import { useRecords } from '@/business';
import { PAGE_PAD, PAGE_STACK, SURFACE, SURFACE_PAD, PRIMARY_ACTION, SECONDARY_ACTION } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';

type Row = Record<string, unknown> & { id: string };
const text = (row: Row, key: string) => String(row[key] ?? '');
const num = (row: Row, key: string) => Number(row[key] ?? 0) || 0;
const money = (value: number) => value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const tagsOf = (row: Row) => text(row, 'visualTags').split(/[,、;]/u).map(part => part.trim().toLowerCase()).filter(Boolean);

/** How alike two listings look, by the tags their photographs were described with.
 *  Jaccard over the tag sets — exported so the ranking is testable without a browser. */
export function visualSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const left = new Set(a);
  const right = new Set(b);
  let shared = 0;
  for (const tag of left) if (right.has(tag)) shared += 1;
  return shared / (left.size + right.size - shared);
}

function MarketplaceViewBody() {
  const items = (useRecords('MarketItem').data ?? []) as Row[];
  const suppliers = (useRecords('Supplier').data ?? []) as Row[];
  const [query, setQuery] = useState('');
  const [likeId, setLikeId] = useState('');
  const [category, setCategory] = useState('');

  const categories = useMemo(
    () => [...new Set(items.map(row => text(row, 'category')).filter(Boolean))].sort(), [items]);

  const supplierOf = (id: string) => suppliers.find(row => row.id === id);

  const ranked = useMemo(() => {
    const anchor = items.find(row => row.id === likeId);
    const anchorTags = anchor ? tagsOf(anchor) : [];
    return items
      .filter(row => row.available !== false)
      .filter(row => !category || text(row, 'category') === category)
      .filter(row => !query.trim()
        || `${text(row, 'name')} ${text(row, 'category')} ${text(row, 'visualTags')} ${text(row, 'description')}`
          .toLowerCase().includes(query.trim().toLowerCase()))
      .map(row => ({ row, score: anchor ? visualSimilarity(anchorTags, tagsOf(row)) : 0 }))
      .sort((a, b) => anchor
        ? (b.score - a.score) || text(a.row, 'name').localeCompare(text(b.row, 'name'))
        : text(a.row, 'name').localeCompare(text(b.row, 'name')));
  }, [items, query, likeId, category]);

  const anchor = items.find(row => row.id === likeId);

  return (
    <div className={cn(PAGE_PAD, PAGE_STACK)}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Marketplace</h1>
        <p className="text-base text-muted-foreground">
          What suppliers are listing. Search by words, or pick a listing and see what looks like
          it. Contact goes straight to the supplier's WhatsApp — there is no inbox here.
        </p>
      </header>

      <div className={cn(SURFACE, SURFACE_PAD, 'flex flex-wrap items-end gap-3')}>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Search</span>
          <input className="h-9 w-56 rounded-md border bg-background px-2" value={query}
            onChange={event => setQuery(event.target.value)} placeholder="Rebar, scaffold…" aria-label="Search listings" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Category</span>
          <select className="h-9 rounded-md border bg-background px-2" value={category}
            onChange={event => setCategory(event.target.value)} aria-label="Filter by category">
            <option value="">All categories</option>
            {categories.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        {anchor && (
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Looks like <strong>{text(anchor, 'name')}</strong></span>
            <button type="button" className={SECONDARY_ACTION} onClick={() => setLikeId('')} data-clear-visual>
              Clear
            </button>
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-market-grid>
        {ranked.map(({ row, score }) => {
          const supplier = supplierOf(text(row, 'supplier'));
          const phone = supplier ? String(supplier.whatsapp ?? supplier.phone ?? '') : String(row.whatsapp ?? '');
          const digits = phone.replace(/[^0-9]/gu, '');
          return (
            <article key={row.id} className={cn(SURFACE, 'flex flex-col overflow-hidden')} data-market-card>
              {text(row, 'photo') && (
                <img src={text(row, 'photo')} alt={text(row, 'name')} className="h-40 w-full object-cover" loading="lazy" />
              )}
              <div className={cn(SURFACE_PAD, 'flex flex-1 flex-col gap-2')}>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-medium">{text(row, 'name')}</h2>
                  <span className="shrink-0 text-sm font-semibold tabular-nums">{money(num(row, 'unitPrice'))}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {text(row, 'category')} · per {text(row, 'unit') || 'unit'}
                  {supplier && <> · {String(supplier.name ?? '')}</>}
                </p>
                {tagsOf(row).length > 0 && (
                  <ul className="flex flex-wrap gap-1" aria-label="What the photograph shows">
                    {tagsOf(row).map(tag => (
                      <li key={tag} className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{tag}</li>
                    ))}
                  </ul>
                )}
                {score > 0 && (
                  <p className="text-xs text-muted-foreground" data-visual-score>
                    {Math.round(score * 100)}% visual match
                  </p>
                )}
                <div className="mt-auto flex flex-wrap gap-2 pt-2">
                  <button type="button" className={SECONDARY_ACTION} onClick={() => setLikeId(row.id)}
                    data-find-similar aria-label={`Find listings that look like ${text(row, 'name')}`}>
                    Find similar
                  </button>
                  {digits && (
                    <a className={PRIMARY_ACTION} data-whatsapp
                      href={`https://wa.me/${digits}?text=${encodeURIComponent(`Enquiry about ${text(row, 'name')}`)}`}
                      target="_blank" rel="noreferrer">WhatsApp</a>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {ranked.length === 0 && (
        <p className={cn(SURFACE, SURFACE_PAD, 'text-center text-muted-foreground')}>Nothing listed matches.</p>
      )}
    </div>
  );
}

export default MarketplaceViewBody;
