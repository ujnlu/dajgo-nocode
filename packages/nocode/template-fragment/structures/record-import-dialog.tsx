// 批量录入：一份表格进来,一批记录出去,外加一张说得清的回执。
//
// 为什么这一层归渲染器而不是归产品:它需要知道的每一件事——实体声明了哪些字段、哪些必填、
// 状态是哪个闭集、关系指向谁——契约里全都有,而这些恰恰是手写页面每次都要重抄一遍的东西。
// 一份交付的行政运营控制台被评审记「批量费用导入只是『上传附件』」:页面上有 CSV/Excel 和
// 图片两个控件,而那只是两个 `file` 字段,文件躺在记录里,一行数据都没进产品。这个对话框是
// 那句评审的答案,而且任何一张声明了 `create` 的列表都自动有。
//
// 判断层在 `csv-import.ts`,是纯的、被 `node --test` 直接跑的。这里只负责三件事:拿到文本、
// 把映射和问题摆给人看、逐条提交并数出回执。
//
// Excel 和 OCR 只在编译计划点名时出现:普通产品不安装解析器,也不把识别模型塞进首屏。
// OCR 的结果先落在可编辑的复核表里,人在确认之前一条记录都不写。提交仍逐条走 `create`,
// 所以权限、必填、状态机和 `record_created` 工作流都在原来的服务端路径上成立。
import { useMemo, useState, type ReactNode } from 'react';
import { NOCODE_CAPABILITIES } from '@/nocode-capabilities';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import {
  guessMapping, importUnderDelivered, importableRows, parseDelimited, planImport,
  reconcileImport,
  type ColumnMapping, type ImportField, type ImportReceipt, type PlannedRow,
} from './csv-import';
import { parseWorkbook } from './xlsx-import';
import { recognizeImportImage, type OcrReview } from './ocr-import';
import { pick } from './copy';
import { reportImported } from './command-outcome';
import {
  BODY_MUTED, PRIMARY_ACTION, QUIET_ACTION, SECONDARY_ACTION, TITLE_SECTION,
} from './design-system';

