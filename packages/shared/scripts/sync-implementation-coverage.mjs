import { createHash } from "node:crypto";
import { access, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function stableContractValue(value) {
  if (Array.isArray(value)) return value.map(stableContractValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value).sort().map(key => [key, stableContractValue(value[key])]),
  );
}

export function contractSha256(contract) {
  return createHash("sha256")
    .update(JSON.stringify(stableContractValue(contract)))
    .digest("hex");
}

function idOf(value, fallback) {
  return value?.id ?? value?.name ?? value?.label ?? fallback;
}

function collectionEntries(value) {
  if (Array.isArray(value)) return value.map((item, index) => [idOf(item, String(index)), item]);
  return Object.entries(value ?? {});
}

function uniqueStrings(values) {
  return [...new Set(values.flat(Infinity).filter(value => typeof value === "string" && value.length > 0))];
}

function scalarStrings(value) {
  if (Array.isArray(value)) return value.flatMap(scalarStrings);
  if (!value || typeof value !== "object") return typeof value === "string" ? [value] : [];
  return Object.values(value).flatMap(scalarStrings);
}

function optionValue(option) {
  return typeof option === "string" ? option : option?.value ?? option?.label;
}

function referencedViewIds(value) {
  if (Array.isArray(value)) return value.flatMap(referencedViewIds);
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) =>
    ["targetView", "view", "viewId"].includes(key) && typeof child === "string"
      ? [child]
      : referencedViewIds(child));
}

function reachableViews(app) {
  const views = (app.views ?? []).filter(view => typeof view?.id === "string");
  const byId = new Map(views.map(view => [view.id, view]));
  const seeds = uniqueStrings([
    ...(app.navigation ?? []).map(item => item?.view ?? item?.viewId),
    ...referencedViewIds(app.actions ?? []),
  ]);
  if (seeds.length === 0 && views[0]?.id) seeds.push(views[0].id);
  const reachable = new Set();
  const queue = [...seeds];
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id || reachable.has(id) || !byId.has(id)) continue;
    reachable.add(id);
    for (const target of referencedViewIds(byId.get(id))) {
      if (!reachable.has(target)) queue.push(target);
    }
  }
  return views.filter(view => reachable.has(view.id));
}

function requirement(key, kind, label, requiredSurfaces, contractAnchors, existingByKey) {
  const previous = existingByKey.get(key);
  return {
    key,
    kind,
    label,
    requiredSurfaces,
    contractAnchors: uniqueStrings(contractAnchors),
    evidence: previous?.evidence ?? {},
  };
}

// 一个语言标签在需求原文里出现的说法:「巴西葡萄牙语」「pt-BR」「Português」都指同一门。
const LANGUAGE_NAMES = {
  zh: ['中文', '简体中文', 'Chinese', '汉语'], en: ['英文', '英语', 'English'], pt: ['葡萄牙语', '葡语', '巴西葡萄牙语', 'Português', 'Portuguese'],
  es: ['西班牙语', 'Español', 'Spanish'], ar: ['阿拉伯语', 'Arabic'], tr: ['土耳其语', 'Turkish', 'Türkçe'], fr: ['法语', 'Français', 'French'],
  de: ['德语', 'Deutsch', 'German'], ja: ['日语', '日本語', 'Japanese'], ko: ['韩语', '한국어', 'Korean'], ru: ['俄语', 'Russian'], it: ['意大利语', 'Italiano', 'Italian'],
  vi: ['越南语', 'Vietnamese'], th: ['泰语', 'Thai'], id: ['印尼语', 'Indonesian'], pl: ['波兰语', 'Polish'], nl: ['荷兰语', 'Dutch'], hi: ['印地语', 'Hindi'],
};
export function LANGUAGE_WORDS(tag) {
  const base = String(tag ?? '').toLowerCase().split(/[-_]/u)[0];
  return ['语言', 'idioma', 'language', ...(LANGUAGE_NAMES[base] ?? [])];
}

