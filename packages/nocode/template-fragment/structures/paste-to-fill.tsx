// 「粘一段文字，我先替你填」——新建表单顶上的那一格。
//
// 解析在 `capture-text.ts`（React 无关，`node --test` 直接拿真实短信断言）。这里只管三件事：
// 要不要画、把解析结果交给表单、以及**说清楚它填了什么**。
//
// 第三件是这一格存在的理由。一个自动填好的表单如果不说自己填了哪几项，读的人要么逐个核对
// （那还不如自己敲），要么直接保存（那就把一个猜测当成了事实）。所以填完之后这里报出「填了
// 哪几个字段」，而值本身在下面的表单里，可改、可清、要人按保存。
import { useState } from 'react';

import { cn } from '@/lib/utils';
import { CARD_ACTION, FOCUS_RING, MICRO_LABEL } from './design-system';
import { capturableFields, draftFrom } from './capture-text';
import type { DeclaredField } from './field-render';
import { pick } from './copy';

const COPY = {
  open: pick({
    in: 'Tempel pesan atau struk untuk mengisi',
    zh: '粘贴短信或小票自动填写', 'zh-TW': '貼上簡訊或收據自動填寫',
    ru: 'Вставьте сообщение или чек, чтобы заполнить форму', en: 'Paste a message or receipt to fill this in', pl: 'Wklej wiadomość lub paragon, aby wypełnić formularz', ar: 'الصق رسالة أو إيصالاً لملء النموذج',
    ja: 'メッセージやレシートを貼り付けて自動入力', ko: '문자나 영수증을 붙여 넣어 자동 입력',
    es: 'Pega un mensaje o recibo para rellenarlo', pt: 'Cole uma mensagem ou recibo para preencher',
    it: 'Incolla un messaggio o uno scontrino per compilare', tr: 'Doldurmak için bir mesaj veya fiş yapıştırın',
    de: 'Nachricht oder Beleg einfügen und ausfüllen lassen', fr: 'Collez un message ou un reçu pour remplir',
  }),
  placeholder: pick({
    in: 'Tempel teks pesan atau struk di sini',
    zh: '把银行短信或小票内容粘贴到这里', 'zh-TW': '把銀行簡訊或收據內容貼到這裡',
    ru: 'Вставьте сюда текст сообщения или чека', en: 'Paste the message or receipt text here', pl: 'Wklej tutaj treść wiadomości lub paragonu', ar: 'الصق نص الرسالة أو الإيصال هنا',
    ja: 'メッセージやレシートの内容をここに貼り付け', ko: '문자 또는 영수증 내용을 여기에 붙여 넣으세요',
    es: 'Pega aquí el texto del mensaje o recibo', pt: 'Cole aqui o texto da mensagem ou recibo',
    it: 'Incolla qui il testo del messaggio o dello scontrino', tr: 'Mesaj veya fiş metnini buraya yapıştırın',
    de: 'Text der Nachricht oder des Belegs hier einfügen', fr: 'Collez ici le texte du message ou du reçu',
  }),
  fill: pick({
    in: 'Isi formulir',
    zh: '填入表单', 'zh-TW': '填入表單', ru: 'Заполнить форму', en: 'Fill the form', pl: 'Wypełnij formularz', ar: 'ملء النموذج',
    ja: 'フォームに入力', ko: '양식 채우기', es: 'Rellenar', pt: 'Preencher',
    it: 'Compila', tr: 'Formu doldur', de: 'Formular ausfüllen', fr: 'Remplir',
  }),
  nothing: pick({
    in: 'Tidak ada yang bisa dibaca dari teks itu — isi formulir secara manual.',
    zh: '这段文字里没读出可填的内容，请手动填写。', 'zh-TW': '這段文字裡沒讀出可填的內容，請手動填寫。',
    ru: 'Из этого текста ничего не удалось прочитать — заполните форму вручную.', en: 'Nothing could be read from that text — fill the form yourself.', pl: 'Nie udało się nic odczytać z tego tekstu — wypełnij formularz samodzielnie.',
    ar: 'لم يتم استخراج أي بيانات من هذا النص — يرجى ملء النموذج يدويًا.',
    ja: 'この文章からは入力できる内容が読み取れませんでした。手動で入力してください。',
    ko: '이 텍스트에서 채울 내용을 찾지 못했습니다. 직접 입력해 주세요.',
    es: 'No se pudo leer nada de ese texto: rellena el formulario manualmente.',
    pt: 'Não foi possível ler nada desse texto — preencha o formulário manualmente.',
    it: 'Non è stato possibile leggere nulla da quel testo: compila il modulo manualmente.',
    tr: 'Bu metinden doldurulacak bir şey okunamadı — formu elle doldurun.',
    de: 'Aus diesem Text konnte nichts gelesen werden — bitte manuell ausfüllen.',
    fr: 'Rien n’a pu être lu dans ce texte — remplissez le formulaire vous-même.',
  }),
  filled: pick({
    in: 'Terisi: ',
    zh: '已填入：', 'zh-TW': '已填入：', ru: 'Заполнено: ', en: 'Filled in: ', pl: 'Wypełniono: ', ar: 'تم ملء: ',
    ja: '入力しました: ', ko: '입력했습니다: ', es: 'Rellenado: ', pt: 'Preenchido: ',
    it: 'Compilato: ', tr: 'Dolduruldu: ', de: 'Ausgefüllt: ', fr: 'Rempli : ',
  }),
  review: pick({
    in: 'Periksa nilai di bawah sebelum menyimpan.',
    zh: '请核对下面的内容再保存。', 'zh-TW': '請核對下面的內容再保存。',
    ru: 'Проверьте значения ниже перед сохранением.', en: 'Check the values below before saving.', pl: 'Sprawdź poniższe wartości przed zapisaniem.', ar: 'راجع القيم أدناه قبل الحفظ.',
    ja: '保存する前に下の内容を確認してください。', ko: '저장하기 전에 아래 내용을 확인하세요.',
    es: 'Revisa los valores antes de guardar.', pt: 'Confira os valores antes de salvar.',
    it: 'Controlla i valori qui sotto prima di salvare.', tr: 'Kaydetmeden önce aşağıdaki değerleri kontrol edin.',
    de: 'Prüfen Sie die Werte unten vor dem Speichern.', fr: 'Vérifiez les valeurs ci-dessous avant d’enregistrer.',
  }),
};

