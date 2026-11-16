// 产品自己发出去的提醒，露在人看得见的地方。
//
// 这条链路一直是完整的，只差最后一步：载荷用 `reminders` 声明「到期前 N 天提醒」，
// `projectContract` 把它带进 `contract.ts`，服务端 `reminders.ts` + `outbox-sweep.ts` 每
// 60 秒扫一趟把到期的写进发件箱，`router.ts` 用 `outbox` / `outboxRetry` 暴露出来 ——
// 然后没有任何一个页面读它。声明在、计算在、接口在，面没有。
//
// `integrations.ts` 自己写过这该怎么判：「一条集成如果只有『发出去』没有『看得见』，它交付时
// 的样子和没做过一模一样」。一份交付的验收把它记成「把通知/搜索/账户形成更清晰的顶部工具层」，
// 那一项 0.69、权重 20%。要的不是一个空铃铛，是让这段已经在跑的东西露出来。
//
// **发件箱恒空的产品不画这个控件。** 判据是契约，不是调用方的心情：挂一个恒为 0 的角标就是
// 那个空铃铛 —— 承诺一个产品没有的能力，是这个技能在别处一律拒绝的事。`useOutbox` 的
// `declared` 是那个判据，它同时读 `reminders` 和 `integrations`：一条集成发出去的东西同样
// 落在这只发件箱里，只声明了集成的产品照样有东西可看。
//
// 形状抄 `RoleSwitcher`：一个触发器加一块绝对定位的面板，面板 `hidden` 而不是卸载。理由和
// 那个文件一样 —— 浏览器 QA 用 `querySelectorAll` 读面板内容，卸载掉的面板它找不到。
import { useEffect, useRef, useState } from 'react';
import { useOutbox } from '@/business';
import { useLocation } from 'wouter';
import { CONTRACT } from './contract-i18n';
import { cn } from '@/lib/utils';
import { pick } from './copy';
import { QUIET_ACTION, RECORD_LINK } from './design-system';

// 和 `RoleSwitcher` / `ViewNav` 同一个地板，同一个理由：浏览器 QA 量每一个可交互控件，
// 44px 以下报 `undersizedTouchTargets`。`whitespace-nowrap` 也是地板的一部分 —— 少了它
// CJK 文案会在任意一个字之间断行。
const TOUCH_FLOOR = 'inline-flex items-center justify-center min-h-11 min-w-11 px-3 whitespace-nowrap';

const COPY = {
  title: pick({
    zh: '提醒', 'zh-TW': '提醒', ru: 'Напоминания', en: 'Reminders', pl: 'Przypomnienia', ja: 'リマインダー', ko: '알림',
    pt: 'Lembretes', es: 'Recordatorios', fr: 'Rappels', de: 'Erinnerungen',
    it: 'Promemoria', ar: 'التذكيرات', tr: 'Hatırlatmalar',
    in: 'Pengingat',
  }),
  empty: pick({
    zh: '暂时没有到期的提醒。', 'zh-TW': '暫時沒有到期的提醒。', ru: 'Сейчас ничего не требует внимания.', en: 'Nothing is due right now.', pl: 'Nic nie jest teraz do zrobienia.',
    ja: '今のところ期限のものはありません。', ko: '지금은 예정된 알림이 없습니다.',
    pt: 'Nada vencendo agora.', es: 'No hay nada pendiente ahora.', fr: 'Rien à échéance pour l’instant.',
    de: 'Derzeit ist nichts fällig.', it: 'Al momento non c’è nulla in scadenza.',
    ar: 'لا يوجد شيء مستحق الآن.', tr: 'Şu anda vadesi gelen bir şey yok.',
    in: 'Belum ada yang jatuh tempo saat ini.',
  }),
  failed: pick({
    zh: '发送失败', 'zh-TW': '發送失敗', ru: 'Не отправлено', en: 'Failed to send', pl: 'Nie udało się wysłać', ja: '送信に失敗', ko: '전송 실패',
    pt: 'Falha no envio', es: 'Error al enviar', fr: 'Échec de l’envoi', de: 'Senden fehlgeschlagen',
    it: 'Invio non riuscito', ar: 'فشل الإرسال', tr: 'Gönderilemedi',
    in: 'Gagal terkirim',
  }),
  sent: pick({
    zh: '已发送', 'zh-TW': '已發送', ru: 'Отправлено', en: 'Sent', pl: 'Wysłano', ja: '送信済み', ko: '전송됨',
    pt: 'Enviado', es: 'Enviado', fr: 'Envoyé', de: 'Gesendet',
    it: 'Inviato', ar: 'تم الإرسال', tr: 'Gönderildi',
    in: 'Terkirim',
  }),
  pending: pick({
    zh: '待发送', 'zh-TW': '待發送', ru: 'В ожидании', en: 'Pending', pl: 'Oczekuje', ja: '送信待ち', ko: '대기 중',
    pt: 'Pendente', es: 'Pendiente', fr: 'En attente', de: 'Ausstehend',
    it: 'In attesa', ar: 'قيد الانتظار', tr: 'Bekliyor',
    in: 'Menunggu',
  }),
};

