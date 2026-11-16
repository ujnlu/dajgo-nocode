// 两个浏览器 QA 标记,这个面从前一个都没带。
//
// `visual-probe.mjs` 数记录只认 `[data-record-id]`(391 行),判空态只认
// `[data-empty-state]`(392 行)。回收站两个都不带,于是一页**有内容**的回收站被量成
// 0 条记录,再被判「没有记录也没有空态」—— 一条 major,而页面上明明有行。这不取决于
// 产品:任何声明了 `deletion: { mode: "soft" }` 并给回收站开一个 View 的交付都会中,
// 而它在出厂的 114 个结构里是唯一两个标记都缺的记录面。
//
// 实测(Pioneer 医疗实验室,同一个 URL,同一份数据,回收站里 1 行):
//   补标记前 judge --url 97,findings 里 4 条 `deleted-files` `emptyState` major
//   补标记后 judge --url 100,0 条
import { useState } from 'react';
import { pick } from './copy';
import { trpc } from '@/lib/trpc';
import { Button } from '@/components/ui/button';
import type { ViewContract } from '@/business/types';
import { CONTRACT } from './contract-i18n';
import { requestConfirm } from './confirm';

export function TrashView({ view }: { view: ViewContract }) {
  const utils = trpc.useUtils();
  const query = trpc.manusDomain.trash.useQuery();
  const [message, setMessage] = useState('');
  const restored = () => { setMessage(pick({ in: 'Catatan dipulihkan.', zh: '记录已还原。', 'zh-TW': '記錄已還原。', pt: 'Registro restaurado.', ru: 'Запись восстановлена.', en: 'Record restored.', pl: 'Przywrócono rekord.', fr: 'Enregistrement restauré.', de: 'Datensatz wiederhergestellt.', it: 'Record ripristinato.', es: 'Registro restaurado.', ja: 'レコードを復元しました。', ar: 'تمت استعادة السجل.', ko: '레코드를 복원했습니다.', tr: 'Kayıt geri alındı.' })); void utils.invalidate(); };
  const restore = trpc.manusDomain.restore.useMutation({ onSuccess: restored, onError: error => setMessage(error.message) });
  const purge = trpc.manusDomain.purge.useMutation({ onSuccess: () => { setMessage(pick({ in: 'Dihapus permanen.', zh: '已永久删除。', 'zh-TW': '已永久刪除。', pt: 'Excluído definitivamente.', ru: 'Удалено окончательно.', en: 'Permanently deleted.', pl: 'Usunięto trwale.', fr: 'Supprimé définitivement.', de: 'Endgültig gelöscht.', it: 'Eliminato definitivamente.', es: 'Eliminado definitivamente.', ja: '完全に削除しました。', ar: 'تم الحذف النهائي.', ko: '영구 삭제했습니다.', tr: 'Kalıcı olarak silindi.' })); void utils.invalidate(); }, onError: error => setMessage(error.message) });
  return <section className="space-y-6 p-6" data-view-id={view.id} data-system-resource="trash">
    <div><h1 className="text-2xl font-semibold">{view.title}</h1><p className="mt-2 text-sm text-muted-foreground">{pick({ in: 'Catatan dan berkas yang dihapus, beserta siapa dan kapan.', zh: '已删除的记录与文件，以及删除人和删除时间。', 'zh-TW': '已刪除的記錄與檔案，以及刪除人與刪除時間。', pt: 'Registros e arquivos excluídos, com quem excluiu e quando.', ru: 'Удалённые записи и файлы: кто удалил и когда.', en: 'Deleted records and files, with who deleted them and when.', pl: 'Usunięte rekordy i pliki, z informacją kto i kiedy je usunął.', fr: 'Enregistrements et fichiers supprimés, avec qui les a supprimés et quand.', de: 'Gelöschte Datensätze und Dateien, mit wem und wann.', it: 'Record e file eliminati, con chi li ha eliminati e quando.', es: 'Registros y archivos eliminados, con quién los eliminó y cuándo.', ja: '削除されたレコードとファイル。削除した人と日時つき。', ar: 'السجلات والملفات المحذوفة مع هوية الحاذف ووقت الحذف.', ko: '삭제된 레코드와 파일, 삭제한 사람과 시각.', tr: 'Silinen kayıtlar ve dosyalar; kimin, ne zaman sildiğiyle birlikte.' })}</p></div>
    {message && <p role="status">{message}</p>}
    {query.isLoading && <p>{pick({ in: 'Memuat…', zh: '加载中…', 'zh-TW': '載入中…', pt: 'Carregando…', ru: 'Загрузка…', en: 'Loading…', pl: 'Ładowanie…', fr: 'Chargement…', de: 'Wird geladen…', it: 'Caricamento…', es: 'Cargando…', ja: '読み込み中…', ar: 'جار التحميل…', ko: '불러오는 중…', tr: 'Yükleniyor…' })}</p>}
    {query.isError && <p role="alert" className="text-destructive">{pick({ in: 'Anda tidak dapat melihat catatan yang dihapus.', zh: '你无权查看已删除的记录。', 'zh-TW': '你無權檢視已刪除的記錄。', pt: 'Você não pode ver registros excluídos.', ru: 'Вам недоступен просмотр удалённых записей.', en: 'You cannot view deleted records.', pl: 'Nie możesz przeglądać usuniętych rekordów.', fr: 'Vous ne pouvez pas consulter les enregistrements supprimés.', de: 'Gelöschte Datensätze dürfen Sie nicht einsehen.', it: 'Non puoi vedere i record eliminati.', es: 'No puedes ver los registros eliminados.', ja: '削除されたレコードは閲覧できません。', ar: 'لا يمكنك عرض السجلات المحذوفة.', ko: '삭제된 레코드는 볼 수 없습니다.', tr: 'Silinen kayıtları görüntüleyemezsiniz.' })}</p>}
    {query.data?.length === 0 && <p data-empty-state className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">{pick({ in: 'Tidak ada catatan yang dihapus.', zh: '没有已删除的记录。', 'zh-TW': '沒有已刪除的記錄。', pt: 'Nenhum registro excluído.', ru: 'Удалённых записей нет.', en: 'No deleted records.', pl: 'Brak usuniętych rekordów.', fr: 'Aucun enregistrement supprimé.', de: 'Keine gelöschten Datensätze.', it: 'Nessun record eliminato.', es: 'No hay registros eliminados.', ja: '削除されたレコードはありません。', ar: 'لا توجد سجلات محذوفة.', ko: '삭제된 레코드가 없습니다.', tr: 'Silinmiş kayıt yok.' })}</p>}
    <div className="grid gap-4">{query.data?.map(row => <article key={`${row.entity}:${row.id}`} data-record-id={`${row.entity}:${row.id}`} className="space-y-3 rounded-lg border p-4">
      <h2 className="font-semibold">{row.label}</h2>
      <p className="text-sm text-muted-foreground">{row.entityLabel} · {row.deletedBy} · {new Date(row.deletedAt).toLocaleString(CONTRACT.locale ?? undefined)}</p>
      <div className="flex flex-wrap gap-2">
        {Object.entries(row.record).filter(([, value]) => typeof value === 'string' && /^data:(?:application\/pdf|application\/vnd\.openxmlformats|application\/msword)/.test(value)).map(([field, value]) =>
          <a key={field} href={String(value)} download={`${row.label}-${field}`} className="rounded-md border px-3 py-2 text-sm">{pick({ in: 'Unduh berkas yang dihapus', zh: '下载已删除的文件', 'zh-TW': '下載已刪除的檔案', pt: 'Baixar arquivo excluído', ru: 'Скачать удалённый файл', en: 'Download deleted file', pl: 'Pobierz usunięty plik', fr: 'Télécharger le fichier supprimé', de: 'Gelöschte Datei laden', it: 'Scarica il file eliminato', es: 'Descargar archivo eliminado', ja: '削除されたファイルをダウンロード', ar: 'تنزيل الملف المحذوف', ko: '삭제된 파일 내려받기', tr: 'Silinen dosyayı indir' })}</a>)}
        <Button type="button" disabled={restore.isPending || purge.isPending} onClick={() => restore.mutate({ entity: row.entity, id: row.id })}>{pick({ in: 'Pulihkan', zh: '还原', 'zh-TW': '還原', pt: 'Restaurar', ru: 'Восстановить', en: 'Restore', pl: 'Przywróć', fr: 'Restaurer', de: 'Wiederherstellen', it: 'Ripristina', es: 'Restaurar', ja: '復元', ar: 'استعادة', ko: '복원', tr: 'Geri al' })}</Button>
        <Button type="button" variant="destructive" disabled={restore.isPending || purge.isPending} onClick={async () => {
          if (await requestConfirm(pick({ in: 'Hapus permanen? Catatan ini dan berkasnya tidak dapat dipulihkan.', zh: '永久删除？这条记录及其文件将无法还原。', 'zh-TW': '永久刪除？這筆記錄與其檔案將無法還原。', pt: 'Excluir definitivamente? Este registro e seus arquivos não podem ser restaurados.', ru: 'Удалить окончательно? Эту запись и её файлы восстановить будет нельзя.', en: 'Permanently delete? This record and its files cannot be restored.', pl: 'Usunąć trwale? Tego rekordu i jego plików nie da się przywrócić.', fr: 'Supprimer définitivement ? Cet enregistrement et ses fichiers seront irrécupérables.', de: 'Endgültig löschen? Dieser Datensatz und seine Dateien lassen sich nicht wiederherstellen.', it: 'Eliminare definitivamente? Questo record e i suoi file non potranno essere ripristinati.', es: '¿Eliminar definitivamente? Este registro y sus archivos no se podrán restaurar.', ja: '完全に削除しますか？このレコードとファイルは復元できません。', ar: 'حذف نهائي؟ لن يمكن استعادة هذا السجل أو ملفاته.', ko: '영구 삭제할까요? 이 레코드와 파일은 복원할 수 없습니다.', tr: 'Kalıcı olarak silinsin mi? Bu kayıt ve dosyaları geri alınamaz.' }))) purge.mutate({ entity: row.entity, id: row.id });
        }}>{pick({ in: 'Hapus permanen', zh: '永久删除', 'zh-TW': '永久刪除', pt: 'Excluir definitivamente', ru: 'Удалить окончательно', en: 'Delete permanently', pl: 'Usuń trwale', fr: 'Supprimer définitivement', de: 'Endgültig löschen', it: 'Elimina definitivamente', es: 'Eliminar definitivamente', ja: '完全に削除', ar: 'حذف نهائي', ko: '영구 삭제', tr: 'Kalıcı olarak sil' })}</Button>
      </div>
    </article>)}</div>
  </section>;
}
