// The one empty state every generic structure renders, and the marker browser QA
// needs to know it is looking at one.
//
// Two separate things were wrong before this file existed, and only one of them was
// visible to a reader.
//
// The visible one: an empty List rendered `暂无数据` in a centred table cell. forge's
// own `mutation-readiness` gate carries the receipt for what that costs — "a delivered
// 服务订单 console shipped three such pages, all reading 当前没有记录, and the user
// reported the product as broken". A page that opens empty and says only that it is
// empty reads as a failure of the product, not as a state of the data. So the title
// here is the entity, the description says *why* it is empty, and when the role may
// create one the create control itself is the last thing in the block.
//
// The invisible one, which is the reason this is a marker and not just nicer copy:
// `browser-qa-collector.mjs` skips a View's declared-field checks only when
// `destination.allowsEmptyState && fingerprint.hasVisibleEmptyState`, and
// `hasVisibleEmptyState` is `querySelectorAll('[data-empty-state]').some(isVisible)`.
// With no marker anywhere in the app that second half was always false, so every
// declared column of every legitimately-empty View reported `did not render declared
// field X` — dozens of findings that describe a missing column when what is actually
// missing is a record. Those are the worst kind to hand a repair loop: they point at
// the renderer, and the renderer is right.
//
// `data-empty-state` must therefore stay on a node that is really visible. The
// collector tests `isVisible`, so a marker on a collapsed or zero-height wrapper buys
// nothing.
import type { ReactNode } from 'react';
import { entityContract } from '@/business';
import {
  Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle,
} from '@/components/ui/empty';
import { SURFACE_RADIUS } from './design-system';
import { pick } from './copy';


// `filtered` is a different sentence from `empty`, and telling a reader the filter is
// what hid the rows is most of what stops them reading an empty table as a broken one.
const COPY = {
  emptyTitle: (label: string) => (pick({ in: `Belum ada ${label}`, zh: `还没有${label}`, 'zh-TW': `還沒有${label}`, pt: `Ainda não há ${label}`, ru: `Пока нет: ${label}`, en: `No ${label} yet`, pl: `Brak jeszcze: ${label}`, es: `Todavía no hay ${label}`, de: `Noch kein ${label}`, it: `Nessun ${label} finora`, fr: `Aucun ${label} pour l’instant`, ja: `${label} はまだありません`, ar: `لا يوجد ${label} بعد`, ko: `${label}이(가) 아직 없습니다`, tr: `Henüz ${label} yok` })),
  emptyBody: pick({ in: 'Catatan akan muncul di sini setelah ada. Belum ada yang pertama.',
    zh: '这里会显示已经建立的记录。现在还没有第一条。', 'zh-TW': '這裡會顯示已經建立的記錄。現在還沒有第一條。',
    pt: 'Os registros aparecem aqui assim que existirem. Ainda não há nenhum.', ru: 'Записи появятся здесь, как только будут созданы. Первой пока нет.', en: 'Records appear here once they exist. There is no first one yet.', pl: 'Rekordy pojawią się tutaj, gdy tylko powstaną. Na razie nie ma żadnego.', fr: 'Les enregistrements apparaissent ici une fois créés. Il n’y en a pas encore.', de: 'Datensätze erscheinen hier, sobald es welche gibt. Bisher gibt es keinen.', it: 'I record compaiono qui una volta creati. Non ce n’è ancora nessuno.', es: 'Los registros aparecen aquí una vez creados. Todavía no hay ninguno.', ja: 'レコードを作成するとここに表示されます。まだ1件もありません。', ar: 'تظهر السجلات هنا بعد إنشائها. لا يوجد سجل أول بعد.', ko: '레코드가 만들어지면 여기에 표시됩니다. 아직 첫 번째 레코드가 없습니다.', tr: 'Kayıtlar oluşturuldukça burada görünür. Henüz ilk kayıt yok.',
  }),
  // Names the control instead of repeating it. A surface that already carries a
  // create button gets a *second* `data-business-action="create"` if this block
  // renders its own, and this repo has already paid for one page carrying two of a
  // marker browser QA resolves by taking the first — see the `data-navigation-toggle`
  // reasoning in render-app.mjs. Naming is what the gate asks for anyway: forge's
  // `mutation-readiness` says the empty state "should name that action rather than
  // print 暂无数据".
  emptyAction: (label: string) => pick({ in: `Gunakan “${label}” untuk membuat yang pertama.`,
    zh: `用「${label}」建立第一条。`, 'zh-TW': `用「${label}」建立第一條。`,
    pt: `Use “${label}” para criar o primeiro.`, ru: `Нажмите «${label}», чтобы создать первую запись.`, en: `Use “${label}” to create the first one.`, pl: `Użyj „${label}”, aby utworzyć pierwszy.`, es: `Usa «${label}» para crear el primero.`, de: `Über „${label}“ legen Sie den ersten an.`, it: `Usa «${label}» per creare il primo.`, fr: `Utilisez « ${label} » pour créer le premier.`, ja: `「${label}」から最初の1件を作成できます。`, ar: `استخدم «${label}» لإنشاء الأول.`, ko: `“${label}”(으)로 첫 번째 레코드를 만드세요.`, tr: `İlk kaydı oluşturmak için “${label}” kullanın.`,
  }),
  // The window the emptiness is about, ahead of the sentence explaining it.
  noteLead: (note: string) => pick({ in: `${note}:`,
    zh: `${note}：`, 'zh-TW': `${note}：`, pt: `${note}:`, ru: `${note}:`, en: `${note}:`, pl: `${note}:`, es: `${note}:`, de: `${note}:`, it: `${note}:`, fr: `${note} :`, ja: `${note}:`, ar: `${note}:`, ko: `${note}:`, tr: `${note}:`,
  }),
  filteredTitle: pick({ in: 'Tidak ada yang cocok', zh: '没有匹配的记录', 'zh-TW': '沒有匹配的記錄', pt: 'Nenhum resultado', ru: 'Ничего не найдено', en: 'Nothing matches', pl: 'Brak dopasowań', fr: 'Aucun résultat', de: 'Keine Treffer', it: 'Nessuna corrispondenza', es: 'Sin coincidencias', ja: '該当なし', ar: 'لا نتائج مطابقة', ko: '일치하는 레코드가 없습니다', tr: 'Eşleşen kayıt yok' }),
  filteredBody: pick({ in: 'Tidak ada catatan yang cocok dengan filter saat ini. Coba filter lain.',
    zh: '当前的筛选条件没有匹配到任何记录，换一个条件再试。', 'zh-TW': '當前的篩選條件沒有匹配到任何記錄，換一個條件再試。',
    pt: 'Nenhum registro corresponde ao filtro atual. Tente outro.', ru: 'Ни одна запись не подходит под текущий фильтр. Попробуйте другой.', en: 'No record matches the current filter. Try a different one.', pl: 'Żaden rekord nie pasuje do bieżącego filtra. Spróbuj innego.', fr: 'Aucun enregistrement ne correspond au filtre actuel. Essayez-en un autre.', de: 'Kein Datensatz passt zum aktuellen Filter. Versuchen Sie einen anderen.', it: 'Nessun record corrisponde al filtro attuale. Provane un altro.', es: 'Ningún registro coincide con el filtro actual. Prueba con otro.', ja: '現在の絞り込みに一致するレコードはありません。条件を変えてください。', ar: 'لا يطابق أي سجل عامل التصفية الحالي. جرّب عامل تصفية آخر.', ko: '현재 필터와 일치하는 레코드가 없습니다. 다른 조건으로 시도해 보세요.', tr: 'Geçerli filtreyle eşleşen kayıt yok. Farklı bir filtre deneyin.',
  }),
};

