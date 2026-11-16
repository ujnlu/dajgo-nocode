// 平台运维 —— 「系统设置」里管理员看的那一节:这台机器现在好不好、附件占了多少、旧数据留多久、
// 最近报了什么错。加上一个每个人都看得到的控件:导出我自己的那一份数据。
//
// 这一节答的是运维的问题,不是业务的问题,所以它一个记录都不读。健康状态来自 `/api/health` 背后
// 的同一份快照(库真做一次写读、版本、启动时长、发件箱与 Webhook 积压),存储用量来自
// `manus_files`,保留策略是一张五个天数的表,错误列表来自进程内的环形缓冲(落盘的那一份在
// `.data/errors.log`,或者被送去了 Sentry)。
//
// 「几天」填 0 的意思是**这一项不清理**,不是「清 0 天」—— 服务端的 `sweepRetention` 就是这么读
// 的,所以这句话必须印在表单上。一个把「关掉」和「立刻全删」写成同一个数字的表单,是这一类设置
// 里最贵的误会。
//
// 导出按钮是一个真正的 `<a href download>`,不是一次 fetch 再拼 blob:服务端已经把那份 JSON 摆在
// `/api/me/export.json` 上,而浏览器自己下载一个同源地址,比任何一段前端代码都可靠。(浏览器 QA
// 的沙箱里 download 属性是失效的 —— 那是沙箱的性质,不是这个产品的缺陷。)
import { useEffect, useState, type FormEvent, type JSX } from 'react';
import { Activity, AlertTriangle, Download, HardDrive, Trash2 } from 'lucide-react';
import { trpc } from '@/lib/trpc';
import { cn } from '@/lib/utils';
import { CONTRACT } from './contract-i18n';
import { pick } from './copy';
import { BODY_MUTED, FIGURE, FIGURE_LEAD, FOCUS_RING, MICRO_LABEL, PRIMARY_ACTION, SECONDARY_ACTION, STATUS_CHIP, SURFACE, SURFACE_FRAME, TABLE_HEAD_ROW, TITLE_CARD, TITLE_SECTION } from './design-system';

const FIELD = 'min-h-11 w-full rounded-md border bg-background px-3 text-sm ' + FOCUS_RING;
const MAX_ERRORS = 20;

