// 套餐与用量 —— 三条进度条(席位/记录/存储)、当前套餐与订阅状态、切换套餐。
//
// 进度条是 `<div>` 加宽度百分比,不是组件库里的控件:这个模板没有 Progress,而 `<progress>`
// 在各家浏览器里长得都不一样。无上限的那一条不画进度 —— 一条永远填不满的槽会被读成「快满了」
// 的反面,而真相是「这里没有闸」。
//
// 切档停在确认上是 mock 适配器的常态(`{ status: 'pending', confirmationId }`):它是用来演示
// 支付回调的,所以确认与取消两个出口都得画出来,否则订阅会永远卡在待确认。
import { useState, type JSX } from 'react';
import { BadgeCheck, CreditCard, X } from 'lucide-react';
import { trpc } from '@/lib/trpc';
import { cn } from '@/lib/utils';
import { pick } from './copy';
import {
  BODY_MUTED, FOCUS_RING, MICRO_LABEL, PRIMARY_ACTION, QUIET_ACTION, SECONDARY_ACTION,
  STATUS_CHIP, SURFACE, SURFACE_RADIUS, TITLE_CARD, TITLE_SECTION,
} from './design-system';

const FIELD = 'min-h-11 w-full rounded-md border bg-background px-3 text-sm ' + FOCUS_RING;