export function EmptyState({
  entity,
  reason = 'empty',
  actionLabel,
  action,
  note,
  compact = false,
  className,
}: {
  entity?: string;
  // `empty` — nothing has ever been created. `filtered` — records exist but this
  // view's current filter matches none of them. They are different facts about the
  // product and a reader acts on them differently.
  reason?: 'empty' | 'filtered';
  // The label of the create control this surface already renders elsewhere. Named,
  // not duplicated — see COPY.emptyAction.
  actionLabel?: string;
  // A real control, for a surface that has none of its own. Board columns and the
  // Calendar have no create button in reach, so there naming something the reader
  // cannot see would be worse than useless. Callers that already show one pass
  // `actionLabel` instead, and must not pass both.
  action?: ReactNode;
  // A dashboard card is already a small box with a heading and a count. `Empty`'s own
  // `p-6 md:p-12` inside one reads as a second, competing panel, so the compact form
  // drops the padding and the title's extra weight and keeps only the sentence. It is
  // still a real, visible node carrying the marker, which is the part that matters.
  compact?: boolean;
  // What narrowed the result, in the reader's own words — a month, on a page scoped to
  // one. 「没有匹配的记录」 on its own is the same sentence in every month, so a reader
  // stepping through an empty January and an empty February sees no evidence the control
  // did anything, and neither does the browser pass: `inspectTemporalControls` diffs the
  // *facts* on the surface and two identical empty states are identical facts. Naming the
  // month is what makes the empty honest and the control observable, in that order.
  note?: string;
  className?: string;
}) {
  const label = (entity ? entityContract(entity)?.label : null) ?? entity ?? '';
  const filtered = reason === 'filtered';
  return (
    <Empty
      data-empty-state="true"
      /* The standalone form takes the house frame, the compact one takes none.
         `ui/empty.tsx` ships `rounded-lg border-dashed` and no `border` width, so the
         dashed outline it plainly intends has never drawn -- and `rounded-lg` is the
         *control* step, 6px against the 8px every record frame in this renderer rounds
         to. Browser QA read the result as a third house answer to what shape a record
         frame is: on a product whose only populated surface for one View is its empty
         state, `r6|border:no` stood against `r8|border:yes` on fourteen other Views.
         `SURFACE_RADIUS` and a real dashed border give it the frame it was already
         reaching for, in the pack's own radius. */
      className={[
        compact ? 'gap-2 p-0 text-start md:p-0' : `border border-dashed ${SURFACE_RADIUS}`,
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <EmptyHeader className={compact ? 'max-w-none items-start gap-1 text-start' : undefined}>
        <EmptyTitle className={compact ? 'text-sm font-medium' : undefined}>
          {filtered ? COPY.filteredTitle : COPY.emptyTitle(label)}
        </EmptyTitle>
        <EmptyDescription>
          {note ? `${COPY.noteLead(note)} ` : ''}
          {filtered ? COPY.filteredBody : COPY.emptyBody}
          {!filtered && actionLabel ? ` ${COPY.emptyAction(actionLabel)}` : ''}
        </EmptyDescription>
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}