const COPY = {
  title: pick({ zh: '平台运维', en: 'Platform', 'zh-TW': '平台維運', ja: 'プラットフォーム', ko: '플랫폼', pt: 'Plataforma', es: 'Plataforma', fr: 'Plateforme', de: 'Plattform', it: 'Piattaforma', ru: 'Платформа', pl: 'Platforma', ar: 'المنصة', tr: 'Platform', in: 'Platform' }),
  intro: pick({ zh: '这一节答的是运维的问题:这台机器现在好不好、附件占了多少、旧数据留多久、最近报了什么错。它不读任何业务记录。', en: 'This section answers the operator’s questions: is the machine healthy, how much do the attachments take, how long is old data kept, and what has been failing. It reads no business records.', 'zh-TW': '這一節答的是維運的問題:這台機器現在好不好、附件佔了多少、舊資料留多久、最近報了什麼錯。它不讀任何業務記錄。', ja: 'このセクションは運用側の問いに答えます。サーバーは健全か、添付はどれだけ使っているか、古いデータをどれだけ保持するか、最近何が失敗したか。業務レコードは一切読みません。', ko: '이 구역은 운영자의 질문에 답합니다. 서버가 건강한지, 첨부가 얼마나 차지하는지, 오래된 데이터를 얼마나 보관하는지, 최근 무엇이 실패했는지. 업무 레코드는 전혀 읽지 않습니다.', pt: 'Esta seção responde às perguntas de quem opera: a máquina está saudável, quanto os anexos ocupam, por quanto tempo os dados antigos ficam e o que vem falhando. Ela não lê nenhum registro de negócio.', es: 'Esta sección responde a las preguntas de quien opera: si la máquina está sana, cuánto ocupan los adjuntos, cuánto se conservan los datos antiguos y qué ha fallado. No lee ningún registro de negocio.', fr: 'Cette section répond aux questions de l’exploitant : la machine va-t-elle bien, combien pèsent les pièces jointes, combien de temps garde-t-on les anciennes données, et qu’est-ce qui a échoué. Elle ne lit aucun enregistrement métier.', de: 'Dieser Abschnitt beantwortet die Fragen des Betriebs: Ist die Maschine gesund, wie viel belegen die Anhänge, wie lange bleiben alte Daten, und was ist zuletzt fehlgeschlagen. Er liest keinen einzigen Geschäftsdatensatz.', it: 'Questa sezione risponde alle domande di chi gestisce: la macchina è sana, quanto occupano gli allegati, per quanto restano i dati vecchi e cosa ha fallito. Non legge alcun record di business.', ru: 'Этот раздел отвечает на вопросы эксплуатации: здорова ли машина, сколько занимают вложения, как долго хранятся старые данные и что в последнее время падало. Он не читает ни одной бизнес-записи.', pl: 'Ta sekcja odpowiada na pytania utrzymania: czy maszyna jest zdrowa, ile zajmują załączniki, jak długo trzymane są stare dane i co ostatnio zawiodło. Nie czyta żadnego rekordu biznesowego.', ar: 'يجيب هذا القسم عن أسئلة التشغيل: هل الخادم سليم، وكم تشغل المرفقات، وكم تبقى البيانات القديمة، وما الذي أخفق مؤخرًا. وهو لا يقرأ أي سجل أعمال.', tr: 'Bu bölüm işletmenin sorularını yanıtlar: makine sağlıklı mı, ekler ne kadar yer tutuyor, eski veri ne kadar saklanıyor ve son zamanlarda ne başarısız oldu. Hiçbir iş kaydını okumaz.', in: 'Bagian ini menjawab pertanyaan operasional: apakah mesin sehat, seberapa besar lampiran, berapa lama data lama disimpan, dan apa yang belakangan gagal. Bagian ini tidak membaca satu pun catatan bisnis.' }),
  health: pick({ zh: '健康状态', en: 'Health', 'zh-TW': '健康狀態', ja: 'ヘルス', ko: '상태', pt: 'Saúde', es: 'Estado', fr: 'Santé', de: 'Zustand', it: 'Salute', ru: 'Состояние', pl: 'Kondycja', ar: 'الحالة الصحية', tr: 'Sağlık', in: 'Kesehatan' }),
  healthy: pick({ zh: '正常', en: 'Healthy', 'zh-TW': '正常', ja: '正常', ko: '정상', pt: 'Saudável', es: 'Sano', fr: 'Sain', de: 'Gesund', it: 'Sano', ru: 'В норме', pl: 'Sprawna', ar: 'سليم', tr: 'Sağlıklı', in: 'Sehat' }),
  unhealthy: pick({ zh: '有问题', en: 'Failing', 'zh-TW': '有問題', ja: '異常', ko: '이상', pt: 'Com falha', es: 'Con fallo', fr: 'En échec', de: 'Gestört', it: 'In errore', ru: 'Сбой', pl: 'Awaria', ar: 'يوجد خلل', tr: 'Arızalı', in: 'Bermasalah' }),
  version: pick({ zh: '版本', en: 'Version', 'zh-TW': '版本', ja: 'バージョン', ko: '버전', pt: 'Versão', es: 'Versión', fr: 'Version', de: 'Version', it: 'Versione', ru: 'Версия', pl: 'Wersja', ar: 'الإصدار', tr: 'Sürüm', in: 'Versi' }),
  uptime: pick({ zh: '运行时长', en: 'Uptime', 'zh-TW': '運行時長', ja: '稼働時間', ko: '가동 시간', pt: 'Tempo no ar', es: 'Tiempo activo', fr: 'Temps de fonctionnement', de: 'Laufzeit', it: 'Tempo di attività', ru: 'Время работы', pl: 'Czas działania', ar: 'مدة التشغيل', tr: 'Çalışma süresi', in: 'Waktu aktif' }),
  database: pick({ zh: '数据库', en: 'Database', 'zh-TW': '資料庫', ja: 'データベース', ko: '데이터베이스', pt: 'Banco de dados', es: 'Base de datos', fr: 'Base de données', de: 'Datenbank', it: 'Database', ru: 'База данных', pl: 'Baza danych', ar: 'قاعدة البيانات', tr: 'Veritabanı', in: 'Basis data' }),
  writable: pick({ zh: '可读写', en: 'Readable and writable', 'zh-TW': '可讀寫', ja: '読み書き可能', ko: '읽기·쓰기 가능', pt: 'Leitura e escrita', es: 'Lectura y escritura', fr: 'Lecture et écriture', de: 'Les- und schreibbar', it: 'Lettura e scrittura', ru: 'Чтение и запись', pl: 'Do odczytu i zapisu', ar: 'قابلة للقراءة والكتابة', tr: 'Okunur ve yazılır', in: 'Dapat dibaca dan ditulis' }),
  notWritable: pick({ zh: '写不进去', en: 'Writes are failing', 'zh-TW': '寫不進去', ja: '書き込みに失敗', ko: '쓰기 실패', pt: 'As escritas estão falhando', es: 'Las escrituras fallan', fr: 'Les écritures échouent', de: 'Schreibvorgänge scheitern', it: 'Le scritture falliscono', ru: 'Запись не проходит', pl: 'Zapisy zawodzą', ar: 'عمليات الكتابة تفشل', tr: 'Yazma işlemleri başarısız', in: 'Penulisan gagal' }),
  outboxBacklog: pick({ zh: '发件箱积压', en: 'Outbox backlog', 'zh-TW': '寄件匣積壓', ja: '送信トレイの滞留', ko: '발신함 적체', pt: 'Fila da caixa de saída', es: 'Cola de la bandeja de salida', fr: 'File de la boîte d’envoi', de: 'Rückstau im Postausgang', it: 'Arretrato in uscita', ru: 'Очередь исходящих', pl: 'Zaległości skrzynki nadawczej', ar: 'تراكم صندوق الصادر', tr: 'Giden kutusu birikimi', in: 'Antrean kotak keluar' }),
  webhookBacklog: pick({ zh: 'Webhook 积压', en: 'Webhook backlog', 'zh-TW': 'Webhook 積壓', ja: 'Webhook の滞留', ko: '웹훅 적체', pt: 'Fila de webhooks', es: 'Cola de webhooks', fr: 'File des webhooks', de: 'Webhook-Rückstau', it: 'Arretrato webhook', ru: 'Очередь вебхуков', pl: 'Zaległości webhooków', ar: 'تراكم الـ Webhook', tr: 'Webhook birikimi', in: 'Antrean webhook' }),
  storage: pick({ zh: '附件存储', en: 'Attachment storage', 'zh-TW': '附件儲存', ja: '添付ファイルの保管', ko: '첨부 저장소', pt: 'Armazenamento de anexos', es: 'Almacenamiento de adjuntos', fr: 'Stockage des pièces jointes', de: 'Anhang-Speicher', it: 'Archiviazione allegati', ru: 'Хранилище вложений', pl: 'Magazyn załączników', ar: 'تخزين المرفقات', tr: 'Ek dosya deposu', in: 'Penyimpanan lampiran' }),
  adapterLocal: pick({ zh: '本地磁盘', en: 'Local disk', 'zh-TW': '本機磁碟', ja: 'ローカルディスク', ko: '로컬 디스크', pt: 'Disco local', es: 'Disco local', fr: 'Disque local', de: 'Lokale Festplatte', it: 'Disco locale', ru: 'Локальный диск', pl: 'Dysk lokalny', ar: 'قرص محلي', tr: 'Yerel disk', in: 'Diska lokal' }),
  adapterS3: pick({ zh: 'S3 兼容对象存储', en: 'S3-compatible object storage', 'zh-TW': 'S3 相容物件儲存', ja: 'S3 互換オブジェクトストレージ', ko: 'S3 호환 오브젝트 스토리지', pt: 'Armazenamento de objetos compatível com S3', es: 'Almacenamiento de objetos compatible con S3', fr: 'Stockage objet compatible S3', de: 'S3-kompatibler Objektspeicher', it: 'Storage a oggetti compatibile S3', ru: 'S3-совместимое объектное хранилище', pl: 'Magazyn obiektowy zgodny z S3', ar: 'تخزين كائنات متوافق مع S3', tr: 'S3 uyumlu nesne deposu', in: 'Penyimpanan objek kompatibel S3' }),
  files: pick({ zh: '文件数', en: 'Files', 'zh-TW': '檔案數', ja: 'ファイル数', ko: '파일 수', pt: 'Arquivos', es: 'Archivos', fr: 'Fichiers', de: 'Dateien', it: 'File', ru: 'Файлов', pl: 'Pliki', ar: 'الملفات', tr: 'Dosya', in: 'Berkas' }),
  storedBytes: pick({ zh: '去重后占用', en: 'Stored, deduplicated', 'zh-TW': '去重後佔用', ja: '重複排除後の使用量', ko: '중복 제거 후 용량', pt: 'Armazenado, sem duplicatas', es: 'Almacenado, sin duplicados', fr: 'Stocké, dédupliqué', de: 'Belegt, dedupliziert', it: 'Occupato, deduplicato', ru: 'Занято без дублей', pl: 'Zajęte po deduplikacji', ar: 'المُخزَّن بعد إزالة التكرار', tr: 'Yinelenenler ayıklanmış boyut', in: 'Terpakai setelah deduplikasi' }),
  referencedBytes: pick({ zh: '引用合计', en: 'Referenced total', 'zh-TW': '引用合計', ja: '参照の合計', ko: '참조 합계', pt: 'Total referenciado', es: 'Total referenciado', fr: 'Total référencé', de: 'Referenzierte Summe', it: 'Totale referenziato', ru: 'Суммарно по ссылкам', pl: 'Suma odwołań', ar: 'إجمالي المشار إليه', tr: 'Başvurulan toplam', in: 'Total yang dirujuk' }),
  spoolPending: pick({ zh: '等待上传', en: 'Waiting to upload', 'zh-TW': '等待上傳', ja: 'アップロード待ち', ko: '업로드 대기', pt: 'Aguardando envio', es: 'Pendiente de subir', fr: 'En attente d’envoi', de: 'Warten auf Upload', it: 'In attesa di caricamento', ru: 'Ожидают загрузки', pl: 'Czeka na wysyłkę', ar: 'بانتظار الرفع', tr: 'Yüklenmeyi bekliyor', in: 'Menunggu unggah' }),
  entity: pick({ zh: '实体', en: 'Entity', 'zh-TW': '實體', ja: 'エンティティ', ko: '엔터티', pt: 'Entidade', es: 'Entidad', fr: 'Entité', de: 'Entität', it: 'Entità', ru: 'Сущность', pl: 'Encja', ar: 'الكيان', tr: 'Varlık', in: 'Entitas' }),
  size: pick({ zh: '占用', en: 'Size', 'zh-TW': '佔用', ja: 'サイズ', ko: '크기', pt: 'Tamanho', es: 'Tamaño', fr: 'Taille', de: 'Größe', it: 'Dimensione', ru: 'Размер', pl: 'Rozmiar', ar: 'الحجم', tr: 'Boyut', in: 'Ukuran' }),
  retention: pick({ zh: '保留策略', en: 'Retention', 'zh-TW': '保留策略', ja: '保持期間', ko: '보존 정책', pt: 'Retenção', es: 'Retención', fr: 'Rétention', de: 'Aufbewahrung', it: 'Conservazione', ru: 'Хранение', pl: 'Retencja', ar: 'سياسة الاحتفاظ', tr: 'Saklama', in: 'Retensi' }),
  retentionNote: pick({ zh: '每一项填几天。填 0 表示这一项永远不清理 —— 不是「清 0 天」。', en: 'A number of days for each. Zero means this one is never swept — not "sweep everything older than zero days".', 'zh-TW': '每一項填幾天。填 0 表示這一項永遠不清理 —— 不是「清 0 天」。', ja: 'それぞれ日数を入れます。0 は「この項目は決して削除しない」という意味で、「0 日より古いものを削除」ではありません。', ko: '항목마다 일수를 넣습니다. 0은 이 항목을 절대 정리하지 않는다는 뜻이며, "0일보다 오래된 것을 지운다"가 아닙니다.', pt: 'Um número de dias para cada. Zero significa que este item nunca é limpo — não "apagar tudo com mais de zero dias".', es: 'Un número de días para cada uno. Cero significa que ese elemento nunca se limpia, no "borrar todo lo de más de cero días".', fr: 'Un nombre de jours pour chacun. Zéro signifie que cet élément n’est jamais purgé — et non « purger tout ce qui a plus de zéro jour ».', de: 'Für jedes eine Anzahl Tage. Null heißt: Dieser Posten wird nie bereinigt — nicht „alles älter als null Tage löschen“.', it: 'Un numero di giorni per ciascuno. Zero significa che questa voce non viene mai ripulita, non "cancella tutto ciò che ha più di zero giorni".', ru: 'Для каждого — число дней. Ноль означает, что этот пункт не чистится никогда, а не «удалить всё старше нуля дней».', pl: 'Dla każdej pozycji liczba dni. Zero znaczy, że ta pozycja nigdy nie jest czyszczona — a nie „usuń wszystko starsze niż zero dni”.', ar: 'عدد الأيام لكل بند. الصفر يعني أن هذا البند لا يُنظَّف أبدًا، وليس «احذف كل ما تجاوز صفر يوم».', tr: 'Her biri için gün sayısı. Sıfır, bu kalemin hiç temizlenmediği anlamına gelir — «sıfır günden eskiyi sil» demek değildir.', in: 'Jumlah hari untuk masing-masing. Nol berarti butir ini tidak pernah dibersihkan — bukan "hapus semua yang lebih tua dari nol hari".' }),
  trashDays: pick({ zh: '回收站', en: 'Trash', 'zh-TW': '回收桶', ja: 'ごみ箱', ko: '휴지통', pt: 'Lixeira', es: 'Papelera', fr: 'Corbeille', de: 'Papierkorb', it: 'Cestino', ru: 'Корзина', pl: 'Kosz', ar: 'سلة المحذوفات', tr: 'Çöp kutusu', in: 'Tempat sampah' }),
  auditDays: pick({ zh: '审计记录', en: 'Audit trail', 'zh-TW': '稽核記錄', ja: '監査記録', ko: '감사 기록', pt: 'Trilha de auditoria', es: 'Registro de auditoría', fr: 'Journal d’audit', de: 'Prüfprotokoll', it: 'Traccia di audit', ru: 'Журнал аудита', pl: 'Ślad audytu', ar: 'سجل التدقيق', tr: 'Denetim kaydı', in: 'Jejak audit' }),
  outboxDays: pick({ zh: '发件箱', en: 'Outbox', 'zh-TW': '寄件匣', ja: '送信トレイ', ko: '발신함', pt: 'Caixa de saída', es: 'Bandeja de salida', fr: 'Boîte d’envoi', de: 'Postausgang', it: 'Posta in uscita', ru: 'Исходящие', pl: 'Skrzynka nadawcza', ar: 'صندوق الصادر', tr: 'Giden kutusu', in: 'Kotak keluar' }),
  errorLogDays: pick({ zh: '错误日志', en: 'Error log', 'zh-TW': '錯誤日誌', ja: 'エラーログ', ko: '오류 로그', pt: 'Log de erros', es: 'Registro de errores', fr: 'Journal d’erreurs', de: 'Fehlerprotokoll', it: 'Log degli errori', ru: 'Журнал ошибок', pl: 'Dziennik błędów', ar: 'سجل الأخطاء', tr: 'Hata günlüğü', in: 'Log kesalahan' }),
  orphanFileDays: pick({ zh: '无人引用的附件', en: 'Unreferenced attachments', 'zh-TW': '無人引用的附件', ja: '参照されていない添付', ko: '참조되지 않는 첨부', pt: 'Anexos sem referência', es: 'Adjuntos sin referencias', fr: 'Pièces jointes non référencées', de: 'Nicht referenzierte Anhänge', it: 'Allegati non referenziati', ru: 'Вложения без ссылок', pl: 'Załączniki bez odwołań', ar: 'مرفقات بلا مراجع', tr: 'Başvurulmayan ekler', in: 'Lampiran tanpa rujukan' }),
  days: pick({ zh: '天', en: 'days', 'zh-TW': '天', ja: '日', ko: '일', pt: 'dias', es: 'días', fr: 'jours', de: 'Tage', it: 'giorni', ru: 'дней', pl: 'dni', ar: 'أيام', tr: 'gün', in: 'hari' }),
  save: pick({ zh: '保存策略', en: 'Save policy', 'zh-TW': '儲存策略', ja: 'ポリシーを保存', ko: '정책 저장', pt: 'Salvar política', es: 'Guardar política', fr: 'Enregistrer la politique', de: 'Richtlinie speichern', it: 'Salva la politica', ru: 'Сохранить политику', pl: 'Zapisz politykę', ar: 'حفظ السياسة', tr: 'İlkeyi kaydet', in: 'Simpan kebijakan' }),
  saved: pick({ zh: '策略已保存。', en: 'The policy is saved.', 'zh-TW': '策略已儲存。', ja: 'ポリシーを保存しました。', ko: '정책을 저장했습니다.', pt: 'A política foi salva.', es: 'La política está guardada.', fr: 'La politique est enregistrée.', de: 'Die Richtlinie ist gespeichert.', it: 'La politica è stata salvata.', ru: 'Политика сохранена.', pl: 'Polityka została zapisana.', ar: 'تم حفظ السياسة.', tr: 'İlke kaydedildi.', in: 'Kebijakan tersimpan.' }),
  runNow: pick({ zh: '立即清理', en: 'Sweep now', 'zh-TW': '立即清理', ja: '今すぐ整理', ko: '지금 정리', pt: 'Limpar agora', es: 'Limpiar ahora', fr: 'Purger maintenant', de: 'Jetzt bereinigen', it: 'Pulisci adesso', ru: 'Очистить сейчас', pl: 'Wyczyść teraz', ar: 'التنظيف الآن', tr: 'Şimdi temizle', in: 'Bersihkan sekarang' }),
  lastSweep: pick({ zh: '上一趟清理', en: 'Last sweep', 'zh-TW': '上一趟清理', ja: '前回の整理', ko: '마지막 정리', pt: 'Última limpeza', es: 'Última limpieza', fr: 'Dernière purge', de: 'Letzte Bereinigung', it: 'Ultima pulizia', ru: 'Последняя очистка', pl: 'Ostatnie czyszczenie', ar: 'آخر تنظيف', tr: 'Son temizlik', in: 'Pembersihan terakhir' }),
  neverSwept: pick({ zh: '还没清理过。', en: 'Nothing has been swept yet.', 'zh-TW': '還沒清理過。', ja: 'まだ整理は行われていません。', ko: '아직 정리한 적이 없습니다.', pt: 'Nada foi limpo ainda.', es: 'Todavía no se ha limpiado nada.', fr: 'Rien n’a encore été purgé.', de: 'Es wurde noch nichts bereinigt.', it: 'Non è ancora stato pulito nulla.', ru: 'Очистка ещё не выполнялась.', pl: 'Nic jeszcze nie zostało wyczyszczone.', ar: 'لم يُنظَّف شيء بعد.', tr: 'Henüz hiçbir şey temizlenmedi.', in: 'Belum ada yang dibersihkan.' }),
  sweptRows: pick({ zh: '这一趟删掉的行数', en: 'Rows removed in that sweep', 'zh-TW': '這一趟刪掉的列數', ja: 'その整理で削除した行数', ko: '그 정리에서 지운 행 수', pt: 'Linhas removidas nessa limpeza', es: 'Filas eliminadas en esa limpieza', fr: 'Lignes supprimées lors de cette purge', de: 'In diesem Durchlauf entfernte Zeilen', it: 'Righe rimosse in quella pulizia', ru: 'Строк удалено за ту очистку', pl: 'Wiersze usunięte w tym czyszczeniu', ar: 'الصفوف المحذوفة في ذلك التنظيف', tr: 'O temizlikte silinen satır', in: 'Baris yang dihapus pada pembersihan itu' }),
  errors: pick({ zh: '最近的错误', en: 'Recent errors', 'zh-TW': '最近的錯誤', ja: '最近のエラー', ko: '최근 오류', pt: 'Erros recentes', es: 'Errores recientes', fr: 'Erreurs récentes', de: 'Letzte Fehler', it: 'Errori recenti', ru: 'Недавние ошибки', pl: 'Ostatnie błędy', ar: 'الأخطاء الأخيرة', tr: 'Son hatalar', in: 'Kesalahan terbaru' }),
  errorsNote: pick({ zh: '进程内最近的几条,最多 20 条。落盘的那一份在服务器的错误日志里,配了 Sentry 的话也送了一份过去。', en: 'The most recent ones held in the process, at most 20. The durable copy is in the server’s error log, and goes to Sentry as well when a DSN is configured.', 'zh-TW': '行程內最近的幾條,最多 20 條。落盤的那一份在伺服器的錯誤日誌裡,配了 Sentry 的話也送了一份過去。', ja: 'プロセス内に保持している最新のもので、最大 20 件です。永続的な写しはサーバーのエラーログにあり、DSN が設定されていれば Sentry にも送られます。', ko: '프로세스가 들고 있는 최신 항목이며 최대 20건입니다. 영구 사본은 서버 오류 로그에 있고, DSN이 설정되어 있으면 Sentry로도 갑니다.', pt: 'Os mais recentes mantidos no processo, no máximo 20. A cópia durável está no log de erros do servidor e também vai para o Sentry quando há um DSN configurado.', es: 'Los más recientes que guarda el proceso, como máximo 20. La copia duradera está en el registro de errores del servidor y también va a Sentry si hay un DSN configurado.', fr: 'Les plus récentes conservées dans le processus, au maximum 20. La copie durable est dans le journal d’erreurs du serveur, et part aussi vers Sentry si un DSN est configuré.', de: 'Die neuesten im Prozess gehaltenen, höchstens 20. Die dauerhafte Kopie liegt im Fehlerprotokoll des Servers und geht bei konfiguriertem DSN auch an Sentry.', it: 'I più recenti tenuti nel processo, al massimo 20. La copia durevole è nel log degli errori del server e va anche a Sentry se è configurato un DSN.', ru: 'Самые свежие из тех, что держит процесс, не более 20. Постоянная копия — в журнале ошибок сервера, а при настроенном DSN уходит и в Sentry.', pl: 'Najnowsze trzymane w procesie, najwyżej 20. Trwała kopia jest w dzienniku błędów serwera, a przy skonfigurowanym DSN trafia też do Sentry.', ar: 'أحدث ما يحتفظ به العملية، بحد أقصى 20. النسخة الدائمة في سجل أخطاء الخادم، وتُرسل أيضًا إلى Sentry عند ضبط DSN.', tr: 'Süreçte tutulan en yeniler, en fazla 20 tane. Kalıcı kopya sunucunun hata günlüğünde; bir DSN tanımlıysa Sentry’ye de gider.', in: 'Yang terbaru dan tersimpan di proses, maksimal 20. Salinan permanennya ada di log kesalahan server, dan juga dikirim ke Sentry bila DSN dikonfigurasi.' }),
  noErrors: pick({ zh: '没有记录到错误。', en: 'No errors have been recorded.', 'zh-TW': '沒有記錄到錯誤。', ja: 'エラーは記録されていません。', ko: '기록된 오류가 없습니다.', pt: 'Nenhum erro foi registrado.', es: 'No se ha registrado ningún error.', fr: 'Aucune erreur n’a été enregistrée.', de: 'Es wurden keine Fehler aufgezeichnet.', it: 'Non è stato registrato alcun errore.', ru: 'Ошибок не зарегистрировано.', pl: 'Nie zapisano żadnych błędów.', ar: 'لم تُسجَّل أي أخطاء.', tr: 'Kaydedilmiş hata yok.', in: 'Tidak ada kesalahan yang tercatat.' }),
  when: pick({ zh: '时间', en: 'When', 'zh-TW': '時間', ja: '時刻', ko: '시각', pt: 'Quando', es: 'Cuándo', fr: 'Quand', de: 'Wann', it: 'Quando', ru: 'Когда', pl: 'Kiedy', ar: 'الوقت', tr: 'Zaman', in: 'Waktu' }),
  where: pick({ zh: '来源', en: 'Where', 'zh-TW': '來源', ja: '発生元', ko: '발생 위치', pt: 'Onde', es: 'Dónde', fr: 'Où', de: 'Wo', it: 'Dove', ru: 'Где', pl: 'Gdzie', ar: 'الموضع', tr: 'Nerede', in: 'Di mana' }),
  what: pick({ zh: '内容', en: 'What', 'zh-TW': '內容', ja: '内容', ko: '내용', pt: 'O quê', es: 'Qué', fr: 'Quoi', de: 'Was', it: 'Che cosa', ru: 'Что', pl: 'Co', ar: 'ماذا', tr: 'Ne', in: 'Apa' }),
  requests: pick({ zh: '请求数', en: 'Requests', 'zh-TW': '請求數', ja: 'リクエスト数', ko: '요청 수', pt: 'Requisições', es: 'Solicitudes', fr: 'Requêtes', de: 'Anfragen', it: 'Richieste', ru: 'Запросов', pl: 'Żądania', ar: 'الطلبات', tr: 'İstek', in: 'Permintaan' }),
  failedRequests: pick({ zh: '失败的请求', en: 'Failed requests', 'zh-TW': '失敗的請求', ja: '失敗したリクエスト', ko: '실패한 요청', pt: 'Requisições com falha', es: 'Solicitudes fallidas', fr: 'Requêtes en échec', de: 'Fehlgeschlagene Anfragen', it: 'Richieste fallite', ru: 'Неудачных запросов', pl: 'Nieudane żądania', ar: 'الطلبات الفاشلة', tr: 'Başarısız istek', in: 'Permintaan gagal' }),
  slowest: pick({ zh: '最忙的路径', en: 'Busiest paths', 'zh-TW': '最忙的路徑', ja: '最も多いパス', ko: '가장 붐비는 경로', pt: 'Caminhos mais movimentados', es: 'Rutas más transitadas', fr: 'Chemins les plus sollicités', de: 'Meistgenutzte Pfade', it: 'Percorsi più trafficati', ru: 'Самые нагруженные пути', pl: 'Najbardziej obciążone ścieżki', ar: 'أكثر المسارات ازدحامًا', tr: 'En yoğun yollar', in: 'Jalur tersibuk' }),
  exportMine: pick({ zh: '导出我的数据', en: 'Export my data', 'zh-TW': '匯出我的資料', ja: '自分のデータを書き出す', ko: '내 데이터 내보내기', pt: 'Exportar meus dados', es: 'Exportar mis datos', fr: 'Exporter mes données', de: 'Meine Daten exportieren', it: 'Esporta i miei dati', ru: 'Выгрузить мои данные', pl: 'Wyeksportuj moje dane', ar: 'تصدير بياناتي', tr: 'Verilerimi dışa aktar', in: 'Ekspor data saya' }),
};