const COPY = {
  title: pick({ zh: '套餐与用量', en: 'Plan and usage', 'zh-TW': '方案與用量', ja: 'プランと使用量', ko: '요금제와 사용량', pt: 'Plano e uso', es: 'Plan y uso', fr: 'Forfait et consommation', de: 'Tarif und Nutzung', it: 'Piano e utilizzo', ru: 'Тариф и потребление', pl: 'Plan i zużycie', ar: 'الخطة والاستهلاك', tr: 'Plan ve kullanım', in: 'Paket dan pemakaian' }),
  intro: pick({ zh: '席位、记录与存储的用量,以及当前订阅。超出上限时新建记录和邀请用户会被拒绝并说明原因。', en: 'Seats, records and storage against their ceilings, plus the current subscription. Past a ceiling, creating records and inviting users is refused with the reason stated.', 'zh-TW': '席位、記錄與儲存的用量,以及目前訂閱。超出上限時新增記錄與邀請使用者會被拒絕並說明原因。', ja: '席数・レコード・ストレージの使用量と現在のサブスクリプション。上限を超えるとレコード作成とユーザー招待は理由つきで拒否されます。', ko: '좌석·레코드·저장 용량 사용량과 현재 구독. 상한을 넘으면 레코드 생성과 사용자 초대가 이유와 함께 거부됩니다.', pt: 'Assentos, registros e armazenamento em relação aos limites, além da assinatura atual. Passando do limite, criar registros e convidar usuários é recusado com o motivo.', es: 'Asientos, registros y almacenamiento frente a sus topes, más la suscripción actual. Superado el tope, crear registros e invitar usuarios se rechaza con el motivo.', fr: 'Sièges, enregistrements et stockage face à leurs plafonds, ainsi que l’abonnement en cours. Au-delà, la création d’enregistrements et les invitations sont refusées, motif à l’appui.', de: 'Sitze, Datensätze und Speicher gegen ihre Obergrenzen sowie das aktuelle Abo. Über der Grenze werden Anlegen und Einladen mit Begründung abgelehnt.', it: 'Postazioni, record e spazio rispetto ai limiti, più l’abbonamento in corso. Oltre il limite, creare record e invitare utenti viene rifiutato con la motivazione.', ru: 'Места, записи и хранилище относительно лимитов, а также текущая подписка. За лимитом создание записей и приглашения отклоняются с указанием причины.', pl: 'Miejsca, rekordy i przestrzeń wobec limitów oraz bieżąca subskrypcja. Po przekroczeniu tworzenie rekordów i zapraszanie jest odrzucane z podaniem powodu.', ar: 'المقاعد والسجلات والتخزين مقابل حدودها، إضافة إلى الاشتراك الحالي. بعد الحد يُرفض إنشاء السجلات ودعوة المستخدمين مع ذكر السبب.', tr: 'Koltuk, kayıt ve depolama tavanlarına karşı kullanım ve geçerli abonelik. Tavan aşılınca kayıt oluşturma ve kullanıcı daveti gerekçesiyle reddedilir.', in: 'Kursi, catatan, dan penyimpanan terhadap batasnya, serta langganan saat ini. Melewati batas, membuat catatan dan mengundang pengguna ditolak beserta alasannya.' }),
  seats: pick({ zh: '席位', en: 'Seats', 'zh-TW': '席位', ja: '席数', ko: '좌석', pt: 'Assentos', es: 'Asientos', fr: 'Sièges', de: 'Sitze', it: 'Postazioni', ru: 'Места', pl: 'Miejsca', ar: 'المقاعد', tr: 'Koltuklar', in: 'Kursi' }),
  records: pick({ zh: '记录', en: 'Records', 'zh-TW': '記錄', ja: 'レコード', ko: '레코드', pt: 'Registros', es: 'Registros', fr: 'Enregistrements', de: 'Datensätze', it: 'Record', ru: 'Записи', pl: 'Rekordy', ar: 'السجلات', tr: 'Kayıtlar', in: 'Catatan' }),
  storage: pick({ zh: '存储', en: 'Storage', 'zh-TW': '儲存', ja: 'ストレージ', ko: '저장 공간', pt: 'Armazenamento', es: 'Almacenamiento', fr: 'Stockage', de: 'Speicher', it: 'Spazio', ru: 'Хранилище', pl: 'Przestrzeń', ar: 'التخزين', tr: 'Depolama', in: 'Penyimpanan' }),
  unlimited: pick({ zh: '不限', en: 'Unlimited', 'zh-TW': '不限', ja: '無制限', ko: '무제한', pt: 'Ilimitado', es: 'Sin límite', fr: 'Illimité', de: 'Unbegrenzt', it: 'Illimitato', ru: 'Без лимита', pl: 'Bez limitu', ar: 'بلا حد', tr: 'Sınırsız', in: 'Tanpa batas' }),
  currentPlan: pick({ zh: '当前套餐', en: 'Current plan', 'zh-TW': '目前方案', ja: '現在のプラン', ko: '현재 요금제', pt: 'Plano atual', es: 'Plan actual', fr: 'Forfait actuel', de: 'Aktueller Tarif', it: 'Piano attuale', ru: 'Текущий тариф', pl: 'Bieżący plan', ar: 'الخطة الحالية', tr: 'Geçerli plan', in: 'Paket saat ini' }),
  statusTrial: pick({ zh: '试用中', en: 'Trial', 'zh-TW': '試用中', ja: 'トライアル', ko: '체험', pt: 'Teste', es: 'Prueba', fr: 'Essai', de: 'Testphase', it: 'Prova', ru: 'Пробный', pl: 'Wersja próbna', ar: 'تجريبي', tr: 'Deneme', in: 'Percobaan' }),
  statusActive: pick({ zh: '生效中', en: 'Active', 'zh-TW': '生效中', ja: '有効', ko: '활성', pt: 'Ativo', es: 'Activo', fr: 'Actif', de: 'Aktiv', it: 'Attivo', ru: 'Активна', pl: 'Aktywna', ar: 'نشط', tr: 'Etkin', in: 'Aktif' }),
  statusPastDue: pick({ zh: '已逾期', en: 'Past due', 'zh-TW': '已逾期', ja: '支払い遅延', ko: '연체', pt: 'Em atraso', es: 'Vencido', fr: 'En retard', de: 'Überfällig', it: 'Scaduto', ru: 'Просрочена', pl: 'Zaległa', ar: 'متأخر', tr: 'Gecikmiş', in: 'Terlambat' }),
  statusCancelled: pick({ zh: '已取消', en: 'Cancelled', 'zh-TW': '已取消', ja: '解約済み', ko: '취소됨', pt: 'Cancelado', es: 'Cancelado', fr: 'Annulé', de: 'Gekündigt', it: 'Annullato', ru: 'Отменена', pl: 'Anulowana', ar: 'ملغى', tr: 'İptal edildi', in: 'Dibatalkan' }),
  changePlan: pick({ zh: '切换套餐', en: 'Change plan', 'zh-TW': '切換方案', ja: 'プランを変更', ko: '요금제 변경', pt: 'Trocar de plano', es: 'Cambiar de plan', fr: 'Changer de forfait', de: 'Tarif wechseln', it: 'Cambia piano', ru: 'Сменить тариф', pl: 'Zmień plan', ar: 'تغيير الخطة', tr: 'Planı değiştir', in: 'Ganti paket' }),
  adapter: pick({ zh: '支付方式', en: 'Payment adapter', 'zh-TW': '支付方式', ja: '決済アダプター', ko: '결제 어댑터', pt: 'Adaptador de pagamento', es: 'Adaptador de pago', fr: 'Adaptateur de paiement', de: 'Zahlungsadapter', it: 'Adattatore di pagamento', ru: 'Платёжный адаптер', pl: 'Adapter płatności', ar: 'مهايئ الدفع', tr: 'Ödeme bağdaştırıcısı', in: 'Adaptor pembayaran' }),
  pending: pick({ zh: '这次切换停在待确认', en: 'This change is waiting for confirmation', 'zh-TW': '這次切換停在待確認', ja: 'この変更は確認待ちです', ko: '이 변경은 확인 대기 중입니다', pt: 'Esta mudança aguarda confirmação', es: 'Este cambio espera confirmación', fr: 'Ce changement attend une confirmation', de: 'Diese Änderung wartet auf Bestätigung', it: 'Questa modifica attende conferma', ru: 'Это изменение ждёт подтверждения', pl: 'Ta zmiana czeka na potwierdzenie', ar: 'هذا التغيير بانتظار التأكيد', tr: 'Bu değişiklik onay bekliyor', in: 'Perubahan ini menunggu konfirmasi' }),
  confirm: pick({ zh: '确认切换', en: 'Confirm the change', 'zh-TW': '確認切換', ja: '変更を確定', ko: '변경 확정', pt: 'Confirmar a mudança', es: 'Confirmar el cambio', fr: 'Confirmer le changement', de: 'Änderung bestätigen', it: 'Conferma la modifica', ru: 'Подтвердить смену', pl: 'Potwierdź zmianę', ar: 'تأكيد التغيير', tr: 'Değişikliği onayla', in: 'Konfirmasi perubahan' }),
  cancel: pick({ zh: '取消切换', en: 'Cancel the change', 'zh-TW': '取消切換', ja: '変更を取り消す', ko: '변경 취소', pt: 'Cancelar a mudança', es: 'Cancelar el cambio', fr: 'Annuler le changement', de: 'Änderung verwerfen', it: 'Annulla la modifica', ru: 'Отменить смену', pl: 'Anuluj zmianę', ar: 'إلغاء التغيير', tr: 'Değişikliği iptal et', in: 'Batalkan perubahan' }),
  used: pick({ zh: '已用', en: 'Used', 'zh-TW': '已用', ja: '使用中', ko: '사용', pt: 'Usado', es: 'Usado', fr: 'Utilisé', de: 'Genutzt', it: 'Usato', ru: 'Использовано', pl: 'Użyte', ar: 'مستخدم', tr: 'Kullanılan', in: 'Terpakai' }),
  overLimit: pick({ zh: '已超出上限', en: 'Over the ceiling', 'zh-TW': '已超出上限', ja: '上限を超過', ko: '상한 초과', pt: 'Acima do limite', es: 'Por encima del tope', fr: 'Au-delà du plafond', de: 'Über der Grenze', it: 'Oltre il limite', ru: 'Сверх лимита', pl: 'Powyżej limitu', ar: 'تجاوز الحد', tr: 'Tavanın üstünde', in: 'Melewati batas' }),
  applied: pick({ zh: '套餐已切换。', en: 'The plan has changed.', 'zh-TW': '方案已切換。', ja: 'プランを変更しました。', ko: '요금제를 변경했습니다.', pt: 'O plano foi alterado.', es: 'El plan ha cambiado.', fr: 'Le forfait a changé.', de: 'Der Tarif wurde gewechselt.', it: 'Il piano è cambiato.', ru: 'Тариф изменён.', pl: 'Plan został zmieniony.', ar: 'تم تغيير الخطة.', tr: 'Plan değişti.', in: 'Paket telah berubah.' }),
};

