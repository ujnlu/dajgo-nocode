import { domainErrorCopy } from '@/business/domain-error-copy';
// What happened when a record command ran, said out loud.
//
// Every surface here drew its custom commands as `onAction={() => void run(record, id)}`.
// `void` on a promise is the whole of the problem: the mutation's result is discarded and
// so is its rejection, so three different outcomes arrive at the reader as the same thing
// — nothing.
//
//   a refusal        `runAction` answers 403 on a role the contract does not grant, 409 on
//                    a row another tab has already changed, 400 on an edge the lifecycle
//                    does not declare. All three landed as an unhandled rejection in the
//                    console and an unchanged row on screen.
//   an approval      a gate below its threshold returns 200 having recorded the signature
//                    and run none of the steps behind it. The record is *supposed* to look
//                    unchanged; the reader still needs to know their approval counted.
//   a navigation     a `navigate_view` step returns `navigateTo`. The server has resolved
//                    it since the step type existed and no client has ever read it, so a
//                    command whose whole purpose was to take you somewhere took you
//                    nowhere.
//
// `RecordFormDialog` already solved this for forms — it catches, and shows the message in
// the dialog's own action bar. A row has no action bar, and the app mounts `<Toaster />`
// in `App.tsx` for exactly this, so the row's commands report through it.
import { toast } from 'sonner';
import { useLocation } from 'wouter';
import { useRunAction, viewPath } from '@/business';
import type { DomainRecord } from '@/business/types';
import { CONTRACT } from './contract-i18n';
import { pick } from './copy';

