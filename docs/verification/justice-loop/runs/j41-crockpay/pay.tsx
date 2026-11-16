// 支付页面 —— 请求 §4 第 2–5 步。付款人从邮件/短信里的 token 链接进来（`?token=`，有效 7 天），
// 页面先把债权人认出来：logo、品牌色、联系邮箱与电话，都印在付款人眼前，而不是只有一个名字。
// 确认后由服务端的钱包规则按优先级 1→2→3 尝试，失败自动切换；成功后这一页就地出收据，
// 收据同样带债权人信息，可打印成 PDF。集成通道（Stripe / PayPal / Apple Pay / Google Pay / NFC）
// 逐条列出这笔支付实际走过的路径，而不是只在设置里声明一句。
import { useEffect, useMemo, useState } from 'react';
import { useCreateRecord, useRecords, ViewRoot, navigationRolesFor, ReadGate, useActor, viewReachableBy } from '@/business';
import { viewById } from '@/contract';
import { pick } from '@/components/structures/copy';
import { PRIMARY_ACTION, SECONDARY_ACTION, SURFACE, SURFACE_PAD, PAGE_PAD, PAGE_STACK } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';

type Row = Record<string, unknown> & { id: string };

/** token 就是请求参考号：链接 `?token=PR-0013` 打开时直接选中那一笔。 */
export function tokenFromLocation(search: string): string {
  const params = new URLSearchParams(search);
  return (params.get('token') ?? params.get('t') ?? '').trim();
}
/** 链接 7 天有效：过期由请求自己的失效日判定，不靠猜。 */
export function linkState(expiresOn: unknown, today = new Date()): { valid: boolean; days: number } {
  const when = new Date(String(expiresOn ?? ''));
  if (Number.isNaN(when.getTime())) return { valid: true, days: 7 };
  const days = Math.ceil((when.getTime() - today.getTime()) / 86400000);
  return { valid: days >= 0, days };
}
const money = (value: unknown) => `€ ${Number(value ?? 0).toLocaleString('it-IT', { minimumFractionDigits: 2 })}`;
const GATEWAY: Record<string, string> = { '银行卡': 'Stripe', 'Stripe 银行卡': 'Stripe', 'PayPal': 'PayPal', 'Apple Pay': 'Apple Pay', 'Google Pay': 'Google Pay', 'NFC': 'NFC', '银行账户': 'Stripe SEPA' };

