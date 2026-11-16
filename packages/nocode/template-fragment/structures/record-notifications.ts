// Browser notifications for the records a person filed.
//
// «注册车辆时请求通知权限，状态变为 Listo 时触发浏览器通知» — a customer who files a car
// wash, a repair ticket, a parcel, an appointment, and then puts the phone away, wants the
// browser to tell them when the shop moves it. The contract already knows which records
// move (`stateMachines`) and which record this person just filed (the create that returned
// it); nothing else is product-specific, so this lives once in the renderer rather than in a
// hand-written page.
//
// Three parts, all guarded by `'Notification' in window` so a browser without the API (and
// every headless run) is a no-op:
//   1. `requestStateNotifications(entity)` — called from the submit handler *before* the
//      create is awaited, because `Notification.requestPermission()` needs transient user
//      activation and an awaited network round trip can spend it. Only for entities with a
//      lifecycle: a catalogue row has no state to be told about.
//   2. `watchCreatedRecord(entity, record)` — remembers the record (localStorage, capped)
//      with the state it was filed in.
//   3. `useRecordStateNotifications()` — mounted once by `ViewRenderer`; every 20 s reads
//      each watched record back from the server and fires one Notification per state move.
//      The server is the source of truth, so a move made on another device still notifies.
//
// Stored per browser, never sent anywhere: this is the reader's own list of what to watch.
import { useEffect } from 'react';
import { optionLabel } from '@/business';
import { trpc } from '@/lib/trpc';
import { CONTRACT } from './contract-i18n';
import { pick } from './copy';

const STORAGE_KEY = 'nocode.watchedRecords.v1';
const POLL_MS = 20_000;
const MAX_WATCHED = 50;

type WatchedRecord = { entity: string; id: string; state: string | null; title: string };

const COPY = {
  nowIn: pick({ in: 'Status sekarang', zh: '当前状态', 'zh-TW': '目前狀態', pt: 'Agora está em', ru: 'Текущий статус', en: 'Now in', pl: 'Teraz w', fr: 'Désormais', de: 'Jetzt im Status', it: 'Ora in stato', es: 'Ahora está en', ja: '現在の状態', ar: 'الحالة الآن', ko: '현재 상태', tr: 'Şu anki durum' }),
};

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window && typeof Notification !== 'undefined';
}

function machineFor(entity: string): { field: string } | null {
  const machine = (CONTRACT.stateMachines ?? []).find(item => item.entity === entity);
  return machine ? { field: machine.field } : null;
}

function stateOf(record: Record<string, unknown> | null | undefined, field: string): string | null {
  const value = record?.[field];
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * 推送里印的那个状态词 —— 存的是标识,读者要看的是产品自己的说法。
 *
 * 这一行此前把 `stateOf` 读回来的值原样拼进通知正文,于是手机上弹出来的是
 * `订单 · SO-0007  当前状态: pending_dispatch` —— 一个只有数据库读得懂的词。
 * 验收把这一族记在内容可信度上(D2.2 / D8.6 各 0.3 与 0.5):「技术化活动表达削弱业务可信度」。
 * 通知比屏幕上任何一处都更该说人话:它是**唯一**一个读者在产品之外读到的表面,弹出来的时候
 * 手边没有任何上下文能帮他把 `pending_dispatch` 翻回「待派送」。
 *
 * `optionLabel` 而不是 `stateLabel`:实体和字段这一行都在手上(`row.entity` 与 `machine.field`),
 * 而 `records.ts` 对这两个函数的分工写得很清楚 —— `stateLabel` 会横跨**所有**实体去找一个标签,
 * 那是「不知道是哪个字段」时的正确出路,知道时就是错的(那段注释记着一次实测:`Caja.estado` 把
 * `Pendiente` 改称「Pendiente de apertura」,于是采购页的同一个值被贴上了收银台起的名字)。
 * 走 `optionLabel` 就拿到这个字段自己声明的 `optionLabels`,产品管它叫什么就印什么。
 *
 * 认不出来的仍然原样印:`optionLabel` 最后落回 `stateLabel(value)`,而那一层只做「把 slug 读
 * 通顺」,不替产品发明业务词。一条没人声明过标签的状态,印它自己总比印一句编出来的话诚实 ——
 * 这也是整个仓库的同一条规矩(见 `record-detail-dialog.tsx` 的 `historyLabel`)。
 */
function stateWord(entity: string, field: string, state: string): string {
  return optionLabel(entity, field, state);
}

export function readWatchedRecords(): WatchedRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((row): row is WatchedRecord => typeof row?.entity === 'string' && typeof row?.id === 'string')
      : [];
  } catch {
    return [];
  }
}