const COPY = {
  // 和 `load-failure.tsx` 的重试按钮同一个词:读失败和写失败对使用者是同一件事的两半,
  // 用两个词说会让它们看起来像两种不同的故障。
  retry: pick({ in: 'Coba lagi', zh: '重试', 'zh-TW': '重試', pt: 'Tentar de novo', ru: 'Повторить', en: 'Try again', pl: 'Spróbuj ponownie', fr: 'Réessayer', de: 'Erneut versuchen', it: 'Riprova', es: 'Reintentar', ja: '再試行', ar: 'حاول مرة أخرى', ko: '다시 시도', tr: 'Yeniden dene' }),
  failed: pick({ in: 'Tindakan gagal', zh: '操作失败', 'zh-TW': '操作失敗', pt: 'A ação falhou', ru: 'Действие не выполнено', en: 'Action failed', pl: 'Akcja nie powiodła się', fr: 'L’action a échoué', de: 'Aktion fehlgeschlagen', it: 'Azione non riuscita', es: 'La acción falló', ja: '操作に失敗しました', ar: 'تعذّر تنفيذ الإجراء', ko: '작업 실패', tr: 'İşlem başarısız' }),
  approvalRecorded: (recorded: number, required: number) => pick({ in: `Persetujuan Anda tercatat (${recorded}/${required}); masih dibutuhkan penyetuju lain`,
    zh: `已记录你的审批（${recorded}/${required}），还需其他审批人确认`, 'zh-TW': `已記錄你的审批（${recorded}/${required}），還需其他审批人確認`,
    pt: `Sua aprovação foi registrada (${recorded}/${required}); ainda faltam outros aprovadores`,
    ru: `Ваше согласование записано (${recorded}/${required}); нужны ещё согласующие`,
    en: `Your approval is recorded (${recorded}/${required}); more approvers are needed`, pl: `Twoja akceptacja została zapisana (${recorded}/${required}); potrzeba więcej akceptujących`, es: `Tu aprobación queda registrada (${recorded}/${required}); faltan más aprobaciones`, de: `Ihre Freigabe ist erfasst (${recorded}/${required}); weitere Freigaben sind nötig`, it: `La tua approvazione è registrata (${recorded}/${required}); servono altri approvatori`, fr: `Votre validation est enregistrée (${recorded}/${required}) ; d’autres validations sont requises`, ja: `承認を記録しました（${recorded}/${required}）。他の承認者の確認が必要です`, ar: `سُجّلت موافقتك (${recorded}/${required})؛ ما زالت هناك موافقات مطلوبة`,
    ko: `승인이 기록되었습니다 (${recorded}/${required}). 다른 승인자가 더 필요합니다`,
    tr: `Onayınız kaydedildi (${recorded}/${required}); daha fazla onay gerekiyor`,
  }),
  added: pick({ in: 'Ditambahkan', zh: '已新增', 'zh-TW': '已新增', pt: 'Incluído', ru: 'Добавлено', en: 'Added', pl: 'Dodano', fr: 'Ajouté', de: 'Hinzugefügt', it: 'Aggiunto', es: 'Añadido', ja: '追加しました', ar: 'تمت الإضافة', ko: '추가됨', tr: 'Eklendi' }),
  saved: pick({ in: 'Tersimpan', zh: '已保存', 'zh-TW': '已保存', pt: 'Salvo', ru: 'Сохранено', en: 'Saved', pl: 'Zapisano', fr: 'Enregistré', de: 'Gespeichert', it: 'Salvato', es: 'Guardado', ja: '保存しました', ar: 'تم الحفظ', ko: '저장됨', tr: 'Kaydedildi' }),
  undo: pick({ in: 'Urungkan', zh: '撤销', 'zh-TW': '撤銷', pt: 'Desfazer', ru: 'Отменить', en: 'Undo', pl: 'Cofnij', fr: 'Annuler', de: 'Rückgängig', it: 'Annulla', es: 'Deshacer', ja: '元に戻す', ar: 'تراجع', ko: '실행 취소', tr: 'Geri al' }),
  undone: pick({ in: 'Diurungkan', zh: '已撤销', 'zh-TW': '已撤銷', pt: 'Desfeito', ru: 'Отменено', en: 'Undone', pl: 'Cofnięto', fr: 'Annulé', de: 'Rückgängig gemacht', it: 'Annullato', es: 'Deshecho', ja: '元に戻しました', ar: 'تم التراجع', ko: '취소됨', tr: 'Geri alındı' }),
  created: (label: string) => pick({ in: `Membuat ${label} baru`,
    zh: `已新建一条${label}`, 'zh-TW': `已新建一條${label}`,
    pt: `Criado um novo ${label}`, ru: `Создана новая запись: ${label}`, en: `Created a new ${label}`, pl: `Utworzono nowy rekord: ${label}`, es: `${label} creado`, de: `${label} angelegt`, it: `${label} creato`, fr: `${label} créé`, ja: `${label} を作成しました`, ar: `تم إنشاء ${label} جديد`,
    ko: `${label} 항목을 새로 만들었습니다`,
    tr: `Yeni bir ${label} oluşturuldu`,
  }),
  // 导出与导入的回执。`format` 是文件格式的专名(CSV / Excel / PDF),不翻译;数字是行数。
  exported: (format: string, count: number) => pick({ in: `${format} diekspor (${count} baris)`,
    zh: `已导出 ${format}（${count} 行）`, 'zh-TW': `已匯出 ${format}（${count} 行）`,
    pt: `${format} exportado (${count} linhas)`, ru: `${format} экспортирован (строк: ${count})`, en: `${format} exported (${count} rows)`, pl: `Wyeksportowano ${format} (${count} wierszy)`, es: `${format} exportado (${count} filas)`, de: `${format} exportiert (${count} Zeilen)`, it: `${format} esportato (${count} righe)`, fr: `${format} exporté (${count} lignes)`, ja: `${format} を出力しました（${count} 行）`, ar: `تم تصدير ${format} (${count} صفًا)`,
    ko: `${format} 내보내기 완료 (${count}행)`,
    tr: `${format} dışa aktarıldı (${count} satır)`,
  }),
  imported: (count: number) => pick({ in: `${count} baris diimpor`,
    zh: `已导入 ${count} 条`, 'zh-TW': `已匯入 ${count} 條`,
    pt: `${count} linha(s) importada(s)`, ru: `импортировано: ${count}`, en: `${count} rows imported`, pl: `Zaimportowano ${count} wierszy`, es: `${count} filas importadas`, de: `${count} Zeilen importiert`, it: `${count} righe importate`, fr: `${count} lignes importées`, ja: `${count} 行を取り込みました`, ar: `تم استيراد ${count} صفًا`,
    ko: `${count}행 가져오기 완료`,
    tr: `${count} satır içe aktarıldı`,
  }),
  importRefused: (count: number) => pick({ in: `${count} baris ditolak server saat impor`,
    zh: `导入时服务端拒绝了 ${count} 条`, 'zh-TW': `匯入時服務端拒絕了 ${count} 條`,
    pt: `${count} linha(s) recusada(s) pelo servidor na importação`, ru: `при импорте сервер отклонил строк: ${count}`, en: `${count} rows refused by the server during import`, pl: `Serwer odrzucił ${count} wierszy podczas importu`, es: `${count} filas rechazadas por el servidor al importar`, de: `${count} Zeilen beim Import vom Server abgelehnt`, it: `${count} righe rifiutate dal server durante l'importazione`, fr: `${count} lignes refusées par le serveur à l’import`, ja: `取り込み時にサーバーが ${count} 行を拒否しました`, ar: `رفض الخادم ${count} صفًا أثناء الاستيراد`,
    ko: `가져오는 중 서버가 ${count}행을 거부했습니다`,
    tr: `İçe aktarmada sunucu ${count} satırı reddetti`,
  }),
  importNothingLanded: pick({ in: 'Tidak ada baris yang masuk', zh: '没有任何一条写入', 'zh-TW': '沒有任何一條寫入', pt: 'Nenhuma linha foi gravada', ru: 'Ни одна строка не записана', en: 'No rows were written', pl: 'Nie zapisano żadnego wiersza', fr: 'Aucune ligne n’a été écrite', de: 'Keine Zeile wurde geschrieben', it: 'Nessuna riga è stata scritta', es: 'No se escribió ninguna fila', ja: '1 行も書き込まれませんでした', ar: 'لم تُكتب أي صفوف', ko: '기록된 행이 없습니다', tr: 'Hiçbir satır yazılmadı' }),
  approvalComplete: (recorded: number, required: number) => pick({ in: `Disetujui (${recorded}/${required})`,
    zh: `审批已通过（${recorded}/${required}）`, 'zh-TW': `审批已通過（${recorded}/${required}）`,
    pt: `Aprovado (${recorded}/${required})`,
    ru: `Согласовано (${recorded}/${required})`,
    en: `Approved (${recorded}/${required})`, pl: `Zaakceptowano (${recorded}/${required})`, es: `Aprobado (${recorded}/${required})`, de: `Freigegeben (${recorded}/${required})`, it: `Approvato (${recorded}/${required})`, fr: `Validé (${recorded}/${required})`, ja: `承認しました（${recorded}/${required}）`, ar: `تمت الموافقة (${recorded}/${required})`,
    ko: `승인 완료 (${recorded}/${required})`,
    tr: `Onaylandı (${recorded}/${required})`,
  }),
};

