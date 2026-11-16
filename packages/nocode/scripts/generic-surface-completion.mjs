// Complete the small, mechanical part of a generated product that the request already
// committed us to: every readable prompt-owned entity gets a page, and every CRUD verb the server
// grants on such an entity gets a drawable control. This is intentionally narrower than
// "make every entity editable". Pack supplements are allowed to remain reference data and
// their action subsets remain a product decision.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { canonicalKindFor, viewEntities } from './archetype-map.mjs';
import { capabilityGaps, grantedVerbsFor } from './capability-coverage.mjs';
import { capabilitiesOf } from './render-capabilities.mjs';

function provenanceMap(provenance) {
  return provenance instanceof Map
    ? provenance
    : new Map(Object.entries(provenance ?? {}));
}

function asciiViewStem(entityName) {
  const separated = String(entityName ?? '')
    .replace(/([a-z0-9])([A-Z])/gu, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/gu, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '');
  return separated || 'entity';
}

function uniqueManagementId(entityName, taken) {
  const base = `${asciiViewStem(entityName)}-management`;
  let candidate = base;
  let suffix = 2;
  while (taken.has(candidate)) candidate = `${base}-${suffix++}`;
  taken.add(candidate);
  return candidate;
}

// 「管理」这个词,按**产品说的语言**选,而不是按标签里恰好有没有汉字。
//
// 这一行原先只有两条分支:标签含汉字就后缀「管理」,否则一律拼英文 `Management`。
// 于是一个 locale 为 `ar-SA`、标签是 `المواقع` 的产品,导航上出现「المواقع Management」——
// 阿拉伯语产品名里嵌一个英文词,而每一道静态门都是绿的。实测于一次真实生成:两个由这个
// 函数补出来的视图都是这个形状。
//
// 词表与渲染器 `pick()` 的那 13 个 locale 同一套;位置也跟着语言走 —— 阿拉伯语、
// 罗曼语族与印尼语把「管理」放在前面(`إدارة المواقع`),中日韩土放在后面(`位置管理`)。
// 认不出的语言退回英文,那是这个函数一直以来的行为,不是新增的猜测。
const MANAGEMENT_WORD = new Map([
  ['zh', { word: '管理', prefix: false }],
  ['ja', { word: '管理', prefix: false }],
  ['ko', { word: '관리', prefix: false }],
  ['tr', { word: 'Yönetimi', prefix: false }],
  ['en', { word: 'Management', prefix: false }],
  ['ar', { word: 'إدارة', prefix: true }],
  ['he', { word: 'ניהול', prefix: true }],
  ['pt', { word: 'Gestão de', prefix: true }],
  ['es', { word: 'Gestión de', prefix: true }],
  ['fr', { word: 'Gestion des', prefix: true }],
  ['it', { word: 'Gestione', prefix: true }],
  ['id', { word: 'Manajemen', prefix: true }],
  ['de', { word: 'Verwaltung', prefix: true }],
]);

// `locale` 缺席时**不能**直接退英文:契约不带 locale 是常态,而旧行为是按标签自己的字符集
// 判断(含汉字就后缀「管理」)。改成一律英文会把一个中文产品的「服务请求管理」变成
// 「服务请求 Management」—— 这次就是这么破的,而我自己那条「老路径一字不变」的守门测试
// 传了 locale,恰好绕过了这一格。所以认不出语言时,把判断交还给标签。
export function managementWordFor(locale, label) {
  const tag = String(locale ?? '').trim().toLowerCase();
  const known = tag
    ? MANAGEMENT_WORD.get(tag) ?? MANAGEMENT_WORD.get(tag.split(/[-_]/u)[0])
    : undefined;
  if (known) return known;
  // 标签里有中日韩字就跟着它走,那是这个函数一直以来的兜底。
  return /[\u3400-\u9fff]/u.test(String(label ?? ''))
    ? MANAGEMENT_WORD.get('zh')
    : MANAGEMENT_WORD.get('en');
}

function managementTitle(label, locale) {
  const title = String(label ?? '').trim() || '记录';
  const { word, prefix } = managementWordFor(locale, title);
  // 标签自己已经带了那个词就不再叠一遍 —— 「位置管理管理」和「إدارة إدارة المواقع」同样糟。
  if (title === word || title.startsWith(`${word} `) || title.endsWith(word)) return title;
  if (/管理$/u.test(title) || /\bmanagement$/iu.test(title)) return title;
  return prefix ? `${word} ${title}` : `${title}${/[\u3400-\u9fff\uac00-\ud7af]/u.test(word) ? '' : ' '}${word}`;
}