// 服务端答上来的形状。`platform-router.ts` 的过程类型是 `AnyTRPCQueryProcedure`(和
// `users-router.ts` 同一种写法),所以 `output` 到客户端是 `any` —— 在这里把它接回类型,
// 每一处读都能被检查,而不是在 `row` 上默默变成隐式 any。
type Health = {
  ok: boolean; version: string; uptimeSeconds: number; database: 'ok' | 'error'; databaseError?: string;
  outboxBacklog?: number; webhookBacklog?: number; storage: 'local' | 's3'; checkedAt: number;
};
type Storage = {
  adapter: 'local' | 's3'; files: number; bytes: number; referencedBytes: number; spoolPending: number;
  byEntity: ReadonlyArray<{ entity: string; files: number; bytes: number }>;
};
type Metrics = {
  uptimeSeconds: number; requests: number; responseErrors: number; reportedErrors: number;
  lastErrorAt: number | null;
  paths: ReadonlyArray<{ path: string; count: number; errors: number; p50: number; p95: number; avg: number }>;
};
type Sweep = {
  at: number | null;
  detail: { trash: number; audit: number; securityAudit: number; outbox: number; errorLogs: number; files: { rows: number; blobs: number } } | null;
};
type ErrorRow = { id: string; at: number; name: string; message: string; context?: { where?: string; path?: string }; sink?: string };