/** The server's message when there is one, and a sentence in the product's language when there is not. */
export function commandFailure(cause: unknown): string {
  const labels = Object.fromEntries(CONTRACT.entities.flatMap(entity => entity.fields.map(field => [field.name, field.label])));
  return domainErrorCopy(cause, String(CONTRACT.locale ?? 'en-US'), labels);
}

/**
 * Report a mutation nobody is otherwise watching.
 *
 * For the controls that are not forms — delete, a lifecycle pill, a command — and whose
 * failure would otherwise be an unhandled rejection. Returns nothing: the caller fires it
 * and forgets it, which is the shape those handlers already have.
 */
export function reportFailure(work: Promise<unknown> | (() => Promise<unknown>)): void {
  // 一次写失败,除了知道它失败了,还欠一个「再来一次」。
  //
  // 在这之前这里只有 `toast.error(...)`:网络抖一下,删除、状态推进、命令全都只留下一句
  // 「操作失败」,而刚才那一下做过什么、要怎么再做一遍,都在使用者自己脑子里。一份交付被
  // 验收记成「为网络失败提供明确、可控的重试状态」——「可控」是这个按钮,「明确」是它上面
  // 那句话。读那一侧早就有(`LoadFailure` 的重试按钮),写这一侧一直没有。
  //
  // 参数收两种形状,而这不是图省事,是两件不同的事:
  //
  //   * **thunk** —— 一次可以重放的调用。`() => remove(record)`:按下重试就再发一次。
  //   * **Promise** —— 一个已经发生完的结果。批量操作里「12 条成功 3 条失败」就是这种,
  //     它是一份报告不是一次调用,没有「再来一次」可言:重放它只会把成功的那 12 条再删一遍。
  //
  // 一个已经创建出来的 Promise 重放不了 —— 所以想要重试按钮的调用点必须传 thunk,类型
  // 在这里把这件事说明白,而不是让它变成一个悄悄不生效的可选参数。
  //
  // 重试仍然失败就再弹一次,按钮还在:这是有意的。放弃是使用者的决定,不是这个函数的。
  // 两次都判 `work` 自己,而不是判 `retryable`:TypeScript 只能顺着被判别的那个值收窄,
  // `retryable ? retryable() : work` 里的 `work` 在编译器看来仍然是联合类型,没有 `.catch`。
  const retryable = typeof work === 'function' ? work : null;
  const started = typeof work === 'function' ? work() : work;
  void started.catch(cause => {
    toast.error(commandFailure(cause), retryable
      ? { action: { label: COPY.retry, onClick: () => reportFailure(retryable) } }
      : undefined);
  });
}

