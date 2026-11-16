// The fourth state, and the one that was being drawn as the second.
//
// Every collection surface in this renderer reads its records as `data ?? []`, so a
// request that *failed* arrives as an array of length zero and takes the same branch a
// successfully-empty entity takes. Measured on a delivered pt-BR pricing page: the review
// recorded 「查询失败会通过 data ?? [] 进入普通空状态，使系统故障看起来像『没有套餐』」 —
// the product tells the reader there are no plans, which is a statement about the business
// and not about the network, and the reader's next action (leave) is the wrong one.
//
// `useRecords` has always returned react-query's `isError`, `error` and `refetch` — it
// spreads the whole query object — and no surface had ever read any of the three. So this
// is not new plumbing, it is the branch that was missing above the plumbing that was
// already there.
//
// Deliberately **not** carrying `data-empty-state`. Browser QA skips a View's declared
// field checks when it can see an empty state, and a product whose every query fails would
// then pass its field coverage by reporting nothing at all — the `absence-of-evidence`
// false green this repo has already paid for twice. A failed load must stay visible to the
// gate as a View that did not draw its columns.
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { SURFACE_RADIUS } from './design-system';
import { pick } from './copy';

const COPY = {
  title: pick({ in: 'Gagal memuat',
    zh: '没有加载出来', 'zh-TW': '沒有加載出來', pt: 'Não foi possível carregar', ru: 'Не удалось загрузить', en: 'Could not load', pl: 'Nie udało się załadować', fr: 'Chargement impossible', de: 'Konnte nicht geladen werden', it: 'Caricamento non riuscito', es: 'No se pudo cargar', ja: '読み込めませんでした', ar: 'تعذّر التحميل', ko: '불러오지 못했습니다', tr: 'Yüklenemedi',
  }),
  // Says what happened and what it is not. "There is nothing here" is the sentence this
  // state exists to stop the product from saying.
  body: pick({ in: 'Catatan ini gagal dimuat. Itu tidak sama dengan tidak ada catatan. Coba lagi.',
    zh: '这些记录没有取回来，不是这里没有记录。请重试，或稍后再来。', 'zh-TW': '這些記錄沒有取回來，不是這裡沒有記錄。請重試，或稍後再來。',
    pt: 'Os registros não foram carregados. Isso não significa que não existam. Tente novamente.',
    ru: 'Эти записи не загрузились. Это не то же самое, что их отсутствие. Попробуйте ещё раз.', en: 'These records did not load. That is not the same as there being none. Try again.', pl: 'Te rekordy nie zostały załadowane. To nie to samo, co ich brak. Spróbuj ponownie.', fr: 'Ces enregistrements n’ont pas été chargés. Cela ne signifie pas qu’il n’y en a aucun. Réessayez.', de: 'Diese Datensätze wurden nicht geladen. Das heißt nicht, dass es keine gibt. Bitte erneut versuchen.', it: 'Questi record non sono stati caricati. Non significa che non ce ne siano. Riprova.', es: 'Estos registros no se cargaron. No es lo mismo que no haya ninguno. Inténtalo de nuevo.', ja: 'レコードを読み込めませんでした。0件という意味ではありません。再試行してください。', ar: 'لم يتم تحميل هذه السجلات. هذا لا يعني عدم وجودها. حاول مرة أخرى.',
    ko: '레코드를 가져오지 못했습니다. 레코드가 없다는 뜻은 아닙니다. 다시 시도해 주세요.',
    tr: 'Kayıtlar yüklenemedi. Bu, kayıt olmadığı anlamına gelmez. Yeniden deneyin.',
  }),
  retry: pick({ in: 'Coba lagi', zh: '重试', 'zh-TW': '重試', pt: 'Recarregar', ru: 'Повторить', en: 'Try again', pl: 'Spróbuj ponownie', fr: 'Réessayer', de: 'Erneut versuchen', it: 'Riprova', es: 'Reintentar', ja: '再試行', ar: 'حاول مرة أخرى', ko: '다시 시도', tr: 'Yeniden dene' }),
};

export function LoadFailure({
  onRetry, compact = false, className,
}: {
  /** `refetch` from the hook that failed. Absent on a surface that has no handle on its
   *  own query, where the sentence alone is still the honest answer. */
  onRetry?: () => void;
  compact?: boolean;
  className?: string;
}) {
  return (
    <Empty
      data-load-failure="true"
      role="alert"
      className={[
        compact ? 'gap-2 p-0 text-start md:p-0' : `border border-dashed ${SURFACE_RADIUS}`,
        className ?? '',
      ].filter(Boolean).join(' ')}
    >
      <EmptyHeader className={compact ? 'max-w-none items-start gap-1 text-start' : undefined}>
        <EmptyTitle className={compact ? 'text-sm font-medium' : undefined}>{COPY.title}</EmptyTitle>
        <EmptyDescription>{COPY.body}</EmptyDescription>
      </EmptyHeader>
      {onRetry && (
        <EmptyContent>
          {/* A real control with a real result: it re-runs the query that failed, which
              either fills the surface or draws this state again. */}
          <Button variant="outline" size="sm" onClick={() => onRetry()}>{COPY.retry}</Button>
        </EmptyContent>
      )}
    </Empty>
  );
}
