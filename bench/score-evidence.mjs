#!/usr/bin/env node
// 采集一次复评所需的**客观事实**，一份 JSON，零判断。
//
// 为什么需要这个文件：每一轮复评要人工过 261 条 criterion（五题 61/54/39/45/62），
// 而其中绝大多数的分歧**不在判断上，在测量上**。R16 Lane E 自己的报告写着：6 条变化
// 里有 **4 条**是它把 R13 的测量口径纠正过来，只有 2 条是代码效果。也就是说那一轮
// 报出来的 +0.059 里，超过一半是尺子晃动而不是产品变好。逐条看它们晃在哪儿：
//
//   D1.2  R13 用 `rg client/src` 搜 recharts 消费端，搜不到就判「图表没挂」。
//         活 DOM 上两个 build 都是 `rechartsWrapper:3, bars:13, pieSectors:11`。
//         **源码 grep 判渲染结果，这是口径错误，不是产品变化。**
//   D1.16 R13 说 `{{$now}}` sideEffects 没盖章。换一个先建 ContractVersion 的脚本，
//         两个 build 都盖章。**探针写错，被记成缺陷。**
//   D4.3  R13 把 `smoke` 的 `file-field-save-refused` 当产品缺陷扣到 0.3。真浏览器
//         里复现不出来 —— 见下面 `smokeFileFieldTrap` 那一节。
//   D8.4.3 才是真的代码效果（`02eeffa8` 的 alias 表）。
//
// 所以这个文件的职责边界是**故意窄的**：它只量能被两个人独立量出同一个数的事实，
// 一个判断都不做。`[1, 0.85, 0.6, 0.3, 0]` 的选档留给 `bench/SCORING-RECIPE.md`
// 和人。把「量」和「判」分开，是因为它们的可重复性根本不是一个量级：行数和 MD5
// 谁量都一样，「信息层次是否清晰」换个人就换个答案。
//
// 已知的三个工具坑，这个文件自己绕开，并且**在输出里点名绕开了什么**（`traps[]`）——
// 一个悄悄绕开的坑会在下一轮变成另一个人的 4 条口径纠错：
//
//   1. **SPA fallback 让任何路径都返 200。** 路由存在性不能看 HTTP 状态码，只能看
//      正文的 404 标记。这里的判据是正文长度 + 标记串，并且**拿一个保证不存在的
//      路径当对照**（`/zzz-nope`）：`light-web-b-plus-c-03` 的
//      `/memorial/joao-batista-da-silva` 与 `/zzz-nope` 正文**逐字节同长 398 字节**,
//      这才是「这条路由不存在」的证据，200 那个数字什么都不证明。
//   2. **`smoke` 的 file 字段假 blocker。** R17 Lane C（`ff860498`）修的是
//      `fixtures.mjs` 的**播种**侧：占位文件缺 `;sha256=` 过不了服务端
//      `uploadValueProblem` 倒数第二关。它**没有**碰 `smoke`，因为 smoke 那条路
//      本来就是好的 —— `browser-qa-collector.mjs` 的 `mutationFileAttachment()`
//      通过 `setInputFiles` 把真 PNG 字节塞进 `<input type="file">`，摘要由客户端
//      `entity-form.tsx` 自己算。**结论：带必填 file 字段的实体上，`smoke` 的
//      `blocked` 若来自 file 字段，先去 sqlite 看种子行在不在**（种子侧才是缺陷侧），
//      这个文件把两侧分开报（`smokeFileFieldTrap`）。
//   3. **WAL。** 读 sqlite 前必须 `PRAGMA wal_checkpoint(TRUNCATE)`，否则行数偏少。
//      列名是 `entity` 不是 `entity_type`。
//
// 用法:
//   node bench/score-evidence.mjs --app <生成的 app 根> --instance <题号> \
//        [--url http://127.0.0.1:4313] [--data-dir <dir>] [--shots <dir>] \
//        [--smoke <smoke.json>] [--judge <visual-judge.json>] [--out <file.json>]
//
// 只有 `--app` 是必需的。给不出的输入不猜，落成 `null` 并在 `gaps[]` 里点名 ——
// 缺证据不是缺陷（`unverified_rule`），一个把缺失读成 0 的采集器会制造缺陷。
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

function arg(flag, fallback = null) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? fallback : process.argv[index + 1];
}