/**
 * `run`, plus the three things its result can mean.
 *
 * A drop-in for `const { run } = useRunAction(entity)` at the four call sites that draw a
 * command button. Same signature, same fire-and-forget shape — it is what the callers
 * hand to `onAction` — with the result actually read.
 */
export function useRecordCommand(entity: string) {
  const { run } = useRunAction(entity);
  const [, setLocation] = useLocation();
  return (record: DomainRecord, actionId: string): void => {
    void run(record, actionId).then(result => {
      // A `create_related` puts its whole outcome on another entity. The page the button
      // sits on lists this one, so the row it was clicked from is unchanged and the new
      // record is nowhere on screen — a success that reads exactly like the silent no-op
      // this file exists to end. The server returns the id it made; this names the entity
      // it made it on.
      if (typeof (result as { createdRelated?: unknown } | undefined)?.createdRelated === 'string') {
        const target = CONTRACT.actions.find(action => action.id === actionId)?.targetEntity;
        const label = CONTRACT.entities.find(entity => entity.name === target)?.label ?? target;
        if (label) toast.success(COPY.created(label));
      }
      // The same sentence for a `run_workflow` whose `create_record` steps wrote somewhere
      // else. The server lists the entities it created (`createdEntities`); one toast per
      // distinct entity, named in the product's language. Measured on a meal log: 「이거
      // 먹었어요」 answered 200, wrote the meal record on another page, and showed nothing.
      const createdEntities = (result as { createdEntities?: unknown } | undefined)?.createdEntities;
      if (Array.isArray(createdEntities)) {
        for (const target of new Set(createdEntities.filter((name): name is string => typeof name === 'string'))) {
          const label = CONTRACT.entities.find(entity => entity.name === target)?.label ?? target;
          toast.success(COPY.created(label));
        }
      }
      const approval = (result as { approval?: {
        recorded: number; required: number; satisfied: boolean; message?: string;
      } } | undefined)?.approval;
      if (approval) {
        // The tally leads, in the product's language, and the contract's own sentence goes
        // underneath it. Not the other way round: 381 of the corpus's 382 gates carry the
        // byte-identical generated line `Approval is required before this action can
        // continue`, which says nothing the tally does not and puts an English sentence in
        // front of a reader of a Chinese product. Exactly one gate carries a sentence
        // somebody wrote — 「高价值商机需要销售管理员审批后才能赢单」 — and dropping the
        // field to be rid of the other 381 would lose it, so it keeps the second line.
        // Clamped, because the ledger counts signatures and the threshold can be lowered
        // under them: a record carrying three approvals against a policy that now asks for
        // one reads `3/1`, which is arithmetic nobody wants to parse. Satisfied means
        // recorded >= required, so the clamp only ever prints `1/1`, `2/2` — and it cannot
        // under-report, because it never applies below the threshold.
        const shown = Math.min(approval.recorded, approval.required);
        const line = approval.satisfied
          ? COPY.approvalComplete(shown, approval.required)
          : COPY.approvalRecorded(approval.recorded, approval.required);
        const detail = approval.message ? { description: approval.message } : undefined;
        // An unmet gate is not a failure and not a completed command. `info` rather than
        // `success` because the thing the button names has not happened yet.
        if (approval.satisfied) toast.success(line, detail);
        else toast.info(line, detail);
      }
      const target = (result as { navigateTo?: unknown } | undefined)?.navigateTo;
      if (typeof target === 'string' && target) setLocation(viewPath(target));
    }).catch(cause => { toast.error(commandFailure(cause)); });
  };
}