export function PasteToFill(
  { fields, onFill }: {
    readonly fields: readonly DeclaredField[];
    readonly onFill: (draft: Record<string, unknown>) => void;
  },
) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [outcome, setOutcome] = useState<readonly string[] | null>(null);

  // 读不出两类东西的实体不画这一格 —— 见 `capturableFields`。
  if (!capturableFields(fields)) return null;

  return (
    <div data-paste-to-fill="" className="rounded-md border border-dashed">
      <button
        type="button"
        // 界面控件:它不写任何记录,写记录的是下面表单的保存键。
        data-business-utility="true"
        aria-expanded={open}
        className={cn('flex min-h-11 w-full items-center px-3 text-start text-sm', FOCUS_RING)}
        onClick={() => setOpen(current => !current)}
      >
        {COPY.open}
      </button>
      {/* `hidden` 而不是卸载:和角色切换器的面板同一个理由 —— 卸载掉的东西，浏览器 QA 找不到。 */}
      <div hidden={!open} className="space-y-2 border-t p-3">
        <textarea
          value={text}
          onChange={event => setText(event.target.value)}
          placeholder={COPY.placeholder}
          rows={4}
          className={cn('w-full rounded-md border bg-transparent p-2 text-sm', FOCUS_RING)}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-business-utility="true"
            data-paste-fill-action=""
            className={CARD_ACTION}
            onClick={() => {
              const draft = draftFrom(text, fields);
              const names = Object.keys(draft);
              setOutcome(names);
              if (names.length > 0) onFill(draft);
            }}
          >
            {COPY.fill}
          </button>
          {/* 填了什么,说出来。一个不说自己填了哪几项的自动填充,要么让人逐个核对(不如自己敲),
              要么让人直接保存(把猜测当成事实)。 */}
          {outcome !== null && (
            <p role="status" className={cn(MICRO_LABEL, 'normal-case')}>
              {outcome.length === 0
                ? COPY.nothing
                : `${COPY.filled}${outcome
                  .map(name => fields.find(field => field.name === name)?.label ?? name)
                  .join('、')}。${COPY.review}`}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
