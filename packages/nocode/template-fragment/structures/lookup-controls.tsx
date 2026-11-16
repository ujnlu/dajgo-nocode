import { useEffect, useRef, useState } from 'react';
import { useActor, useCreateRecord } from '@/business';
import type { DomainRecord } from '@/business/types';
import { CONTRACT } from './contract-i18n';
import { pick } from './copy';
import { SECONDARY_ACTION } from './design-system';

type Policy = { history?: { entity: string; queryField: string; countField: string; atField: string; actorField: string }; speech?: { rules: readonly { field: string; equals: unknown; text?: string; silent?: boolean }[]; defaultText?: string }; };
export function LookupControls({ policy, query, rows, pending }: { policy: Policy; query: string; rows: readonly DomainRecord[]; pending: boolean }) {
  const { role } = useActor();
  const { create } = useCreateRecord(policy.history?.entity ?? '');
  const [enabled, setEnabled] = useState(true);
  const [message, setMessage] = useState('');
  const [speechState,setSpeechState] = useState('idle');
  const last = useRef('');
  const speechAttempt = useRef(0);
  const speechTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({create,rows,role,enabled}); latest.current={create,rows,role,enabled};
  const speak = (record?: DomainRecord) => {
    const attempt = ++speechAttempt.current;
    if (speechTimeout.current !== null) clearTimeout(speechTimeout.current);
    speechTimeout.current = null;
    window.speechSynthesis?.cancel();
    setMessage('');
    setSpeechState('idle');
    if (!record || !policy.speech) return;
    const rule=policy.speech.rules.find(rule => record[rule.field]===rule.equals);
    if (rule?.silent) { window.speechSynthesis?.cancel(); setSpeechState('silent'); setMessage(pick({ru: 'Беззвучная категория', en:'Silent category', pl: 'Kategoria bez głosu',ko:'음성 안내 생략', zh: "此类别不播放语音", 'zh-TW': "此類別不播放語音", ja: "このカテゴリでは音声を再生しません", es: "Esta categoría no reproduce voz", pt: "Esta categoria não reproduz voz", it: "La guida vocale è disattivata per questa categoria", tr: "Bu kategoride sesli yönlendirme yapılmaz", de: "Für diese Kategorie wird keine Sprachausgabe abgespielt", fr: "Pas de guidage vocal pour cette catégorie", ar: "لا يُشغَّل الإرشاد الصوتي لهذه الفئة" })); return; }
    if (!('speechSynthesis' in window)) {setSpeechState('unavailable');setMessage(pick({ru: 'Озвучивание недоступно в этом браузере', en:'Speech is unavailable in this browser', pl: 'Mowa jest niedostępna w tej przeglądarce',ko:'이 브라우저에서 음성 안내를 사용할 수 없습니다', zh: "此浏览器不支持语音播报", 'zh-TW': "此瀏覽器不支援語音播報", ja: "このブラウザーでは音声案内を利用できません", es: "La guía por voz no está disponible en este navegador", pt: "A orientação por voz não está disponível neste navegador", it: "La guida vocale non è disponibile in questo browser", tr: "Bu tarayıcıda sesli yönlendirme kullanılamıyor", de: "Die Sprachausgabe ist in diesem Browser nicht verfügbar", fr: "Le guidage vocal n’est pas disponible dans ce navigateur", ar: "الإرشاد الصوتي غير متاح في هذا المتصفح" }));return;}
    const text=String(rule?.text ?? policy.speech.defaultText ?? '').replace(/\{\{(\w+)\}\}/g,(_,field)=>String(record[field]??''));
    if(!text)return;
    const utterance=new SpeechSynthesisUtterance(text); utterance.lang=String(CONTRACT.locale ?? 'en-US');
    const voice=window.speechSynthesis.getVoices().find(v=>v.lang.startsWith(utterance.lang.split('-')[0])); if(voice)utterance.voice=voice;
    let settled = false;
    const finish = (state: 'completed' | 'error') => {
      if (settled || attempt !== speechAttempt.current) return;
      settled = true;
      if (speechTimeout.current !== null) clearTimeout(speechTimeout.current);
      speechTimeout.current = null;
      setSpeechState(state);
      setMessage(state === 'completed' ? text : pick({ru: 'Не удалось воспроизвести речь. Проверьте голосовые настройки устройства и повторите.', en:'Could not play speech. Check the device voice settings and try again.', pl: 'Nie udało się odtworzyć mowy. Sprawdź ustawienia głosu urządzenia i spróbuj ponownie.',ko:'음성을 재생할 수 없습니다. 기기의 음성 설정을 확인하고 다시 시도하세요.', zh: "语音播放失败。请检查设备的语音设置后重试。", 'zh-TW': "語音播放失敗。請檢查裝置的語音設定後重試。", ja: "音声を再生できませんでした。端末の音声設定を確認して、もう一度お試しください。", es: "No se pudo reproducir la voz. Revisa los ajustes de voz del dispositivo e inténtalo de nuevo.", pt: "Não foi possível reproduzir a voz. Verifique as configurações de voz do dispositivo e tente novamente.", it: "Impossibile riprodurre la voce. Controlla le impostazioni vocali del dispositivo e riprova.", tr: "Ses çalınamadı. Cihazın ses ayarlarını kontrol edip tekrar deneyin.", de: "Die Sprachausgabe konnte nicht abgespielt werden. Prüfen Sie die Einstellungen für die Sprachausgabe auf dem Gerät und versuchen Sie es erneut.", fr: "Impossible de lire le message vocal. Vérifiez les paramètres vocaux de l’appareil et réessayez.", ar: "تعذّر تشغيل الصوت. تحقق من إعدادات الصوت في الجهاز ثم أعد المحاولة." }));
      if (state === 'error') window.speechSynthesis.cancel();
    };
    const watch = (ms: number) => {
      if (speechTimeout.current !== null) clearTimeout(speechTimeout.current);
      speechTimeout.current = setTimeout(() => finish('error'), ms);
    };
    utterance.onstart=()=>{
      if (settled || attempt !== speechAttempt.current) return;
      setSpeechState('playing');setMessage(text);
      watch(Math.max(30000, text.length * 200));
    };
    utterance.onend=()=>finish('completed');
    utterance.onerror=()=>finish('error');
    setSpeechState('requested');
    setMessage(pick({ru: 'Готовим голосовую подсказку…', en:'Preparing voice guidance…', pl: 'Przygotowywanie przewodnika głosowego…',ko:'음성 안내 준비 중…', zh: "正在准备语音播报…", 'zh-TW': "正在準備語音播報…", ja: "音声案内を準備中…", es: "Preparando la guía por voz…", pt: "Preparando a orientação por voz…", it: "Preparazione della guida vocale…", tr: "Sesli yönlendirme hazırlanıyor…", de: "Sprachausgabe wird vorbereitet…", fr: "Préparation du guidage vocal…", ar: "جارٍ تحضير الإرشاد الصوتي…" }));
    watch(8000);
    try { window.speechSynthesis.speak(utterance); } catch { finish('error'); }
  };
  useEffect(()=>{
    ++speechAttempt.current;
    if (speechTimeout.current !== null) clearTimeout(speechTimeout.current);
    speechTimeout.current = null;
    window.speechSynthesis?.cancel();
    setMessage('');
    setSpeechState('idle');
    return()=>{++speechAttempt.current;if(speechTimeout.current!==null)clearTimeout(speechTimeout.current);speechTimeout.current=null;window.speechSynthesis?.cancel();};
  },[query]);
  useEffect(()=>{
    if(!query){last.current='';return;}
    if(pending || query===last.current)return;
    const timer=setTimeout(()=>{
      last.current=query; const current=latest.current;
      if(policy.history){const h=policy.history;void current.create({[h.queryField]:query,[h.countField]:current.rows.length,[h.atField]:new Date().toISOString(),[h.actorField]:current.role}).catch(()=>setMessage(pick({ru: 'Историю поиска не удалось сохранить', en:'Search history could not be saved', pl: 'Nie udało się zapisać historii wyszukiwania',ko:'검색 기록을 저장하지 못했습니다', zh: "无法保存搜索记录", 'zh-TW': "無法儲存搜尋記錄", ja: "検索履歴を保存できませんでした", es: "No se pudo guardar el historial de búsqueda", pt: "Não foi possível salvar o histórico de pesquisa", it: "Impossibile salvare la cronologia delle ricerche", tr: "Arama geçmişi kaydedilemedi", de: "Der Suchverlauf konnte nicht gespeichert werden", fr: "Impossible d’enregistrer l’historique de recherche", ar: "تعذّر حفظ سجل البحث" })));}
      if(current.enabled)speak(current.rows[0]);
    },650);
    return()=>clearTimeout(timer);
  },[query,pending,rows,policy]);
  if(!policy.speech)return null;
  return <div className="flex flex-wrap items-center gap-3" data-lookup-controls="true">
    <button type="button" className={SECONDARY_ACTION} aria-pressed={enabled} onClick={()=>{setEnabled(!enabled);if(!enabled)speak(rows[0]);else {++speechAttempt.current;if(speechTimeout.current!==null)clearTimeout(speechTimeout.current);speechTimeout.current=null;window.speechSynthesis?.cancel();setSpeechState('idle');setMessage('');}}}>{pick({ru: 'Голосовая подсказка', en:'Voice guidance', pl: 'Przewodnik głosowy',ko:'음성 안내', zh: "语音播报", 'zh-TW': "語音播報", ja: "音声案内", es: "Guía por voz", pt: "Orientação por voz", it: "Guida vocale", tr: "Sesli yönlendirme", de: "Sprachausgabe", fr: "Guidage vocal", ar: "الإرشاد الصوتي" })} · {enabled?'ON':'OFF'}</button>
    <button type="button" className={SECONDARY_ACTION} disabled={!enabled||!rows.length} onClick={()=>speak(rows[0])}>{pick({ru: 'Воспроизвести снова', en:'Play again', pl: 'Odtwórz ponownie',ko:'다시 듣기', zh: "重新播放", 'zh-TW': "重新播放", ja: "もう一度再生", es: "Reproducir de nuevo", pt: "Reproduzir novamente", it: "Riproduci di nuovo", tr: "Tekrar oynat", de: "Erneut abspielen", fr: "Réécouter", ar: "تشغيل مرة أخرى" })}</button>
    <span role="status" className="text-sm text-muted-foreground" data-speech-status="true" data-speech-state={speechState}>{message}</span>
  </div>;
}