/**
 * One edit, saved, with the undo offered — the whole of what an edit dialog owes its
 * reader, in the one call every surface that has an edit dialog can make.
 *
 * `reportSaveWithUndo` below is the mechanism; this is the shape its callers all had.
 * Two surfaces wrote it out (`EntityListView`, `DashboardView`, byte-identical down to
 * the comment) and **five did not**: Board, Calendar, Timeline, Detail and the settings
 * form each did a bare `await update(editing, editValues)`. So the same edit, on the same
 * entity, offered to undo itself on a list page and not on a board — which is a worse
 * answer than either behaviour on its own, because a reader who learns the toast exists
 * then looks for it where it never appears.
 *
 * Capturing `previous` before the save is the reason this cannot be folded into
 * `useUpdateRecord`: by the time a mutation hook sees the record, the values it is being
 * asked to overwrite are already the ones being sent.
 */
// 新增成功要说一声。
//
// 编辑走 `saveEditWithUndo` 会弹「已保存」并给撤销,新增却什么都不说:弹窗一关、行多一条,读的人
// 得自己去数。实测一份彩票产品的验收逐条问「保存成功后显示 toast 提示」,而渲染器九个新增入口
// 一个都没有。同一个 toast 出口,同一种形状;不给撤销 —— 撤销一条新增就是删除,那是另一个按钮。
export function reportCreated(): void {
  toast.success(COPY.added);
}

export async function saveEditWithUndo(
  record: DomainRecord,
  values: Record<string, unknown>,
  update: (target: DomainRecord, data: Record<string, unknown>) => Promise<DomainRecord>,
): Promise<void> {
  // The record as it was, copied before the save so the toast can offer to put it back.
  const previous = { ...record };
  const submitted = { ...values };
  const saving = update(record, values);
  // Restoring only the header cannot undo a composite change to several child rows.
  if (Object.hasOwn(values, '_children')) {
    await saving;
    toast.success(COPY.saved);
    return;
  }
  reportSaveWithUndo(saving, previous, submitted, (saved, restored) => update(saved, restored));
  // Awaited so the caller still closes its dialog only on the success path: a rejected
  // save has to leave the form open holding what the person typed.
  await saving;
}

/**
 * A save, with one chance to take it back.
 *
 * 用户控制与退出 scored **2/4** on a delivered console — 「弹窗可取消，但修改后无撤销」 —
 * and the shape of that finding is exact: cancelling a dialog is not undoing a save, and a
 * record edited through a nineteen-field form has no other way back. An operator who
 * overwrites 在职人数 with the wrong month's figure currently reopens the form and retypes
 * a number they no longer have.
 *
 * The previous values are the ones the surface already held to populate the form, so
 * nothing is fetched to make this possible, and the undo is an ordinary update — the same
 * permission check, the same audit row, the same optimistic-concurrency version. It is not
 * a transaction log: undoing an undo is just another save, and a second edit in between
 * makes the version stale, which the server refuses rather than silently overwriting.
 *
 * Offered only when something actually changed. A form saved without an edit would
 * otherwise offer to undo nothing, which reads as a mistake the reader did not make.
 */