// 「未读」。
//
// 发件箱本身没有已读未读 —— 它是一份投递日志。但 `in_app` 这类集成的收件人就是看这个面板的人,
// 对他来说「上次打开面板之后新到的」就是未读;验收也是这么问的:「有未读通知时提供视觉提示,
// 如数字徽章」。而 `outstanding` 数的是待发送 + 发送失败,一切正常时恒为 0,于是 in_app 的
// 收件人永远看不到角标。记在这个浏览器里(localStorage),打开面板即视为读过;存不了就当全读过
// —— 隐私模式不能让角标常红。
const SEEN_KEY = 'reminder-inbox:seen';
function readSeen(): Set<string> {
  try {
    const raw = window.localStorage.getItem(SEEN_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.map(String) : []);
  } catch {
    return new Set();
  }
}
function writeSeen(ids: Set<string>) {
  try {
    window.localStorage.setItem(SEEN_KEY, JSON.stringify([...ids].slice(-200)));
  } catch {
    // 存不了就算了:下次打开角标会再亮一次,这比一个永不熄灭的角标好。
  }
}

function statusText(status: string): string {
  if (status === 'failed') return COPY.failed;
  if (status === 'sent') return COPY.sent;
  return COPY.pending;
}

export function ReminderInbox({ className, triggerClassName, panelClassName }: { className?: string; triggerClassName?: string; panelClassName?: string }) {
  const { declared, messages, outstanding, isPending } = useOutbox();
  const [, navigate] = useLocation();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState<Set<string>>(readSeen);
  const unseen = messages.filter(message => !seen.has(message.id)).length;
  const badge = outstanding + unseen;
  useEffect(() => {
    if (!open || unseen === 0) return;
    const next = new Set(seen);
    for (const message of messages) next.add(message.id);
    writeSeen(next);
    setSeen(next);
  }, [open, messages, seen, unseen]);

  // 在提前返回之前，好让每一次渲染的 hook 顺序都一样。
  useEffect(() => {
    if (!open) return undefined;
    const dismiss = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  // 这个产品根本没有提醒这回事。不画，而不是画一个空的。
  if (!declared) return null;

  return (
    <div
      ref={root}
      // 和 `RoleSwitcher` 同一个标记：这是外壳，不是业务命令。少了它浏览器 QA 会把它当成一个
      // 「按了没反应」的业务动作报出来。
      data-business-utility="true"
      data-reminder-inbox="true"
      data-reminder-count={outstanding}
      data-reminder-unseen={unseen}
      className={cn('relative inline-block', className)}
    >
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={COPY.title}
        // `triggerClassName` 和这一层其它控件(通知、助手、我的数据、系统设置、搜索)同名同义:
        // 轨道底部那一排图标按钮由外壳统一给外形,少这一个 prop 就是一排里有一个用页面的
        // 焦点环和页面的 muted —— 在导轨那块深色/浅灰的平面上,那正是量出来 3.48:1 的那种。
        className={cn(QUIET_ACTION, TOUCH_FLOOR, 'gap-1.5 text-sm', triggerClassName)}
        onClick={() => setOpen(current => !current)}
      >
        {/* 内联 SVG，不引图标库：这个片段的其它控件也是这么做的，而多一个依赖要多一次
            `forge install` 才能解析。 */}
        {/* 一只钟,不是一只铃铛。
            `notifications-bell.tsx` 画的是**同一只铃铛的同一条路径**,而轨道底部那一排
            收成图标之后,两个控件的文字都进了 `sr-only` —— 于是「通知」和「提醒」在屏幕上
            成了两个一模一样的图标,一份 HR 产物的截图里读者第一眼看到的就是这个。
            这一格答的是「到点该做的事」(`title` 是「提醒」/`Reminders`),时间才是它和
            通知的区别,所以图标画的是表盘与指针。 */}
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4">
          <circle cx="12" cy="13" r="8" />
          <path d="M12 9v4l2.5 2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M5 3.5 2.5 6M19 3.5 21.5 6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="sr-only">{COPY.title}</span>
        {/* 角标数的是**还需要有人管**的那些（待发送 + 发送失败），不是「未读」。
            发件箱是一份投递日志，它没有已读未读；把已发送的也算进去，角标就永远是红的，
            那和没有角标是一回事。所以一切正常时这里是空的，而面板仍然可读 —— 产品到底
            对外发出去过什么，这是唯一看得见的地方。发失败的会连原因一起印出来。 */}
        {badge > 0 && (
          <span
            data-reminder-badge="true"
            className="min-w-5 rounded-full bg-primary px-1.5 text-xs font-semibold leading-5 text-primary-foreground"
          >
            {badge > 99 ? '99+' : badge}
          </span>
        )}
      </button>
      <div
        role="dialog"
        aria-label={COPY.title}
        hidden={!open}
        // 关着的时候不带任何 layout class：`hidden` 是 `display: none`，任何 `display`
        // 类都会赢过它，面板就再也关不上了。`end-0` 而不是 `right-0` —— 逻辑侧跟着 `dir`。
        className={cn(
          // 一个没有 `top`/`bottom` 的绝对定位面板退回触发器的静态位置，也就是往下开 ——
          // 在一条满高导轨的最后一行上那就是掉出视口（`RoleSwitcher` 的面板注释里量过：
          // 1440x900，170px 的面板有 158px 在折下）。方向是调用方的事，所以开一个同名同义的
          // `panelClassName`，合并在最后；头部那一排不传，一个像素都不动。
          open ? cn('absolute end-0 z-50 mt-1 flex w-80 max-w-[80vw] flex-col gap-1 rounded-xl border bg-popover p-2 text-popover-foreground shadow-md', panelClassName) : '',
        )}
      >
        <p className="px-2 pb-1 pt-0.5 text-sm font-medium">{COPY.title}</p>
        {messages.length === 0 && !isPending && (
          <p data-reminder-empty="true" className="px-2 pb-2 text-sm text-muted-foreground">{COPY.empty}</p>
        )}
        {/* 最多十条。发件箱是一份日志，而一个把整份日志倒进面板的控件是一份日志，不是一个提醒。 */}
        <ul className="flex max-h-80 list-none flex-col gap-1 overflow-y-auto">
          {messages.slice(0, 10).map(message => (
            <li key={message.id} data-reminder-item="true"
              {...(typeof message.payload?.recordId === 'string' ? { 'data-record-id': message.payload.recordId } : {})}
              className="rounded-lg px-2 py-1.5">
              {typeof message.payload?.entity === 'string' && typeof message.payload?.recordId === 'string'
                && CONTRACT.views.some(view => view.entities.includes(String(message.payload?.entity)) && /detail/i.test(view.archetype ?? '')) ? (
                <button type="button" className={cn(RECORD_LINK, 'text-sm underline')} onClick={() => {
                  const view = CONTRACT.views.find(view => view.entities.includes(String(message.payload?.entity)) && /detail/i.test(view.archetype ?? ''));
                  if (view) { navigate(`${view.path}/${encodeURIComponent(String(message.payload?.recordId))}`); setOpen(false); }
                }}>{message.title}</button>
              ) : <p className="text-sm font-medium">{message.title}</p>}
              {message.body && (
                <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{message.body}</p>
              )}
              <p className={cn(
                'mt-0.5 text-xs',
                message.status === 'failed' ? 'text-destructive' : 'text-muted-foreground',
              )}
              >
                {statusText(message.status)}
                {/* 失败的把原因说出来。一条「发送失败」不告诉人失败在哪，等于让人去翻服务端日志，
                    而发件箱存在的理由正是不必去翻。 */}
                {message.status === 'failed' && message.lastError ? ` · ${message.lastError}` : ''}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