export function createImplementationCoverageManifest(contract, options = {}) {
  const app = contract?.app ?? {};
  const template = options.template ?? "web-db-user";
  const persistent = template === "web-db-user";
  const runtimeAuthority = options.runtimeAuthority ?? options.existing?.runtimeAuthority ?? "server";
  const dataSurfaces = persistent ? ["server", "test"] : ["client"];
  const actionSurfaces = persistent && runtimeAuthority === "supabase-rls"
    ? ["client", "test"]
    : dataSurfaces;
  const existingByKey = new Map(
    (options.existing?.requirements ?? []).map(item => [item.key, item]),
  );
  const requirements = [];
  const add = (key, kind, label, surfaces, anchors = [label]) => {
    requirements.push(requirement(key, kind, label, surfaces, anchors, existingByKey));
  };

  if (app.auth?.enabled) {
    add(
      "auth:primary",
      "auth",
      "primary",
      dataSurfaces,
      ["loginRequired", ...(app.auth.providers ?? [])],
    );
  }
  // 「一期支持中文与巴西葡萄牙语」这类需求,产品是靠 `languages` + `translations` 兑现的,
  // 而契约键里没有任何一格说得出它:映射器只剩下 `view:dashboard` 可挑,于是 scaffold 报
  // REQUIREMENT_DOMAIN_GAP,而唯一的出路是编一个假的「界面语言」字段。发一个键出来。
  for (const tag of Object.keys(app.translations ?? {})) {
    add(`localization:${tag}`, "localization", tag, dataSurfaces, [tag, ...LANGUAGE_WORDS(tag)]);
  }
  for (const entity of app.entities ?? []) {
    if (!entity?.name) continue;
    add(`entity:${entity.name}`, "entity", entity.name, dataSurfaces);
    for (const field of entity.fields ?? []) {
      if (!field?.name) continue;
      add(
        `field:${entity.name}.${field.name}`,
        "field",
        field.name,
        dataSurfaces,
        [field.name, field.type],
      );
      if (field.type === "status" && (field.options?.length || field.transitions?.length)) {
        add(
          `state-flow:${entity.name}.${field.name}`,
          "state-flow",
          field.name,
          dataSurfaces,
          [
            field.name,
            ...(field.options ?? []).map(optionValue),
            ...(field.transitions ?? []).flatMap(transition => [
              ...(Array.isArray(transition.from) ? transition.from : [transition.from]),
              transition.to,
            ]),
          ],
        );
      }
    }
  }
  for (const relation of app.relationships ?? []) {
    const label = idOf(
      relation,
      `${relation.sourceEntity}.${relation.sourceField}->${relation.targetEntity}`,
    );
    add(
      `relationship:${label}`,
      "relationship",
      label,
      dataSurfaces,
      [label, relation.sourceEntity, relation.sourceField, relation.targetEntity],
    );
  }
  // 视图自己声明的 CRUD 动词也是一次交互，也该有一个契约键。
  //
  // 在这之前 `action:` 键只从 `app.actions` 里出。而 `REQUIREMENT_INTERACTION_GAP` 要的正是
  // 一个 `action:` 或 `workflow:` 键，于是一句最普通的「添加产品：用户进入产品添加页面…
  // 点击添加图标按钮保存产品」——分类为 `action-workflow`，绑到 `view:product-form` 和
  // `entity:Product` 上——找不到任何可映射的键，**直接阻断 scaffold**：
  //
  //   REQUIREMENT_INTERACTION_GAP: explicit PRD leaf prompt-bf5359f9cb72 needs an
  //   action:* or workflow:* contract mapping
  //
  // 而那个视图明明写着 `actions: ["create"]`，服务端也实现了它，页面上真的有那个按钮。
  // 缺的从来不是能力，是这张表里没有它的名字。
  //
  // 唯一的出路曾经是去 payload 顶层补一个 `{id, entity, type:"create_record"}` 动作，
  // 而 `customActionsFor` 用 `!CRUD_VERB_ACTION_TYPES.has(action.type)` **有意不画它**
  // ——视图自己的 create 控件就是它的界面。于是作者被逼着声明一个渲染器保证不会画的东西，
  // 换来 `semantic-proof` 一条「named action X is not offered by a related view」，
  // 再由 `judge --business` 判成 disqualified。一条闸门制造出来的死声明。
  //
  // 键名按 `<Entity>.<verb>` 而不是裸动词：一个产品可以有六个实体各自可创建，
  // 而 `REQUIREMENT_SOURCE_COLLAPSE` 要求不同叶子的非视图键签名各不相同。
  const crudVerbs = new Set(["create", "update", "delete"]);
  const seenCrudKeys = new Set();
  for (const view of app.views ?? []) {
    const entityName = view?.entity;
    if (!entityName || !Array.isArray(view?.actions)) continue;
    for (const verb of view.actions) {
      const name = String(verb ?? "").toLowerCase();
      if (!crudVerbs.has(name)) continue;
      const key = `action:${entityName}.${name}`;
      if (seenCrudKeys.has(key)) continue;
      seenCrudKeys.add(key);
      add(key, "action", `${entityName}.${name}`, actionSurfaces, [entityName, name]);
    }
  }
  for (const action of app.actions ?? []) {
    const label = idOf(action);
    if (label) {
      const anchors = action.type === "update_status"
        ? [action.entity, action.statusField, action.statusValue]
        : [label, ...scalarStrings(action)];
      add(`action:${label}`, "action", label, actionSurfaces, anchors);
    }
  }
  for (const query of app.queries ?? []) {
    const label = idOf(query);
    if (label) add(`query:${label}`, "query", label, dataSurfaces, [label, ...scalarStrings(query)]);
  }
  for (const [roleId, role] of collectionEntries(app.roles?.roles ?? app.roles?.items)) {
    add(`role:${roleId}`, "role", roleId, dataSurfaces, [roleId, ...scalarStrings(role)]);
  }
  for (const [group, rules] of Object.entries(app.rules ?? {})) {
    for (const [ruleId, rule] of collectionEntries(rules)) {
      add(
        `rule:${group}.${ruleId}`,
        "rule",
        ruleId,
        dataSurfaces,
        [ruleId, ...scalarStrings(rule)],
      );
    }
  }
  for (const workflow of app.workflows ?? []) {
    const label = idOf(workflow);
    if (label) add(`workflow:${label}`, "workflow", label, dataSurfaces, [label, ...scalarStrings(workflow)]);
  }
  for (const view of reachableViews(app)) {
    if (view?.id) {
      add(
        `view:${view.id}`,
        "view",
        view.id,
        ["client", "test"],
        [view.id, view.type, view.entity],
      );
    }
  }
  for (const [index, item] of (app.navigation ?? []).entries()) {
    const label = item.view ?? item.viewId ?? item.label ?? String(index);
    add(
      `navigation:${label}`,
      "navigation",
      label,
      ["client", "test"],
      [label, item.label, item.view, item.viewId],
    );
  }

  return {
    schemaVersion: 1,
    template,
    runtimeAuthority,
    contractSha256: contractSha256(contract),
    requirements: requirements.sort((left, right) => left.key.localeCompare(right.key)),
  };
}

