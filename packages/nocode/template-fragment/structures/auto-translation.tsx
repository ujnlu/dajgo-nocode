import { useEffect, useRef, useState } from 'react';
import { pick } from './copy';
import { trpc } from '@/lib/trpc';
import { CONTRACT } from './contract-i18n';

function Translation({entity,field,source,values,onChange}:{entity:string;field:string;source:string;values:Record<string,unknown>;onChange:(field:string,value:unknown)=>void}) {
  const mutation=trpc.manusDomain.translateField.useMutation();
  const lastAutomatic=useRef('');
  const latest=useRef({values,onChange,mutate:mutation.mutateAsync});
  latest.current={values,onChange,mutate:mutation.mutateAsync};
  const text=String(values[source]??'').trim();
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    setFailed(false);
    const current=String(latest.current.values[field]??'');
    if (!text || (current && current!==lastAutomatic.current)) return;
    let active=true;
    const timer=setTimeout(()=>{
      void latest.current.mutate({entity,field,text}).then(result=>{
        const current=String(latest.current.values[field]??'');
        if (active && (!current || current===lastAutomatic.current)) {
          lastAutomatic.current=result.text;latest.current.onChange(field,result.text);
        }
      }).catch(()=>{if(active)setFailed(true);});
    },700);
    return()=>{active=false;clearTimeout(timer);};
  },[entity,field,text]);
  if (!failed && !mutation.isPending && !lastAutomatic.current) return null;
  return <p className="text-xs text-muted-foreground" role="status">{failed?(pick({ in: 'Terjemahan otomatis tidak tersedia. Ketik ejaannya sendiri.', zh: '自动翻译不可用，请手动输入写法。', 'zh-TW': '自動翻譯無法使用，請手動輸入寫法。', pt: 'A tradução automática está indisponível. Digite a grafia manualmente.', ru: 'Автоматический перевод недоступен. Введите написание вручную.', en: 'Automatic translation is unavailable. Enter the spelling manually.', pl: 'Automatyczne tłumaczenie jest niedostępne. Wpisz pisownię ręcznie.', fr: 'La traduction automatique est indisponible. Saisissez l’orthographe manuellement.', de: 'Die automatische Übersetzung ist nicht verfügbar. Bitte Schreibweise selbst eingeben.', it: 'La traduzione automatica non è disponibile. Inserisci la grafia manualmente.', es: 'La traducción automática no está disponible. Escribe la grafía manualmente.', ja: '自動翻訳を利用できません。表記を手で入力してください。', ar: 'تعذرت الترجمة التلقائية. أدخل الاسم الإنجليزي يدوياً.', ko: '자동 번역을 쓸 수 없습니다. 표기를 직접 입력하세요.', tr: 'Otomatik çeviri kullanılamıyor. Yazımı elle girin.' })):mutation.isPending?(pick({ in: 'Menyarankan ejaan…', zh: '正在给出写法建议…', 'zh-TW': '正在提供寫法建議…', pt: 'Sugerindo uma grafia…', ru: 'Подбираем написание…', en: 'Suggesting a spelling…', pl: 'Proponowanie pisowni…', fr: 'Proposition d’une orthographe…', de: 'Schreibweise wird vorgeschlagen…', it: 'Suggerimento della grafia…', es: 'Sugiriendo una grafía…', ja: '表記を提案しています…', ar: 'جارٍ اقتراح الكتابة…', ko: '표기를 제안하는 중…', tr: 'Yazım öneriliyor…' })):(pick({ in: 'Periksa ejaan yang disarankan; Anda dapat menyuntingnya sebelum menyimpan.', zh: '请复核建议的写法，保存前可以修改。', 'zh-TW': '請複核建議的寫法，儲存前可以修改。', pt: 'Confira a grafia sugerida; você pode editá-la antes de salvar.', ru: 'Проверьте предложенное написание — его можно изменить перед сохранением.', en: 'Review the suggested spelling; you can edit it before saving.', pl: 'Sprawdź proponowaną pisownię; możesz ją zmienić przed zapisaniem.', fr: 'Vérifiez l’orthographe proposée ; vous pouvez la modifier avant d’enregistrer.', de: 'Prüfen Sie die vorgeschlagene Schreibweise; vor dem Speichern lässt sie sich ändern.', it: 'Controlla la grafia suggerita; puoi modificarla prima di salvare.', es: 'Revisa la grafía sugerida; puedes editarla antes de guardar.', ja: '提案された表記を確認してください。保存前に編集できます。', ar: 'راجع الكتابة المقترحة ويمكنك تعديلها قبل الحفظ.', ko: '제안된 표기를 확인하세요. 저장 전에 고칠 수 있습니다.', tr: 'Önerilen yazımı gözden geçirin; kaydetmeden önce düzenleyebilirsiniz.' }))}</p>;
}
export function AutoTranslation({entity,values,onChange}:{entity:string;values:Record<string,unknown>;onChange:(field:string,value:unknown)=>void}) {
  const fields=CONTRACT.entities.find(item=>item.name===entity)?.fields??[];
  return <>{fields.filter(field=>field.translation).map(field=><Translation key={field.name} entity={entity} field={field.name} source={field.translation!.source} values={values} onChange={onChange}/>)}</>;
}
