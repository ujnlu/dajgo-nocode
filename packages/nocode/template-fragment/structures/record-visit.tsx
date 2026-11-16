import { useEffect, useMemo } from 'react';
import { trpc } from '@/lib/trpc';
import { useInvalidateDomain } from '@/business';
import { pick } from './copy';
import { SECONDARY_ACTION } from './design-system';

/** A mount/record change is one visit; retries and StrictMode reuse its request key. */
export function RecordVisit({ entity, id }: { entity: string; id: string }) {
  const idempotencyKey = useMemo(() => crypto.randomUUID(), [entity, id]);
  const invalidate = useInvalidateDomain();
  const { mutate, isError } = trpc.manusDomain.recordVisit.useMutation({ onSuccess: invalidate, retry: 1 });
  useEffect(() => { mutate({ entity, id, idempotencyKey }); }, [entity, id, idempotencyKey, mutate]);
  if (!isError) return null;
  return <div role="alert" className="col-span-full flex flex-wrap items-center gap-3 text-sm">
    <span>{pick({ru: 'Не удалось зафиксировать этот просмотр.', en:'Unable to record this visit.', pl: 'Nie udało się zapisać tej wizyty.',pt:'Não foi possível registrar esta visita.',zh:'暂时无法记录此次访问。', 'zh-TW': "暫時無法記錄此次造訪。", ja: "この訪問を記録できませんでした。", ko: "이번 방문을 기록하지 못했습니다.", es: "No se pudo registrar esta visita.", it: "Impossibile registrare questa visita.", tr: "Bu ziyaret kaydedilemedi.", de: "Dieser Besuch konnte nicht erfasst werden.", fr: "Impossible d’enregistrer cette visite.", ar: "تعذّر تسجيل هذه الزيارة." })}</span>
    <button type="button" className={SECONDARY_ACTION} onClick={() => mutate({ entity, id, idempotencyKey })}>
      {pick({ru: 'Повторить', en:'Retry', pl: 'Ponów',pt:'Tentar novamente',zh:'重试', 'zh-TW': "重試", ja: "再試行", ko: "다시 시도", es: "Reintentar", it: "Riprova", tr: "Tekrar dene", de: "Erneut versuchen", fr: "Réessayer", ar: "إعادة المحاولة" })}
    </button>
  </div>;
}
