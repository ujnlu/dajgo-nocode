#!/usr/bin/env node
// 从生成好的 app 抽出 bench/shots.mjs 要的 --routes 清单。
//
// 存在的理由：`bench/shots.mjs` 的 `--routes` 默认只有 `/`，而实测的合约里
// **根本没有 `/` 这条路由** —— coldchain 的 18 个视图路径全是 `/<view-id>`，
// 落地页是 `/ops-overview`。不传 `--routes` 就等于对着一个 404 拍三张截图，
// 然后 rubric 在三个宽度上都拿到证据、判 pass。这正是「缺席被读成通过」。
//
// 路由规则与 `bench/flows.mjs:205` 同源：`view.path ?? '/' + view.id`。
// 实体取法也与它同源（`entityOf`，:123）：编译后的视图带的是 `entities` 数组，
// **没有** `entity` 单数键；三个 scope-pruning 文件曾各自漏掉这一点。
// archetype 同理 —— 编译后是 `archetype`，不是 `type`。
//
// 为什么要截断：mixed-furniture 有 23 个视图，23 × 3 视口 = 69 次
// networkidle + 600ms 加载，单这一步 100s+，在 3 路争用下更久。
// 但截断本身是证据的一部分，所以 --json 会把**被截掉的**也列出来，
// 由编排器写进 manifest。悄悄少拍几页和拍全了是两种不同的结论。
//
// 用法:
//   node routes.mjs --app <lane>/app/generated-app [--max 12]        → 逗号分隔，喂给 shots.mjs
//   node routes.mjs --app … --json                                   → 结构化，喂给 manifest
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

// 与 flows.mjs 的 LIST_TYPES / CREATE_TYPES 保持同一批名字，外加实测在
// coldchain 合约里真实出现过的四个：Dashboard / KanbanBoard / TimelineView /
// CalendarView（实测分布 EntityList:10 EntityDetail:3 KanbanBoard:2
// Dashboard:1 TimelineView:1 CalendarView:1）。
const LANDING = new Set(['Dashboard', 'ToCLanding', 'Landing', 'Home']);
const RECORDS = new Set([
  'EntityList', 'Gallery', 'Board', 'Table', 'Kanban', 'KanbanBoard',
  'Calendar', 'CalendarView', 'TimelineView',
]);
const DETAIL = new Set(['EntityDetail', 'Detail']);

function arg(flag, fallback = null) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? fallback : process.argv[index + 1];
}

// 与 bench/flows.mjs:84 的 readContract 同一个解析器。契约是 `export const
// CONTRACT = {...} as const;` —— 除了两端之外处处都是 JSON。
// 读生成出来的合约，不读 payload：payload 是要求，合约是造出来的东西。
async function readContract(appRoot) {
  const source = await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8');
  const start = source.indexOf('= {');
  const end = source.indexOf('\n} as const;');
  if (start === -1 || end === -1) throw new Error('contract.ts is not the shape this parser knows');
  return JSON.parse(source.slice(start + 2, end + 2));
}

const entityOf = view => (Array.isArray(view.entities) ? view.entities[0] : view.entity) ?? null;
const pathOf = view => view.path ?? `/${view.id}`;

// 优先级：落地页 → 每个实体一个记录页 → 其余记录页 → 详情页 → 其它。
// 依据是「截断要先丢掉最可替代的那些」：同一实体的第二个列表页，
// 视觉上与第一个高度同构；而每少一个实体的记录页，就少覆盖一个业务面。
function rank(contract) {
  const seenEntity = new Set();
  const tiers = [[], [], [], [], []];
  const tierOf = new Map();
  for (const view of contract.views ?? []) {
    const archetype = view.archetype ?? view.type;
    const entity = entityOf(view);
    const entry = { id: view.id, route: pathOf(view), archetype: archetype ?? null, entity };
    let tier;
    if (LANDING.has(archetype)) tier = 0;
    else if (RECORDS.has(archetype) && entity && !seenEntity.has(entity)) {
      seenEntity.add(entity);
      tier = 1;
    } else if (RECORDS.has(archetype)) tier = 2;
    else if (DETAIL.has(archetype)) tier = 3;
    else tier = 4;
    tiers[tier].push(entry);
    tierOf.set(entry, tier);
  }
  return tiers.flat().map(entry => ({ ...entry, tier: tierOf.get(entry) }));
}

async function main() {
  const appRoot = arg('--app');
  const max = Number(arg('--max') ?? 16);
  const capPrimary = process.argv.includes('--cap-primary');
  const asJson = process.argv.includes('--json');
  if (!appRoot) {
    console.error('用法: node routes.mjs --app <lane>/app/generated-app [--max 12] [--json]');
    process.exit(2);
  }
  const contract = await readContract(path.resolve(appRoot));
  const ordered = rank(contract);
  // 上限只砍 tier>=2（同一实体的第二个记录页、详情页、其余）。tier<=1 —— 落地页
  // 和每个实体唯一的记录页 —— 无条件保留：丢掉其中任何一个，那个业务面就
  // 没有任何视觉证据，而 rubric 仍会在它拿到的页上判 pass，读起来像全绿。
  // 实测 coldchain（18 视图）在 --max 12 下会丢掉 /products，正是这种情况。
  // `--cap-primary` 显式放弃这条保护，只在刻意要一个更快的冒烟轮时用。
  const primary = ordered.filter(entry => entry.tier <= 1);
  const capped = ordered.slice(0, max);
  const kept = capPrimary
    ? capped
    : [...capped, ...primary.filter(entry => !capped.includes(entry))];
  const dropped = ordered.filter(entry => !kept.includes(entry));

  if (asJson) {
    console.log(JSON.stringify({
      total: ordered.length,
      max,
      kept: kept.map(e => e.route),
      // 被丢掉的要带上原因，否则清单里只剩一个数字，读的人无从判断
      // 「少拍的那 11 页会不会正好是有问题的那几页」。
      dropped: dropped.map(e => ({ route: e.route, archetype: e.archetype, entity: e.entity })),
      truncated: dropped.length > 0,
      // 截掉 tier<=1 是要报警的那种截断：tier 0 是落地页，tier 1 是「某个实体
      // 唯一的记录页」。丢掉它等于整个业务面没有任何视觉证据，而 rubric 仍会
      // 在它拿到的那些页上判 pass。实测：coldchain 18 视图 --max 12 就丢掉了
      // /products（Product 的唯一记录页）。调大 --max，别让它静默发生。
      keptBeyondCap: kept.length - Math.min(max, ordered.length),
      capPrimary,
      coverageWarning: dropped.some(e => e.tier <= 1)
        ? `--max ${max} 截掉了 ${dropped.filter(e => e.tier <= 1).length} 个一级页面（`
          + `${dropped.filter(e => e.tier <= 1).map(e => e.route).join(', ')}）：`
          + '这些是落地页或某实体唯一的记录页，丢掉它们该业务面就没有任何视觉证据。'
        : null,
      note: kept.length > max
        ? `保留了 ${kept.length} 条（超出 --max ${max}）：一级页面无条件保留，`
          + '上限只砍二级及以下。'
        : null,
      byArchetype: ordered.reduce((acc, e) => ({ ...acc, [e.archetype ?? 'unknown']: (acc[e.archetype ?? 'unknown'] ?? 0) + 1 }), {}),
    }, null, 2));
  } else {
    // shots.mjs 直接吃这一行
    process.stdout.write(`${kept.map(e => e.route).join(',')}\n`);
  }
}

main().catch(error => {
  console.error(String(error?.stack ?? error));
  process.exit(1);
});