const COPY = {
  open: pick({ in: 'Impor', zh: '批量导入', 'zh-TW': '批量導入', pt: 'Importar', ru: 'Импорт', en: 'Import', pl: 'Importuj', fr: 'Importer', de: 'Importieren', it: 'Importa', es: 'Importar', ja: '取り込み', ar: 'استيراد', ko: '가져오기', tr: 'İçe aktar' }),
  title: (what: string) => pick({ in: `Impor ${what}`,
    zh: `批量导入${what}`, 'zh-TW': `批量導入${what}`, pt: `Importar ${what}`, ru: `Импорт: ${what}`, en: `Import ${what}`, pl: `Importuj: ${what}`, es: `Importar ${what}`, de: `${what} importieren`, it: `Importa ${what}`, fr: `Importer ${what}`, ja: `${what} を取り込む`, ar: `استيراد ${what}`,
    ko: `${what} 가져오기`, tr: `${what} içe aktar`,
  }),
  describe: (xlsx: boolean, ocr: boolean) => pick({
    in: `Pilih CSV/TSV${xlsx ? ', Excel' : ''}${ocr ? ', atau gambar' : ''}; petakan dan tinjau sebelum impor.`,
    zh: `选择 CSV/TSV${xlsx ? '、Excel' : ''}${ocr ? ' 或图片' : ''}，映射并复核后再写入。`,
    'zh-TW': `選擇 CSV/TSV${xlsx ? '、Excel' : ''}${ocr ? ' 或圖片' : ''}，映射並覆核後再寫入。`,
    pt: `Escolha CSV/TSV${xlsx ? ', Excel' : ''}${ocr ? ' ou imagem' : ''}; mapeie e revise antes de importar.`,
    ru: `Выберите CSV/TSV${xlsx ? ', Excel' : ''}${ocr ? ' или изображение' : ''}; сопоставьте колонки и проверьте перед импортом.`, en: `Choose CSV/TSV${xlsx ? ', Excel' : ''}${ocr ? ', or an image' : ''}; map and review before import.`, pl: `Wybierz CSV/TSV${xlsx ? ', Excel' : ''}${ocr ? ' lub obraz' : ''}; zmapuj i sprawdź przed importem.`,
    fr: `Choisissez CSV/TSV${xlsx ? ', Excel' : ''}${ocr ? ' ou une image' : ''}, puis associez et vérifiez.`,
    de: `CSV/TSV${xlsx ? ', Excel' : ''}${ocr ? ' oder ein Bild' : ''} wählen, zuordnen und prüfen.`,
    it: `Scegli CSV/TSV${xlsx ? ', Excel' : ''}${ocr ? " o un'immagine" : ''}, associa e verifica.`,
    es: `Elige CSV/TSV${xlsx ? ', Excel' : ''}${ocr ? ' o una imagen' : ''}, asigna y revisa.`,
    ja: `CSV/TSV${xlsx ? '、Excel' : ''}${ocr ? '、画像' : ''}を選び、対応付けて確認します。`,
    ar: `اختر CSV/TSV${xlsx ? ' أو Excel' : ''}${ocr ? ' أو صورة' : ''}، ثم طابق وراجع.`,
    ko: `CSV/TSV${xlsx ? ', Excel' : ''}${ocr ? ' 또는 이미지' : ''}를 선택하고 매핑 후 검토하세요.`,
    tr: `CSV/TSV${xlsx ? ', Excel' : ''}${ocr ? ' veya görsel' : ''} seçin; eşleyip doğrulayın.`,
  }),
  ocrReview: pick({ in: 'Tinjau hasil OCR', zh: 'OCR 识别复核', 'zh-TW': 'OCR 識別覆核', pt: 'Revisar OCR', ru: 'Проверьте результат распознавания', en: 'Review OCR result', pl: 'Sprawdź wynik OCR', fr: 'Vérifier le résultat OCR', de: 'OCR-Ergebnis prüfen', it: 'Rivedi risultato OCR', es: 'Revisar resultado OCR', ja: 'OCR 結果を確認', ar: 'مراجعة نتيجة OCR', ko: 'OCR 결과 검토', tr: 'OCR sonucunu incele' }),
  ocrConfidence: (value: number) => pick({ in: `Keyakinan ${value}%`, zh: `识别置信度 ${value}%`, 'zh-TW': `識別置信度 ${value}%`, pt: `Confiança ${value}%`, ru: `Уверенность распознавания ${value}%`, en: `Recognition confidence ${value}%`, pl: `Pewność rozpoznania ${value}%`, fr: `Confiance ${value} %`, de: `Erkennungssicherheit ${value}%`, it: `Confidenza ${value}%`, es: `Confianza ${value}%`, ja: `認識信頼度 ${value}%`, ar: `ثقة التعرّف ${value}%`, ko: `인식 신뢰도 ${value}%`, tr: `Tanıma güveni ${value}%` }),
  ocrWarning: pick({ in: 'Keyakinan rendah. Periksa setiap nilai.', zh: '置信度较低，请逐项核对后确认。', 'zh-TW': '置信度較低，請逐項核對後確認。', pt: 'Baixa confiança. Verifique cada valor.', ru: 'Низкая уверенность распознавания. Проверьте каждое значение перед подтверждением.', en: 'Low confidence. Check every value before confirming.', pl: 'Niska pewność. Sprawdź każdą wartość przed zatwierdzeniem.', fr: 'Confiance faible. Vérifiez chaque valeur.', de: 'Geringe Sicherheit. Jeden Wert prüfen.', it: 'Confidenza bassa. Verifica ogni valore.', es: 'Confianza baja. Revisa cada valor.', ja: '信頼度が低いため、各値を確認してください。', ar: 'الثقة منخفضة. راجع كل قيمة.', ko: '신뢰도가 낮습니다. 각 값을 확인하세요.', tr: 'Güven düşük. Her değeri kontrol edin.' }),
  ocrConfirm: pick({ in: 'Sudah ditinjau — izinkan impor', zh: '已核对，允许导入', 'zh-TW': '已核對，允許匯入', pt: 'Revisado — permitir importação', ru: 'Проверено — разрешить импорт', en: 'Reviewed — allow import', pl: 'Sprawdzono — zezwól na import', fr: 'Vérifié — autoriser l’import', de: 'Geprüft — Import zulassen', it: 'Verificato — consenti importazione', es: 'Revisado — permitir importación', ja: '確認済み — 取り込みを許可', ar: 'تمت المراجعة — السماح بالاستيراد', ko: '검토 완료 — 가져오기 허용', tr: 'İncelendi — içe aktarmaya izin ver' }),
  choose: pick({ in: 'Pilih berkas', zh: '选择文件', 'zh-TW': '選擇文件', pt: 'Escolher arquivo', ru: 'Выбрать файл', en: 'Choose file', pl: 'Wybierz plik', fr: 'Choisir un fichier', de: 'Datei wählen', it: 'Scegli file', es: 'Elegir archivo', ja: 'ファイルを選択', ar: 'اختر ملفاً', ko: '파일 선택', tr: 'Dosya seç' }),
  column: pick({ in: 'Kolom berkas', zh: '文件中的列', 'zh-TW': '文件中的列', pt: 'Coluna do arquivo', ru: 'Колонка файла', en: 'File column', pl: 'Kolumna w pliku', fr: 'Colonne du fichier', de: 'Dateispalte', it: 'Colonna del file', es: 'Columna del archivo', ja: 'ファイルの列', ar: 'عمود الملف', ko: '파일 열', tr: 'Dosya sütunu' }),
  target: pick({ in: 'Bidang tujuan', zh: '写入字段', 'zh-TW': '寫入字段', pt: 'Campo de destino', ru: 'Поле назначения', en: 'Target field', pl: 'Pole docelowe', fr: 'Champ cible', de: 'Zielfeld', it: 'Campo di destinazione', es: 'Campo de destino', ja: '取り込み先の項目', ar: 'الحقل الهدف', ko: '대상 필드', tr: 'Hedef alan' }),
  ignore: pick({ in: 'Jangan impor', zh: '不导入', 'zh-TW': '不導入', pt: 'Não importar', ru: 'Не импортировать', en: 'Do not import', pl: 'Nie importuj', fr: 'Ne pas importer', de: 'Nicht importieren', it: 'Non importare', es: 'No importar', ja: '取り込まない', ar: 'لا تستورد', ko: '가져오지 않음', tr: 'İçe aktarma' }),
  ready: (ok: number, total: number) => pick({ in: `${ok} dari ${total} baris siap`,
    zh: `${total} 行中 ${ok} 行可导入`, 'zh-TW': `${total} 行中 ${ok} 行可導入`, pt: `${ok} de ${total} linhas prontas`,
    ru: `готово строк: ${ok} из ${total}`, en: `${ok} of ${total} rows ready`, pl: `${ok} z ${total} wierszy gotowych`, es: `${ok} de ${total} filas listas`, de: `${ok} von ${total} Zeilen bereit`, it: `${ok} righe pronte su ${total}`, fr: `${ok} lignes prêtes sur ${total}`, ja: `${total} 行中 ${ok} 行が準備完了`, ar: `${ok} من ${total} صفاً جاهزة`, ko: `${total}행 중 ${ok}행 준비됨`,
    tr: `${total} satırdan ${ok} tanesi hazır`,
  }),
  problems: pick({ in: 'Baris bermasalah', zh: '有问题的行', 'zh-TW': '有問題的行', pt: 'Linhas com problemas', ru: 'Строки с ошибками', en: 'Rows with problems', pl: 'Wiersze z problemami', fr: 'Lignes problématiques', de: 'Zeilen mit Problemen', it: 'Righe con problemi', es: 'Filas con problemas', ja: '問題のある行', ar: 'صفوف بها مشكلات', ko: '문제가 있는 행', tr: 'Sorunlu satırlar' }),
  line: (line: number) => pick({ in: `Baris ${line}`,
    zh: `第 ${line} 行`, 'zh-TW': `第 ${line} 行`, pt: `Linha ${line}`, ru: `Строка ${line}`, en: `Row ${line}`, pl: `Wiersz ${line}`, es: `Fila ${line}`, de: `Zeile ${line}`, it: `Riga ${line}`, fr: `Ligne ${line}`, ja: `${line} 行目`, ar: `الصف ${line}`, ko: `${line}행`, tr: `Satır ${line}`,
  }),
  andMore: (count: number) => pick({ in: `${count} lagi`,
    zh: `另有 ${count} 行`, 'zh-TW': `另有 ${count} 行`, pt: `mais ${count}`, ru: `ещё ${count}`, en: `${count} more`, pl: `jeszcze ${count}`, es: `${count} más`, de: `${count} weitere`, it: `altri ${count}`, fr: `${count} de plus`, ja: `ほか ${count} 件`, ar: `و${count} أخرى`, ko: `외 ${count}행`, tr: `${count} tane daha`,
  }),
  submit: (count: number) => pick({ in: `Impor ${count} baris`,
    zh: `导入这 ${count} 行`, 'zh-TW': `導入這 ${count} 行`, pt: `Importar ${count} linha(s)`, ru: `Импортировать строк: ${count}`, en: `Import ${count} row(s)`, pl: `Importuj ${count} wiersz(y)`, es: `Importar ${count} fila(s)`, de: `${count} Zeile(n) importieren`, it: `Importa ${count} riga/e`, fr: `Importer ${count} ligne(s)`, ja: `${count} 行を取り込む`, ar: `استيراد ${count} صفاً`,
    ko: `${count}행 가져오기`, tr: `${count} satırı içe aktar`,
  }),
  cancel: pick({ in: 'Batal', zh: '取消', 'zh-TW': '取消', pt: 'Cancelar', ru: 'Отмена', en: 'Cancel', pl: 'Anuluj', fr: 'Annuler', de: 'Abbrechen', it: 'Annulla', es: 'Cancelar', ja: 'キャンセル', ar: 'إلغاء', ko: '취소', tr: 'İptal' }),
  running: (done: number, total: number) => pick({ in: `Mengimpor ${done}/${total}`,
    zh: `正在导入 ${done}/${total}`, 'zh-TW': `正在導入 ${done}/${total}`, pt: `Importando ${done}/${total}`, ru: `Импорт ${done}/${total}`, en: `Importing ${done}/${total}`, pl: `Importowanie ${done}/${total}`, es: `Importando ${done}/${total}`, de: `Import läuft ${done}/${total}`, it: `Importazione ${done}/${total}`, fr: `Import en cours ${done}/${total}`, ja: `取り込み中 ${done}/${total}`, ar: `جارٍ استيراد ${done}/${total}`,
    ko: `가져오는 중 ${done}/${total}`, tr: `İçe aktarılıyor ${done}/${total}`,
  }),
  receipt: pick({ in: 'Tanda terima impor', zh: '导入回执', 'zh-TW': '導入回執', pt: 'Recibo da importação', ru: 'Отчёт об импорте', en: 'Import receipt', pl: 'Potwierdzenie importu', fr: 'Récapitulatif d’import', de: 'Importprotokoll', it: 'Esito dell’importazione', es: 'Resumen de importación', ja: '取り込み結果', ar: 'إيصال الاستيراد', ko: '가져오기 결과', tr: 'İçe aktarma özeti' }),
  // 「服务端收下了」和「记录真的在」是两句话。两个数字不一致时说出来,而不是把回执上的
  // 那一个数悄悄换掉 —— 不一致本身就是要给人看的东西。
  landed: (count: number) => pick({ in: `${count} ada saat dibaca ulang`,
    zh: `复核记录后实际新增 ${count} 条`, 'zh-TW': `覆核記錄後實際新增 ${count} 條`, pt: `${count} confirmado(s) na releitura`, ru: `подтверждено при повторном чтении: ${count}`, en: `${count} present on re-read`, pl: `${count} obecnych po ponownym odczycie`, es: `${count} confirmados al releer`, de: `${count} beim Nachlesen vorhanden`, it: `${count} presenti alla rilettura`, fr: `${count} confirmé(s) à la relecture`, ja: `再読込で ${count} 件を確認`, ar: `${count} مؤكدة عند إعادة القراءة`, ko: `다시 읽어 ${count}건 확인`, tr: `yeniden okumada ${count} kayıt`,
  }),
  created: (count: number) => pick({ in: `${count} dibuat`,
    zh: `成功写入 ${count} 条`, 'zh-TW': `成功寫入 ${count} 條`, pt: `${count} criado(s)`, ru: `создано: ${count}`, en: `${count} created`, pl: `${count} utworzono`, es: `${count} creados`, de: `${count} angelegt`, it: `${count} creati`, fr: `${count} créé(s)`, ja: `${count} 件作成`, ar: `${count} أُنشئت`,
    ko: `${count}건 생성됨`, tr: `${count} kayıt oluşturuldu`,
  }),
  refused: (count: number) => pick({ in: `${count} ditolak server`,
    zh: `服务端拒绝 ${count} 条`, 'zh-TW': `服務端拒绝 ${count} 條`, pt: `${count} recusado(s) pelo servidor`,
    ru: `отклонено сервером: ${count}`, en: `${count} refused by the server`, pl: `${count} odrzuconych przez serwer`, es: `${count} rechazados por el servidor`, de: `${count} vom Server abgelehnt`, it: `${count} rifiutati dal server`, fr: `${count} refusé(s) par le serveur`, ja: `サーバーが ${count} 件を拒否`, ar: `${count} رفضها الخادم`, ko: `서버가 ${count}건 거부`,
    tr: `Sunucu ${count} kaydı reddetti`,
  }),
  skipped: (count: number) => pick({ in: `${count} tidak dikirim (validasi)`,
    zh: `因校验未提交 ${count} 条`, 'zh-TW': `因校驗未提交 ${count} 條`, pt: `${count} não enviado(s) (validação)`,
    ru: `не отправлено из-за проверки: ${count}`, en: `${count} not submitted (validation)`, pl: `${count} niewysłanych (walidacja)`, es: `${count} sin enviar (validación)`, de: `${count} nicht gesendet (Validierung)`, it: `${count} non inviati (validazione)`, fr: `${count} non soumis (validation)`, ja: `${count} 件未送信（検証エラー）`, ar: `${count} لم تُرسل (تحقق)`, ko: `검증으로 ${count}건 미전송`,
    tr: `${count} gönderilmedi (doğrulama)`,
  }),
  close: pick({ in: 'Tutup', zh: '关闭', 'zh-TW': '關閉', pt: 'Fechar', ru: 'Закрыть', en: 'Close', pl: 'Zamknij', fr: 'Fermer', de: 'Schließen', it: 'Chiudi', es: 'Cerrar', ja: '閉じる', ar: 'إغلاق', ko: '닫기', tr: 'Kapat' }),
  empty: pick({ in: 'Berkas ini tidak memiliki baris data.',
    zh: '这个文件里没有数据行。', 'zh-TW': '這個文件裡沒有數據行。', pt: 'Este arquivo não tem linhas de dados.',
    ru: 'В этом файле нет строк с данными.', en: 'This file has no data rows.', pl: 'Ten plik nie zawiera wierszy z danymi.', fr: 'Ce fichier ne contient aucune ligne de données.', de: 'Diese Datei enthält keine Datenzeilen.', it: 'Questo file non contiene righe di dati.', es: 'Este archivo no tiene filas de datos.', ja: 'このファイルにデータ行がありません。', ar: 'لا يحتوي هذا الملف على صفوف بيانات.', ko: '이 파일에는 데이터 행이 없습니다.',
    tr: 'Bu dosyada veri satırı yok.',
  }),
  unreadable: pick({ in: 'Berkas ini tidak terbaca. Pastikan isinya teks CSV atau TSV.',
    zh: '这个文件读不出来。请确认是 CSV 或 TSV 文本文件。', 'zh-TW': '這個文件讀不出來。請確認是 CSV 或 TSV 文本文件。',
    pt: 'Não foi possível ler este arquivo. Verifique se é CSV ou TSV.',
    ru: 'Этот файл не удалось прочитать. Проверьте, что это текст CSV или TSV.', en: 'This file could not be read. Check that it is CSV or TSV text.', pl: 'Nie udało się odczytać tego pliku. Sprawdź, czy to tekst CSV lub TSV.', fr: 'Ce fichier n’a pas pu être lu. Vérifiez qu’il s’agit de texte CSV ou TSV.', de: 'Diese Datei konnte nicht gelesen werden. Prüfen Sie, ob es CSV- oder TSV-Text ist.', it: 'Impossibile leggere questo file. Verifica che sia testo CSV o TSV.', es: 'No se pudo leer este archivo. Comprueba que sea texto CSV o TSV.', ja: 'このファイルを読めませんでした。CSVまたはTSV形式か確認してください。', ar: 'تعذّرت قراءة هذا الملف. تأكد أنه نص CSV أو TSV.',
    ko: '이 파일을 읽을 수 없습니다. CSV 또는 TSV인지 확인하세요.',
    tr: 'Bu dosya okunamadı. CSV veya TSV olduğundan emin olun.',
  }),
};

