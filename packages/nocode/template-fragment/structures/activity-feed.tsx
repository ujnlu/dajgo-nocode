import { useEffect, useState } from 'react';
import { trpc } from '@/lib/trpc';
import { BODY_MUTED } from './design-system';
import { pick } from './copy';
import { actorName, historyLabel } from './record-detail-dialog';
import { cn } from '@/lib/utils';

// 活动流的失败提示以前是硬编码中文,一份土耳其语或阿拉伯语交付上会原样印出中文 ——
// 这一栏就在首屏,和「技术化活动表达」一起被记在内容可信度上。
const ACTIVITY_COPY = {
  stale: pick({ in: 'Pembaruan aktivitas gagal; catatan yang ada dipertahankan.',
    zh: '活动更新失败，已保留现有记录。', 'zh-TW': '活動更新失敗，已保留現有記錄。',
    en: 'Activity updates failed; existing entries are kept.',
    tr: 'Etkinlik güncellemesi başarısız; mevcut kayıtlar korundu.',
    ar: 'فشل تحديث النشاط؛ تم الإبقاء على السجلات الحالية.',
    ja: 'アクティビティの更新に失敗しました。既存の記録は保持されます。',
    ko: '활동 업데이트에 실패했습니다. 기존 기록은 유지됩니다.',
    es: 'Error al actualizar la actividad; se conservan los registros existentes.',
    fr: "Échec de la mise à jour de l'activité ; les entrées existantes sont conservées.",
    de: 'Aktivitätsaktualisierung fehlgeschlagen; vorhandene Einträge bleiben erhalten.',
    it: "Aggiornamento dell'attività non riuscito; le voci esistenti sono conservate.",
    pt: 'Falha ao atualizar a atividade; os registros existentes foram mantidos.',
    ru: 'Не удалось обновить активность; существующие записи сохранены.',
    pl: 'Nie udało się zaktualizować aktywności; istniejące wpisy zachowano.' }),
};

export const ACTIVITY_POLL_MS = 15_000;
export const ACTIVITY_MAX_EVENTS = 500;
// `actor` 由服务端解析后送来 —— `manus_audit.actor_id` 存的是 `persona-<角色>` /
// `eval:<账号>` / `account:<实体>:<id>`,客户端无从查名字,而 `auditActor` 在服务端已经
// 按声明的账号映射查过一次了。
export type ActivityEvent = {
  id: string; entity: string; recordId: string; action: string; at: number;
  actor?: { role: string | null; label: string };
};

export function mergeActivityEvents(
  current: readonly ActivityEvent[], incoming: readonly ActivityEvent[], max = ACTIVITY_MAX_EVENTS,
): ActivityEvent[] {
  const byId = new Map(current.map(row => [row.id, row]));
  for (const row of incoming) byId.set(row.id, row);
  return [...byId.values()]
    .sort((left, right) => right.at - left.at || right.id.localeCompare(left.id))
    .slice(0, max);
}

export function shouldPollActivity({ visible, online }: { visible: boolean; online: boolean }) {
  return visible && online;
}

export function ActivityFeed({ entities }: { entities?: readonly string[] }) {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [cursor, setCursor] = useState<string | undefined>();
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  useEffect(() => {
    const connected = () => setOnline(true);
    const disconnected = () => setOnline(false);
    window.addEventListener('online', connected);
    window.addEventListener('offline', disconnected);
    return () => {
      window.removeEventListener('online', connected);
      window.removeEventListener('offline', disconnected);
    };
  }, []);
  const active = shouldPollActivity({ visible, online });
  const query = trpc.manusDomain.activity.useQuery(
    { entities: entities?.length ? [...entities] : undefined, cursor, limit: cursor ? 100 : 30 },
    { enabled: active, refetchInterval: active ? ACTIVITY_POLL_MS : false },
  );
  useEffect(() => {
    if (!query.data) return;
    setEvents(current => mergeActivityEvents(current, query.data.events));
    if (query.data.nextCursor) setCursor(query.data.nextCursor);
  }, [query.data]);
  if (events.length === 0 && !query.isError) return null;
  return (
    <section aria-label="Activity" data-activity-feed className="space-y-2">
      {query.isError ? <p role="alert">{ACTIVITY_COPY.stale}</p> : null}
      <ol className="space-y-2">
        {events.map(event => <li key={event.id} data-event-id={event.id} data-record-id={event.recordId}>
          <time dateTime={new Date(event.at).toISOString()}>{new Date(event.at).toLocaleString()}</time>
          {' · '}{historyLabel(event.action)}
          {actorName(event.actor?.label) ? <span className={cn(BODY_MUTED, 'ms-2')}>{actorName(event.actor?.label)}</span> : null}
        </li>)}
      </ol>
    </section>
  );
}