function safeEvidencePath(root, relativePath) {
  if (typeof relativePath !== "string" || path.isAbsolute(relativePath)) {
    throw new Error(`Invalid implementation evidence path: ${relativePath}`);
  }
  const absoluteRoot = path.resolve(root);
  const absolutePath = path.resolve(absoluteRoot, relativePath);
  if (absolutePath !== absoluteRoot && !absolutePath.startsWith(`${absoluteRoot}${path.sep}`)) {
    throw new Error(`Implementation evidence escapes app root: ${relativePath}`);
  }
  return absolutePath;
}

const EVIDENCE_SOURCE_EXTENSION = /\.(?:css|js|jsx|mjs|sql|ts|tsx)$/u;
const TEST_SOURCE_PATH = /(?:^|\/)(?:__tests__|tests?)(?:\/|$)|\.(?:test|spec)\.[cm]?[jt]sx?$/u;
const IGNORED_EVIDENCE_DIRECTORIES = new Set([".git", "dist", "industry", "node_modules"]);
const EVIDENCE_ONLY_SOURCE_PATH =
  /(?:^|\/)(?:contract[-_.]?compatibility|implementation[-_.]?evidence)(?:\.|\/|$)/iu;

function evidenceSurface(relativePath) {
  const normalized = relativePath.split(path.sep).join("/");
  if (TEST_SOURCE_PATH.test(normalized)) return "test";
  if (normalized.startsWith("client/src/manus-business-components/")) return undefined;
  if (normalized.startsWith("client/src/")) return "client";
  if (
    normalized.startsWith("server/") ||
    normalized.startsWith("shared/") ||
    normalized.startsWith("drizzle/")
  ) return "server";
  return undefined;
}