// 每一种问题一句人话。判断层给的是稳定的键,措辞在这里 —— 判断层是被单测跑的,不该拿翻译当断言。
const WHY: Record<string, () => string> = {
  required: () => pick({ in: 'wajib diisi tetapi kosong', zh: '必填,但这一格是空的', 'zh-TW': '必填,但這一格是空的', pt: 'obrigatório e vazio', ru: 'обязательное и не заполнено', en: 'required and empty', pl: 'wymagane, a puste', fr: 'obligatoire et vide', de: 'Pflichtfeld und leer', it: 'obbligatorio e vuoto', es: 'obligatorio y vacío', ja: '必須なのに空です', ar: 'مطلوب وفارغ', ko: '필수인데 비어 있음', tr: 'zorunlu ve boş' }),
  'unmapped-required': () => pick({ in: 'bidang wajib belum dipetakan ke kolom mana pun', zh: '必填字段没有任何一列映射到它', 'zh-TW': '必填字段沒有任何一列映射到它', pt: 'campo obrigatório sem coluna', ru: 'обязательному полю не сопоставлена ни одна колонка', en: 'required field has no column mapped to it', pl: 'do wymaganego pola nie zmapowano żadnej kolumny', fr: 'champ obligatoire sans colonne associée', de: 'Pflichtfeld ohne zugeordnete Spalte', it: 'campo obbligatorio senza colonna associata', es: 'campo obligatorio sin columna asignada', ja: '必須項目に対応する列がありません', ar: 'حقل مطلوب لا يقابله أي عمود', ko: '필수 필드에 매핑된 열이 없음', tr: 'zorunlu alana eşlenen sütun yok' }),
  'not-a-number': () => pick({ in: 'bukan angka', zh: '不是数字', 'zh-TW': '不是數字', pt: 'não é um número', ru: 'не число', en: 'not a number', pl: 'to nie jest liczba', fr: 'n’est pas un nombre', de: 'keine Zahl', it: 'non è un numero', es: 'no es un número', ja: '数値ではありません', ar: 'ليس رقماً', ko: '숫자가 아님', tr: 'sayı değil' }),
  'not-a-date': () => pick({ in: 'bukan tanggal (gunakan 2026-01-27)', zh: '不是日期,需要 2026-01-27 这样的写法', 'zh-TW': '不是日期,需要 2026-01-27 這樣的寫法', pt: 'não é uma data (use 2026-01-27)', ru: 'не дата (формат 2026-01-27)', en: 'not a date (use 2026-01-27)', pl: 'to nie jest data (użyj 2026-01-27)', fr: 'n’est pas une date (utilisez 2026-01-27)', de: 'kein Datum (Format 2026-01-27)', it: 'non è una data (usa 2026-01-27)', es: 'no es una fecha (usa 2026-01-27)', ja: '日付ではありません（2026-01-27 の形式）', ar: 'ليس تاريخاً (استخدم 2026-01-27)', ko: '날짜가 아님 (2026-01-27 형식)', tr: 'tarih değil (2026-01-27)' }),
  'not-a-boolean': () => pick({ in: 'bukan nilai ya/tidak', zh: '不是「是」或「否」', 'zh-TW': '不是「是」或「否」', pt: 'não é sim/não', ru: 'не значение да/нет', en: 'not a yes/no value', pl: 'to nie jest wartość tak/nie', fr: 'n’est pas une valeur oui/non', de: 'kein Ja/Nein-Wert', it: 'non è un valore sì/no', es: 'no es un valor sí/no', ja: 'はい／いいえの値ではありません', ar: 'ليست قيمة نعم/لا', ko: '예/아니오 값이 아님', tr: 'evet/hayır değeri değil' }),
  'not-an-option': () => pick({ in: 'di luar nilai yang diizinkan bidang ini', zh: '不在这个字段允许的取值里', 'zh-TW': '不在這個字段允許的取值裡', pt: 'fora das opções do campo', ru: 'вне допустимых значений этого поля', en: 'outside this field’s allowed values', pl: 'poza dozwolonymi wartościami tego pola', fr: 'hors des valeurs autorisées pour ce champ', de: 'außerhalb der zulässigen Werte dieses Feldes', it: 'fuori dai valori ammessi per questo campo', es: 'fuera de los valores permitidos de este campo', ja: 'この項目で許可された値の範囲外です', ar: 'خارج القيم المسموح بها لهذا الحقل', ko: '허용된 값이 아님', tr: 'alanın izin verdiği değerler dışında' }),
  'no-such-record': () => pick({ in: 'tidak ada catatan dengan nama itu', zh: '找不到同名的记录', 'zh-TW': '找不到同名的記錄', pt: 'nenhum registro com esse nome', ru: 'нет записи с таким названием', en: 'no record of that name', pl: 'brak rekordu o tej nazwie', fr: 'aucun enregistrement de ce nom', de: 'kein Datensatz mit diesem Namen', it: 'nessun record con quel nome', es: 'no hay ningún registro con ese nombre', ja: 'その名前のレコードはありません', ar: 'لا يوجد سجل بهذا الاسم', ko: '해당 이름의 레코드 없음', tr: 'bu adda kayıt yok' }),
};