function drawableView(contract, entityName, actions) {
  const audience = contract?.audience === 'toc' ? 'toc' : 'tob';
  const views = contract?.app?.views ?? [];
  const eligible = views.filter(view => {
    if (!viewEntities(view).includes(entityName)) return false;
    const kind = canonicalKindFor(view, contract);
    const mutations = capabilitiesOf(kind, audience, view).mutations ?? [];
    return actions.every(action => mutations.includes(action));
  });
  // List and Detail are the least surprising homes for generic CRUD. Keep source order
  // inside each class so the same contract always produces the same extension.
  return eligible.sort((left, right) => {
    const rank = view => ({ List: 0, Detail: 1 }[canonicalKindFor(view, contract)] ?? 2);
    return rank(left) - rank(right);
  })[0] ?? null;
}

/**
 * Return the single `forge extend` payload needed to close generic surface gaps, or null.
 * Pure and exported so the policy is testable without generating an app.
 */
export function genericSurfaceExtension(contract, provenance) {
  const askedFor = provenanceMap(provenance);
  const gaps = capabilityGaps(contract, { audience: contract?.audience ?? 'tob', provenance: askedFor });
  const entities = new Map((contract?.app?.entities ?? []).map(entity => [entity.name, entity]));
  const taken = new Set((contract?.app?.views ?? []).map(view => view.id));
  const views = [];
  const navigation = [];
  const added = new Map();
  const report = { addedViews: [], amendedViews: [] };

  const addManagementView = (entityName, reason, granted) => {
    if (added.has(entityName)) return added.get(entityName);
    const entity = entities.get(entityName) ?? { name: entityName, label: entityName };
    const id = uniqueManagementId(entityName, taken);
    const title = managementTitle(entity.label ?? entityName, contract?.app?.locale ?? contract?.locale);
    views.push({
      id,
      type: 'EntityList',
      title,
      entity: entityName,
      ...(granted.length > 0 ? { actions: granted } : {}),
    });
    navigation.push({ label: title, view: id });
    added.set(entityName, id);
    report.addedViews.push({ entity: entityName, view: id, reason });
    return id;
  };

  for (const gap of gaps.unbuilt ?? []) {
    if (askedFor.get(gap.entity) !== 'prompt') continue;
    // Coordinated apps can share a schema while exposing different roles. A list nobody
    // may read is not a usable completion; keep the diagnostic and the grants intact.
    if (grantedVerbsFor(contract, gap.entity, ['read']).length === 0) continue;
    addManagementView(gap.entity, 'unbuilt', gap.granted ?? []);
  }

  for (const gap of gaps.unsurfaced ?? []) {
    if (askedFor.get(gap.entity) !== 'prompt' || added.has(gap.entity)) continue;
    if (grantedVerbsFor(contract, gap.entity, ['read']).length === 0) continue;
    const missing = gap.unsurfaced ?? [];
    const target = drawableView(contract, gap.entity, missing);
    if (target) {
      views.push({ id: target.id, actions: missing });
      report.amendedViews.push({ entity: gap.entity, view: target.id, actions: missing });
    } else {
      addManagementView(gap.entity, 'undrawable-actions', gap.granted ?? missing);
    }
  }

  if (views.length === 0) return null;
  return {
    payload: {
      views,
      ...(navigation.length > 0 ? { navigation } : {}),
    },
    report: {
      ...(report.addedViews.length > 0 ? { addedViews: report.addedViews } : {}),
      ...(report.amendedViews.length > 0 ? { amendedViews: report.amendedViews } : {}),
    },
  };
}

export async function readRequestProvenance(root, appRoot) {
  for (const candidate of [
    path.join(root, 'forge', 'brief.json'),
    path.join(appRoot, '..', 'forge', 'brief.json'),
    path.join(appRoot, 'forge', 'brief.json'),
  ]) {
    try {
      const brief = JSON.parse(await readFile(candidate, 'utf8'));
      const entities = brief?.domain?.entities;
      if (!Array.isArray(entities)) continue;
      return new Map(entities
        .filter(entity => entity?.name && entity?.provenance)
        .map(entity => [entity.name, entity.provenance]));
    } catch {
      // Try the next supported root layout.
    }
  }
  return new Map();
}

export async function completeGenericSurfaces(root, appRoot, {
  runForge, parseForgeJson, onProgress,
}) {
  const contract = await readFile(
    path.join(appRoot, 'industry/final-app-definition.json'), 'utf8',
  ).then(JSON.parse);
  const provenance = await readRequestProvenance(root, appRoot);
  const completion = genericSurfaceExtension(contract, provenance);
  if (!completion) return null;

  const count = completion.report.addedViews?.length ?? 0;
  const amended = completion.report.amendedViews?.length ?? 0;
  onProgress?.(`completing prompt-owned CRUD surfaces: ${count} page(s), ${amended} action set(s)`);
  const run = await runForge(['extend', appRoot, '--stdin'], {
    input: JSON.stringify(completion.payload),
  });
  const result = parseForgeJson(run.stdout);
  if (run.code !== 0 || !result || result.status !== 'ok') {
    return {
      status: 'blocked',
      stage: 'generic-surface-completion',
      report: completion.report,
      forgeResult: result,
      stderr: run.stderr.slice(0, 4000) || undefined,
    };
  }
  return { status: 'ok', ...completion.report, forgeResult: result };
}