type Plan = { id: string; name: string; seatLimit: number | null; recordLimit: number | null; storageLimitBytes: number | null; priceNote: string };
type Usage = { ok: boolean; used: number; limit: number | null; message: string };
type Subscription = {
  planId: string; status: 'trial' | 'active' | 'past_due' | 'cancelled'; expiresAt: number | null;
  paymentAdapter: 'manual' | 'mock' | 'stripe';
  pendingChange: { confirmationId: string; planId: string; requestedAt: number } | null;
};

function bytes(value: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = Math.max(0, value);
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
  return `${unit === 0 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`;
}

function statusLabel(status: Subscription['status']): string {
  if (status === 'active') return COPY.statusActive;
  if (status === 'past_due') return COPY.statusPastDue;
  if (status === 'cancelled') return COPY.statusCancelled;
  return COPY.statusTrial;
}

/** 一条用量:有上限画槽,没上限只报数 —— 一条永远填不满的槽说的是假话。 */
function UsageBar({ label, usage, format }: { label: string; usage: Usage; format: (value: number) => string }) {
  const limited = typeof usage.limit === 'number';
  const ratio = limited && usage.limit ? Math.min(1, usage.used / Math.max(1, usage.limit)) : 0;
  const percent = Math.round(ratio * 100);
  const over = limited && usage.limit !== null && usage.used > usage.limit;
  return (
    <div className={cn(SURFACE, 'grid gap-2 p-4')} data-quota={label} data-quota-over={over ? 'true' : 'false'}>
      <div className="flex flex-wrap items-baseline gap-2">
        <span className={cn(TITLE_CARD, 'flex-1')}>{label}</span>
        <span className="text-sm tabular-nums">
          {format(usage.used)} / {limited && usage.limit !== null ? format(usage.limit) : COPY.unlimited}
        </span>
      </div>
      {limited ? (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2 w-full overflow-hidden rounded-full bg-muted"
        >
          <div
            data-quota-fill={percent}
            className={cn('h-full rounded-full', over ? 'bg-destructive' : 'bg-primary')}
            style={{ width: `${Math.max(2, percent)}%` }}
          />
        </div>
      ) : (
        <p className={MICRO_LABEL}>{COPY.unlimited}</p>
      )}
      {over && <p className="text-sm text-destructive">{COPY.overLimit} — {usage.message}</p>}
    </div>
  );
}