const whyText = (key: string) => (WHY[key] ?? (() => key))();


/**
 * 一张列表的批量导入入口。
 *
 * `create` 就是这张列表自己的 `useCreateRecord`,原样传进来:一条一条走产品自己的写入路径,
 * 权限、必填、状态机和 `record_created` 工作流因此全都成立。没有第二条写入通道。
 */
export function RecordImportDialog({
  entityLabel, fields, relationChoices, create, readback, trigger, className,
}: {
  readonly entityLabel: string;
  readonly fields: readonly ImportField[];
  readonly relationChoices?: Readonly<Record<string, readonly { id: string; label: string }[]>>;
  readonly create: (values: Record<string, unknown>) => Promise<unknown>;
  /**
   * How many records this entity holds, re-read from the server. Optional, and the
   * receipt says `null` rather than a number when it is absent — see `reconcileImport`
   * for why the count on the receipt is a re-read and not the submit loop's own tally.
   */
  readonly readback?: () => Promise<number | null>;
  readonly trigger?: ReactNode;
  readonly className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [table, setTable] = useState<{ header: string[]; rows: string[][] } | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [note, setNote] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [receipt, setReceipt] = useState<ImportReceipt | null>(null);
  const [ocrReview, setOcrReview] = useState<OcrReview | null>(null);
  const [ocrConfirmed, setOcrConfirmed] = useState(false);
  const enabled = useMemo(() => new Set<string>(NOCODE_CAPABILITIES.enabled), []);
  const xlsxEnabled = enabled.has('import.xlsx');
  const ocrEnabled = enabled.has('import.ocr');

  // 可导入的字段:`derived` 的不收 —— 那一列产品不从表单收,也就不该从表格收。
  const importable = useMemo(
    () => fields.filter(field => field.derived !== true),
    [fields],
  );

  const planned: PlannedRow[] = useMemo(() => {
    if (!table) return [];
    // 判断层是纯的,这里只是把当前映射喂进去 —— 改一次下拉就重算一次,预览和将要写入的东西
    // 永远是同一次计算的产物。
    return planImportSafely({ table, mapping, fields: importable, relationChoices });
  }, [table, mapping, importable, relationChoices]);

  const ready = importableRows(planned);
  const broken = planned.filter(row => row.problems.length > 0);

  const reset = () => {
    setTable(null);
    setMapping({});
    setNote(null);
    setProgress(null);
    setReceipt(null);
    setOcrReview(null);
    setOcrConfirmed(false);
  };

  const close = (next: boolean) => {
    setOpen(next);
    if (!next) reset();
  };

  async function readFile(file: File | undefined) {
    if (!file) return;
    setNote(null);
    setReceipt(null);
    setOcrReview(null);
    setOcrConfirmed(false);
    try {
      const xlsx = /\.xlsx?$/iu.test(file.name);
      const image = file.type.startsWith('image/');
      const review = image && ocrEnabled
        ? await recognizeImportImage(file, {
          languages: [...NOCODE_CAPABILITIES.languagePacks],
        })
        : null;
      const parsed: { header: string[]; rows: string[][]; warnings?: string[] } = xlsx && xlsxEnabled
        ? await parseWorkbook(new Uint8Array(await file.arrayBuffer()))
        : review?.table ?? parseDelimited(await file.text());
      if (parsed.rows.length === 0) {
        setTable(null);
        setNote(COPY.empty);
        return;
      }
      setTable(parsed);
      setMapping(guessMapping(parsed.header, importable));
      if (review) {
        setOcrReview(review);
        setNote(review.confirmable ? null : COPY.ocrWarning);
      } else if (parsed.warnings && parsed.warnings.length > 0) {
        setNote(parsed.warnings.join('; '));
      }
    } catch {
      setTable(null);
      setNote(COPY.unreadable);
    }
  }

  // 逐条提交,不中途放弃。一行被服务端拒绝不是放弃其余 299 行的理由,而拒绝的理由要留到回执上
  // ——「导入失败」这四个字对一份 300 行的表格毫无用处。
  async function submit() {
    const rows = ready;
    setProgress({ done: 0, total: rows.length });
    const refused: { line: number; why: string }[] = [];
    let created = 0;
    // Counted before the first write, so the receipt can be reconciled against the records
    // rather than against this loop. A `create` that resolves is not a row that landed.
    const before = readback ? await readback().catch(() => null) : null;
    for (const [index, row] of rows.entries()) {
      try {
        await create(row.values);
        created += 1;
      } catch (error) {
        refused.push({ line: row.line, why: String((error as Error)?.message ?? error).slice(0, 200) });
      }
      setProgress({ done: index + 1, total: rows.length });
    }
    const after = readback ? await readback().catch(() => null) : null;
    setProgress(null);
    const receipt = reconcileImport({ created, refused, skipped: broken.length, before, after });
    setReceipt(receipt);
    // 结论走写入和导出同一个出口(成功 toast / 失败 `reportFailure`);逐行的拒绝原因留在下面的回执里。
    reportImported(receipt);
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      {trigger ?? (
        <button
          type="button"
          data-business-utility="true"
          className={cn(SECONDARY_ACTION, className)}
          onClick={() => setOpen(true)}
        >
          {COPY.open}
        </button>
      )}
      <DialogContent className="sm:max-w-2xl" data-view="RecordImport">
        <DialogHeader>
          <DialogTitle>{COPY.title(entityLabel)}</DialogTitle>
          <DialogDescription>{COPY.describe(xlsxEnabled, ocrEnabled)}</DialogDescription>
        </DialogHeader>

        {receipt ? (
          <div className="space-y-3" data-import-receipt="true" role="status">
            <p className={TITLE_SECTION}>{COPY.receipt}</p>
            <ul className="space-y-1 text-sm">
              <li>{COPY.created(receipt.created)}</li>
              {/* 只在两个数字对不上时出现。相等时再印一遍同一个数,是噪音。 */}
              {importUnderDelivered(receipt) && (
                <li data-import-underdelivered="true" className="text-destructive">
                  {COPY.landed(receipt.landed ?? 0)}
                </li>
              )}
              {receipt.refused.length > 0 && <li>{COPY.refused(receipt.refused.length)}</li>}
              {receipt.skipped > 0 && <li>{COPY.skipped(receipt.skipped)}</li>}
            </ul>
            {receipt.refused.length > 0 && (
              <ul className={cn('space-y-1', BODY_MUTED)}>
                {receipt.refused.slice(0, 20).map(entry => (
                  <li key={entry.line}>{COPY.line(entry.line)} — {entry.why}</li>
                ))}
                {receipt.refused.length > 20 && <li>{COPY.andMore(receipt.refused.length - 20)}</li>}
              </ul>
            )}
            <button type="button" className={PRIMARY_ACTION} onClick={() => close(false)}>
              {COPY.close}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <input
              type="file"
              accept={[
                '.csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain',
                xlsxEnabled ? '.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel' : '',
                ocrEnabled ? 'image/png,image/jpeg,image/webp' : '',
              ].filter(Boolean).join(',')}
              data-import-capabilities={[xlsxEnabled && 'xlsx', ocrEnabled && 'ocr'].filter(Boolean).join(',')}
              className="block w-full text-sm"
              aria-label={COPY.choose}
              onChange={event => void readFile(event.target.files?.[0])}
            />
            {note && <p className={BODY_MUTED}>{note}</p>}

            {ocrReview && table && (
              <div className="space-y-2 rounded-md border p-3" data-ocr-review="true">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">{COPY.ocrReview}</p>
                  <p className={BODY_MUTED}>{COPY.ocrConfidence(Math.round(ocrReview.confidence))}</p>
                </div>
                {!ocrReview.confirmable && <p className="text-sm text-destructive">{COPY.ocrWarning}</p>}
                <div className="max-h-52 overflow-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr>
                        {table.header.map((column, columnIndex) => (
                          <th key={`${column}-${columnIndex}`} className="min-w-32 p-1 text-start">
                            <input
                              className="w-full rounded-md border bg-background px-2 py-1 font-medium"
                              value={column}
                              onChange={event => {
                                const header = [...table.header];
                                header[columnIndex] = event.target.value;
                                setTable({ ...table, header });
                                setOcrConfirmed(false);
                              }}
                            />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {table.rows.map((row, rowIndex) => (
                        <tr key={rowIndex} className="border-t">
                          {table.header.map((_, columnIndex) => (
                            <td key={columnIndex} className="p-1">
                              <input
                                className="w-full rounded-md border bg-background px-2 py-1"
                                value={row[columnIndex] ?? ''}
                                onChange={event => {
                                  const rows = table.rows.map(cells => [...cells]);
                                  rows[rowIndex][columnIndex] = event.target.value;
                                  setTable({ ...table, rows });
                                  setOcrConfirmed(false);
                                }}
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button
                  type="button"
                  data-ocr-confirm="true"
                  className={SECONDARY_ACTION}
                  disabled={ocrConfirmed}
                  onClick={() => setOcrConfirmed(true)}
                >
                  {COPY.ocrConfirm}
                </button>
              </div>
            )}

            {table && (
              <>
                <div className="max-h-56 overflow-y-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-background">
                      <tr>
                        <th className="px-3 py-2 text-start font-medium">{COPY.column}</th>
                        <th className="px-3 py-2 text-start font-medium">{COPY.target}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {table.header.map(column => (
                        <tr key={column} className="border-t">
                          <td className="px-3 py-1.5">{column}</td>
                          <td className="px-3 py-1.5">
                            <select
                              className="w-full rounded-md border bg-background px-2 py-1"
                              aria-label={column}
                              value={mapping[column] ?? ''}
                              onChange={event => setMapping({
                                ...mapping,
                                [column]: event.target.value === '' ? null : event.target.value,
                              })}
                            >
                              <option value="">{COPY.ignore}</option>
                              {importable.map(field => (
                                <option key={field.name} value={field.name}>
                                  {field.label ?? field.name}{field.required ? ' *' : ''}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <p className="text-sm font-medium">{COPY.ready(ready.length, planned.length)}</p>

                {broken.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-sm font-medium">{COPY.problems}</p>
                    <ul className={cn('space-y-1', BODY_MUTED)}>
                      {broken.slice(0, 8).map(row => (
                        <li key={row.line}>
                          {COPY.line(row.line)} — {row.problems
                            .map(problem => `${problem.field}: ${whyText(problem.why)}`)
                            .join('; ')}
                        </li>
                      ))}
                      {broken.length > 8 && <li>{COPY.andMore(broken.length - 8)}</li>}
                    </ul>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className={PRIMARY_ACTION}
                    disabled={ready.length === 0 || progress !== null || (ocrReview !== null && !ocrConfirmed)}
                    onClick={() => void submit()}
                  >
                    {progress ? COPY.running(progress.done, progress.total) : COPY.submit(ready.length)}
                  </button>
                  <button
                    type="button"
                    className={QUIET_ACTION}
                    disabled={progress !== null}
                    onClick={() => close(false)}
                  >
                    {COPY.cancel}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// `planImport` 的调用点只有一个,包一层是因为一份畸形表格不该把整张页面炸掉 —— 对话框里
// 报一句「读不出来」是可恢复的,一个白屏不是。
function planImportSafely({
  table, mapping, fields, relationChoices,
}: {
  table: { header: string[]; rows: string[][] };
  mapping: ColumnMapping;
  fields: readonly ImportField[];
  relationChoices?: Readonly<Record<string, readonly { id: string; label: string }[]>>;
}): PlannedRow[] {
  try {
    return planImport({ header: table.header, rows: table.rows, mapping, fields, relationChoices });
  } catch {
    return [];
  }
}
