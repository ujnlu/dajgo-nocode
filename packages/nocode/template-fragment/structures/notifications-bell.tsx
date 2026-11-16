// 站内通知的铃铛,画在外壳侧栏里。
//
// 三条判据决定它存不存在:没登录不画、服务端没有这条过程(旧产品、或过程被裁掉)不画、
// 查询被拒也不画 —— 一个点开来永远是空的铃铛比没有铃铛更难解释。**不是画成灰的**。
//
// 未读数每 30 秒问一次(`refetchInterval`),这是「铃铛上的数字什么时候会自己变」的上限;
// 列表只在打开时才拉,关着的铃铛不该替读者付一次查询。
//
// `className` 必须接住并合并:外壳侧栏给的是宽度与外边距,组件自己只决定内部排布。
import { useState, type JSX } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { useLocation } from 'wouter';
import { trpc } from '@/lib/trpc';
import { useActor } from '@/business';
import { cn } from '@/lib/utils';
import { pick } from './copy';
import { CONTRACT } from './contract-i18n';
import { BODY_MUTED, FOCUS_RING, QUIET_ACTION, SURFACE, SURFACE_RADIUS } from './design-system';

const COPY = {
  title: pick({ zh: '通知', en: 'Notifications', 'zh-TW': '通知', ja: '通知', ko: '알림', pt: 'Notificações', es: 'Notificaciones', fr: 'Notifications', de: 'Benachrichtigungen', it: 'Notifiche', ru: 'Уведомления', pl: 'Powiadomienia', ar: 'الإشعارات', tr: 'Bildirimler', in: 'Notifikasi' }),
  unreadLabel: pick({ zh: '条未读', en: 'unread', 'zh-TW': '則未讀', ja: '件未読', ko: '개 읽지 않음', pt: 'não lidas', es: 'sin leer', fr: 'non lues', de: 'ungelesen', it: 'non lette', ru: 'непрочитанных', pl: 'nieprzeczytanych', ar: 'غير مقروءة', tr: 'okunmamış', in: 'belum dibaca' }),
  markAll: pick({ zh: '全部已读', en: 'Mark all read', 'zh-TW': '全部已讀', ja: 'すべて既読', ko: '모두 읽음', pt: 'Marcar todas como lidas', es: 'Marcar todas como leídas', fr: 'Tout marquer comme lu', de: 'Alle als gelesen', it: 'Segna tutte come lette', ru: 'Отметить все прочитанными', pl: 'Oznacz wszystkie jako przeczytane', ar: 'تعليم الكل كمقروء', tr: 'Tümünü okundu işaretle', in: 'Tandai semua dibaca' }),
  empty: pick({ zh: '没有通知。', en: 'No notifications.', 'zh-TW': '沒有通知。', ja: '通知はありません。', ko: '알림이 없습니다.', pt: 'Sem notificações.', es: 'Sin notificaciones.', fr: 'Aucune notification.', de: 'Keine Benachrichtigungen.', it: 'Nessuna notifica.', ru: 'Уведомлений нет.', pl: 'Brak powiadomień.', ar: 'لا توجد إشعارات.', tr: 'Bildirim yok.', in: 'Tidak ada notifikasi.' }),
  close: pick({ zh: '关闭通知列表', en: 'Close notifications', 'zh-TW': '關閉通知列表', ja: '通知一覧を閉じる', ko: '알림 목록 닫기', pt: 'Fechar notificações', es: 'Cerrar notificaciones', fr: 'Fermer les notifications', de: 'Benachrichtigungen schließen', it: 'Chiudi le notifiche', ru: 'Закрыть уведомления', pl: 'Zamknij powiadomienia', ar: 'إغلاق الإشعارات', tr: 'Bildirimleri kapat', in: 'Tutup notifikasi' }),
  loading: pick({ zh: '加载中…', en: 'Loading…', 'zh-TW': '載入中…', ja: '読み込み中…', ko: '불러오는 중…', pt: 'Carregando…', es: 'Cargando…', fr: 'Chargement…', de: 'Wird geladen…', it: 'Caricamento…', ru: 'Загрузка…', pl: 'Ładowanie…', ar: 'جارٍ التحميل…', tr: 'Yükleniyor…', in: 'Memuat…' }),
};

type NotificationRow = {
  id: string; title: string; body: string; link: string | null;
  kind: 'message' | 'approval' | 'system' | 'webhook'; createdAt: number; readAt: number | null;
};

const EXCERPT = 120;

