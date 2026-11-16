import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const DEFAULT_PACKS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../precomputed/packs');
const RICH_TYPES = new Set([
  'KanbanBoard', 'CalendarView', 'GalleryView', 'ChartView', 'FileManagerView',
  'Timeline', 'ProcessTimelineView',
]);
const IMAGE = new Set(['image', 'photo', 'avatar']);
const FILE = new Set(['file', 'attachment']);
const DATE = new Set(['date', 'datetime', 'timestamp']);
const NUMBER = new Set(['number', 'integer', 'decimal', 'currency', 'money', 'price', 'amount', 'percent']);
const CALENDAR_WORD = /(?:date|time|start|end|schedule|appointment|booking|due|日期|时间|排期|预约|日程|开始|结束)/iu;

function terms(value) {
  const source = String(value ?? '').toLowerCase();
  const out = new Set(source.match(/[a-z][a-z0-9]{1,}|[\u4e00-\u9fff]{2,}/gu) ?? []);
  for (const run of source.match(/[\u4e00-\u9fff]{2,}/gu) ?? []) {
    for (const size of [2, 3]) {
      for (let at = 0; at + size <= run.length; at += 1) out.add(run.slice(at, at + size));
    }
  }
  return out;
}

function signature(entity) {
  return terms([
    entity?.name, entity?.label,
    ...(entity?.fields ?? []).flatMap(field => [field?.name, field?.label]),
  ].filter(Boolean).join(' '));
}

function overlap(left, right) {
  let score = 0;
  for (const token of left) if (right.has(token)) score += token.length >= 3 ? 2 : 1;
  return score;
}

function feasible(type, entity, machine) {
  const fields = entity?.fields ?? [];
  const types = new Set(fields.map(field => String(field?.type ?? '').toLowerCase()));
  if (type === 'GalleryView') return [...types].some(value => IMAGE.has(value));
  if (type === 'FileManagerView') return [...types].some(value => FILE.has(value));
  if (type === 'KanbanBoard') {
    return (machine?.states?.length ?? 0) >= 3 && (machine?.transitions?.length ?? 0) > 0;
  }
  if (type === 'CalendarView') {
    return fields.some(field => DATE.has(String(field?.type ?? '').toLowerCase())
      && CALENDAR_WORD.test(`${field?.name ?? ''} ${field?.label ?? ''}`));
  }
  if (type === 'ChartView') {
    return fields.some(field => NUMBER.has(String(field?.type ?? '').toLowerCase())
      || (field?.options?.length ?? 0) > 1);
  }
  if (type === 'Timeline' || type === 'ProcessTimelineView') {
    return fields.filter(field => DATE.has(String(field?.type ?? '').toLowerCase())).length >= 2;
  }
  return true;
}

let cached = null;

// 打包后 416 个分片是一条 `precomputed/packs.jsonl.gz`，源码树里仍是一个文件一个分片。
// 这条先验本来就要全读，所以合并对它是纯赚：416 次 open 变一次解压。
async function bundlesFrom(packsRoot) {
  // 只有默认位置才去找那条合并流。`packsRoot` 是给调用方（测试）指一个自带分片的目录用的，
  // 而合并流是它的**兄弟**文件——按传进来的任意目录去解析兄弟路径，就会读到那个目录旁边碰巧
  // 同名的东西：这条测试第一次就是这么挂的，临时目录在 /tmp 下，而 /tmp 里正好有一个同名文件。
  // 默认位置去找它的兄弟文件；调用方也可以直接把那条流的路径传进来——否则这个分支只有装好的
  // 包能走到，测不了。传任意目录时不解析兄弟路径：那会读到那个目录旁边碰巧同名的东西。
  const bundled = packsRoot.endsWith('.jsonl.gz') ? packsRoot
    : packsRoot === DEFAULT_PACKS ? path.resolve(packsRoot, '../packs.jsonl.gz')
      : null;
  try {
    if (!bundled) throw Object.assign(new Error('per-directory shards'), { code: 'ENOENT' });
    const text = gunzipSync(await readFile(bundled)).toString('utf8');
    return text.split('\n').filter(line => line !== '').map(line => JSON.parse(line));
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  // Source checkouts carry JSON; an older package gzips the same shards one by one.
  // Reading all three is what keeps this prior alive across both shapes.
  const files = (await readdir(packsRoot))
    .filter(name => name.endsWith('.json') || name.endsWith('.json.gz')).sort();
  const out = [];
  for (const name of files) {
    const bytes = await readFile(path.join(packsRoot, name));
    out.push(JSON.parse(name.endsWith('.gz') ? gunzipSync(bytes).toString('utf8') : bytes.toString('utf8')));
  }
  return out;
}

async function catalogue(packsRoot) {
  if (packsRoot === DEFAULT_PACKS && cached) return cached;
  const rows = [];
  for (const bundle of await bundlesFrom(packsRoot)) {
    const views = bundle.views ?? [];
    for (const entity of bundle.entities ?? []) {
      const entityViews = views.filter(view => (view.entities ?? []).includes(entity.name));
      const rich = entityViews.map(view => view.type).filter(type => RICH_TYPES.has(type));
      if (rich.length > 0) rows.push({ signature: signature(entity), types: rich });
    }
  }
  if (packsRoot === DEFAULT_PACKS) cached = rows;
  return rows;
}

/**
 * Suggest raw pack View types for authored entities. This is an overrideable prior:
 * callers use it only where the payload omitted `view.type`; no declaration is changed.
 */
export async function industryViewPriors(entities, stateMachines = [], { packsRoot = DEFAULT_PACKS } = {}) {
  const rows = await catalogue(packsRoot);
  const machines = new Map((stateMachines ?? []).map(machine => [machine.entity, machine]));
  const result = new Map();
  for (const entity of entities ?? []) {
    const own = signature(entity);
    let best = null;
    for (const row of rows) {
      const score = overlap(own, row.signature);
      if (score >= 4 && (!best || score > best.score)) best = { score, types: row.types };
    }
    if (!best) continue;
    const counts = new Map();
    for (const type of best.types) counts.set(type, (counts.get(type) ?? 0) + 1);
    const candidates = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const chosen = candidates.find(([type]) => feasible(type, entity, machines.get(entity.name)))?.[0];
    if (chosen) result.set(entity.name, chosen);
  }
  return result;
}
