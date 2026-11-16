import { useState } from 'react';
import { Link } from 'wouter';
import { useActor, usePermissions, useRecords, viewReachableBy, navigationRolesFor } from '@/business';
import type { DomainRecord, SupportChecklistItem } from '@/business/types';
import { CONTRACT } from './contract-i18n';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PRIMARY_ACTION, SECONDARY_ACTION } from './design-system';
import { LoadFailure } from './load-failure';
import { externalHrefOf, LinkIcon } from './field-render';
import { FOOTER_COPY } from './copy';
import { cn } from '@/lib/utils';

export function checklistComplete(records: readonly DomainRecord[], item: SupportChecklistItem): boolean {
  return records.some(record => (item.requiredFields ?? []).every(field => {
    const value=record[field];return value !== null && value !== undefined && String(value).trim() !== '';
  }) && Object.entries(item.where ?? {}).every(([field, values]) => values.includes(record[field])));
}
function ChecklistItem({ item }: {item: SupportChecklistItem}) {
  const permission = usePermissions(item.entity);
  const {role, visibleViewIds} = useActor();
  const query = useRecords(permission.canRead ? item.entity : '');
  const view = CONTRACT.views.find(candidate => candidate.id === item.view);
  const complete = checklistComplete(query.data ?? [], item);
  const unknown = !permission.canRead || query.isLoading || query.isError;
  return <li className="flex flex-wrap items-center gap-3 rounded-lg border p-3" data-guide-item={item.id} data-complete={unknown ? 'unknown' : String(complete)}>
    <span role="checkbox" aria-checked={unknown ? 'mixed' : complete} aria-label={item.label} className={complete && !unknown ? 'text-[var(--business-status-success-foreground)]' : 'text-muted-foreground'}>{unknown ? '…' : complete ? '✓' : '○'}</span>
    {view && permission.canRead && viewReachableBy(view.id,role,navigationRolesFor(view.id),visibleViewIds) ? <Link href={view.path} className="underline-offset-4 hover:underline">{item.label}</Link> : <span>{item.label}</span>}
    {permission.canRead && query.isError && <LoadFailure compact className="basis-full" onRetry={() => { void query.refetch(); }} />}
  </li>;
}
export function AppSupport() {
  const [open, setOpen] = useState(false);
  const {role,visibleViewIds} = useActor();
  const support = CONTRACT.support;
  if (!support) return null;
  // A floating contact button is as often an external address as a page: 「全站右下角固定显示
  // WhatsApp 浮动按钮」 wants wa.me in a new tab, not a View. `url` is that half; the View
  // half stays exactly as it was.
  const feedbackUrl = externalHrefOf(support.feedback?.url);
  const feedback = feedbackUrl ? null : CONTRACT.views.find(view => view.id === support.feedback?.view);
  const guide = support.guide && support.guide.roles.includes(role) ? support.guide : undefined;
  return <>
    <aside data-app-notice className="border-b border-[var(--business-status-warning-border)] bg-[var(--business-status-warning-background)] px-5 py-3 text-sm text-[var(--business-status-warning-foreground)]">{support.notice}</aside>
    <div className="fixed bottom-5 end-5 z-40 flex flex-wrap justify-end gap-2">
      {guide && <button type="button" onClick={() => setOpen(true)} className={SECONDARY_ACTION}>{guide.label}</button>}
      {feedbackUrl && <a href={feedbackUrl} target="_blank" rel="noreferrer" data-external-link="" data-floating-contact="" className={cn(PRIMARY_ACTION, 'gap-2')}><LinkIcon href={feedbackUrl} className="size-4 shrink-0" />{support.feedback?.label}</a>}
      {feedback && viewReachableBy(feedback.id,role,navigationRolesFor(feedback.id),visibleViewIds) && <Link href={feedback.path} className={PRIMARY_ACTION}>{support.feedback?.label}</Link>}
    </div>
    {guide && <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[85vh] overflow-auto">
      <DialogHeader><DialogTitle>{guide.label}</DialogTitle></DialogHeader>
      <ul className="space-y-2">{guide.items.map(item => <ChecklistItem key={item.id} item={item} />)}</ul>
    </DialogContent></Dialog>}
  </>;
}

// 页面底部那一条。导航里放不下、读者却总去底部找的事实：营业时间、地址、电话、社交与隐私链接。
//
// 两份交付都因为它的缺席被扣分（餐厅站「无页脚（无营业时间/社交/隐私链接分区）」、
// 韩国租赁站「푸터 회사 정보 미구현」），而渲染器里根本没有这个结构 —— 不是画错了，是没有地方
// 可以把这些话说出来。声明才画：一个后台控制台不需要页脚，也就不会得到一个。
export function AppFooter() {
  const footer = CONTRACT.support?.footer;
  if (!footer) return null;
  const facts: readonly { key: string; label: string; value: string }[] = [
    { key: 'hours', label: FOOTER_COPY.hours, value: footer.hours ?? '' },
    { key: 'address', label: FOOTER_COPY.address, value: footer.address ?? '' },
    { key: 'phone', label: FOOTER_COPY.phone, value: footer.phone ?? '' },
    { key: 'email', label: FOOTER_COPY.email, value: footer.email ?? '' },
  ].filter(row => row.value.trim() !== '');
  const links = (footer.links ?? []).filter(link => externalHrefOf(link.url));
  if (facts.length === 0 && links.length === 0 && !footer.about && !footer.legal) return null;
  return (
    <footer data-app-footer className="mt-10 border-t bg-muted/30 px-5 py-8 text-sm">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
        {footer.about ? <p data-footer-about className="max-w-2xl text-muted-foreground">{footer.about}</p> : null}
        {facts.length > 0 ? (
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
            {facts.map(row => (
              <div key={row.key} data-footer-fact={row.key} className="min-w-0">
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{row.label}</dt>
                <dd data-record-text className="mt-1 whitespace-pre-line">{row.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {links.length > 0 ? (
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {links.map(link => {
              const href = externalHrefOf(link.url) as string;
              return (
                <li key={link.label}>
                  <a href={href} target="_blank" rel="noreferrer" data-external-link="" data-footer-link=""
                    className="inline-flex items-center gap-2 underline-offset-4 hover:underline">
                    <LinkIcon href={href} className="size-4 shrink-0" />{link.label}
                  </a>
                </li>
              );
            })}
          </ul>
        ) : null}
        {footer.legal ? <p data-footer-legal className="text-xs text-muted-foreground">{footer.legal}</p> : null}
      </div>
    </footer>
  );
}