type PolicyKey = 'trashDays' | 'auditDays' | 'outboxDays' | 'errorLogDays' | 'orphanFileDays';

const POLICY_FIELDS: ReadonlyArray<{ key: PolicyKey; label: string }> = [
  { key: 'trashDays', label: COPY.trashDays },
  { key: 'auditDays', label: COPY.auditDays },
  { key: 'outboxDays', label: COPY.outboxDays },
  { key: 'errorLogDays', label: COPY.errorLogDays },
  { key: 'orphanFileDays', label: COPY.orphanFileDays },
];

const locale = () => CONTRACT.locale || undefined;

function moment(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '\u2014';
  return new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function count(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '\u2014';
  return new Intl.NumberFormat(locale()).format(value);
}

/** 字节数按四舍五入的量级读出来,单位名字交给 `Intl` —— 每一门语言的「兆字节」都不一样。 */
function bytes(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '\u2014';
  const steps: ReadonlyArray<readonly [number, string]> = [[1024 ** 3, 'gigabyte'], [1024 ** 2, 'megabyte'], [1024, 'kilobyte']];
  const step = steps.find(([size]) => value >= size);
  const scaled = step ? value / step[0] : value;
  return new Intl.NumberFormat(locale(), {
    style: 'unit', unit: step ? step[1] : 'byte', unitDisplay: 'short',
    maximumFractionDigits: step ? 1 : 0,
  }).format(scaled);
}

/** 运行时长取最大的那一个量级就够了:运维要的是「刚重启过」还是「跑了三周」。 */
function duration(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '\u2014';
  const steps: ReadonlyArray<readonly [number, string]> = [[86400, 'day'], [3600, 'hour'], [60, 'minute']];
  const step = steps.find(([size]) => seconds >= size);
  const scaled = step ? seconds / step[0] : seconds;
  return new Intl.NumberFormat(locale(), {
    style: 'unit', unit: step ? step[1] : 'second', unitDisplay: 'long', maximumFractionDigits: 1,
  }).format(scaled);
}

function Figure({ label, value, lead = false }: { label: string; value: string; lead?: boolean }) {
  return (
    <div>
      <p className={MICRO_LABEL}>{label}</p>
      <p className={cn(lead ? FIGURE_LEAD : FIGURE, 'mt-1', lead ? 'text-primary' : 'text-base font-medium')}>{value}</p>
    </div>
  );
}

/**
 * 「导出我的数据」。
 *
 * 单独导出而不是关在管理节里:这份数据属于每一个登录的人,而管理节只画给管理员。外壳把它放在
 * 账号那一栏(角色切换器旁边)。一个真正的 `<a href download>`,同源地址,浏览器自己下载。
 */
export function MyDataExportButton({ className, triggerClassName, iconOnly }: { className?: string; triggerClassName?: string; iconOnly?: boolean } = {}): JSX.Element {
  // 两个外壳给的形状不一样:tob 的轨道要占满一行(`className`),toc 的头部一排要一个不被压扁的
  // 控件。所以外层容器与链接本身各收一个类名,和这一层其它控件(助手、搜索、角色切换器)同一约定。
  return (
    <div className={className}>
      {/* `aria-label` 无条件写在标签上,不是只在 `iconOnly` 时才写:一个锚点的可达名就是它的
          文字,而 `iconOnly` 把那段文字换成了 `sr-only`。两种形态同一个名字,读屏读到的
          是同一句话,浏览器 QA 也不会在其中一种形态下把它读成一个没有名字的下载。 */}
      {/* `data-business-utility`:这是外壳自己的家具,不是这个产品声明的业务命令。
          少了它,浏览器 QA 按标签里的动词(`导出` / `export`)把它收进 `visibleBusinessActions`,
          而一个 `<a download>` 按下去只是让浏览器存一个文件 —— 页面上没有任何可观测的结果,
          导航审计也永远不会走到 `/api/me/export.json` 这种非视图地址。于是它每一轮都落进
          `unverifiedBusinessActionLabels` 和 `unverifiedBusinessActionTargets`,而载荷侧
          压根声明不到这个控件,改多少次产物都消不掉。
          `UNREPORTED_COMMAND_ANCESTOR_SELECTOR` 的注释把这一类叫做「a permanent blocker with
          nothing to repair」,这一排上其余的家具(通知、助手、提醒、主题、字号)早就带着它。
          实测代价:一次交付里这一条把 `unverifiedBusinessActionLabels` 钉在 1 上 2 小时 10 分,
          跨 5 轮浏览器验证纹丝不动。 */}
      <a href="/api/me/export.json" download="my-data.json" data-my-data-export data-business-utility="export-my-data" aria-label={COPY.exportMine} className={cn(SECONDARY_ACTION, triggerClassName)}>
        <Download className="size-4" aria-hidden="true" />
        <span className={iconOnly ? 'sr-only' : undefined}>{COPY.exportMine}</span>
      </a>
    </div>
  );
}

export function PlatformAdminSection(): JSX.Element | null {
  const utils = trpc.useUtils();
  // 一条查询答完运维要看的全部:健康、存储、请求量、保留策略、上一趟清理。非管理员拿到的是
  // `{ admin: false }` —— 服务端刻意不抛 FORBIDDEN,所以这里安静地什么都不画。
  const status = trpc.manusDomain.platformStatus.useQuery(undefined, { refetchInterval: 30_000 });
  const info = status.data;
  const administrator = info?.admin === true;
  // 错误正文另一条过程:一条错误消息里可能带着它试图写的记录内容,所以它要管理员。
  const errors = trpc.manusDomain.platformRecentErrors.useQuery({ limit: MAX_ERRORS }, { enabled: administrator });
  const refresh = () => Promise.all([
    utils.manusDomain.platformStatus.invalidate(),
    utils.manusDomain.platformRecentErrors.invalidate(),
  ]);
  const savePolicy = trpc.manusDomain.platformRetentionSave.useMutation({ onSuccess: () => { void refresh(); } });
  const sweep = trpc.manusDomain.platformSweepNow.useMutation({ onSuccess: () => { void refresh(); } });

  const [draft, setDraft] = useState<Partial<Record<PolicyKey, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // 服务端答上来的策略是这张表单的初值,只在第一次到达时灌一次。之后编辑中的输入框归读者所有:
  // 一次 30 秒的后台刷新把人正在打的数字改掉,是这一类表单最容易犯又最难被发现的错。
  const policy = info?.admin === true ? info.retention : null;
  useEffect(() => {
    if (!policy) return;
    setDraft(previous => (Object.keys(previous).length > 0 ? previous : {
      trashDays: String(policy.trashDays), auditDays: String(policy.auditDays),
      outboxDays: String(policy.outboxDays), errorLogDays: String(policy.errorLogDays),
      orphanFileDays: String(policy.orphanFileDays),
    }));
  }, [policy]);

  if (!info || info.admin !== true) return null;

  const health = info.health as Health;
  const usage = info.storage as Storage;
  const metrics = info.metrics as Metrics;
  const last = info.lastSweep as Sweep;
  const rows = ((errors.data?.errors ?? []) as ErrorRow[]).slice(0, MAX_ERRORS);

  function submitPolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const patch: Record<PolicyKey, number> = { trashDays: 0, auditDays: 0, outboxDays: 0, errorLogDays: 0, orphanFileDays: 0 };
    for (const { key } of POLICY_FIELDS) {
      const parsed = Number.parseInt(String(draft[key] ?? ''), 10);
      patch[key] = Number.isFinite(parsed) && parsed >= 0 ? Math.min(parsed, 3650) : 0;
    }
    setProblem(null);
    setSaved(false);
    savePolicy.mutate(patch, { onSuccess: () => setSaved(true), onError: error => setProblem(error.message) });
  }

  return (
    <section data-platform-admin aria-labelledby="platform-admin-title" className="space-y-4">
      <div>
        <h2 id="platform-admin-title" className={TITLE_SECTION}>{COPY.title}</h2>
        <p className={cn(BODY_MUTED, 'mt-1')}>{COPY.intro}</p>
      </div>

      <div className={cn(SURFACE, 'space-y-3 p-4')} data-platform-health={health.ok ? 'ok' : 'failing'}>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className={TITLE_CARD}><Activity className="me-1 inline size-4 align-text-bottom" aria-hidden="true" />{COPY.health}</h3>
          <span className={cn(STATUS_CHIP, health.ok ? 'border-primary/40 text-primary' : 'border-destructive/40 text-destructive')}>
            {health.ok ? COPY.healthy : COPY.unhealthy}
          </span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Figure label={COPY.version} value={info.version} />
          <Figure label={COPY.uptime} value={duration(health.uptimeSeconds)} />
          <Figure label={COPY.database} value={health.database === 'ok' ? COPY.writable : COPY.notWritable} />
          <Figure label={COPY.outboxBacklog} value={count(health.outboxBacklog ?? 0)} />
          <Figure label={COPY.requests} value={count(metrics.requests)} />
          <Figure label={COPY.failedRequests} value={count(metrics.responseErrors)} />
          {typeof health.webhookBacklog === 'number' && (
            <Figure label={COPY.webhookBacklog} value={count(health.webhookBacklog)} />
          )}
        </div>
        {health.databaseError && <p role="alert" className="text-sm text-destructive">{health.databaseError}</p>}
        {metrics.paths.length > 0 && (
          <p className={BODY_MUTED} data-platform-busiest>
            {COPY.slowest}: {metrics.paths.slice(0, 3).map(row => `${row.path} (${count(row.count)}, p95 ${count(Math.round(row.p95))}ms)`).join(' \u00b7 ')}
          </p>
        )}
      </div>

      <div className={cn(SURFACE, 'space-y-3 p-4')} data-platform-storage={usage.adapter}>
        <h3 className={TITLE_CARD}><HardDrive className="me-1 inline size-4 align-text-bottom" aria-hidden="true" />{COPY.storage}</h3>
        <p className={BODY_MUTED}>{usage.adapter === 's3' ? COPY.adapterS3 : COPY.adapterLocal}</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Figure label={COPY.files} value={count(usage.files)} lead />
          <Figure label={COPY.storedBytes} value={bytes(usage.bytes)} lead />
          <Figure label={COPY.referencedBytes} value={bytes(usage.referencedBytes)} />
          <Figure label={COPY.spoolPending} value={count(usage.spoolPending)} />
        </div>
        {usage.byEntity.length > 0 && (
          <div className={cn(SURFACE_FRAME, 'overflow-x-auto')}>
            <table className="w-full text-sm" data-platform-storage-by-entity>
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-3 text-start">{COPY.entity}</th>
                  <th className="px-3 text-start">{COPY.files}</th>
                  <th className="px-3 text-start">{COPY.size}</th>
                </tr>
              </thead>
              <tbody>
                {usage.byEntity.map(row => (
                  <tr key={row.entity || 'unattributed'} className="border-t [&_td]:px-3 [&_td]:py-2">
                    <td>{row.entity || '\u2014'}</td>
                    <td className={FIGURE}>{count(row.files)}</td>
                    <td className={FIGURE}>{bytes(row.bytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <form onSubmit={submitPolicy} data-platform-retention className={cn(SURFACE, 'space-y-3 p-4')}>
        <h3 className={TITLE_CARD}><Trash2 className="me-1 inline size-4 align-text-bottom" aria-hidden="true" />{COPY.retention}</h3>
        <p className={BODY_MUTED}>{COPY.retentionNote}</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {POLICY_FIELDS.map(field => (
            <label key={field.key} className="grid gap-1 text-sm">
              <span className="font-medium">{field.label}</span>
              <span className="flex items-center gap-2">
                <input
                  name={field.key}
                  type="number"
                  min={0}
                  max={3650}
                  step={1}
                  inputMode="numeric"
                  value={draft[field.key] ?? ''}
                  onChange={event => { setSaved(false); setDraft(previous => ({ ...previous, [field.key]: event.target.value })); }}
                  className={cn(FIELD, 'max-w-32')}
                />
                <span className={BODY_MUTED}>{COPY.days}</span>
              </span>
            </label>
          ))}
        </div>
        {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
        {saved && <p role="status" className={BODY_MUTED}>{COPY.saved}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" data-platform-retention-save className={PRIMARY_ACTION}>{COPY.save}</button>
          <button type="button" data-platform-retention-sweep className={SECONDARY_ACTION} onClick={() => { setProblem(null); sweep.mutate(undefined, { onError: error => setProblem(error.message) }); }}>
            {COPY.runNow}
          </button>
        </div>
        <p className={BODY_MUTED} data-platform-last-sweep>
          {last.at === null ? COPY.neverSwept : `${COPY.lastSweep}: ${moment(last.at)}`}
          {last.detail
            ? ` \u2014 ${COPY.sweptRows}: ${count(last.detail.trash + last.detail.audit + last.detail.securityAudit + last.detail.outbox + last.detail.files.rows)}`
            : ''}
        </p>
      </form>

      <div className={cn(SURFACE, 'space-y-3 p-4')} data-platform-errors={String(rows.length)}>
        <h3 className={TITLE_CARD}><AlertTriangle className="me-1 inline size-4 align-text-bottom" aria-hidden="true" />{COPY.errors}</h3>
        <p className={BODY_MUTED}>{COPY.errorsNote}</p>
        {rows.length === 0 ? (
          <p className={BODY_MUTED} data-empty-state>{COPY.noErrors}</p>
        ) : (
          <div className={cn(SURFACE_FRAME, 'overflow-x-auto')}>
            <table className="w-full text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-3 text-start">{COPY.when}</th>
                  <th className="px-3 text-start">{COPY.where}</th>
                  <th className="px-3 text-start">{COPY.what}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.id} className="border-t align-top [&_td]:px-3 [&_td]:py-2">
                    <td className="whitespace-nowrap">{moment(row.at)}</td>
                    <td className="break-all">{[row.context?.where, row.context?.path].filter(Boolean).join(' \u00b7 ') || '\u2014'}</td>
                    <td className="break-words"><span className="font-medium">{row.name}</span> {row.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div><MyDataExportButton /></div>
    </section>
  );
}