function writeWatchedRecords(rows: WatchedRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows.slice(-MAX_WATCHED)));
  } catch {
    // Private windows and blocked storage: the list is a convenience, not a record.
  }
}

/** From a submit handler, before the create is awaited — permission needs the click. */
export function requestStateNotifications(entity: string): void {
  if (!notificationsSupported() || !machineFor(entity)) return;
  if (Notification.permission !== 'default') return;
  try {
    void Notification.requestPermission().catch(() => undefined);
  } catch {
    // Older browsers take a callback and throw on the promise form; nothing to do.
  }
}

/** After a create returned the stored record: remember it so a later state move notifies. */
export function watchCreatedRecord(entity: string, record: Record<string, unknown> | null | undefined): void {
  const machine = machineFor(entity);
  const id = typeof record?.id === 'string' ? record.id : null;
  if (!machine || !id || !notificationsSupported()) return;
  const contract = CONTRACT.entities.find(item => item.name === entity);
  const primaryField = contract?.primaryField;
  const primary = primaryField ? record?.[primaryField] : null;
  const title = `${contract?.label ?? entity}${primary !== null && primary !== undefined && primary !== '' ? ` · ${String(primary)}` : ''}`;
  const rows = readWatchedRecords().filter(row => !(row.entity === entity && row.id === id));
  rows.push({ entity, id, state: stateOf(record, machine.field), title });
  writeWatchedRecords(rows);
}

/** Mounted once by the renderer: polls the watched records and notifies on each state move. */
export function useRecordStateNotifications(): void {
  const utils = trpc.useUtils();
  useEffect(() => {
    if (!notificationsSupported()) return undefined;
    let cancelled = false;
    const tick = async () => {
      if (Notification.permission !== 'granted') return;
      const rows = readWatchedRecords();
      if (rows.length === 0) return;
      let changed = false;
      for (const row of rows) {
        const machine = machineFor(row.entity);
        if (!machine) continue;
        let record: Record<string, unknown> | null = null;
        try {
          record = (await utils.manusDomain.get.fetch({ entity: row.entity, id: row.id })) as Record<string, unknown> | null;
        } catch {
          continue; // deleted, refused or offline: try again next tick
        }
        const state = stateOf(record, machine.field);
        if (state !== null && state !== row.state) {
          if (row.state !== null) {
            try {
              new Notification(row.title, { body: `${COPY.nowIn}: ${stateWord(row.entity, machine.field, state)}`, tag: `${row.entity}:${row.id}` });
            } catch {
              // A browser that lists the API but refuses the constructor (some mobile ones).
            }
          }
          row.state = state;
          changed = true;
        }
      }
      if (changed && !cancelled) writeWatchedRecords(rows);
    };
    void tick();
    const timer = setInterval(() => { void tick(); }, POLL_MS);
    // «Poll now»: the release probe (`nocode smoke`) moves a watched record through the API and
    // asks the page to look at once rather than in twenty seconds. Harmless for anyone else.
    const onTick = () => { void tick(); };
    window.addEventListener('nocode:notifications-tick', onTick);
    return () => { cancelled = true; clearInterval(timer); window.removeEventListener('nocode:notifications-tick', onTick); };
  }, [utils]);
}