// `triggerClassName` 与轨道里其它三个控件(助手、我的数据、系统设置)同名同义:外壳按
// `RAIL_CONTROL` 给它们统一的外形。`render-app.mjs` 早就在传这个 prop 了,而这个组件从来
// 没接过它 —— 生成出来的每个产品都在 `App.tsx` 上停在 TS2322,整条 typecheck 过不去。
export function NotificationsBell(
  { className, triggerClassName, iconOnly, panelClassName }: { className?: string; triggerClassName?: string; iconOnly?: boolean; panelClassName?: string },
): JSX.Element | null {
  const utils = trpc.useUtils();
  const { signedIn, loading } = useActor();
  const [open, setOpen] = useState(false);
  const [, navigate] = useLocation();
  const unread = trpc.manusDomain.notificationsUnread.useQuery(undefined, {
    enabled: signedIn && !loading,
    // 铃铛上的数字自己会变,而它变的时候没人点过任何东西 —— 这是唯一一处轮询。
    refetchInterval: 30_000,
    retry: false,
  });
  const list = trpc.manusDomain.notificationsList.useQuery({ limit: 20 }, { enabled: open, retry: false });
  const refresh = () => Promise.all([
    utils.manusDomain.notificationsUnread.invalidate(), utils.manusDomain.notificationsList.invalidate(),
  ]);
  const markRead = trpc.manusDomain.notificationsMarkRead.useMutation({ onSuccess: () => { void refresh(); } });
  const markAll = trpc.manusDomain.notificationsMarkAllRead.useMutation({ onSuccess: () => { void refresh(); } });

  // 没登录、还不知道是谁、或者这个产品的服务端根本没有这条过程 —— 三种情况都是「不画」。
  if (!signedIn || loading || unread.isError) return null;

  const count = Number(unread.data?.count ?? 0);
  const items = (list.data?.items ?? []) as NotificationRow[];

  const openItem = (item: NotificationRow) => {
    if (!item.readAt) markRead.mutate({ ids: [item.id] });
    setOpen(false);
    if (item.link) navigate(item.link);
  };

  return (
    <div className={cn('relative', className)} data-notifications-bell="true">
      <button
        type="button"
        data-business-utility="notifications"
        data-notifications-open={open ? 'true' : 'false'}
        aria-expanded={open}
        aria-label={count > 0 ? `${COPY.title} · ${count} ${COPY.unreadLabel}` : COPY.title}
        className={cn(QUIET_ACTION, iconOnly ? 'relative' : 'relative w-full justify-start gap-2', triggerClassName)}
        onClick={() => setOpen(current => !current)}
      >
        <Bell className="size-4" aria-hidden="true" />
        {/* `iconOnly`:轨道底部那一排里,这个控件只留铃铛。名字不能跟着一起消失 —— `aria-label`
            在上面,`sr-only` 在这里,两条都留着:前者是控件的可达名,后者是同一句话在读屏的
            阅读流里的位置。图标按钮最常见的坏法是把两条一起删掉。 */}
        <span className={iconOnly ? 'sr-only' : 'min-w-0 flex-1 truncate text-start'}>{COPY.title}</span>
        {count > 0 && (
          <span
            data-notifications-unread={count}
            className={cn(
              'inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 py-0.5 text-xs font-semibold tabular-nums text-primary-foreground',
              // 只剩图标时角标没有行内位置可站,挂到方块的右上角。逻辑属性,RTL 自己镜像。
              iconOnly && 'absolute end-0.5 top-0.5 px-1 leading-4',
            )}
          >
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label={COPY.close}
            className={cn('fixed inset-0 z-40 cursor-default bg-transparent', FOCUS_RING)}
            onClick={() => setOpen(false)}
          />
          <div
            data-notifications-panel="true"
            role="dialog"
            aria-label={COPY.title}
            // 面板往哪边开是**调用方**的事，不是这个文件的：它自己不知道铃铛坐在页面顶部的工具条里
            // 还是一条满高导轨的最后一行。`top-full` 是前者的答案，也是默认值；后者
            // 往下开就掉出视口 —— 实测 1440x1000，铃铛在 y=896，面板 y 944–1026，26px 在折下。
            // 同 `RecordSearch` / `RoleSwitcher` 的 `panelClassName` 一个约定：合并在最后，所以
            // 调用方给的 `bottom-full top-auto` 能盖掉上面这一对。
            className={cn(SURFACE, 'absolute z-50 mt-1 max-h-96 w-[min(22rem,calc(100vw-2rem))] overflow-y-auto p-2 shadow-lg', 'start-0 top-full', panelClassName)}
          >
            <div className="flex items-center gap-2 px-1 pb-2">
              <span className="min-w-0 flex-1 text-sm font-medium">{COPY.title}</span>
              {count > 0 && (
                <button type="button" data-business-utility="notifications-mark-all" className={QUIET_ACTION} onClick={() => markAll.mutate(undefined)}>
                  <CheckCheck className="size-4" aria-hidden="true" />{COPY.markAll}
                </button>
              )}
            </div>
            {list.isLoading && <p className={cn(BODY_MUTED, 'px-1 py-2')}>{COPY.loading}</p>}
            {!list.isLoading && items.length === 0 && (
              <p className={cn(BODY_MUTED, 'px-1 py-2')} data-empty-state>{COPY.empty}</p>
            )}
            <ul className="grid gap-1">
              {items.map(item => (
                <li key={item.id}>
                  <button
                    type="button"
                    data-notification={item.id}
                    data-notification-read={item.readAt ? 'true' : 'false'}
                    data-business-utility="open-notification"
                    className={cn(
                      SURFACE_RADIUS, FOCUS_RING,
                      'grid w-full gap-0.5 px-2 py-2 text-start hover:bg-accent hover:text-accent-foreground',
                      item.readAt ? '' : 'bg-primary/5',
                    )}
                    onClick={() => openItem(item)}
                  >
                    <span className="text-sm font-medium">{item.title}</span>
                    {item.body && (
                      <span className={cn(BODY_MUTED, 'line-clamp-2')}>
                        {item.body.length > EXCERPT ? `${item.body.slice(0, EXCERPT)}…` : item.body}
                      </span>
                    )}
                    <span className="text-xs text-muted-foreground">
                      {new Date(item.createdAt).toLocaleString(CONTRACT.locale ?? undefined)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