async function readJson(file) {
  if (!file) return null;
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

async function exists(file) {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// 契约：实体字段数与类型分布
//
// 为什么这一节值得单独存在：`frappe-complex-03` 的 blocker 根因是「9 个实体只有 10
// 个字段、7 个实体各只有 1 个字段」。一个只有 `name` 的「销售单」没有金额、没有客户、
// 没有日期 —— 而没有任何一道门觉得这有问题（R17-PLAN 缺口 #2）。字段数是这个缺陷的
// **唯一客观标尺**，而它便宜到没有理由每轮重新手数一遍。
//
// 实体读 `d.app.entities`，不是 `d.entities` —— R18-PLAN 铁律 2 点名的坑，
// 出厂语料 417 个 `app-definition.json` 全是前者。两处都读，因为生成物与语料的
// 形状不同，而这个文件不该知道自己在读哪一种。
function entitiesOf(contract) {
  const app = contract?.app ?? contract ?? {};
  const list = Array.isArray(app.entities) ? app.entities
    : Array.isArray(contract?.entities) ? contract.entities : [];
  return list.filter(entry => entry && typeof entry === 'object');
}

function fieldProfile(contract) {
  const entities = entitiesOf(contract);
  const perEntity = entities.map(entity => {
    const fields = Array.isArray(entity.fields) ? entity.fields : [];
    const byType = {};
    for (const field of fields) {
      const type = String(field?.type ?? 'unknown');
      byType[type] = (byType[type] ?? 0) + 1;
    }
    // 闭值集：选项集越界要用它当权威，而它只在字段上声明。
    const optionSets = {};
    for (const field of fields) {
      const options = field?.options ?? field?.enum ?? field?.values;
      if (Array.isArray(options) && options.length > 0) {
        optionSets[String(field.name)] = options.map(option => (
          typeof option === 'string' ? option : String(option?.value ?? option?.label ?? '')
        ));
      }
    }
    return {
      name: entity.name ?? null,
      label: entity.label ?? null,
      fieldCount: fields.length,
      byType,
      optionSets,
      // 「只有一个字段」是 frappe-complex-03 那个 blocker 的形状，单独立一个布尔
      // 让它不必每轮从 byType 里重新数出来。
      singleField: fields.length <= 1,
      requiredFileFields: fields
        .filter(field => field?.required && ['file', 'attachment', 'document'].includes(String(field?.type)))
        .map(field => String(field.name)),
    };
  });
  const counts = perEntity.map(entry => entry.fieldCount);
  return {
    entityCount: perEntity.length,
    fieldTotal: counts.reduce((sum, value) => sum + value, 0),
    fieldMin: counts.length > 0 ? Math.min(...counts) : null,
    fieldMax: counts.length > 0 ? Math.max(...counts) : null,
    singleFieldEntities: perEntity.filter(entry => entry.singleField).map(entry => entry.name),
    // 这个数字直接进处方的 D1 充分性档位，所以它必须是采集出来的而不是判断出来的。
    entitiesWithRequiredFileField: perEntity
      .filter(entry => entry.requiredFileFields.length > 0)
      .map(entry => ({ entity: entry.name, fields: entry.requiredFileFields })),
    perEntity,
  };
}

// ---------------------------------------------------------------------------
// 声明键计数
//
// 「运行时有实现、契约里 0 声明」是 R17 在两道题上量到的同一个形状
// （complex-saas-01 的报表/回收站/自动编号/rollup/PIN 全部如此）。所以键计数不是
// 附带信息，它是 D6 那一批 0 分的**直接依据**：`rollup` 在 `contract.ts` 里出现
// 0 次，患者行上就不可能有支付汇总。
const DECLARATION_KEYS = [
  'formula', 'rollup', 'lookupField', 'optionCategories', 'colorField',
  'compactFields', 'category', 'autonumber', 'deletion', 'reports',
  'stateMachines', 'transitions', 'reminders', 'integrations', 'workflows',
];

function declarationCounts(text) {
  if (typeof text !== 'string') return null;
  const counts = {};
  for (const key of DECLARATION_KEYS) {
    // 逐键写法也要读 —— `eb554b61` 记的是「访问契约的逐键写法也要读」这同一条缺陷的
    // 第五次。所以这里数的是 `key` 作为 JSON/TS 键出现的次数，不是子串出现次数。
    const pattern = new RegExp(`["']?\\b${key}\\b["']?\\s*[:=]`, 'gu');
    counts[key] = (text.match(pattern) ?? []).length;
  }
  return counts;
}

// ---------------------------------------------------------------------------
// 路由清单 + 正文 404 标记
//
// **SPA fallback 让任何路径都返 200**，所以状态码这一列是故意不参与判定的：它记录
// 下来只为了让读者看见「200 也可能是 404」。判据是三条，按可靠性从高到低：
//
//   1. 正文里的 404 标记串（产物自己画的「页面不存在」）。
//   2. 正文长度与 `--404-probe` 的对照路径**同长** —— 一条保证不存在的路径拿到的
//      正文长度就是这个 app 的「空壳长度」。`light-web-b-plus-c-03` 的
//      `/memorial/<slug>` 与 `/zzz-nope` 逐字节同长 398 字节，这个等长关系本身就是
//      证据，而它比标记串更难被产物的文案改动绕过。
//   3. 正文里找不到这条路由自己声明的任何一个标记（`data-view-id` 之类）。
const NOT_FOUND_MARKERS = [
  '页面不存在', '未找到', '404', 'Not Found', 'not-found', 'NotFound',
  'data-not-found', '找不到该页面',
];

function bodyLooksMissing(body, baselineLength) {
  const marked = NOT_FOUND_MARKERS.filter(marker => body.includes(marker));
  // 同长对照：空壳有多长，这一页就有多长 —— 它渲染的是同一个空壳。
  const sameLengthAsBaseline = baselineLength != null && body.length === baselineLength;
  return {
    has404: marked.length > 0 || sameLengthAsBaseline,
    markers: marked,
    bytes: body.length,
    sameLengthAsBaseline,
  };
}

// R19 Lane F：**这个判据在 `nocode preview` 上整个失效，而失效方向是「全部报 404」。**
//
// Lane E 的三条判据默认正文是**服务端渲染后**的 HTML。`nocode preview` 起的是 Vite
// dev server，它对**任何**路径返回同一份 368KB 的 `index.html` 空壳（模块脚本、
// 路由与数据都在客户端跑）。实测（light-web，4326 端口）：13 条声明路由 + `/zzz-nope`
// 对照，**14 条正文全部 368514 字节、全部含 `404` 串**（那三个串来自打进 bundle 的
// NotFound 组件源码，不是这一页渲染出来的）。于是：
//
//   `sameLengthAsBaseline: true` × 13/13  →  `has404: true` × 13/13  →  `missing` 13 条
//
// 而同一批路由在**真 Chromium**里逐条量：`/entity1-detail/1` 渲染出 346 字符正文
// （含 `João Batista da Silva` 那条记录），`/dashboard` 1074 字符，`/entity1-list`
// 615 字符，只有 `/memorial/joao-batista-da-silva` 与 `/zzz-nope` 同为 185 字符
// 且含「404 页面未找到」。**一条真缺页，不是十三条。**
//
// 一个把十二条好路由报成 404 的采集器，比没有采集器更糟：它会让 D1 的十来条直接判 0，
// 而那正是 Lane E 自己写下的纪律「一个把缺失读成 0 的采集器会制造缺陷」。所以这里
// **不下判断，而是把口径是否可用报出来**：对照路径与所有路由同长时，`usable: false`，
// 并点名要拿 Chromium 的 innerText 重量（`--dom-probe` 的输入）。
function fallbackUsability(baselineBytes, results) {
  const withBytes = results.filter(entry => typeof entry.bytes === 'number');
  if (baselineBytes == null || withBytes.length === 0) {
    return { usable: false, why: 'no baseline body — route existence not measured' };
  }
  const allSameLength = withBytes.every(entry => entry.bytes === baselineBytes);
  if (allSameLength) {
    return {
      usable: false,
      why: `每一条声明路由的正文都与对照路径同长（${baselineBytes} 字节）——`
        + '这是 Vite dev server 的 SPA 空壳，不是十几条缺页。正文口径在 `nocode preview` 上'
        + '无法分辨路由存在性：路由与数据都在客户端跑，服务端对任何路径返回同一份 index.html。',
      remedy: '拿真浏览器的 `body.innerText` 逐条量（登录后），把结果用 `--dom-probe <file>` 喂回来；'
        + '或对一个 `vite build` 之后的服务端量。judge 的 `disqualifying` 里那条'
        + '「a View the contract routes but the app does not serve」是同一件事的另一个权威。',
      routesReportedMissing: withBytes.length,
    };
  }
  return {
    usable: true,
    why: `正文长度在路由之间有差异（对照 ${baselineBytes} 字节），同长关系可以当证据用`,
  };
}

function routesFromContract(contract) {
  const app = contract?.app ?? contract ?? {};
  const views = Array.isArray(app.views) ? app.views : [];
  return views.map(view => {
    // pack 里视图的键是 `type` 不是 `kind` —— 写 `kind: "calendar"` 会被静默忽略
    // （R18-PLAN 铁律 5）。两个都读，并且把读到哪一个报出来，因为「作者写了 kind
    // 所以这个声明从来没生效」和「作者没写」在分数上是两件事。
    const declaredType = view?.type ?? null;
    const strayKind = view?.kind ?? null;
    const name = view?.name ?? view?.id ?? null;
    return {
      name,
      route: view?.route ?? view?.path ?? (name ? `/${name}` : null),
      type: declaredType,
      strayKindKeyPresent: strayKind != null && declaredType == null,
      strayKind,
      entity: view?.entity ?? null,
      actions: Array.isArray(view?.actions) ? view.actions : [],
    };
  });
}

async function probeRoutes(baseUrl, routes, domProbe) {
  if (!baseUrl) return null;
  const fetchBody = async route => {
    const target = new URL(route, baseUrl).toString();
    try {
      const response = await fetch(target, { redirect: 'follow' });
      return { route, status: response.status, body: await response.text(), error: null };
    } catch (error) {
      return { route, status: null, body: '', error: String(error?.message ?? error) };
    }
  };
  // 空壳基准先取：后面每一条都要和它比长度。
  const baseline = await fetchBody('/zzz-nope-r18e-probe');
  const baselineBytes = baseline.body.length || null;
  // `--dom-probe` 喂进来的是真浏览器 innerText 逐条量的结果（`[{path,textLen,head}]`）。
  // 它是 SPA 上**唯一**能分辨路由存在性的口径，所以在场时优先，缺席时不猜。
  const domByPath = new Map();
  let domBaselineLen = null;
  for (const entry of Array.isArray(domProbe) ? domProbe : []) {
    if (!entry?.path) continue;
    domByPath.set(entry.path, entry);
    if (entry.path === '/zzz-nope-r18e-probe') domBaselineLen = entry.textLen ?? null;
  }
  const results = [];
  for (const route of routes) {
    if (!route.route) continue;
    const probe = await fetchBody(route.route);
    const raw = bodyLooksMissing(probe.body, baselineBytes);
    const dom = domByPath.get(route.route) ?? null;
    // DOM 口径在场就用它下判断；`has404` 换成 DOM 的答案，原始那份留在 `rawBody` 里
    // 供对照 —— 两者不一致本身就是「服务端正文说明不了任何事」的证据。
    const domVerdict = dom && domBaselineLen != null
      ? {
        domTextLen: dom.textLen ?? null,
        domSameLengthAsBaseline: dom.textLen === domBaselineLen,
        domHead: dom.head ?? null,
      }
      : null;
    results.push({
      ...route,
      status: probe.status,
      error: probe.error,
      ...raw,
      ...(domVerdict ?? {}),
      // 判定优先级：DOM > 服务端正文。DOM 缺席时 has404 保留服务端那份，但
      // `fallbackBaseline.usability.usable` 会告诉读者它值不值钱。
      has404: domVerdict ? domVerdict.domSameLengthAsBaseline : raw.has404,
      verdictSource: domVerdict ? 'dom-innerText' : 'server-body',
    });
  }
  return {
    // 状态码这一列是**故意**不参与判定的，见本节头。
    fallbackBaseline: {
      route: '/zzz-nope-r18e-probe',
      status: baseline.status,
      bytes: baseline.body.length,
      domTextLen: domBaselineLen,
      note: 'SPA fallback：这条路径保证不存在，它的状态码与正文长度就是「200 也可能是 404」的对照',
      usability: fallbackUsability(baselineBytes, results),
    },
    total: results.length,
    missing: results.filter(entry => entry.has404).map(entry => entry.route),
    verdictSource: domByPath.size > 0 ? 'dom-innerText' : 'server-body',
    routes: results,
  };
}

// ---------------------------------------------------------------------------
// sqlite：逐表行数、占位串比例、选项集越界
//
// 三样一起量是因为它们都在同一次 checkpoint 之后才可靠，而 checkpoint 是这一节
// 唯一容易忘的动作（PROTOCOL.md 记的坑）。
//
// 占位串比例服务的是 D8.6「数据可信度」：`待补充` 是每张资产卡的标题、19/25 份合同
// `对方主体` 为空、类目名是 `库存类目N号` —— 这三条 R16 逐一复核为真，但它们是靠人
// 一行一行看出来的。比例是同一件事的可重跑形式。
const PLACEHOLDER_PATTERNS = [
  /待补充/u, /待填写/u, /占位/u, /示例/u, /placeholder/iu, /^TODO/iu, /^N\/?A$/iu,
  // `库存类目2号` 这一族：标签 + 数字 + 量词。它是「形状对、词表是占位」的形状，
  // R16 在 D1.7 上因此扣到 0.85。
  /^[\u4e00-\u9fa5]{2,6}\d+号$/u,
  /^entity\d+/iu, /^column\d+/iu, /^field\d+/iu,
];

function isPlaceholder(value) {
  if (value == null) return false;
  const text = String(value).trim();
  if (text === '') return false;
  return PLACEHOLDER_PATTERNS.some(pattern => pattern.test(text));
}

async function sqliteFacts(dataDir, fieldsByEntity) {
  if (!dataDir) return null;
  const db = path.join(dataDir, 'app.sqlite');
  if (!(await exists(db))) return { db, present: false };
  const query = async sql => {
    const { stdout } = await run('sqlite3', [db, sql], { maxBuffer: 64 * 1024 * 1024 });
    return stdout;
  };
  // WAL 先落盘，否则行数偏少 —— 这是 PROTOCOL.md 点名的坑，不是可选项。
  await query('PRAGMA wal_checkpoint(TRUNCATE);');
  const tableList = (await query(".tables")).split(/\s+/u).filter(Boolean);
  const perTable = {};
  for (const table of tableList) {
    try {
      const out = await query(`SELECT count(*) FROM "${table}";`);
      perTable[table] = Number.parseInt(out.trim(), 10);
    } catch {
      perTable[table] = null;
    }
  }
  // 列名是 `entity` 不是 `entity_type`。按 `created_at` 分组才能区分种子批次与自建行。
  let records = null;
  if (tableList.includes('manus_records')) {
    const rows = (await query("SELECT entity, count(*) FROM manus_records GROUP BY entity;"))
      .trim().split('\n').filter(Boolean)
      .map(line => line.split('|'));
    records = Object.fromEntries(rows.map(([entity, count]) => [entity, Number.parseInt(count, 10)]));
  }
  // 占位串比例与选项集越界：都要真读 data 列。
  const placeholders = {};
  const optionViolations = [];
  if (tableList.includes('manus_records')) {
    const raw = (await query("SELECT entity, data FROM manus_records;")).split('\n').filter(Boolean);
    const perEntity = {};
    for (const line of raw) {
      const split = line.indexOf('|');
      if (split === -1) continue;
      const entity = line.slice(0, split);
      let data = null;
      try { data = JSON.parse(line.slice(split + 1)); } catch { continue; }
      const bucket = perEntity[entity] ??= { rows: 0, cells: 0, placeholderCells: 0, fields: {} };
      bucket.rows += 1;
      for (const [key, value] of Object.entries(data ?? {})) {
        if (value == null || typeof value === 'object') continue;
        bucket.cells += 1;
        const field = (bucket.fields[key] ??= { total: 0, placeholder: 0, empty: 0 });
        field.total += 1;
        if (String(value).trim() === '') field.empty += 1;
        if (isPlaceholder(value)) { bucket.placeholderCells += 1; field.placeholder += 1; }
        // 选项集越界：存的值不在该字段声明的闭值集里。
        const declared = fieldsByEntity?.[entity]?.[key];
        if (Array.isArray(declared) && declared.length > 0 && !declared.includes(String(value))) {
          optionViolations.push({ entity, field: key, value: String(value), declared });
        }
      }
    }
    for (const [entity, bucket] of Object.entries(perEntity)) {
      placeholders[entity] = {
        rows: bucket.rows,
        cells: bucket.cells,
        placeholderCells: bucket.placeholderCells,
        placeholderRatio: bucket.cells > 0
          ? Number((bucket.placeholderCells / bucket.cells).toFixed(4)) : 0,
        // 逐字段比例才有用：「每张卡的标题都是待补充」比「3% 的单元格是占位」severe 得多，
        // 而后者是前者被平均掉之后的样子。
        byField: Object.fromEntries(Object.entries(bucket.fields).map(([name, stat]) => [name, {
          ...stat,
          ratio: stat.total > 0 ? Number((stat.placeholder / stat.total).toFixed(4)) : 0,
          emptyRatio: stat.total > 0 ? Number((stat.empty / stat.total).toFixed(4)) : 0,
        }])),
      };
    }
  }
  return {
    db,
    present: true,
    walCheckpointed: true,
    tables: perTable,
    // 四个关键探针表。「表在但是空的」与「表根本不存在」在分数上是两件事：
    // 前者是声明了没用上，后者是连引擎都没接 —— R17 在 complex-saas-01 上量到的是前者。
    probes: {
      manus_trash: perTable.manus_trash ?? null,
      manus_autonumber_reservations: perTable.manus_autonumber_reservations ?? null,
      manus_audit: perTable.manus_audit ?? null,
      manus_outbox: perTable.manus_outbox ?? null,
    },
    recordsByEntity: records,
    placeholders,
    optionSetViolations: {
      total: optionViolations.length,
      rows: optionViolations.slice(0, 200),
    },
  };
}

// ---------------------------------------------------------------------------
// tRPC 探针：report / trash
//
// 这两个是「运行时有实现、契约里 0 声明」的可执行证据。R17 在 complex-saas-01 上
// 拿到的是 `manusDomain.trash` 四个角色**全部 DENY FORBIDDEN**、`manusDomain.report`
// 四个 id **全部 DENY BAD_REQUEST**。**DENY 不等于缺陷** —— 它可能是正确的越权拒绝。
// 所以这里只报响应形状，不判分：BAD_REQUEST 指向「没声明」，FORBIDDEN 指向「没授权」，
// 两者对 D6 的含义相反。
// R19 Lane F 实测补的第三处：**不带票据打过去，四个 id 全是 `401`，`code` 全是 `null`。**
// 这一列于是既不是 `BAD_REQUEST` 也不是 `FORBIDDEN`，而处方的整条判据（「BAD_REQUEST
// → 没声明 → D6 该条 0」「FORBIDDEN → 没授权 → 若本不该访问则 1」）**要的正是那两个
// 串**。401 把两者压成同一个值，于是 D5/D6 那一带填不出分来 —— 这是「采集器输出够不够
// 让处方填出分」这个问题上最实的一个「不够」。
//
// 修法是先走产品自己的 `manusDomain.evalSignIn` 拿服务端签发的票据（R18 Lane D 的探针
// 就是这么做的），再打业务端点，并把用到的身份印在输出里。拿不到票据时**不猜**：
// `authenticated: false` + `gaps` 点名，而不是把 401 当成一种业务裁决。
async function trpcProbes(baseUrl, reportIds, credentials) {
  if (!baseUrl) return null;
  const cookieJar = [];
  // 票据不在 cookie 里 —— `evalSignIn` 把它放在**响应体**（`result.data.json.session`），
  // 客户端把它当 bearer 带上。实测 `set-cookie` 一个都没有，所以只收 cookie 的探针
  // 永远拿不到身份，后续每一发都 401。
  let bearer = null;
  const headersFor = () => {
    const headers = { 'content-type': 'application/json' };
    if (cookieJar.length) headers.cookie = cookieJar.join('; ');
    if (bearer) headers.authorization = `Bearer ${bearer}`;
    return headers;
  };
  const absorbCookies = response => {
    const raw = typeof response.headers?.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [];
    for (const line of raw) {
      const pair = String(line).split(';')[0];
      if (pair && !cookieJar.includes(pair)) cookieJar.push(pair);
    }
  };
  const call = async (procedure, input, method = 'GET') => {
    const url = new URL(`/api/trpc/${procedure}`, baseUrl);
    if (method === 'GET' && input !== undefined) url.searchParams.set('input', JSON.stringify(input));
    try {
      const response = await fetch(url, method === 'GET'
        ? { headers: headersFor() }
        : { method: 'POST', headers: headersFor(), body: JSON.stringify(input ?? {}) });
      absorbCookies(response);
      const text = await response.text();
      let parsed = null;
      try { parsed = JSON.parse(text); } catch { /* 非 JSON 也是一种形状 */ }
      // 错误码有两层信封：superjson 把它包成 `error.json.data.code`，非 superjson
      // 是 `error.data.code`，批量调用是数组。三种都读 —— 读不到那个**字符串**
      // （`BAD_REQUEST` / `FORBIDDEN` / `UNAUTHORIZED`）处方就填不出分，而 httpStatus
      // 单独一个数字分不开「没声明」与「没授权」。
      const errNode = parsed?.error?.json ?? parsed?.error
        ?? parsed?.[0]?.error?.json ?? parsed?.[0]?.error ?? null;
      return {
        procedure,
        status: response.status,
        code: errNode?.data?.code ?? null,
        httpStatus: errNode?.data?.httpStatus ?? null,
        message: String(errNode?.message ?? '').slice(0, 300) || null,
        ok: response.ok,
        session: parsed?.result?.data?.json?.session ?? null,
        role: parsed?.result?.data?.json?.role ?? null,
      };
    } catch (error) {
      return { procedure, status: null, code: null, message: String(error?.message ?? error), ok: false };
    }
  };
  // 先拿票据。`identifier` / `passcode` 由 `preview` 的 `signIn` 那段吐出来，
  // 调用方从那里读，采集器不猜账号。
  // `evalSignIn` 是 tRPC **mutation**（`router.ts:603`），所以必须 POST，而且 body 是
  // `{ json: <input> }` 那个信封 —— GET 会拿 `405`，裸 body 会被 superjson 解析器拒掉。
  // 实测：GET → 405；POST 裸 body → 输入校验失败；POST + json 信封 → 200 + 票据。
  let signIn = null;
  if (credentials?.identifier && credentials?.passcode) {
    signIn = await call('manusDomain.evalSignIn', {
      json: { identifier: credentials.identifier, passcode: credentials.passcode },
    }, 'POST');
    if (signIn?.session) bearer = signIn.session;
  }
  const authenticated = Boolean(signIn?.ok) && (bearer != null || cookieJar.length > 0);
  const reports = [];
  for (const reportId of reportIds ?? []) {
    reports.push({
      reportId,
      ...await call('manusDomain.report', { reportId, year: 2026, month: 1 }),
    });
  }
  return {
    signIn: signIn
      ? { attempted: true, ok: signIn.ok, status: signIn.status, code: signIn.code, identity: credentials.identifier }
      : { attempted: false, ok: false, why: 'no --identity/--passcode given — probes ran with no session' },
    authenticated,
    trash: await call('manusDomain.trash'),
    reports,
    note: 'DENY 不等于缺陷：BAD_REQUEST 指向「契约没声明」，FORBIDDEN 指向「角色没授权」，'
      + '两者对 D6 的含义相反，判档看 SCORING-RECIPE.md。'
      + '**`authenticated: false` 时 401 既不是前者也不是后者**，那一列不能当业务裁决用。',
  };
}

// ---------------------------------------------------------------------------
// smoke：flow 结果、blocked、以及那个假 blocker 的分离
//
// R17 Lane C（`ff860498`）修的是**播种**侧的 `;sha256=`，不是 smoke 侧。smoke 侧
// 本来就没有这个缺陷：`mutationFileAttachment()` 走 `setInputFiles`，摘要由客户端算。
// 所以当一趟 smoke 在带必填 file 字段的实体上报 blocked 时，**先看种子行在不在**：
// 种子写不进去（`fixtures` 侧）与表单存不进去（产品侧）是两个缺陷，扣分位置不同。
//
// R19 Lane F 实测补的两处 —— 文件名与形状都猜错了，而**后果不是报错，是静悄悄的空**。
// `nocode smoke` 真正写的是 `.manus/smoke-report.json`（不是 `smoke.json`），而 flow
// 数组叫 `verdict.results[]`（`status` / `coverage` 也在 `verdict` 里，不在顶层）。
// Lane E 只验过「历史 criterion 表 → 历史分」，没跑过采集器对真产物，所以两处都没被
// 咬到。读不到时 `flows=[]` → `byStatus={}` → D1「某实体可创建/编辑」与 D8.2「核心
// 旅程与任务成功」**拿不到任何证据**，而 `gaps[]` 只印一句「no smoke.json」——
// 读的人会以为是自己忘了跑 smoke，而不是采集器找错了地方。两种拼法都认。
function smokeFacts(smoke, fieldProfileValue) {
  if (!smoke) return null;
  const body = smoke.verdict && typeof smoke.verdict === 'object' ? smoke.verdict : smoke;
  const flows = Array.isArray(body.results) ? body.results
    : Array.isArray(body.flows) ? body.flows
    : Array.isArray(smoke.flows) ? smoke.flows
    : [];
  const byStatus = {};
  for (const flow of flows) {
    const status = String(flow?.status ?? 'unknown');
    byStatus[status] = (byStatus[status] ?? 0) + 1;
  }
  const fileFieldEntities = new Set(
    (fieldProfileValue?.entitiesWithRequiredFileField ?? []).map(entry => entry.entity),
  );
  const suspect = flows.filter(flow => {
    if (flow?.status !== 'fail' && flow?.status !== 'blocked') return false;
    const blob = JSON.stringify(flow);
    const mentionsDigest = /SHA-?256|缺少 SHA|missingDigest|哈希/iu.test(blob);
    const onFileEntity = [...fileFieldEntities].some(entity => entity && blob.includes(entity));
    return mentionsDigest || onFileEntity;
  });
  return {
    status: body.status ?? smoke.status ?? null,
    coverage: body.coverage ?? smoke.coverage ?? null,
    flowCoverage: body.flowCoverage ?? null,
    // 读到的是哪一种拼法 —— 印出来，免得下一轮又在「空」和「找错地方」之间猜。
    shapeRead: Array.isArray(body.results) ? 'verdict.results[]'
      : Array.isArray(body.flows) ? 'verdict.flows[]'
      : Array.isArray(smoke.flows) ? 'flows[] (顶层)'
      : 'none',
    flowTotal: flows.length,
    byStatus,
    failed: flows.filter(flow => flow?.status === 'fail')
      .map(flow => ({
        name: flow.name ?? flow.id ?? `${flow.kind ?? '?'}:${flow.verb ?? '?'}:${flow.entity ?? '?'}`,
        why: flow.why ?? flow.finding ?? flow.evidence ?? null,
      })),
    // 这是坑本身，报出来而不是消化掉。
    smokeFileFieldTrap: {
      entitiesWithRequiredFileField: [...fileFieldEntities],
      suspectFlows: suspect.map(flow => flow.name ?? flow.id ?? null),
      verdict: suspect.length === 0
        ? 'clean：没有 flow 落在必填 file 字段上，blocked（若有）与这个坑无关'
        : '这些 flow 落在必填 file 字段上：去 sqlite 看该实体种子行数。'
          + '行数为 0 → 缺陷在 fixtures 播种侧（ff860498 修过，若仍为 0 是回归）；'
          + '行数正常 → smoke 侧的 setInputFiles 路径是好的，这是真实产品缺陷。',
      fixedBy: 'ff860498 (fixtures.mjs 播种侧；smoke 侧本来无缺陷)',
    },
  };
}

// ---------------------------------------------------------------------------
// 截图：路径 + MD5，以及 judge 的对比度统计
//
// MD5 是**跨轮可比性**的唯一便宜手段。R16 靠 `ImageChops` 逐张比出「变化只落在声明
// 所指的表面」，而 R13 那一轮的 `budget-variance.desktop.png` 是 A/B 逐字节相同的。
// 「逐字节相同」这个事实本身就否掉了一整类「我觉得它变好了」，所以它必须被记下来。
async function shotFacts(shotsDir) {
  if (!shotsDir) return null;
  let names = [];
  try {
    names = (await readdir(shotsDir)).filter(name => name.endsWith('.png')).sort();
  } catch {
    return { dir: shotsDir, present: false };
  }
  const shots = [];
  for (const name of names) {
    const file = path.join(shotsDir, name);
    const bytes = await readFile(file);
    shots.push({
      name,
      path: file,
      bytes: bytes.length,
      md5: createHash('md5').update(bytes).digest('hex'),
    });
  }
  return { dir: shotsDir, present: true, count: shots.length, shots };
}

// R19 Lane F 实测补的第四处：三个键名全猜错了，而**又是静悄悄的空**。
// `nocode judge` 真正写的是：findings 在 `view.findings[]`（不是 `view.issues[]`）、
// 顶层还有一份汇总 `judge.findings[]`；对比度与 200% 缩放在 **`judge.accessibility`**
// 底下（不是 `judge.contrast` / `judge.zoom200`）。实测（light-web）真值是
// `worstRatio 4.51 / belowAA 0 / textRunsMeasured 1500`、`zoom200.passed false`
// （`entity1-detail` 在 200% 下要横向滚），12 条 finding 分 `rawValue 4 / zoom 1 /
// blankColumn 4 / markers 3`。而按 Lane E 的键名读出来全是 `null` 与 `{}`。
//
// 这一处最值钱：处方里 D2「对比度可读」整条判据就是 `belowAA == 0 → 1`，D2「无横向
// 溢出」整条判据就是 `zoom200`。两条都是**自动**档（不是人工），却因为键名读不到而
// 只能写 Not verified —— 也就是把两条本该机器判的条目退回人工。三个键名都兼容读。
function contrastFacts(judge) {
  if (!judge) return null;
  const views = Array.isArray(judge.views) ? judge.views : [];
  const perView = views.flatMap(view => {
    const list = Array.isArray(view.findings) ? view.findings
      : Array.isArray(view.issues) ? view.issues
      : [];
    return list.map(issue => ({
      ...issue,
      viewId: view.viewId ?? view.id ?? null,
      viewport: view.viewport ?? null,
    }));
  });
  // 顶层那份是去重后的汇总；两份都在时以逐视图那份为主，顶层作为总数核对。
  const topLevel = Array.isArray(judge.findings) ? judge.findings : [];
  const findings = perView.length > 0 ? perView : topLevel;
  const bySeverity = {};
  for (const finding of findings) {
    const key = String(finding?.severity ?? 'unknown');
    bySeverity[key] = (bySeverity[key] ?? 0) + 1;
  }
  const access = judge.accessibility ?? {};
  const contrast = access.contrast ?? judge.contrast ?? {};
  return {
    score: judge.score ?? null,
    coverage: judge.coverage ?? null,
    disqualifying: Array.isArray(judge.disqualifying) ? judge.disqualifying : [],
    byDimension: judge.byDimension ?? null,
    contrast: {
      worstRatio: contrast.worstRatio ?? null,
      belowAA: contrast.belowAA ?? null,
      textRuns: contrast.textRunsMeasured ?? contrast.textRuns ?? contrast.runs ?? null,
      worstAt: contrast.worstAt ?? null,
    },
    zoom200: access.zoom200 ?? judge.zoom200 ?? null,
    findingTotal: findings.length,
    findingTotalTopLevel: topLevel.length,
    shapeRead: perView.length > 0
      ? (Array.isArray(views[0]?.findings) ? 'views[].findings[]' : 'views[].issues[]')
      : (topLevel.length > 0 ? 'findings[] (顶层)' : 'none'),
    bySeverity,
    findings: findings.slice(0, 100),
  };
}

// ---------------------------------------------------------------------------

async function main() {
  const appRoot = arg('--app');
  const instance = arg('--instance', null);
  if (!appRoot) {
    process.stderr.write('usage: node bench/score-evidence.mjs --app <root> --instance <id>'
      + ' [--url <base>] [--data-dir <dir>] [--shots <dir>] [--smoke <f>] [--judge <f>]'
      + ' [--dom-probe <f>] [--identity <email> --passcode <s>] [--out <f>]\n');
    process.exit(2);
  }
  const baseUrl = arg('--url', null);
  const dataDir = arg('--data-dir', null);
  const generated = path.join(appRoot, 'generated-app');
  const shotsDir = arg('--shots', null);
  const gaps = [];

  // 契约优先读 `client/src/contract.ts`（浏览器真正持有的那份），拿不到再退到
  // 服务端声明。这个顺序不能反：R13 在 internal-admin 上量到 `optionCategories`
  // 在 domain-plan.json 里是 0、在 contract.ts 里是 6 —— 声明到了浏览器但没被消费。
  // 两份都读、都报，差集本身就是「写了但漏在管道」的证据。
  const contractTsPath = path.join(generated, 'client/src/contract.ts');
  const contractTs = await readFile(contractTsPath, 'utf8').catch(() => null);
  if (!contractTs) gaps.push(`no contract.ts at ${contractTsPath}`);
  const serverDefPath = path.join(generated, 'industry/final-app-definition.json');
  const serverDef = await readJson(serverDefPath)
    ?? await readJson(path.join(generated, 'industry/domain-plan.json'));
  if (!serverDef) gaps.push('no final-app-definition.json / domain-plan.json');

  const profile = fieldProfile(serverDef);
  const routes = routesFromContract(serverDef);
  if (routes.length === 0) gaps.push('contract declares no views — route probe has nothing to walk');

  const fieldsByEntity = Object.fromEntries(
    (profile.perEntity ?? []).map(entry => [entry.name, entry.optionSets]),
  );

  // 两种拼法都试：`nocode smoke` 写 `.manus/smoke-report.json`，旧口径是 `smoke.json`。
  const smokePath = arg('--smoke', null);
  const smoke = smokePath
    ? await readJson(smokePath)
    : (await readJson(path.join(generated, '.manus/smoke-report.json'))
      ?? await readJson(path.join(generated, '.manus/smoke.json')));
  if (!smoke) {
    gaps.push('no .manus/smoke-report.json (nor legacy smoke.json) — flow results unavailable;'
      + ' run `nocode smoke <root> --url <url>` first');
  }
  const judge = await readJson(arg('--judge', path.join(generated, '.manus/visual-judge.json')));
  if (!judge) gaps.push('no visual-judge.json — contrast/overflow stats unavailable');
  if (!baseUrl) gaps.push('no --url — route 404 markers and tRPC probes skipped (a live preview is required)');
  if (!dataDir) gaps.push('no --data-dir — sqlite row counts, placeholder ratios and option-set violations skipped');
  if (!shotsDir) gaps.push('no --shots — screenshot MD5s skipped');

  // 真浏览器 innerText 的逐条量（`[{path,textLen,head}]`，必须含
  // `/zzz-nope-r18e-probe` 作对照）。SPA 上这是唯一能分辨路由存在性的口径。
  const domProbe = await readJson(arg('--dom-probe', null));
  if (!domProbe) {
    gaps.push('no --dom-probe — 路由存在性只有服务端正文口径，而它在 `nocode preview`'
      + '（Vite dev server）上对任何路径返回同一份空壳；见 routeProbe.fallbackBaseline.usability');
  }
  const credentials = {
    identifier: arg('--identity', null),
    passcode: arg('--passcode', null),
  };
  if (!credentials.identifier || !credentials.passcode) {
    gaps.push('no --identity/--passcode — tRPC 探针不带票据，report/trash 会回 401，'
      + '而 401 既不是 BAD_REQUEST（没声明）也不是 FORBIDDEN（没授权）：那一列填不出 D5/D6 的分');
  }

  const reportIds = Array.isArray(serverDef?.app?.reports)
    ? serverDef.app.reports.map(report => report?.id ?? report?.reportId).filter(Boolean)
    // 契约一个都没声明时，仍然探一批常见 id：拿到 BAD_REQUEST 才能证明「引擎在、
    // 声明不在」，而空数组什么都证明不了。
    : ['monthly-revenue', 'annual-revenue', 'profit', 'debt'];

  const evidence = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    instance,
    appRoot,
    inputs: {
      contractTs: contractTs ? contractTsPath : null,
      serverDefinition: serverDef ? serverDefPath : null,
      baseUrl, dataDir, shotsDir,
    },
    // 缺证据不是缺陷。这个数组存在的意义就是让读者看见哪些 criterion 这一轮只能
    // 标 `unverified`，而不是被静默地读成 0。
    gaps,
    traps: [
      'SPA fallback：任何路径都返 200。routes[].has404 看的是正文标记与空壳同长，'
        + '状态码那一列只是对照，不参与判定。',
      'smoke file 字段：ff860498 修的是 fixtures 播种侧的 `;sha256=`，smoke 侧'
        + '（setInputFiles + 客户端算摘要）本来无缺陷。见 smoke.smokeFileFieldTrap。',
      'sqlite：读前已 `PRAGMA wal_checkpoint(TRUNCATE)`；列名是 `entity`。',
      'pack 视图键是 `type` 不是 `kind`：routes[].strayKindKeyPresent 标出写错的那些，'
        + '它们的声明从未生效。',
    ],
    entities: profile,
    declarations: {
      contractTs: declarationCounts(contractTs),
      serverDefinition: declarationCounts(serverDef ? JSON.stringify(serverDef) : null),
      note: '两份都读：contract.ts 是浏览器持有的，serverDefinition 是服务端声明的。'
        + '差集就是「声明了但没送到消费端」——R13 在 internal-admin 上的 optionCategories 6 vs 0。',
    },
    views: { total: routes.length, declared: routes },
    routeProbe: await probeRoutes(baseUrl, routes, domProbe),
    sqlite: await sqliteFacts(dataDir, fieldsByEntity),
    trpc: await trpcProbes(baseUrl, reportIds, credentials),
    smoke: smokeFacts(smoke, profile),
    shots: await shotFacts(shotsDir),
    visual: contrastFacts(judge),
  };

  const out = arg('--out', null);
  const text = `${JSON.stringify(evidence, null, 2)}\n`;
  if (out) {
    const { writeFile } = await import('node:fs/promises');
    await writeFile(out, text);
    process.stderr.write(`evidence → ${out}\n`);
  } else {
    process.stdout.write(text);
  }
  // 采集器**永远 exit 0**：它报告事实，不下判决。一个会因为产物差而失败的采集器
  // 会在最需要证据的那一轮拒绝提供证据。
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    process.stderr.write(`score-evidence failed: ${error?.stack ?? error}\n`);
    process.exit(1);
  });
}

export { bodyLooksMissing, declarationCounts, fieldProfile, isPlaceholder, routesFromContract, smokeFacts };