async function collectEvidenceSources(root) {
  const sources = [];
  const visit = async directory => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.isDirectory() && IGNORED_EVIDENCE_DIRECTORIES.has(entry.name)) continue;
      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(absolutePath);
        continue;
      }
      if (!EVIDENCE_SOURCE_EXTENSION.test(entry.name)) continue;
      const relativePath = path.relative(root, absolutePath);
      const normalizedPath = relativePath.split(path.sep).join("/");
      if (EVIDENCE_ONLY_SOURCE_PATH.test(normalizedPath)) {
        throw new Error(`Evidence-only compatibility source is not implementation: ${normalizedPath}`);
      }
      const surface = evidenceSurface(relativePath);
      if (!surface) continue;
      sources.push({
        path: relativePath.split(path.sep).join("/"),
        surface,
        source: await readFile(absolutePath, "utf8"),
      });
    }
  };
  await visit(root);
  return sources.sort((left, right) => left.path.localeCompare(right.path));
}

function sourceContainsAnchor(source, anchor) {
  if (source.includes(anchor)) return true;
  const escaped = JSON.stringify(anchor).slice(1, -1);
  return escaped !== anchor && source.includes(escaped);
}

function anchorsForSurface(requirement, surface) {
  if (surface === "test" && ["view", "navigation"].includes(requirement.kind)) {
    return [requirement.label];
  }
  return requirement.contractAnchors;
}

function discoverSurfaceEvidence(requirement, surface, sources) {
  const remaining = new Set(anchorsForSurface(requirement, surface));
  const available = sources.filter(source => source.surface === surface);
  const selected = [];
  while (remaining.size > 0) {
    const ranked = available
      .map(source => ({
        source,
        anchors: [...remaining].filter(anchor => sourceContainsAnchor(source.source, anchor)),
      }))
      .filter(candidate => candidate.anchors.length > 0)
      .sort((left, right) =>
        right.anchors.length - left.anchors.length || left.source.path.localeCompare(right.source.path));
    const best = ranked[0];
    if (!best) break;
    selected.push({ path: best.source.path, contains: best.anchors });
    for (const anchor of best.anchors) remaining.delete(anchor);
    available.splice(available.indexOf(best.source), 1);
  }
  return selected;
}

export async function discoverImplementationEvidence({ root, manifest }) {
  const sources = await collectEvidenceSources(root);
  const discovered = JSON.parse(JSON.stringify(manifest));
  for (const requirement of discovered.requirements ?? []) {
    requirement.evidence ??= {};
    for (const surface of requirement.requiredSurfaces ?? []) {
      const evidence = discoverSurfaceEvidence(requirement, surface, sources);
      if (evidence.length > 0) requirement.evidence[surface] = evidence;
    }
  }
  return discovered;
}