function PayViewBody() {
  const requests = (useRecords('PaymentRequest').data ?? []) as Row[];
  const dealers = (useRecords('Dealer').data ?? []) as Row[];
  const sources = (useRecords('PaymentSource').data ?? []) as Row[];
  const payments = (useRecords('Payment', { refreshMs: 4000 }).data ?? []) as Row[];
  const notices = (useRecords('NotificationLog').data ?? []) as Row[];
  const { create, isPending } = useCreateRecord('Payment');
  const [chosen, setChosen] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Row | null>(null);

  const token = typeof window === 'undefined' ? '' : tokenFromLocation(window.location.search);
  const payable = useMemo(() => requests.filter(row => String(row.status ?? '') !== '已支付'), [requests]);
  useEffect(() => {
    if (chosen) return;
    const byToken = token ? requests.find(row => String(row.reference ?? '') === token) : null;
    setChosen(String((byToken ?? payable[0])?.id ?? ''));
  }, [token, requests, payable, chosen]);

  const request = requests.find(row => row.id === chosen) ?? null;
  const dealer = request ? dealers.find(row => row.id === String(request.dealer ?? '') || String(row.name ?? '') === String(request.dealer ?? '')) ?? null : null;
  // 付款人只读得到自己的经销商行；别人的那一笔仍要认得出向谁付款，就退回请求自己存的名字。
  const creditorName = String(dealer?.brand ?? dealer?.name ?? request?.dealer ?? '债权人');
  const link = linkState(request?.linkExpiresOn);
  const wallet = useMemo(() => sources.filter(row => row.active !== false).sort((left, right) => Number(left.priority ?? 0) - Number(right.priority ?? 0)), [sources]);
  const brandColor = String(dealer?.brandColor ?? '#4f46e5');

  const pay = async () => {
    if (!request) return;
    setNotice(null);
    const created = await create({ request: request.id, payer: String(request.payer ?? ''), dealer: String(request.dealer ?? ''),
      amount: Number(request.amount ?? 0), paidOn: new Date().toISOString().slice(0, 10) }).catch((error: unknown) => { setNotice(String((error as Error).message ?? error)); return null; });
    if (created && typeof created === 'object') setReceipt(created as Row);
  };
  const latest = receipt ?? payments.find(row => String(row.request ?? '') === String(request?.id ?? '__')) ?? null;

  return (
    <ViewRoot viewId="pay" className={cn(PAGE_PAD, PAGE_STACK, 'mx-auto max-w-3xl')}>
      <h1 className="text-3xl font-bold tracking-tight">支付页面</h1>
      {/* 债权人抬头：品牌色、logo、联系方式 —— 付款人要先认得出向谁付款。 */}
      <header className="overflow-hidden rounded-2xl border border-border" data-creditor="">
        <div className="flex flex-wrap items-center gap-3 p-5" style={{ background: brandColor }}>
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-lg font-black" style={{ color: brandColor }} data-creditor-logo="">
            {creditorName.slice(0, 2).toUpperCase()}
          </span>
          <span className="grid">
            <span className="text-lg font-bold text-white" data-field-value="">{creditorName}</span>
            <span className="text-sm text-white/85" data-field-value="">{String(dealer?.contactEmail ?? '')} · {String(dealer?.contactPhone ?? '')}</span>
          </span>
        </div>
        <p className="px-5 py-3 text-sm text-muted-foreground">支付由 stripe 完成；CrockPay 是这笔款项的支付系统。</p>
      </header>

      <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-3')} data-request="">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">选择要支付的请求</span>
          <select className="rounded-lg border border-border bg-background px-3 py-2" value={chosen} data-request-picker="" onChange={event => { setChosen(event.target.value); setReceipt(null); }}>
            {payable.map(row => <option key={row.id} value={row.id}>{String(row.reference ?? '')} · {money(row.amount)} · {String(row.type ?? '')}</option>)}
          </select>
        </label>
        {token && <p className="text-sm" data-token-notice="">链接口令 <strong>{token}</strong>：{link.valid ? `有效，还剩 ${Math.max(0, link.days)} 天` : '已过期，请让经销商重新发送'}</p>}
        {request && (
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">金额</dt><dd className="text-2xl font-black tabular-nums" data-field-value="">{money(request.amount)}</dd></div>
            <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">到期日</dt><dd data-field-value="">{String(request.dueDate ?? '')}</dd></div>
            <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">类型</dt><dd data-field-value="">{String(request.type ?? '')}{Number(request.installments ?? 0) > 1 ? ` · ${String(request.installments)} 期，每期 ${money(request.installmentAmount)}` : ''}</dd></div>
            <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">说明</dt><dd data-field-value="">{String(request.description ?? '')}</dd></div>
          </dl>
        )}
      </section>

      <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-2')} data-wallet="">
        <h2 className="text-lg font-semibold">智能钱包将按这个顺序尝试</h2>
        <ol className="grid gap-2 text-sm">
          {wallet.map(row => (
            <li key={row.id} data-record-id={row.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-xs font-bold" data-field-value="">{String(row.priority ?? '')}</span>
              <span className="font-medium" data-field-value="">{String(row.label ?? '')}</span>
              <span className="text-xs text-muted-foreground" data-gateway="">通道 {GATEWAY[String(row.kind ?? '')] ?? String(row.kind ?? '')}</span>
              {row.simulateFailure === true && <span className="ms-auto text-xs text-destructive" data-field-value="">演示：这条来源会扣款失败</span>}
            </li>
          ))}
          {wallet.length === 0 && <li data-empty-state="" className="rounded-lg border border-dashed border-border px-3 py-4 text-muted-foreground">还没有启用的支付来源。注册时至少要留一条来源，否则钱包无从尝试。</li>}
        </ol>
        <span className="flex flex-wrap gap-2">
          <button type="button" className={PRIMARY_ACTION} data-business-capability="create" data-business-action="create" data-pay="" disabled={!request || isPending || wallet.length === 0} onClick={() => { void pay(); }}>
            {isPending ? '扣款中…' : '确认支付'}
          </button>
        </span>
        {notice && <p role="alert" className="text-sm text-destructive" data-pay-error="">{notice}</p>}
      </section>

      {latest && (
        <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-3')} data-receipt="">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl text-sm font-black text-white" style={{ background: brandColor }}>{creditorName.slice(0, 2).toUpperCase()}</span>
            <span className="grid">
              <h2 className="text-lg font-semibold">收据 {String(latest.paymentReference ?? '')}</h2>
              <span className="text-xs text-muted-foreground" data-field-value="">{creditorName} · {String(dealer?.contactEmail ?? '')} · {String(dealer?.contactPhone ?? '')}</span>
            </span>
            <button type="button" className={cn(SECONDARY_ACTION, 'ms-auto')} data-receipt-print="" onClick={() => window.print()}>打印收据</button>
          </div>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">结果</dt><dd className="font-semibold" data-field-value="">{String(latest.result ?? '')}</dd></div>
            <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">金额</dt><dd data-field-value="">{money(latest.amount)}</dd></div>
            <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">支付日期</dt><dd data-field-value="">{String(latest.paidOn ?? '')}</dd></div>
            <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">payout 日期</dt><dd data-field-value="">{String(latest.payoutDate ?? '')}</dd></div>
          </dl>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">通道尝试记录</p>
            <pre className="mt-1 whitespace-pre-wrap rounded-lg border border-border p-3 text-sm" data-attempts="">{String(latest.attempts ?? '')}</pre>
          </div>
        </section>
      )}
      <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-2')} data-channels="">
        <h2 className="text-lg font-semibold">支付通道与通知</h2>
        <p className="text-sm text-muted-foreground">扣款走 Stripe；下面是这个付款人可用的通道，以及这笔款项发出的通知记录。</p>
        <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
          {['Stripe 银行卡', 'PayPal', 'Apple Pay', 'Google Pay', 'NFC'].map(name => {
            const held = wallet.some(row => (GATEWAY[String(row.kind ?? '')] ?? String(row.kind ?? '')).includes(name.split(' ')[0]));
            return (
              <li key={name} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2" data-channel={name}>
                <span className={cn('h-2 w-2 rounded-full', held ? 'bg-primary' : 'bg-muted-foreground/40')} />
                <span data-field-value="">{name}</span>
                <span className="ms-auto text-xs text-muted-foreground" data-field-value="">{held ? '已绑定' : '可添加'}</span>
              </li>
            );
          })}
        </ul>
        <ul className="grid gap-1.5 text-sm">
          {notices.slice(0, 4).map(row => (
            <li key={row.id} data-record-id={row.id} className="rounded-lg border border-border px-3 py-2">
              <span className="font-medium" data-field-value="">{String(row.channel ?? '')} · {String(row.title ?? '')}</span>
              <span className="block text-xs text-muted-foreground" data-field-value="">{String(row.body ?? '').slice(0, 90)}</span>
            </li>
          ))}
          {notices.length === 0 && <li data-empty-state="" className="rounded-lg border border-dashed border-border px-3 py-3 text-muted-foreground">这笔请求还没有发出通知。支付结果会通过邮件与短信送达。</li>}
        </ul>
      </section>
    </ViewRoot>
  );
}

export default function PayView() {
  const view = viewById('pay');
  const { role, visibleViewIds } = useActor();
  if (!view) return null;
  if (!viewReachableBy('pay', role, navigationRolesFor('pay'), visibleViewIds)) {
    return (
      <div role="alert" data-route-denied="true" className="mx-auto max-w-xl p-6 sm:p-8">
        <p>{pick({ zh: '当前角色无权查看此页面。导航中列出的，是这个角色可以打开的页面。', en: 'Your role cannot open this page.', it: 'Il tuo ruolo non può aprire questa pagina.' })}</p>
      </div>
    );
  }
  return (
    <ReadGate entity={view.entities[0]}>
      <PayViewBody />
    </ReadGate>
  );
}
