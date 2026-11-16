import { useRef, useState } from 'react';
import { pick } from './copy';
import { trpc } from '@/lib/trpc';
import { Button } from '@/components/ui/button';
import { usePermissions } from '@/business';
import { CONTRACT } from './contract-i18n';
import { requestConfirm } from './confirm';

export function ApplyRecordTemplate({ entity, mode, values, onChange }: {
  entity: string; mode: 'create' | 'update'; values: Record<string, unknown>;
  onChange: (field: string, value: unknown) => void;
}) {
  const utils = trpc.useUtils();
  const permissions = usePermissions(entity);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const current = useRef(values); current.current = values;
  const fields = (CONTRACT.entities.find(item => item.name === entity)?.fields ?? []).filter(field => field.templateSource &&
    (mode === 'create' ? permissions.canCreate : permissions.canUpdate && (permissions.updatableFields === true || permissions.updatableFields.includes(field.name))));
  if (!fields.length) return null;
  return <div className="space-y-2 rounded-md border p-3">
    <p className="text-sm">{pick({ in: 'Pilih templat di bidang di bawah, lalu gunakan teksnya untuk mengisi hasil.', zh: '在下方字段里选一个模板，然后按它的文本填写结果。', 'zh-TW': '在下方欄位選一個範本，然後依它的文字填寫結果。', pt: 'Escolha um modelo nos campos abaixo e use o texto dele para registrar os resultados.', ru: 'Выберите шаблон в полях ниже, затем внесите результаты по его тексту.', en: 'Choose a template in the fields below, then use its text to enter results.', pl: 'Wybierz szablon w polach poniżej, a następnie użyj jego treści do wpisania wyników.', fr: 'Choisissez un modèle dans les champs ci-dessous, puis servez-vous de son texte pour saisir les résultats.', de: 'Wählen Sie unten eine Vorlage und tragen Sie die Ergebnisse anhand ihres Textes ein.', it: 'Scegli un modello nei campi qui sotto, poi usa il suo testo per inserire i risultati.', es: 'Elige una plantilla en los campos de abajo y usa su texto para capturar los resultados.', ja: '下のフィールドでテンプレートを選び、その本文に沿って結果を入力してください。', ar: 'اختر قالباً في الحقول أدناه، ثم استخدم نصه لكتابة النتائج.', ko: '아래 필드에서 서식을 고른 뒤 그 본문에 맞춰 결과를 입력하세요.', tr: 'Aşağıdaki alanlardan bir şablon seçin, sonuçları metnine göre girin.' })}</p>
    {fields.map(field => <Button key={field.name} type="button" variant="outline" disabled={pending || !values[field.templateSource!.selectionField]} onClick={async () => {
      const spec = field.templateSource!;
      const templateId = String(values[spec.selectionField] ?? '');
      const previous = values[field.name];
      if (previous && !await requestConfirm(pick({ in: 'Ganti teks saat ini dengan teks templat?', zh: '用模板文本替换当前文本？', 'zh-TW': '用範本文字取代目前的文字？', pt: 'Substituir o texto atual pelo texto do modelo?', ru: 'Заменить текущий текст текстом шаблона?', en: 'Replace the current text with the template text?', pl: 'Zastąpić bieżący tekst treścią szablonu?', fr: 'Remplacer le texte actuel par celui du modèle ?', de: 'Aktuellen Text durch den Vorlagentext ersetzen?', it: 'Sostituire il testo attuale con quello del modello?', es: '¿Reemplazar el texto actual por el de la plantilla?', ja: '現在の本文をテンプレートの本文で置き換えますか？', ar: 'استبدال النص الحالي بنص القالب؟', ko: '현재 본문을 서식 본문으로 바꿀까요?', tr: 'Mevcut metin şablon metniyle değiştirilsin mi?' }))) return;
      setPending(true); setMessage('');
      try {
        const result = await utils.manusDomain.templateText.fetch({ entity, field: field.name, templateId,
          ...(mode === 'update' && values.id ? { recordId: String(values.id) } : {}) });
        if (String(current.current[spec.selectionField] ?? '') !== templateId || current.current[field.name] !== previous) {
          setMessage(pick({ in: 'Formulir berubah saat memuat. Terapkan templat lagi.', zh: '加载期间表单发生了变化，请重新套用模板。', 'zh-TW': '載入期間表單有變動，請重新套用範本。', pt: 'O formulário mudou durante o carregamento. Aplique o modelo novamente.', ru: 'Форма изменилась во время загрузки. Примените шаблон ещё раз.', en: 'The form changed while loading. Apply the template again.', pl: 'Formularz zmienił się podczas ładowania. Zastosuj szablon ponownie.', fr: 'Le formulaire a changé pendant le chargement. Appliquez de nouveau le modèle.', de: 'Das Formular hat sich während des Ladens geändert. Wenden Sie die Vorlage erneut an.', it: 'Il modulo è cambiato durante il caricamento. Applica di nuovo il modello.', es: 'El formulario cambió mientras cargaba. Aplica la plantilla de nuevo.', ja: '読み込み中にフォームが変わりました。テンプレートを適用し直してください。', ar: 'تغيرت البيانات أثناء التحميل. أعد تطبيق القالب.', ko: '불러오는 동안 양식이 바뀌었습니다. 서식을 다시 적용하세요.', tr: 'Yükleme sırasında form değişti. Şablonu yeniden uygulayın.' })); return;
        }
        onChange(field.name, result.text);
        setMessage(pick({ in: 'Teks templat dimasukkan. Isi nilainya, periksa, lalu simpan.', zh: '模板文本已插入。填好数值、复核一遍，然后保存。', 'zh-TW': '範本文字已插入。填好數值、複核一遍，然後儲存。', pt: 'Texto do modelo inserido. Preencha os valores, confira e salve.', ru: 'Текст шаблона вставлен. Заполните значения, проверьте и сохраните.', en: 'Template text inserted. Enter the values, review them, then save.', pl: 'Wstawiono treść szablonu. Wpisz wartości, sprawdź je i zapisz.', fr: 'Texte du modèle inséré. Saisissez les valeurs, vérifiez-les, puis enregistrez.', de: 'Vorlagentext eingefügt. Werte eintragen, prüfen und speichern.', it: 'Testo del modello inserito. Inserisci i valori, controllali e salva.', es: 'Se insertó el texto de la plantilla. Captura los valores, revísalos y guarda.', ja: 'テンプレートの本文を挿入しました。値を入力し、確認してから保存してください。', ar: 'تم إدراج نص القالب. أدخل القيم وراجعها ثم احفظ.', ko: '서식 본문을 넣었습니다. 값을 입력하고 확인한 뒤 저장하세요.', tr: 'Şablon metni eklendi. Değerleri girin, gözden geçirin ve kaydedin.' }));
      } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
      finally { setPending(false); }
    }}>{pending ? (pick({ in: 'Memuat templat…', zh: '正在加载模板…', 'zh-TW': '正在載入範本…', pt: 'Carregando modelo…', ru: 'Загрузка шаблона…', en: 'Loading template…', pl: 'Ładowanie szablonu…', fr: 'Chargement du modèle…', de: 'Vorlage wird geladen…', it: 'Caricamento del modello…', es: 'Cargando plantilla…', ja: 'テンプレートを読み込み中…', ar: 'جارٍ تحميل القالب…', ko: '서식을 불러오는 중…', tr: 'Şablon yükleniyor…' })) : `${pick({ in: 'Gunakan templat', zh: '套用模板', 'zh-TW': '套用範本', pt: 'Aplicar modelo', ru: 'Применить шаблон', en: 'Apply template', pl: 'Zastosuj szablon', fr: 'Appliquer le modèle', de: 'Vorlage anwenden', it: 'Applica il modello', es: 'Aplicar plantilla', ja: 'テンプレートを適用', ar: 'استخدام القالب', ko: '서식 적용', tr: 'Şablonu uygula' })} · ${field.label}`}</Button>)}
    {message && <p role="status" className="text-sm">{message}</p>}
  </div>;
}