export async function verifyImplementationCoverage({ root, contract, manifest }) {
  const expectedHash = contractSha256(contract);
  if (manifest?.contractSha256 !== expectedHash) {
    throw new Error("Implementation coverage contract hash does not match final-app-definition.json");
  }
  const expected = createImplementationCoverageManifest(contract, {
    template: manifest.template,
    runtimeAuthority: manifest.runtimeAuthority,
  });
  const expectedByKey = new Map(expected.requirements.map(item => [item.key, item]));
  const actualByKey = new Map((manifest.requirements ?? []).map(item => [item.key, item]));
  const missingKeys = [...expectedByKey.keys()].filter(key => !actualByKey.has(key));
  const staleKeys = [...actualByKey.keys()].filter(key => !expectedByKey.has(key));
  if (missingKeys.length || staleKeys.length) {
    throw new Error(
      `Implementation coverage requirements are stale; missing: ${missingKeys.join(", ") || "none"}; stale: ${staleKeys.join(", ") || "none"}`,
    );
  }

  // Throwing on the first missing anchor costs one full finalize round per label:
  // an app with nine navigation entries needed nine runs to learn nine strings.
  // Collect every anchor first so one repair phase can close them all.
  let verifiedEvidence = 0;
  const problems = [];
  for (const [key, expectedRequirement] of expectedByKey) {
    const actual = actualByKey.get(key);
    for (const surface of expectedRequirement.requiredSurfaces) {
      const evidence = actual?.evidence?.[surface];
      if (!Array.isArray(evidence) || evidence.length === 0) {
        problems.push(`Missing implementation evidence for ${key} on ${surface}`);
        continue;
      }
      const readable = [];
      for (const item of evidence) {
        const absolutePath = safeEvidencePath(root, item.path);
        try {
          await access(absolutePath);
        } catch {
          problems.push(`Missing implementation evidence file for ${key}: ${item.path}`);
          continue;
        }
        const anchors = Array.isArray(item.contains) ? item.contains.filter(Boolean) : [];
        if (anchors.length === 0) {
          problems.push(`Implementation evidence for ${key} must declare contains anchors`);
          continue;
        }
        const source = await readFile(absolutePath, "utf8");
        readable.push(source);
        for (const anchor of anchors) {
          if (!sourceContainsAnchor(source, anchor)) {
            problems.push(`Implementation evidence anchor ${anchor} for ${key} is missing from ${item.path}`);
          }
        }
        verifiedEvidence += 1;
      }
      const surfaceSource = readable.join("\n");
      for (const anchor of anchorsForSurface(expectedRequirement, surface)) {
        if (!sourceContainsAnchor(surfaceSource, anchor)) {
          problems.push(`Implementation contract anchor ${anchor} for ${key} is missing on ${surface}`);
        }
      }
    }
  }
  if (problems.length > 0) {
    throw new Error(
      `Implementation coverage is incomplete; fix every item below in one repair phase:\n${problems.join("\n")}`,
    );
  }
  return { requirements: expected.requirements.length, verifiedEvidence };
}

async function main() {
  const appRoot = path.resolve(process.argv[2] ?? ".");
  const contractPath = path.join(appRoot, "industry/final-app-definition.json");
  const manifestPath = path.join(appRoot, "industry/implementation-coverage.json");
  const contract = JSON.parse(await readFile(contractPath, "utf8"));
  let existing;
  try {
    existing = JSON.parse(await readFile(manifestPath, "utf8"));
  } catch {
    existing = undefined;
  }
  const manifest = createImplementationCoverageManifest(contract, {
    template: existing?.template ?? process.argv[3] ?? "web-db-user",
    runtimeAuthority: existing?.runtimeAuthority,
    existing,
  });
  const output = process.argv.includes("--discover")
    ? await discoverImplementationEvidence({ root: appRoot, manifest })
    : manifest;
  await writeFile(manifestPath, `${JSON.stringify(output, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ path: manifestPath, requirements: output.requirements.length }, null, 2)}\n`);
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedScript === fileURLToPath(import.meta.url)) await main();