export function reportSaveWithUndo(
  work: Promise<DomainRecord>,
  previous: Record<string, unknown>,
  submitted: Record<string, unknown>,
  undo: (record: DomainRecord, values: Record<string, unknown>) => Promise<unknown>,
) {
  const changed = Object.keys(submitted).filter(
    name => String(previous[name] ?? '') !== String(submitted[name] ?? ''),
  );
  void work.then(saved => {
    if (changed.length === 0) return;
    // Only what changed is written back. Restoring the whole record would resurrect a field
    // somebody else edited between the two saves — the version check cannot see that,
    // because the version it holds is the one this save just produced.
    const restored = Object.fromEntries(changed.map(name => [name, previous[name] ?? null]));
    toast.success(COPY.saved, {
      action: {
        label: COPY.undo,
        onClick: () => {
          void undo(saved, restored)
            .then(() => { toast.success(COPY.undone); })
            .catch(cause => { toast.error(commandFailure(cause)); });
        },
      },
    });
  }).catch(cause => { toast.error(commandFailure(cause)); });
}

/**
 * 导出的两种结局，说出来。
 *
 * 列表页的三种导出（CSV / Excel / PDF）从前各说各的：CSV 什么都不说，Excel 失败写进一个
 * 本地 `role="alert"`，PDF 失败走 `reportFailure` —— 同一页上三个按钮三种回执，成功一律
 * 沉默。一次下载**看起来**和一次点了没反应一模一样（浏览器把文件收进下载栏，页面纹丝不动），
 * 而「点了没反应」正是静默 200 那一族的形状。成功进 `Toaster`（sonner 的区域是
 * `aria-live="polite"`，即 `role="status"` 的语义），失败走上面的 `reportFailure`，
 * 与写入失败同一个出口、同一套 `commandFailure` 措辞。
 *
 * 接受同步与异步两种 `work`：CSV 是同步拼串加一次 `click`，Excel / PDF 要等动态导入。
 * 返回的 promise 永远 resolve —— 失败已经报过了，调用方只拿它收 `aria-busy`。
 */
// `work` is `unknown` rather than `Promise | () => unknown` on purpose: `downloadXlsx` is a
// stub returning `void` in a product that did not select `export.xlsx`, and the call site
// is the same file either way -- narrowing the type here made that product fail `tsc`.
export function reportExport(
  work: unknown,
  format: 'CSV' | 'Excel' | 'PDF',
  rows: number,
): Promise<void> {
  let started: Promise<unknown>;
  try {
    started = Promise.resolve(typeof work === 'function' ? (work as () => unknown)() : work);
  } catch (cause) {
    started = Promise.reject(cause);
  }
  return started.then(
    () => { toast.success(COPY.exported(format, rows)); },
    cause => { reportFailure(Promise.reject(cause)); },
  );
}

/**
 * 导入回执，用导出和写入同一套出口再说一遍。
 *
 * 弹窗里那份回执是给读者逐行看的（拒绝的行号、原因），留在弹窗里；这里是**结论**：写进去
 * 了几条走 `toast.success`，被服务端拒了几条走 `reportFailure` —— 同一次导入两个数字
 * 都有就两条都说，而不是把「成功 280 / 拒绝 20」揉成一句谁也读不出轻重的话。
 * `landed` 是复核记录后的实数（见 `reconcileImport`），有它就报它，没有才报循环计数。
 */
export function reportImported(receipt: {
  readonly created: number;
  readonly refused: readonly unknown[];
  readonly landed?: number | null;
}): void {
  const written = typeof receipt.landed === 'number' ? receipt.landed : receipt.created;
  if (written > 0) toast.success(COPY.imported(written));
  if (receipt.refused.length > 0) reportFailure(Promise.reject(new Error(COPY.importRefused(receipt.refused.length))));
  else if (written === 0) reportFailure(Promise.reject(new Error(COPY.importNothingLanded)));
}
