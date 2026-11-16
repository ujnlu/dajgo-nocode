// 「你现在看到的是旧数据」——恢复 UI 那一半。
//
// 一份交付被判「an honest installable PWA shell with cached recent data and recovery UI」。
// 前两样在 `public/sw.js` 与 `manifest.webmanifest`，这里是第三样，而它才是 "honest" 落地的
// 地方：缓存让断网时页面还画得出来，而一个画得出来却不说自己是旧的页面，比一个报错的页面
// 更坏——使用者会照着过期的余额做决定。
//
// 只读 `navigator.onLine`，不自己去探测。它会误报「在线」（连着一个上不了网的 Wi-Fi），但不会
// 误报「离线」，而这两种错的代价不对称：漏说一次，页面和从前一样；错说一次，一个好端端在线的
// 产品顶着一条「离线」横幅。真正的失败由每个面自己的 `isError` 报（见 `load-failure.tsx`），
// 这条横幅只解释**为什么**它们会同时失败。
import { useEffect, useState } from 'react';

import { cn } from '@/lib/utils';
import { FOCUS_RING } from './design-system';
import { pick } from './copy';

// 十二门语言，和这个渲染器里其它每一张表一样。
//
// 第一版写的是一个中文/英文的布尔二选一——那是**模板**里的写法（`actor.tsx`、`NotFound.tsx` 用它
// 说一句兜底的话），而 fragment 的约定是 `pick`。两者的差别不是风格：布尔那一版让其余十种
// 语言的产品静默地拿到英文，而 `interface-language` 那道门正是数这个的。
const COPY = {
  offline: pick({
    in: 'Luring — menampilkan data dari terakhir kali dimuat.',
    zh: '当前离线，显示的是最近一次加载的数据。', 'zh-TW': '目前離線，顯示的是最近一次載入的資料。',
    ru: 'Нет сети — показаны данные с прошлой загрузки.', en: 'Offline — showing the data from the last time this loaded.', pl: 'Offline — pokazujemy dane z ostatniego udanego załadowania.',
    ar: 'غير متصل — تُعرض البيانات من آخر مرة تم فيها التحميل.',
    ja: 'オフラインです。前回読み込んだ時点のデータを表示しています。',
    ko: '오프라인 상태입니다. 마지막으로 불러온 데이터를 표시하고 있습니다.',
    es: 'Sin conexión: se muestran los datos de la última carga.',
    pt: 'Offline — exibindo os dados do último carregamento.',
    it: 'Offline — vengono mostrati i dati dell’ultimo caricamento.',
    tr: 'Çevrimdışı — son yüklemedeki veriler gösteriliyor.',
    de: 'Offline — angezeigt werden die Daten des letzten Ladevorgangs.',
    fr: 'Hors ligne — les données affichées datent du dernier chargement.',
  }),
  retry: pick({
    in: 'Muat ulang setelah tersambung',
    zh: '重新连接后刷新', 'zh-TW': '重新連線後重新整理', ru: 'Обновить при появлении сети', en: 'Reload when reconnected', pl: 'Odśwież po przywróceniu połączenia',
    ar: 'أعد التحميل بعد عودة الاتصال', ja: '再接続後に再読み込み', ko: '다시 연결되면 새로 고침',
    es: 'Recargar al reconectar', pt: 'Recarregar ao reconectar', it: 'Ricarica quando torni online',
    tr: 'Bağlantı gelince yeniden yükle', de: 'Nach erneuter Verbindung neu laden',
    fr: 'Recharger une fois reconnecté',
  }),
};

export function OfflineBanner({ className }: { readonly className?: string }) {
  const [offline, setOffline] = useState(() => {
    // 预渲染下没有 navigator；那时按「在线」画，不画横幅。
    try {
      return typeof navigator !== 'undefined' && navigator.onLine === false;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const goOffline = () => setOffline(true);
    const goOnline = () => setOffline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  if (!offline) return null;
  return (
    <div
      role="status"
      data-offline-banner="true"
      // 用包自己的 token，不写 `amber-500` 也不写 `dark:` 变体。
      //
      // 第一版两样都犯了：一条手调的琥珀色横幅，在一个暖色包上和产品自己的强调色打架，在一个
      // 深色包上要靠 `dark:` 再手写一遍——而每个包的 token 本来就自己会翻。这条渲染器有一道门
      // 专门数这两样，而它存在的理由正是 `--business-status-*` 曾经被写死成 Tailwind 的那次。
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 border-b border-destructive/40',
        'bg-destructive/10 px-4 py-2 text-sm text-destructive',
        className,
      )}
    >
      <span>{COPY.offline}</span>
      {/* 重新加载，而不是「重试」：断网期间攒下的是整页的陈旧，不是某一个请求的失败。
          `min-h-11` 是 44px 触达地板，`FOCUS_RING` 是键盘可达——一个手写的 `<button>` 少了它
          就是键盘到不了的控件，这条渲染器同样有一道门在数。 */}
      <button
        type="button"
        data-business-utility="true"
        className={cn(
          'inline-flex min-h-11 items-center rounded-md px-3 underline underline-offset-4',
          FOCUS_RING,
        )}
        onClick={() => window.location.reload()}
      >
        {COPY.retry}
      </button>
    </div>
  );
}