export function QuotaAdminSection(): JSX.Element | null {
  const utils = trpc.useUtils();
  const status = trpc.manusDomain.usersStatus.useQuery(undefined, { staleTime: 30_000, retry: false });
  const administrator = status.data?.administrator === true;
  const quota = trpc.manusDomain.quotaStatus.useQuery(undefined, { enabled: administrator });
  const refresh = () => utils.manusDomain.quotaStatus.invalidate();
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const fail = (error: { message: string }) => { setNote(null); setProblem(error.message); };
  const change = trpc.manusDomain.quotaChangePlan.useMutation({ onSuccess: () => { void refresh(); } });
  const confirm = trpc.manusDomain.quotaConfirmChange.useMutation({ onSuccess: () => { void refresh(); } });
  const abandon = trpc.manusDomain.quotaCancelChange.useMutation({ onSuccess: () => { void refresh(); } });
  const [wanted, setWanted] = useState('');
  const [adapter, setAdapter] = useState('');

  if (!administrator) return null;

  const plan = (quota.data?.plan ?? null) as Plan | null;
  const plans = (quota.data?.plans ?? []) as Plan[];
  const subscription = (quota.data?.subscription ?? null) as Subscription | null;
  const adapters = (quota.data?.adapters ?? []) as string[];
  const usage = (quota.data?.usage ?? null) as { users: Usage; records: Usage; storage: Usage } | null;
  const chosenPlan = wanted || plans.find(option => option.id !== plan?.id)?.id || plan?.id || '';
  const chosenAdapter = adapter || subscription?.paymentAdapter || adapters[0] || 'manual';
  const pending = subscription?.pendingChange ?? null;
  const pendingName = plans.find(option => option.id === pending?.planId)?.name ?? pending?.planId ?? '';

  return (
    <section data-quota-admin aria-labelledby="quota-admin-title" className="space-y-4">
      <div>
        <h2 id="quota-admin-title" className={TITLE_SECTION}>{COPY.title}</h2>
        <p className={cn(BODY_MUTED, 'mt-1')}>{COPY.intro}</p>
      </div>
      {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
      {note && <p role="status" className="text-sm text-primary">{note}</p>}

      {usage && (
        <div className="grid gap-3 sm:grid-cols-3" data-quota-usage>
          <UsageBar label={COPY.seats} usage={usage.users} format={value => String(value)} />
          <UsageBar label={COPY.records} usage={usage.records} format={value => String(value)} />
          <UsageBar label={COPY.storage} usage={usage.storage} format={bytes} />
        </div>
      )}

      <div className={cn(SURFACE, 'grid gap-3 p-4')} data-quota-plan>
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn(TITLE_CARD, 'flex-1')}>{COPY.currentPlan}: {plan?.name ?? '—'}</span>
          {subscription && (
            <span className={cn(STATUS_CHIP, subscription.status === 'active' ? 'border-primary/40 text-primary' : 'text-muted-foreground')}>
              {statusLabel(subscription.status)}
            </span>
          )}
        </div>
        {/* 三元而不是 `&&`:一个数字 0 或字符串 '0' 在 `&&` 左边会被 React 原样画出来 ——
            页面上就是套餐名下面孤零零一个 0。用 `? :` 让「没有」真的是不画。 */}
        {plan?.priceNote ? <p className={BODY_MUTED}>{plan.priceNote}</p> : null}

        {pending ? (
          <div className={cn(SURFACE_RADIUS, 'grid gap-2 border border-primary/40 bg-primary/5 p-3 text-sm')} data-quota-pending={pending.confirmationId}>
            <p className="font-medium">{COPY.pending}: {pendingName}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-business-utility="confirm-plan-change"
                className={PRIMARY_ACTION}
                onClick={() => confirm.mutate({ confirmationId: pending.confirmationId }, {
                  onSuccess: () => { setProblem(null); setNote(COPY.applied); }, onError: fail,
                })}
              >
                <BadgeCheck className="size-4" aria-hidden="true" />{COPY.confirm}
              </button>
              <button
                type="button"
                data-business-utility="cancel-plan-change"
                className={QUIET_ACTION}
                onClick={() => abandon.mutate(undefined, { onSuccess: () => { setProblem(null); setNote(null); }, onError: fail })}
              >
                <X className="size-4" aria-hidden="true" />{COPY.cancel}
              </button>
            </div>
          </div>
        ) : (
          <form
            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
            onSubmit={event => {
              event.preventDefault();
              if (!chosenPlan) return;
              setProblem(null); setNote(null);
              change.mutate({ planId: chosenPlan, adapter: chosenAdapter }, {
                onSuccess: result => { if (result.status === 'applied') setNote(COPY.applied); },
                onError: fail,
              });
            }}
          >
            <label className="grid gap-1 text-sm">
              <span className="font-medium">{COPY.changePlan}</span>
              <select name="quotaPlan" value={chosenPlan} onChange={event => setWanted(event.target.value)} className={FIELD}>
                {plans.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">{COPY.adapter}</span>
              <select name="quotaAdapter" value={chosenAdapter} onChange={event => setAdapter(event.target.value)} className={FIELD}>
                {adapters.map(option => <option key={option} value={option}>{option}</option>)}
              </select>
            </label>
            <button type="submit" data-business-utility="change-plan" className={SECONDARY_ACTION}>
              <CreditCard className="size-4" aria-hidden="true" />{COPY.changePlan}
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
