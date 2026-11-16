import { spawn } from 'node:child_process';
import { access, cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileContractApp, compilerOwnedSurfaceIds } from './compile-contract-app.mjs';
import { GENERATED_QUALITY_SCRIPTS } from './generated-quality-scripts.mjs';
import { promptScopePruning } from './prompt-scope-pruning.mjs';
import {
  assertDatabaseProviderInstallable,
  installDatabaseProvider,
} from './compile-database-provider.mjs';
import { compileThemeCss } from './compile-theme.mjs';
import {
  applyVisualDirectives,
  extractVisualDirectives,
  injectThemeFontLinks,
  writeWebManifest,
} from './visual-directives.mjs';
import { createComponentAdoptionManifest } from './component-adoption.mjs';
import { installedSkillIdentity } from './skill-identity.mjs';
import { createComponentApiManifest } from './component-api.mjs';
import {
  appearanceKnobShapes,
  componentBindingShapeOverrides,
  sharedBindingShapes,
} from './binding-shapes.mjs';
import { componentRequiredInputs } from './component-required-inputs.mjs';
import { createComponentIntegrationManifest } from './component-integration.mjs';
import { materializeBaseUi } from './component-materialization.mjs';
import {
  createContractLayerProjections,
  validateContractLayerProjections,
} from './contract-layer-projections.mjs';
import { resolveCatalogClosure } from './copy-component-closure.mjs';
import { recordCostEvent } from './cost-audit.mjs';
import {
  databaseIntentEvidence,
  resolveDatabaseTarget,
  serializeDatabaseTarget,
} from './database-target.mjs';
import { compileDomainPlan } from './domain-plan.mjs';
import { resolveExecutionProfile } from './execution-profile.mjs';
import {
  createFixturePlan,
  populateOperationalResourceFixtures,
} from './generation-governance.mjs';
import {
  applyContractLocalization,
  inferContractLocale,
  localizeHtmlDocument,
  localizeNotFoundSource,
  resolveGenerationLocale,
} from './generation-locale.mjs';
import { createPageFamilyPlan, familyChromePath } from './page-family-plan.mjs';

export { applyPlanningResponse, createPlanningBrief } from './planning-brief.mjs';

import { createPlanningBrief } from './planning-brief.mjs';
import {
  createPromptBusinessContract,
  validatePromptBusinessContract,
} from './prompt-business-contract.mjs';
import {
  createRequirementBaseline,
  extractExplicitRequirements,
  scopeRequirementSource,
} from './requirement-baseline.mjs';
import { validateRequirementCoverage } from './requirement-coverage.mjs';
import { selectBusinessComponents } from './select-business-components.mjs';
import { industryPackAssetNames, selectIndustryPack } from './select-industry-pack.mjs';
import {
  createImplementationCoverageManifest,
  discoverImplementationEvidence,
} from './sync-implementation-coverage.mjs';
import { createVisualAdoptionManifest } from './sync-visual-adoption.mjs';

const TEMPLATES = new Set(['web-static', 'web-db-user']);
const VISUAL_RECOMMENDATION_MODES = new Set(['advisory', 'compile-tokens']);
const GENERATED_VERIFY_COMMAND = 'node .manus/quality/verify-generated-app.mjs .';

// Whether `index.css` already pulls in the compiled theme. This asks for the `@import`
// at-rule, not for the filename, and the difference is not pedantry: the guard used to
// be `indexCss.includes('business-theme.css')`, and the moment the template's own
// `index.css` grew a comment explaining that `--radius-xl` reads a token
// `business-theme.css` defines, that comment satisfied the guard. The import then stopped
// being written for every app generated from that template, and the entire compiled
// pack theme -- colours, fonts, spacing, radii, shadows -- silently stopped loading.
// Every `--business-*` token fell back, which is quiet precisely because each fallback is
// a plausible value: browser QA saw it only as two radii disagreeing (`r14` from
// `<Card>`'s arithmetic fallback against `r12` from `SURFACE_RADIUS`'s literal one) on a
// product whose accent colour, fonts and density were also all defaults.
// 主题编译失败时留下的那份说明。门读它,人读 stderr。
export const VISUAL_THEME_ERROR_FILE = 'visual-theme-error.json';

export const THEME_ALREADY_IMPORTED = /@import\s+(?:url\(\s*)?["']?[^"')\n]*business-theme\.css/u;

export function extractScopedSourceRequirements(sources, audience) {
  return extractExplicitRequirements(scopeRequirementSource(
    [...new Set((sources ?? []).map(source => String(source ?? '')).filter(Boolean))].join('\n'),
    audience,
  ));
}

export function scaffoldPlanningHandoff(outputRoot) {
  return {
    schemaVersion: 1,
    phase: 'scaffold',
    status: 'planning-required',
    appRoot: path.resolve(outputRoot),
    nextAction: 'author-planning-response',
    allowedReads: ['industry/planning-brief.json'],
    allowedWrites: ['industry/planning-response.json'],
    forbiddenActions: [
      'list-directories',
      'inspect-scaffold-source',
      'read-selection-or-user-prompt',
      'read-full-planning-artifacts',
      'run-plan-ui-before-authoring',
    ],
    afterAuthoring: 'rerun-plan-ui',
    afterAuthoringCommand: `node "$SKILL_ROOT/assets/manus-web-dev/scripts/manus-app-workflow.mjs" plan-ui ${JSON.stringify(path.resolve(outputRoot))}`,
  };
}

function familyChromeComponentName(familyId) {
  const parts = String(familyId ?? '')
    .split(/[^A-Za-z0-9]+/u)
    .filter(Boolean)
    .map(part => `${part[0].toUpperCase()}${part.slice(1)}`);
  return `${/^[A-Za-z]/u.test(parts.join('')) ? parts.join('') : `Family${parts.join('')}`}Chrome`;
}

const COMPILED_FAMILY_SPECS = {
  analytics: ['分析观察台', '基于服务端授权数据比较趋势、分布与决策指标'],
  audit: ['审计与追溯', '按时间和业务对象追溯服务端审计事实'],
  configuration: ['配置工作室', '维护合同声明的配置、目录与可复用规则'],
  dossier: ['客户与记录档案', '汇集一个业务对象的摘要、活动与授权动作'],
  operations: ['运营指挥台', '集中呈现任务、异常、责任人与下一步动作'],
  queue: ['队列工作台', '筛选、处理并推进服务端业务记录'],
  scheduling: ['排期与容量', '围绕时间、资源和容量完成业务安排'],
};

async function countMaterializedFiles(root) {
  let count = 0;
  const visit = async directory => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(target);
      else if (entry.isFile()) count += 1;
    }
  };
  await visit(root);
  return count;
}

function compiledFamilyKind(viewType) {
  if (/Chart|Stats|Analytics|Dashboard|Risk|Resource/iu.test(viewType)) return 'analytics';
  if (/Log|Timeline|Audit/iu.test(viewType)) return 'audit';
  if (/Plan|Configuration|Catalog|Knowledge/iu.test(viewType)) return 'configuration';
  if (/Customer|Account|Renewal|Contact/iu.test(viewType)) return 'dossier';
  if (/Calendar|Schedule|Capacity/iu.test(viewType)) return 'scheduling';
  if (/List|Kanban|Triage|Console|Board/iu.test(viewType)) return 'queue';
  return 'operations';
}

function compiledTaskContract(view) {
  const viewType = view.viewType ?? '';
  const entity = view.entity ?? '业务记录';
  if (/Calendar|Schedule/iu.test(viewType)) return {
    taskTopology: 'calendar',
    primaryDecision: `判断${entity}在目标日期或时段是否可安排`,
    decisionSignals: ['日期与时段', '容量、冲突或当前状态'],
    primaryAction: `创建或调整${entity}安排`,
    businessQuestion: `${entity}在什么日期或时段可以安全安排？`,
    primaryResult: `按日期呈现${entity}、可用性与冲突`,
  };
  if (/Risk|Triage/iu.test(viewType)) return {
    taskTopology: 'risk-worklist',
    primaryDecision: `识别需要优先处置的${entity}`,
    decisionSignals: ['风险等级与触发原因', '责任人、时限或下一动作'],
    primaryAction: `处置或确认${entity}风险`,
    businessQuestion: `哪些${entity}风险需要现在处理？`,
    primaryResult: `按风险与责任呈现${entity}处置队列`,
  };
  if (/Chart|Stats|Analytics|Dashboard/iu.test(viewType)) return {
    taskTopology: 'analytics',
    primaryDecision: `判断${entity}的趋势、分布或异常是否需要干预`,
    decisionSignals: ['指标口径与统计范围', '趋势、分布或异常变化'],
    primaryAction: `下钻${entity}证据或调整运营动作`,
    businessQuestion: `${entity}的关键指标发生了什么变化，原因是什么？`,
    primaryResult: `呈现${entity}指标、口径、趋势与下钻证据`,
  };
  if (/Capacity|Resource/iu.test(viewType) || (/Kanban|Board/iu.test(viewType) && /Bed|Room|Resource|Asset|Capacity/iu.test(entity))) return {
    taskTopology: 'resource-matrix',
    primaryDecision: `判断${entity}的占用、容量与可分配状态`,
    decisionSignals: ['资源层级与当前位置', '占用、预留、清洁或维护状态'],
    primaryAction: `分配或调整${entity}`,
    businessQuestion: `哪些${entity}当前可用，哪些需要释放或处置？`,
    primaryResult: `按层级和状态呈现${entity}容量矩阵`,
  };
  if (/Detail|Profile|Customer|Account/iu.test(viewType)) return {
    taskTopology: 'record-dossier',
    primaryDecision: `判断${entity}当前上下文与允许的下一动作`,
    decisionSignals: ['核心属性与当前状态', '关系、历史与授权动作'],
    primaryAction: `查看或更新${entity}档案`,
    businessQuestion: `${entity}当前发生了什么，下一步允许做什么？`,
    primaryResult: `汇集${entity}摘要、关系、历史和授权动作`,
  };
  if (/Configuration|Catalog|Knowledge|Plan/iu.test(viewType)) return {
    taskTopology: 'configuration',
    primaryDecision: `判断${entity}配置是否完整且适用于当前范围`,
    decisionSignals: ['配置版本与适用范围', '校验、依赖与启用状态'],
    primaryAction: `维护并发布${entity}配置`,
    businessQuestion: `${entity}配置是否完整、有效并可安全启用？`,
    primaryResult: `呈现${entity}规则、依赖、校验与发布状态`,
  };
  return {
    taskTopology: 'workflow-queue',
    primaryDecision: `选择下一条需要处理的${entity}`,
    decisionSignals: ['优先级、状态与等待时长', '责任人、异常或到期时间'],
    primaryAction: `处理并推进${entity}`,
    businessQuestion: `哪条${entity}应该优先处理，为什么？`,
    primaryResult: `按优先级呈现${entity}队列、证据与下一动作`,
  };
}

export function createCompiledPageFamilyPlan(initialPlan, componentNames, appName) {
  const views = initialPlan.views ?? [];
  if (views.length === 0) return { ...initialPlan, families: [], assignments: [], pendingViewIds: [] };
  const minimum = views.length >= initialPlan.thresholds.largeAppLeafViewCount ? 6 : 1;
  const maximum = views.length >= initialPlan.thresholds.largeAppLeafViewCount ? 10 : views.length;
  const groups = new Map();
  for (const view of views) {
    const kind = compiledFamilyKind(view.viewType);
    const values = groups.get(kind) ?? [];
    values.push(view);
    groups.set(kind, values);
  }
  while (groups.size < minimum) {
    const splittable = [...groups.entries()].sort((left, right) => right[1].length - left[1].length)[0];
    if (!splittable || splittable[1].length < 2) break;
    const [kind, values] = splittable;
    const next = values.splice(Math.ceil(values.length / 2));
    groups.set(`${kind}-${groups.size + 1}`, next);
  }
  const entries = [...groups.entries()].slice(0, maximum);
  if (entries.length < groups.size) {
    const overflow = [...groups.entries()].slice(maximum).flatMap(([, values]) => values);
    entries[entries.length - 1][1].push(...overflow);
  }
  const familyAssignments = entries.map(([key, assignedViews], index) => {
    const kind = key.split('-')[0];
    const [name, pageJob] = COMPILED_FAMILY_SPECS[kind] ?? COMPILED_FAMILY_SPECS.operations;
    const id = `contract-${kind}-${index + 1}`;
    const assignments = assignedViews.map((view, viewIndex) => ({
      viewId: view.viewId,
      familyId: id,
      semanticVariant: view.semanticVariant ?? `${id}-surface-${viewIndex + 1}`,
    }));
    return { family: {
      id,
      name,
      pageJob,
      topology: `由 ${assignedViews.map(view => view.viewType).join('、')} 组合为可执行业务区域`,
      reusableRegions: assignedViews.map(view => view.viewId),
      implementationPath: `client/src/views/families/${id}.ts`,
      renderKey: `family:${id}`,
      responsiveTransformation: '桌面保持业务密度，390×844 按任务顺序折叠并保留主要操作',
      componentStrategy: `复用 ${componentNames.join('、')} 并只绑定服务端授权数据`,
      industrySignature: `${appName} · ${name}`,
      semanticVariants: assignments.map((assignment, viewIndex) => ({
        id: assignment.semanticVariant,
        ...compiledTaskContract(assignedViews[viewIndex]),
      })),
    }, assignments };
  });
  return {
    ...initialPlan,
    // The compiler owns Home.tsx here, so the shell stays frozen for the batch and
    // families implement presentation slices beside it.
    authoring: 'compiled',
    families: familyAssignments.map(item => item.family),
    assignments: familyAssignments.flatMap(item => item.assignments),
    pendingViewIds: [],
  };
}

// A public app's opening screen is this file's to compose: the compiled shell no
// longer emits a hero for a view that has a family, so whatever stands here is the
// first screen. The default reads the authored hero out of the contract, so an
// unwritten chrome degrades to the content the pack authored rather than to nothing.
function publicFamilyChromeSource(family) {
  const viewIds = family.reusableRegions ?? [];
  return `/* ${family.renderKey} */
/* views: ${viewIds.join(' ')} */
import type { PageFamilyPresentation } from './index';
import { Button } from '@/components/ui/button';
import { appContract, safeImageSource, viewPath } from '@/runtime/public-home-runtime';

/* This is ${family.id}'s opening screen, and it is yours. The compiled surface below
   keeps the business bindings, Actions, permissions and persistence; this file decides
   what the page looks like when it opens.

   Compose it from the installed library rather than from markup: business components
   under @/manus-business-components/* for anything that shows business records, and
   @/components/ui/* primitives for everything else. Drive layout, density, surface,
   radius and elevation through those components' own \`appearance\` props -- that is
   what they are for. When nothing indexed expresses the structure this page needs,
   build it from native markup instead -- that is a legitimate answer, not a fallback.
   Paint from the compiled theme tokens (bg-card, bg-background, text-foreground,
   border-border); THEME_TOKEN_REQUIRED rejects literal colours and Tailwind's own
   palette.

   A control here that reads like a business command needs data-business-capability and
   must produce an observable result; presentation or navigation chrome carries
   data-business-utility. The default's call to action navigates, which is a result.

   The business surfaces below this one are rendered by the frozen shell, but every
   visual decision about them is yours from this family's recipe file. surfaces[viewId]
   takes appearance (variant, density, surface, radius, elevation, emphasis,
   imageTreatment, detailPresentation, mobilePresentation, per-slot classNames), labels
   (titles, empty-state copy, action wording) and region.className (the band's width,
   padding and background; a descendant variant in it, such as [&_h2]:font-serif,
   outranks the classes the compiler put on the elements inside, so the band's whole
   typography is reachable without taking the View over), slots (the order the compiled
   section renders eyebrow/title/summary/actions and stats/media/items) and fields (the
   order a surface shows its columns). Drive those before styling around a component
   from here.

   When no variant of a component can express the structure a view needs, take that
   view over: export a surfaces map from this file, keyed by view id, and the shell
   renders yours in place of the component while keeping the region, its markers and
   everything around it. Build the replacement from base UI primitives and wire it with
   the runtime's own hooks (useViewRecords, trpc.manusDomain.*, toBusinessRecords) so it
   keeps the records, permissions and Actions the component had. */
export default function ${familyChromeComponentName(family.id)}({
  family,
}: {
  family: PageFamilyPresentation | null;
}) {
  const viewIds: readonly string[] = family?.viewIds ?? ${JSON.stringify(viewIds)};
  const hero = appContract.app.sections.find(
    section => /(?:^|-)hero(?:$|-)/iu.test(section.type ?? '') && viewIds.includes(section.viewId),
  );
  if (!hero) return <div data-page-family-chrome={family?.id} hidden />;
  const image = typeof hero.image === 'string' && hero.image.length > 0 ? safeImageSource(hero.image, hero.title) : null;
  const actions = (hero.actions ?? []).filter(action => typeof action.targetView === 'string').slice(0, 2);
  return (
    <section
      data-page-family-chrome={family?.id}
      data-visual-contract={\`layout:\${viewIds[0] ?? ''} responsive:\${viewIds[0] ?? ''}\`}
      className="relative isolate overflow-hidden border-b border-border bg-card"
    >
      {image ? <img src={image} alt={hero.title ?? ''} className="absolute inset-0 h-full w-full object-cover" /> : null}
      {image ? <div className="absolute inset-0 bg-black/55" /> : null}
      <div className={\`relative mx-auto w-full max-w-7xl px-5 py-20 lg:px-10 \${image ? 'text-white' : 'text-foreground'}\`}>
        {hero.badge ? <p className="text-sm tracking-[0.28em] opacity-80">{hero.badge}</p> : null}
        <h1 className="mt-4 max-w-3xl whitespace-pre-line text-5xl leading-tight md:text-7xl" style={{ fontFamily: 'var(--business-font-display)' }}>{hero.title}</h1>
        {hero.subtitle ? <p className="mt-5 max-w-2xl text-lg leading-8 opacity-85">{hero.subtitle}</p> : null}
        {hero.description ? <p className="mt-4 max-w-2xl whitespace-pre-line text-base leading-7 opacity-75">{hero.description}</p> : null}
        {actions.length > 0 ? (
          <div className="mt-8 flex flex-wrap gap-3">
            {actions.map((action, index) => (
              <Button
                key={action.label ?? index}
                type="button"
                variant={index === 0 ? 'default' : 'outline'}
                data-view-target={action.targetView}
                data-business-action="navigate"
                data-business-action-label={action.label}
                onClick={() => { window.location.href = viewPath(String(action.targetView)); }}
              >
                {action.label}
              </Button>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
`;
}

export function createPageFamilyPresentationFiles(pageFamilyPlan, { publicApp = false } = {}) {
  const families = pageFamilyPlan?.families ?? [];
  const files = Object.fromEntries(families.map(family => {
    const viewIds = family.reusableRegions ?? [];
    const semanticVariants = family.semanticVariants ?? [];
    return [family.implementationPath, `/* ${family.renderKey} */
export const pageFamily = ${JSON.stringify({
      id: family.id,
      name: family.name,
      pageJob: family.pageJob,
      topology: family.topology,
      responsiveTransformation: family.responsiveTransformation,
      industrySignature: family.industrySignature,
      viewIds,
      semanticVariants,
      // One entry per view this family owns, each a ViewSurface: `appearance` merges
      // over the component's ten appearance knobs, `labels` merges over its copy, and
      // `region.className` replaces the band that view renders in. Every key is
      // optional and falls back to the compiler's own choice.
      surfaces: Object.fromEntries(viewIds.map(viewId => [viewId, {}])),
    }, null, 2)} as const;
`];
  }));
  for (const family of families) {
    const base = path.basename(family.implementationPath, path.extname(family.implementationPath));
    files[familyChromePath(family.implementationPath)] = publicApp
      ? publicFamilyChromeSource(family)
      : `/* ${family.renderKey} */
/* views: ${(family.reusableRegions ?? []).join(' ')} */
import type { PageFamilyPresentation } from './index';

/* Authorable presentation region for ${family.id}. It renders above the compiled
   business surface, which stays frozen and keeps its bindings, Actions, permissions,
   and persistence. This file is yours: compose the family's real page chrome here —
   hero, context, guidance, summary — using the theme tokens, not literal colors.
   Rendering nothing is the starting point, not a delivery.

   The business commands belong to the frozen surface below, so a control here whose
   label reads like one ("查看完整菜单", "提交", "创建…") is checked as a business action
   and fails this file by name unless you declare which it is. Presentation or
   navigation chrome carries data-business-utility. A real command carries
   data-business-capability naming its contract capability and must produce an
   observable result — a persisted change, a query, or a route change, not a toast. */
export default function ${familyChromeComponentName(family.id)}({
  family,
}: {
  family: PageFamilyPresentation | null;
}) {
  return <div data-page-family-chrome={family?.id} hidden />;
}
`;
    void base;
  }
  const imports = families.map((family, index) => (
    `import { pageFamily as family${index + 1} } from './${path.basename(family.implementationPath, path.extname(family.implementationPath))}';`
  )).join('\n');
  const chromeImports = families.map((family, index) => (
    `import chrome${index + 1}, * as chromeModule${index + 1} from './${path.basename(familyChromePath(family.implementationPath), '.tsx')}';`
  )).join('\n');
  files['client/src/views/families/index.ts'] = `${imports}
${chromeImports}
import type { ComponentType } from 'react';

export type PageFamilyPresentation = {
  id: string;
  name: string;
  pageJob: string;
  topology: string;
  responsiveTransformation: string;
  industrySignature: string;
  viewIds: readonly string[];
  surfaces?: Readonly<Record<string, ViewSurface>>;
};

/* Everything the compiled shell decides about a view it renders, exposed by name. The
   shell keeps the business contract — which records, which Actions, which permissions —
   and this decides what they look like. Every key is optional and falls back to the
   compiler's own choice, so an empty entry changes nothing. */
export type ViewSurface = {
  /* Merged over the component's appearance props. */
  appearance?: SurfaceAppearance;
  /* Replaces the band's classes outright, so this view's ground is yours: width,
     padding, background, borders. Every element the compiled section renders sits
     inside it, so a descendant variant here reaches them all: [&_h2]:font-serif,
     [&_p]:leading-8, [&_[data-slot=item]]:rounded-none each outrank the utilities the
     compiler wrote. Paint from theme tokens. */
  region?: { className?: string };
  /* Merged over the component's labels: titles, empty-state copy, action wording. */
  labels?: Readonly<Record<string, string>>;
  /* The order the compiled section renders its blocks in. Name the ones you want moved:
     'eyebrow' | 'title' | 'summary' | 'actions' for the text column, 'stats' | 'media' |
     'items' for the body. Blocks you leave unnamed keep their place after them, so a
     partial order never deletes the rest. */
  slots?: readonly string[];
  /* The order this View's business fields render in. A field the View does not declare
     is ignored, and one you leave out still renders, so the contract's columns survive. */
  fields?: readonly string[];
};

/* The ten knobs every business component takes. */
export type SurfaceAppearance = {
  variant?: string;
  width?: 'full' | 'wide' | 'standard' | 'narrow';
  density?: 'compact' | 'comfortable' | 'spacious';
  surface?: 'flat' | 'outlined' | 'elevated';
  radius?: 'none' | 'small' | 'medium' | 'large';
  elevation?: 'none' | 'subtle' | 'overlay';
  emphasis?: 'content' | 'status' | 'action' | 'media';
  imageTreatment?: 'none' | 'cover' | 'contain' | 'background';
  detailPresentation?: 'inline' | 'sheet' | 'dialog' | 'page';
  mobilePresentation?: 'stack' | 'cards' | 'drill-in';
  classNames?: Readonly<Record<string, string>>;
};

export const pageFamilies = [${families.map((_, index) => `family${index + 1}`).join(', ')}] as const;

export function pageFamilyForView(viewId: string | undefined): PageFamilyPresentation | null {
  if (!viewId) return null;
  return pageFamilies.find(family => (family.viewIds as readonly string[]).includes(viewId)) ?? null;
}

type PageFamilyChrome = ComponentType<{ family: PageFamilyPresentation | null }>;

const pageFamilyChromes: Record<string, PageFamilyChrome> = {
${families.map((family, index) => `  ${JSON.stringify(family.id)}: chrome${index + 1},`).join('\n')}
};

type PageFamilyChromeModule = { surfaces?: Readonly<Record<string, ComponentType>> };

const pageFamilyChromeModules: Record<string, PageFamilyChromeModule> = {
${families.map((family, index) => `  ${JSON.stringify(family.id)}: chromeModule${index + 1},`).join('\n')}
};

export function pageFamilyChromeForView(viewId: string | undefined): PageFamilyChrome | null {
  const family = pageFamilyForView(viewId);
  return family ? pageFamilyChromes[family.id] ?? null : null;
}

/* When a business component cannot express the structure a view needs, the family may
   render that view itself: export a surfaces map from its chrome file, keyed by view id.
   The shell keeps the region, its markers and everything around it, and swaps only the
   component — so the replacement composes from base UI primitives and the runtime's own
   hooks rather than inheriting a shape it cannot change. */
export function pageFamilySurfaceForView(viewId: string | undefined): ComponentType | null {
  if (!viewId) return null;
  const family = pageFamilyForView(viewId);
  const chromeModule = family ? pageFamilyChromeModules[family.id] : undefined;
  return chromeModule?.surfaces?.[viewId] ?? null;
}
`;
  return files;
}

export function attachPageFamilyRenderKeys(source, pageFamilyPlan) {
  const renderKeys = (pageFamilyPlan?.families ?? [])
    .map(family => family?.renderKey)
    .filter(key => typeof key === 'string' && key.length > 0);
  if (renderKeys.length === 0) return source;
  return `/* page-family-render-keys: ${renderKeys.join(' ')} */\n${source}`;
}

// The 10 appearance knobs a business component exposes were spent by the compiler and
// unreachable from a family recipe, so a family could choose its own hero and nothing
// else. Every appearance call in the shell now merges the family's override for the
// view it renders, keeping the compiler's choice as the default.
// A component's variants are a fixed set, so a view whose structure none of them can
// express had nowhere to go: the shell rendered the component and the family could only
// restyle it. The family may now render that view itself, and the shell keeps the
// region, its markers and everything around it and swaps only the component.
// The end of an object literal that may nest braces, strings and template literals.
function balancedObjectEnd(text, start) {
  let depth = 0;
  let quote = '';
  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (quote) {
      if (character === '\\') index += 1;
      else if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === "'" || character === '`') quote = character;
    else if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }
  return -1;
}

export function attachViewSurfaceSlots(source) {
  const componentNames = [...source.matchAll(/import \{ (\w+) \} from "@\/manus-business-components\/core\/[^"]+"/gu)]
    .map(match => match[1]);
  if (componentNames.length === 0) return { source, wrapped: 0 };
  // JSX props nest braces and quotes, so the element's end is scanned, not matched.
  const elementEnd = (text, from) => {
    let depth = 0;
    let quote = '';
    for (let index = from; index < text.length; index += 1) {
      const character = text[index];
      if (quote) {
        if (character === quote) quote = '';
        continue;
      }
      if (character === '"' || character === "'") quote = character;
      else if (character === '{') depth += 1;
      else if (character === '}') depth -= 1;
      else if (character === '/' && text[index + 1] === '>' && depth === 0) return index + 2;
      else if (character === '>' && depth === 0) return -1;
    }
    return -1;
  };
  let wrapped = 0;
  let next = '';
  let cursor = 0;
  const opening = new RegExp(`<(${componentNames.join('|')})[\\s]`, 'gu');
  for (const match of source.matchAll(opening)) {
    if (match.index < cursor) continue;
    const end = elementEnd(source, match.index);
    if (end < 0) continue;
    const scope = source.slice(0, match.index);
    const viewIdMatch = [...scope.matchAll(/data-view-id=(?:"([^"]+)"|\{([^}]+)\})/gu)].at(-1);
    if (!viewIdMatch) continue;
    const viewId = viewIdMatch[1] === undefined ? viewIdMatch[2] : JSON.stringify(viewIdMatch[1]);
    next += source.slice(cursor, match.index);
    next += `<ManusFamilySurfaceSlot viewId={${viewId}}>${source.slice(match.index, end)}</ManusFamilySurfaceSlot>`;
    cursor = end;
    wrapped += 1;
  }
  next += source.slice(cursor);
  return { source: next, wrapped };
}

// A band whose className is computed was skipped by the literal pass, and the compiled
// content sections are exactly that (`hero ? … : …`): 27 classes of real typography sat
// inside a region the recipe could not reach. Route the expression itself. The override
// still replaces it outright, and a descendant variant inside that override outranks the
// utilities on the elements below it, so the whole section becomes reachable.
function routeComputedRegionClassNames(source) {
  const opening = /<(?:section|main|article|div)\b[^>]*?data-view-id=(?:"[^"]+"|\{[^}]+\})[^>]*?className=\{/gu;
  let out = '';
  let cursor = 0;
  let rewritten = 0;
  for (const match of [...source.matchAll(opening)]) {
    if (match.index < cursor) continue;
    const head = match[0];
    if (source.startsWith('manusFamilyRegionClassName', match.index + head.length)) continue;
    const viewIdMatch = /data-view-id="([^"]+)"/u.exec(head) ?? /data-view-id=\{([^}]+)\}/u.exec(head);
    if (!viewIdMatch) continue;
    const expression = head.includes('data-view-id="') ? JSON.stringify(viewIdMatch[1]) : viewIdMatch[1];
    const bodyStart = match.index + head.length - 1;
    const bodyEnd = balancedObjectEnd(source, bodyStart);
    if (bodyEnd < 0) continue;
    out += source.slice(cursor, match.index)
      + head.slice(0, -1)
      + `{manusFamilyRegionClassName(${expression}, ${source.slice(bodyStart + 1, bodyEnd - 1)})}`;
    cursor = bodyEnd;
    rewritten += 1;
  }
  return { source: out + source.slice(cursor), rewritten };
}

export function attachSurfaceAppearanceOverrides(source) {
  const viewIdBefore = index => {
    const scope = source.slice(0, index);
    const matches = [...scope.matchAll(/data-view-id=(?:"([^"]+)"|\{([^}]+)\})/gu)];
    const last = matches.at(-1);
    if (!last) return null;
    return last[1] === undefined ? last[2] : JSON.stringify(last[1]);
  };
  let rewritten = 0;
  let next = source;
  // The band a view renders in: width, padding, background. Any tag that names the view
  // counts -- the operational shell uses <main> where the public one uses <section> --
  // and only a literal className is rewritten; a computed one belongs to the shell.
  next = next.replace(
    /(<(?:section|main|article|div)\b[^>]*?data-view-id=(?:"[^"]+"|\{[^}]+\})[^>]*?)className="([^"]*)"/gu,
    (whole, head, className) => {
      const viewId = /data-view-id="([^"]+)"/u.exec(head)?.[1] ?? /data-view-id=\{([^}]+)\}/u.exec(head)?.[1];
      if (!viewId) return whole;
      const expression = whole.includes(`data-view-id="`) ? JSON.stringify(viewId) : viewId;
      rewritten += 1;
      return `${head}className={manusFamilyRegionClassName(${expression}, ${JSON.stringify(className)})}`;
    },
  );
  const computed = routeComputedRegionClassNames(next);
  next = computed.source;
  rewritten += computed.rewritten;
  // A prop body nests braces the moment it holds a template literal (`新建${x}`), so a
  // `[^}]*` match skipped exactly those and left them frozen without saying so. Scan to
  // the balanced close instead.
  // The columns a View renders, and their order, are a visual decision the recipe should
  // own; the contract still decides which columns exist, because a name the base does not
  // carry is dropped by the helper. The value is a bound expression in one shell and an
  // array the compiler baked in the other, so scan to the balanced close rather than
  // matching either shape.
  {
    let scanned = '';
    let cursor = 0;
    for (const match of [...next.matchAll(/columns=\{/gu)]) {
      if (match.index < cursor) continue;
      const bodyStart = match.index + match[0].length - 1;
      if (next.startsWith('{manusFamilyColumns', bodyStart - 1)) continue;
      const bodyEnd = balancedObjectEnd(next, bodyStart);
      if (bodyEnd < 0) continue;
      const viewId = viewIdBefore(match.index);
      if (!viewId) continue;
      scanned += next.slice(cursor, match.index)
        + `columns={manusFamilyColumns(${viewId}, ${next.slice(bodyStart + 1, bodyEnd - 1)})}`;
      cursor = bodyEnd;
      rewritten += 1;
    }
    next = scanned + next.slice(cursor);
  }
  for (const [prop, helper] of [['appearance', 'manusFamilyAppearance'], ['labels', 'manusFamilyLabels']]) {
    const opening = new RegExp(`${prop}=\\{\\{`, 'gu');
    let scanned = '';
    let cursor = 0;
    for (const match of [...next.matchAll(opening)]) {
      if (match.index < cursor) continue;
      const bodyStart = match.index + match[0].length - 1;
      const bodyEnd = balancedObjectEnd(next, bodyStart);
      if (bodyEnd < 0 || next[bodyEnd] !== '}') continue;
      const viewId = viewIdBefore(match.index);
      if (!viewId) continue;
      scanned += next.slice(cursor, match.index);
      scanned += `${prop}={${helper}(${viewId}, ${next.slice(bodyStart, bodyEnd)})}`;
      cursor = bodyEnd + 1;
      rewritten += 1;
    }
    next = scanned + next.slice(cursor);
  }
  return { source: next, rewritten };
}

// The app shell's header carried the brand, the navigation and the persona switcher,
// and none of it was reachable: a page family owns what is inside <main>, so the first
// thing anyone sees was the one region the model could not touch. The header moves out
// of the frozen shell into a file the batch writes, unchanged, and the shell renders it
// through props -- so nothing is rebuilt from scratch and nothing is lost by moving.
const APP_CHROME_PATH = 'client/src/views/families/app-chrome.tsx';

// The type each liftable binding carries. Which of them a given header needs is stated
// by the header's own manifest, not decided here.
const APP_CHROME_PROP_TYPES = {
  app: 'typeof appContract.app',
  actor: '{ data?: { role?: string } | null }',
  formPermission: '{ canCreate?: boolean } | null | undefined',
  formOpen: 'boolean',
  navigateToView: '(viewId: string) => void',
  switchTestPersona: '(role: string) => void',
  nextTestPersona: '() => void',
  // A static site's header scrolls rather than routes. ContentSection is declared in the
  // shell and exported for exactly this, so the type travels without being restated.
  sections: 'readonly ContentSection[]',
  active: 'number',
  scrollTo: '(index: number) => void',
  sectionId: '(section: ContentSection, index: number) => string',
};
const APP_CHROME_PROPS = Object.keys(APP_CHROME_PROP_TYPES);
const APP_CHROME_MANIFEST = /\{\/\* app-chrome props=([^*]*?) runtime=([^*]*?)\*\/\}/u;

// The old gate required all seven bindings to be present, which meant a public app with
// no submission form kept a frozen header -- formPermission, formOpen and navigateToView
// exist only where a form does, so the check failed and nothing was handed over. It
// failed silently: no app-chrome.tsx, nothing in the lease, no diagnostic. 61 of the 198
// ToC packs declare no EntityForm.
//
// Inferring the list at this end does not work either: `app.navigation` reads as the
// local `navigation`, `viewId =>` reads as a binding, and one variant closes over a
// runtime import rather than a local. The header states what it needs; this reads it.
export function extractAppChrome(source) {
  const start = source.indexOf('<header');
  const closing = source.indexOf('</header>');
  if (start < 0 || closing < 0) return { source, header: null };
  const manifest = APP_CHROME_MANIFEST.exec(source.slice(0, start));
  if (!manifest) return { source, header: null };
  const names = group => group.trim().split(/\s+/u).filter(Boolean);
  const props = names(manifest[1]);
  const runtimeNames = names(manifest[2]);
  // A manifest naming a binding with no published type cannot be typed on the other
  // side, so the shell keeps its header rather than emitting a file that will not build.
  if (props.length === 0 || props.some(name => !APP_CHROME_PROP_TYPES[name])) {
    return { source, header: null };
  }
  const end = closing + '</header>'.length;
  const call = `<AppChromeHeader ${props.map(name => `${name}={${name}}`).join(' ')} />`;
  return {
    source: `import { Header as AppChromeHeader } from '@/views/families/app-chrome';\n${source.slice(0, start)}${call}${source.slice(end)}`,
    header: source.slice(start, end),
    props,
    runtimeNames,
  };
}

// The header moved out for the public shell, and the operational one never had a
// `<header>` to move: its navigation is an `<aside>` rail inside a two-column grid, so
// `extractAppChrome` found nothing and every compiled ToB app shipped the same
// 17rem-left-rail topology, frozen. What makes them identical is not the rail's
// contents -- a family can already restyle those -- it is the wrapper that decides
// there is a left rail at all.
//
// Lifting the wrapper instead of the chrome is what makes this safe. Passing the
// chrome out as props would need the exact list of bindings its JSX closes over, and
// that list changes with navigation size, role count and form presence; miss one and
// every compiled app fails to build. `nav` and `main` are built in the shell's own
// scope and passed as elements, so there is nothing to enumerate: two ReactNode props,
// whatever they close over.
function selfClosing(source, start) {
  const end = source.indexOf('>', start);
  return end > start && source[end - 1] === '/';
}

function balancedTagEnd(source, start, tag) {
  const open = new RegExp(`<${tag}(?=[\\s/>])`, 'gu');
  const close = new RegExp(`</${tag}>`, 'gu');
  let depth = 0;
  let index = start;
  while (index < source.length) {
    open.lastIndex = index;
    close.lastIndex = index;
    const opened = open.exec(source);
    const closed = close.exec(source);
    if (!closed) return -1;
    if (opened && opened.index < closed.index) {
      if (!selfClosing(source, opened.index)) depth += 1;
      index = opened.index + 1;
      continue;
    }
    depth -= 1;
    index = closed.index + closed[0].length;
    if (depth === 0) return index;
  }
  return -1;
}

function balancedTagBlock(source, tag) {
  const start = source.search(new RegExp(`<${tag}(?=[\\s/>])`, 'u'));
  if (start < 0) return null;
  const end = balancedTagEnd(source, start, tag);
  return end < 0 ? null : source.slice(start, end);
}

const OPERATIONAL_SHELL_ANCHOR = '<div className="grid min-h-screen';
const CHROME_CALL = /<AppChromeHeader\b[^>]*\/>/u;
const JSX_COMMENT = /\{\/\*[\s\S]*?\*\/\}/gu;

// Three shells, two shapes. The operational one nests its rail and its surface inside a
// grid wrapper; the public and static ones hold the chrome and the surface directly in
// the root, stacked, with no wrapper to lift. Both are a topology the product should be
// free to decide, so both are handed over -- the second one's default is simply that
// there was no wrapper.
export function extractShellTopology(source) {
  const wrapped = extractOperationalShell(source);
  return wrapped.shell ? wrapped : extractStackedShell(source);
}

// The root keeps its own open tag: `data-active-role` and `data-visual-contract` are
// bound to the shell's own state and read by browser QA, so the arrangement moves and
// the markers stay.
function extractStackedShell(source) {
  // The component's own return, not the one inside its section renderer: a static shell
  // maps sections to JSX and that inner `return (` is both later in the file and more
  // deeply indented. Two spaces is the component body.
  const componentAt = source.indexOf('export default function Home()');
  if (componentAt < 0) return { source, shell: null };
  const returnAt = source.indexOf('\n  return (', componentAt);
  if (returnAt < 0) return { source, shell: null };
  const rootAt = source.indexOf('<div', returnAt);
  if (rootAt < 0) return { source, shell: null };
  const rootEnd = balancedTagEnd(source, rootAt, 'div');
  const openEnd = source.indexOf('>', rootAt) + 1;
  if (rootEnd < 0 || openEnd <= rootAt) return { source, shell: null };
  const inner = source.slice(openEnd, rootEnd - '</div>'.length);
  const chrome = CHROME_CALL.exec(inner)?.[0];
  const main = balancedTagBlock(inner, 'main');
  if (!chrome || !main) return { source, shell: null };
  if (inner.replace(chrome, '').replace(main, '').replace(JSX_COMMENT, '').trim() !== '') {
    return { source, shell: null };
  }
  const call = `<AppShell nav={${chrome}} main={${main.trim()}} />`;
  return {
    source: `import { AppShell } from '@/views/families/app-chrome';\n${source.slice(0, openEnd)}${call}${source.slice(rootEnd - '</div>'.length)}`,
    shell: '<>',
  };
}

export function extractOperationalShell(source) {
  const anchor = source.indexOf(OPERATIONAL_SHELL_ANCHOR);
  if (anchor < 0) return { source, shell: null };
  const end = balancedTagEnd(source, anchor, 'div');
  const openEnd = source.indexOf('>', anchor) + 1;
  if (end < 0 || openEnd <= anchor) return { source, shell: null };
  const inner = source.slice(openEnd, end - '</div>'.length);
  const nav = balancedTagBlock(inner, 'aside');
  const main = balancedTagBlock(inner, 'main');
  if (!nav || !main) return { source, shell: null };
  // The wrapper is a topology and nothing else. If it holds anything besides the two
  // regions, this is not the shape this rewrite understands and the shell stays as the
  // compiler wrote it -- a frozen topology is worse than an open one, and a broken
  // build is worse than both.
  if (inner.replace(nav, '').replace(main, '').trim() !== '') return { source, shell: null };
  const call = `<AppShell nav={${nav.trim()}} main={${main.trim()}} />`;
  return {
    source: `import { AppShell } from '@/views/families/app-chrome';\n${source.slice(0, anchor)}${call}${source.slice(end)}`,
    shell: source.slice(anchor, openEnd),
  };
}

export function appShellSource(openTag) {
  const [open, close] = openTag === '<>' ? ['<>', '</>'] : [openTag, '</div>'];
  return `
/* The application's topology. The compiler decides what the navigation and the business
   surface contain; this decides where they are. The default is the two-column rail it
   has always been -- change it to a top bar, a split, a drawer, a single column, or
   anything else the product should be, and reorder \`nav\` and \`main\` freely.

   Both are complete elements with their bindings, markers and handlers already attached,
   so they can be placed anywhere and wrapped in anything; what they must not be is
   dropped, because browser QA finds every View through the markers inside \`main\` and
   every destination through the ones inside \`nav\`. */
export function AppShell({ nav, main }: { nav: ReactNode; main: ReactNode }) {
  return (
    ${open}
      {nav}
      {main}
    ${close}
  );
}
`;
}

export function appChromeSource(header, props = APP_CHROME_PROPS, runtimeNames = []) {
  const types = props.map(name => APP_CHROME_PROP_TYPES[name]).join(' ');
  // A static build has no runtime module and a persistent one has no ContentSection, so
  // each import is emitted only where the types this header was handed actually need it.
  const runtimeImports = [
    ...new Set([...(types.includes('appContract') ? ['appContract'] : []), ...runtimeNames]),
  ].sort();
  const imports = [
    ...(runtimeImports.length > 0
      ? [`import { ${runtimeImports.join(', ')} } from '@/runtime/public-home-runtime';`]
      : []),
    ...(types.includes('ContentSection')
      ? ["import type { ContentSection } from '@/pages/Home';"]
      : []),
  ].join('\n');
  return `/* app-chrome */
${imports}

/* The application shell: brand, navigation, and the persona switcher. This file is
   yours. Recompose it however the product should open — a brand lockup, a different
   navigation shape, a quieter place for the persona control — from business components,
   @/components/ui primitives, or native markup where nothing indexed fits. Paint from
   the compiled theme tokens.

   Two things must survive whatever you build, because browser QA reads them rather than
   looking at the page: every navigation destination needs data-view-target, and a
   multi-role product needs data-role-switcher with data-role-option on custom items and
   a live data-active-role. The markup below already carries them. */
export type AppChromeHeaderProps = {
${props.map(name => `  ${name}: ${APP_CHROME_PROP_TYPES[name]};`).join('\n')}
};

export function Header({
${props.map(name => `  ${name},`).join('\n')}
}: AppChromeHeaderProps) {
  return (
    ${header}
  );
}
`;
}

export function attachPageFamilyPresentationRuntime(source) {
  if (!source.includes('export default function Home()')) return source;
  let next = `import { pageFamilyChromeForView, pageFamilyForView } from '@/views/families';\n${source}`;
  if (next.includes('const activeView = app.views.find')) {
    const compiledActiveSurface = '<div data-active-view-surface="true" className="col-span-full grid min-w-0 w-full max-w-full gap-6 [&>*]:min-w-0 [&>*]:max-w-full"';
    const legacyActiveSurface = '<div className="grid min-w-0 gap-6 [&>[data-contract-view]]:min-w-0 [&>[data-contract-view]]:max-w-full"';
    const familyBoundActiveSurface = '{ActiveFamilyChrome ? <ActiveFamilyChrome family={activePageFamily} /> : null}<div data-page-family={activePageFamily?.id} data-active-view-surface="true" className="col-span-full grid min-w-0 w-full max-w-full gap-6 [&>*]:min-w-0 [&>*]:max-w-full"';
    next = next.replace(
      /(const activeView = app\.views\.find[^;]+;)/u,
      "$1\n  const activePageFamily = pageFamilyForView(activeView?.id);\n  const ActiveFamilyChrome = pageFamilyChromeForView(activeView?.id);",
    );
    next = next
      .replace(
        next.includes(compiledActiveSurface) ? compiledActiveSurface : legacyActiveSurface,
        familyBoundActiveSurface,
      );
  } else if (next.includes('{app.sections.map((section, index) => {')) {
    // The public shell used to import the chrome accessor and never call it, so every
    // ToC app rendered pure compiler output while the batch that authored the family's
    // page chrome was graded for writing a file nothing mounted. The chrome now owns
    // the opening screen: it is rendered first, and the compiled hero for a view that
    // has a family is not emitted beside it (two heroes is duplicateSemanticSections,
    // which is why mounting alone was never enough).
    // Anchored on the content shell itself, not on a variable one of its two variants
    // happens to declare: a public app without an executable form never declared
    // landingViewId, so it used to come out of here untouched -- no family, no chrome,
    // and an unused import.
    next = next.replace(
      'export default function Home() {\n  const app = appContract.app;',
      "export default function Home() {\n  const app = appContract.app;\n  const activeFamilyViewId = viewIdFromPath(window.location.pathname) ?? app.navigation[0]?.view;\n  const activePageFamily = pageFamilyForView(activeFamilyViewId);\n  const ActiveFamilyChrome = pageFamilyChromeForView(activeFamilyViewId);",
    );
    // The shell's own <main> carries the page's ground: background, rhythm, scroll
    // offsets. It gets no data-view-id -- that marker is how browser QA finds a View,
    // and a second one here would make the page ambiguous -- so route it by name.
    next = next.replace(
      /<main className="([^"]*)"/u,
      (whole, className) => '<main data-page-family={activePageFamily?.id} '
        + `className={manusFamilyRegionClassName(activeFamilyViewId, ${JSON.stringify(className)})}`,
    );
    next = next.replace(
      '{app.sections.map((section, index) => {',
      '{ActiveFamilyChrome ? <ActiveFamilyChrome family={activePageFamily} /> : null}\n        {app.sections.filter(section => !(heroSectionType(section.type) && pageFamilyForView(section.viewId))).map((section, index) => {',
    );
  }
  // Both branches attach by matching generated source. A missed anchor used to mean
  // the chrome silently did not mount and every page shipped as pure compiler output,
  // which is invisible in the generated app and passes every gate. Fail the build here
  // instead: the shell either mounts the family's chrome or it is not a shell.
  const slotted = attachViewSurfaceSlots(next);
  next = slotted.source;
  if (slotted.wrapped > 0) {
    next = next.replace(
      'export default function Home() {',
      'function ManusFamilySurfaceSlot({ viewId, children }: { viewId: string | undefined; children: ReactNode }) {\n'
      + '  const FamilySurface = pageFamilySurfaceForView(viewId);\n'
      + '  return FamilySurface ? <FamilySurface /> : <>{children}</>;\n'
      + '}\n\nexport default function Home() {',
    );
    // The public shell already imports ReactNode for its slot maps; a second type import
    // of the same name is a duplicate identifier, not a no-op.
    next = next.replace(
      "import { pageFamilyChromeForView, pageFamilyForView } from '@/views/families';",
      (next.includes("import type { ReactNode } from 'react';") ? '' : "import type { ReactNode } from 'react';\n")
      + "import { pageFamilyChromeForView, pageFamilyForView, pageFamilySurfaceForView } from '@/views/families';",
    );
  }
  const overridden = attachSurfaceAppearanceOverrides(next);
  next = overridden.source;
  if (overridden.rewritten > 0) {
    next = next.replace(
      'export default function Home() {',
      'function manusFamilyViewSurface(viewId: string | undefined) {\n'
      + '  return viewId ? pageFamilyForView(viewId)?.surfaces?.[viewId] : undefined;\n'
      + '}\n\n'
      + 'function manusFamilyAppearance<T>(viewId: string | undefined, base: T): T {\n'
      + '  const override = manusFamilyViewSurface(viewId)?.appearance;\n'
      + '  return (override ? { ...base, ...override } : base) as T;\n'
      + '}\n\n'
      + 'function manusFamilyLabels<T>(viewId: string | undefined, base: T): T {\n'
      + '  const override = manusFamilyViewSurface(viewId)?.labels;\n'
      + '  return (override ? { ...base, ...override } : base) as T;\n'
      + '}\n\n'
      + 'function manusFamilyRegionClassName(viewId: string | undefined, base: string): string {\n'
      + '  return manusFamilyViewSurface(viewId)?.region?.className ?? base;\n'
      + '}\n\n'
      // Order is the family\'s, but the set is not: a slot the recipe forgets to name still
      // renders after the ones it named, so reordering three of four blocks never silently
      // deletes the fourth.
      + 'function manusFamilySlots(viewId: string | undefined, base: readonly string[]): readonly string[] {\n'
      + '  const declared = manusFamilyViewSurface(viewId)?.slots;\n'
      + '  if (!declared) return base;\n'
      + '  const named = declared.filter(slot => base.includes(slot));\n'
      + '  return [...named, ...base.filter(slot => !named.includes(slot))];\n'
      + '}\n\n'
      // Which contract fields a surface shows, and in what order. Anything the recipe
      // leaves out still renders, so the columns a View declares cannot go missing here.
      + 'function manusFamilyColumns(viewId: string | undefined, base: readonly string[] | undefined): readonly string[] | undefined {\n'
      + '  const declared = manusFamilyViewSurface(viewId)?.fields;\n'
      + '  if (!declared || !base) return base;\n'
      + '  const named = declared.filter(field => base.includes(field));\n'
      + '  return [...named, ...base.filter(field => !named.includes(field))];\n'
      + '}\n\nexport default function Home() {',
    );
  }
  // A helper injected into generated source shares a scope with whatever that source
  // already declares. `surfaceLabels` collided with the entity workbench's own
  // `const surfaceLabels = { ...labels, ...fieldLabels }`, which shadowed the function
  // and turned every rewritten call into "this expression is not callable" against an
  // object — a name collision that is invisible until a shell happens to use the name.
  for (const helper of [
    'manusFamilyAppearance',
    'manusFamilyLabels',
    'manusFamilyRegionClassName',
    'manusFamilyViewSurface',
    'ManusFamilySurfaceSlot',
  ]) {
    const bindings = [...next.matchAll(new RegExp(`(?:const|let|var|function)\\s+${helper}\\b`, 'gu'))].length;
    if (bindings > 1) {
      throw new Error(
        `PAGE_FAMILY_HELPER_SHADOWED: the compiled shell already binds ${helper}, so the injected helper of that name is shadowed and every call through it resolves to the shell's value; rename the injected helper.`,
      );
    }
  }
  if (next.includes('pageFamilyChromeForView') && !next.includes('<ActiveFamilyChrome')) {
    throw new Error(
      'PAGE_FAMILY_CHROME_UNMOUNTED: the shell imports pageFamilyChromeForView but renders no <ActiveFamilyChrome>; '
      + 'an anchor in attachPageFamilyPresentationRuntime no longer matches the compiled shell, so every page family authored for this app would be dead code.',
    );
  }
  return next;
}

export function persistCompiledSemanticVariants(appDefinition, pageFamilyPlan) {
  const upgraded = structuredClone(appDefinition);
  const familyById = new Map((pageFamilyPlan.families ?? []).map(family => [family.id, family]));
  const variants = new Map((pageFamilyPlan.assignments ?? []).map(assignment => {
    const family = familyById.get(assignment.familyId);
    const contract = (family?.semanticVariants ?? []).find(item => item.id === assignment.semanticVariant);
    return [assignment.viewId, {
      semanticVariant: assignment.semanticVariant,
      ...(contract?.taskTopology ? { taskTopology: contract.taskTopology } : {}),
      ...(contract?.primaryDecision ? { primaryDecision: contract.primaryDecision } : {}),
      ...(contract?.decisionSignals ? { decisionSignals: contract.decisionSignals } : {}),
      ...(contract?.primaryAction ? { primaryAction: contract.primaryAction } : {}),
    }];
  }));
  const visit = view => {
    const contract = variants.get(view?.id);
    if (contract) view.config = { ...(view.config ?? {}), ...contract };
    for (const item of [...(view?.children ?? []), ...(view?.tabs ?? [])]) {
      if (item?.inline) visit(item.inline);
    }
    if (view?.primary?.inline) visit(view.primary.inline);
    if (view?.secondary?.inline) visit(view.secondary.inline);
  };
  for (const view of upgraded?.app?.views ?? []) visit(view);
  return upgraded;
}

export function persistMissingSemanticVariantIds(appDefinition) {
  const upgraded = structuredClone(appDefinition);
  const visit = view => {
    if (!view || typeof view !== 'object') return;
    if (typeof view.id === 'string' && view.id.length > 0) {
      view.config = {
        ...(view.config ?? {}),
        semanticVariant: view.config?.semanticVariant ?? view.id,
      };
    }
    for (const item of [...(view.children ?? []), ...(view.tabs ?? [])]) {
      if (item?.inline) visit(item.inline);
    }
    if (view.primary?.inline) visit(view.primary.inline);
    if (view.secondary?.inline) visit(view.secondary.inline);
  };
  for (const view of upgraded?.app?.views ?? []) visit(view);
  return upgraded;
}

export function missingPublicSubmissionForms(appDefinition) {
  const app = appDefinition?.app ?? appDefinition ?? {};
  const roleDefinitions = app.roles?.roles ?? {};
  const publicCreateEntities = new Set();
  for (const roleName of ['visitor', 'member']) {
    const entityPolicies = roleDefinitions[roleName]?.entities ?? {};
    for (const [entityName, policy] of Object.entries(entityPolicies)) {
      if (policy?.create === true) publicCreateEntities.add(entityName);
    }
  }
  const formEntities = new Set(
    (app.views ?? [])
      .filter(view => view?.type === 'EntityForm' && typeof view.entity === 'string')
      .map(view => view.entity),
  );
  return [...publicCreateEntities].filter(entityName => !formEntities.has(entityName)).sort();
}

// The generated public submission form is the one View whose title the *compiler* writes,
// and it used to write it in exactly two languages: English when the locale said `en`, and
// Chinese for everything else. Measured on an Italian restaurant site (`it-IT`): the hero's
// primary button, the top-nav entry and the page heading all read 「提交Recensione」 -- a
// Chinese verb glued to an Italian noun, on the first screen of a product that had no other
// Chinese anywhere. The chrome tables in `compile-contract-app.mjs` cover the same locales;
// this small table is the *verb + noun* shape those tables do not carry (their `submit` is a
// button phrase like 「送出預訂」). A locale with no row falls back to English, never to
// Chinese: a Latin-script product with an English label is a product; one with a Chinese
// label is a defect.
const SUBMISSION_FORM_COPY = [
  [/^zh-(?:tw|hant|hk)/u, { title: label => `提交${label}`, description: '僅保存你主動提交的資訊；公開頁面不會顯示內部處理記錄。' }],
  [/^zh/u, { title: label => `提交${label}`, description: '仅保存你主动提交的信息；公开页面不会展示内部处理记录。' }],
  [/^ja/u, { title: label => `${label}を送信`, description: '送信された情報のみ保存されます。内部の処理記録は公開ページに表示されません。' }],
  [/^ko/u, { title: label => `${label} 제출`, description: '직접 제출한 정보만 저장됩니다. 내부 처리 기록은 공개 페이지에 표시되지 않습니다.' }],
  [/^it/u, { title: label => `Invia ${label}`, description: 'Salviamo solo le informazioni che scegli di inviare; le note interne restano private.' }],
  [/^pt/u, { title: label => `Enviar ${label}`, description: 'Guardamos apenas as informações que você escolher enviar; os registros internos permanecem privados.' }],
  [/^es/u, { title: label => `Enviar ${label}`, description: 'Solo guardamos la información que decidas enviar; los registros internos se mantienen privados.' }],
  [/^fr/u, { title: label => `Envoyer ${label}`, description: 'Seules les informations que vous choisissez d’envoyer sont enregistrées ; le suivi interne reste privé.' }],
  [/^de/u, { title: label => `${label} einreichen`, description: 'Gespeichert werden nur die Angaben, die Sie selbst einreichen; interne Vermerke bleiben privat.' }],
  [/^nl/u, { title: label => `${label} versturen`, description: 'Alleen wat u zelf verstuurt wordt bewaard; interne aantekeningen blijven privé.' }],
  [/^da/u, { title: label => `Send ${label}`, description: 'Kun det, du selv sender, gemmes; interne noter forbliver private.' }],
  [/^tr/u, { title: label => `${label} gönder`, description: 'Yalnızca göndermeyi seçtiğiniz bilgiler saklanır; dahili kayıtlar gizli kalır.' }],
  [/^ru/u, { title: label => `Отправить ${label}`, description: 'Сохраняется только то, что вы отправляете сами; внутренние записи остаются закрытыми.' }],
  [/^ar/u, { title: label => `إرسال ${label}`, description: 'نحفظ فقط المعلومات التي تختار إرسالها؛ وتبقى سجلات المعالجة الداخلية خاصة.' }],
];
const SUBMISSION_FORM_FALLBACK = { title: label => `Submit ${label}`, description: 'Only information you choose to submit is saved; internal handling records stay private.' };

export function publicSubmissionCopy(locale) {
  const normalized = String(locale ?? '').trim().toLowerCase();
  if (!normalized) return SUBMISSION_FORM_COPY[1][1];
  const row = SUBMISSION_FORM_COPY.find(([pattern]) => pattern.test(normalized));
  return row ? row[1] : SUBMISSION_FORM_FALLBACK;
}

export function ensurePublicSubmissionSurfaces(appDefinition, locale = appDefinition?.app?.locale) {
  const upgraded = structuredClone(appDefinition);
  const app = upgraded?.app ?? upgraded ?? {};
  const missingEntities = missingPublicSubmissionForms(upgraded);

  const existingViewIds = new Set((app.views ?? []).map(view => view?.id).filter(Boolean));
  const formByEntity = new Map();
  const systemField = /^(?:id|ownerId|tenantId|createdBy|createdAt|updatedAt|submittedAt|source)$/u;
  const submissionCopy = publicSubmissionCopy(locale);
  for (const entityName of missingEntities) {
    const entity = (app.entities ?? []).find(candidate => candidate?.name === entityName);
    if (!entity) continue;
    const baseId = `${entityName
      .replace(/([a-z0-9])([A-Z])/gu, '$1-$2')
      .replace(/[^a-z0-9]+/giu, '-')
      .replace(/^-|-$/gu, '')
      .toLowerCase()}-submission-form`;
    let viewId = baseId;
    let suffix = 2;
    while (existingViewIds.has(viewId)) {
      viewId = `${baseId}-${suffix}`;
      suffix += 1;
    }
    existingViewIds.add(viewId);
    const fields = (entity.fields ?? [])
      .filter(field =>
        field?.readOnly !== true &&
        field?.name !== entity.stateField &&
        !systemField.test(field?.name ?? '') &&
        !['createdTime', 'updatedTime', 'autoNumber'].includes(field?.type))
      .map(field => field.name);
    const stateField = (entity.fields ?? []).find(field => field?.name === entity.stateField);
    const firstState = stateField?.options?.[0];
    const stateValue = typeof firstState === 'object' ? firstState?.value : firstState;
    const form = {
      id: viewId,
      type: 'EntityForm',
      title: submissionCopy.title(entity.label ?? entityName),
      description: submissionCopy.description,
      entity: entityName,
      fields,
      mode: 'create',
      ...(entity.stateField && stateValue !== undefined
        ? { initialValues: { [entity.stateField]: stateValue } }
        : {}),
    };
    formByEntity.set(entityName, form);
  }

  const generatedForms = [...formByEntity.values()];
  const publicCreateEntities = new Set();
  for (const roleName of ['visitor', 'member']) {
    for (const [entityName, policy] of Object.entries(app.roles?.roles?.[roleName]?.entities ?? {})) {
      if (policy?.create === true) publicCreateEntities.add(entityName);
    }
  }
  const publicSubmissionForms = [...(app.views ?? []), ...generatedForms]
    .filter(view => view?.type === 'EntityForm' && publicCreateEntities.has(view.entity));
  if (publicSubmissionForms.length === 1) {
    const targetView = publicSubmissionForms[0].id;
    const submissionAction = /(?:提交|预约|报名|订阅|联系|咨询|申请|合作|邀约|获取|加入|收藏|候补|通知|submit|book|register|subscribe|contact|apply|inquir|appointment|collect|reserve|favou?rite|interest|wait(?:ing)?\s*list|join|notify)/iu;
    app.views = (app.views ?? []).map(view => ({
      ...view,
      ...(Array.isArray(view?.sections)
        ? {
            sections: view.sections.map(section => ({
              ...section,
              ...(Array.isArray(section?.actions)
                ? {
                    actions: section.actions.map(action => {
                      const bindsConversion = action?.url === '#conversion';
                      const bindsUnresolvedSubmission =
                        !action?.targetView &&
                        (!action?.url || action.url.startsWith('#')) &&
                        submissionAction.test(action?.label ?? '');
                      if (!bindsConversion && !bindsUnresolvedSubmission) return action;
                      const boundAction = { ...action, targetView };
                      delete boundAction.url;
                      return boundAction;
                    }),
                  }
                : {}),
            })),
          }
        : {}),
    }));
  }
  if (generatedForms.length > 0) {
    app.views = [...(app.views ?? []), ...generatedForms];
    // And the navigation entry, in the same step that creates the page.
    //
    // Without this the two artefacts disagree about the product. Measured on a 15-View
    // ToC app: three forms were synthesized here, `final-app-definition.json` was written
    // with 18 views and 15 navigation entries, and `open-shell.mjs`'s `navigationFor`
    // then appended the three un-navigated views into `contract.ts` — deliberately, since
    // a page the product ships is a page a person can reach — giving the browser 18. The
    // QA collector reads `final-app-definition.json`, expected 15, and reported four
    // findings: one navigation-count mismatch and three `unexpected reachable navigation`.
    // Nothing was wrong with the pages; the file that describes them was simply written
    // before the last thing that changed them.
    //
    // The roles are gated on `create`, not on `read`, which is the second half of the same
    // defect. `navigationFor` appends with `roles: []` — reachable by everyone — so a
    // `member` who may create an order was also offered 「提交门店预约」 and
    // 「提交会员订阅」 for entities they cannot create. `create` is the capability a
    // submission form exercises, and it is what the collector itself checks for an
    // `EntityForm` (`entityCapability: view?.type === 'EntityForm' ? 'create' : 'read'`).
    // A role with `access: '*'` clears it the same way it clears every other gate.
    const createRolesFor = entityName => Object.entries(app.roles?.roles ?? {})
      .filter(([, role]) => role?.access === '*' || role?.access === true
        || role?.entities?.[entityName]?.create === true)
      .map(([roleId]) => roleId);
    const navigated = new Set((app.navigation ?? []).map(item => item?.view ?? item?.viewId));
    const additions = generatedForms
      .filter(form => !navigated.has(form.id))
      .map(form => {
        const roles = createRolesFor(form.entity);
        return {
          label: form.title ?? form.id,
          view: form.id,
          ...(roles.length > 0 ? { roles } : {}),
        };
      });
    if (additions.length > 0) app.navigation = [...(app.navigation ?? []), ...additions];
  }
  return upgraded;
}

export function ensureOperationalManagementNavigation(appDefinition) {
  const upgraded = structuredClone(appDefinition);
  if (upgraded?.audience !== 'tob') return upgraded;
  const app = upgraded?.app ?? upgraded ?? {};
  const viewsById = new Map((app.views ?? []).map(view => [view?.id, view]));
  const isWritableEntityView = view => {
    const actions = (view?.actions ?? []).map(action =>
      typeof action === 'string' ? action : action?.id ?? action?.action ?? action?.type,
    );
    return typeof view?.entity === 'string'
      && actions.includes('create')
      && actions.includes('update');
  };
  const authorisedWriteRoles = entityName => Object.entries(app.roles?.roles ?? {})
    .filter(([, role]) => {
      const permission = role?.entities?.[entityName];
      if (role?.access === '*' || role?.access === true) return true;
      const canRead = permission?.read === true || typeof permission?.read === 'string';
      const canCreate = permission?.create === true || typeof permission?.create === 'string';
      const canUpdate = permission?.update === true || typeof permission?.update === 'string';
      return canRead && canCreate && canUpdate;
    })
    .map(([roleId]) => roleId);
  const reachableManagementItem = (app.navigation ?? []).find(item =>
    isWritableEntityView(viewsById.get(item?.view ?? item?.viewId)),
  );
  if (reachableManagementItem) {
    // An entry that scopes itself to nobody is already reachable by everybody, and this
    // function's whole job -- make sure a tob product has a management destination somebody
    // can open -- is done the moment one exists. Writing a role list onto it is not a
    // no-op and not a widening: `viewReachableBy` reads a non-empty list as a *whitelist*,
    // ahead of any grant, so the union turned "everybody" into "these four".
    //
    // Measured on the eight PRDs of an acceptance run: seven were `tob`, and this branch
    // fired on six of them against an entry the payload, the pack and `derive` had all left
    // unscoped. Twice it locked a role out of a page the contract grants it. A clinic's
    // `doctor` holds `read` on Patient and the API returns the rows -- the entry became
    // `[admin, subadmin, technician]` because `doctor` cannot `create` a patient, and 患者管理
    // vanished from the doctor's product. A sales console's `personel` holds row-scoped
    // `read` + `create` on Sale but not `update`, and lost 销售列表 -- while the PRD says in
    // as many words 「员工…查看自己的历史销售记录」. The other four narrowed to a list that
    // happened to contain every role, which is the same bug not yet firing.
    //
    // So: widen a scope somebody wrote, never invent one. A contract that wants this page
    // scoped says so on the entry, and a contract that wants it withheld from a role says so
    // in the grants -- which `viewReachableBy` reads on its own, three lines further down.
    const declared = reachableManagementItem.roles ?? [];
    if (declared.length === 0) return upgraded;
    const reachableManagementView = viewsById.get(
      reachableManagementItem.view ?? reachableManagementItem.viewId,
    );
    reachableManagementItem.roles = [...new Set([
      ...declared,
      ...authorisedWriteRoles(reachableManagementView.entity),
    ])];
    return upgraded;
  }
  let managementView = (app.views ?? []).find(view =>
    view?.type === 'EntityList' && isWritableEntityView(view),
  );
  if (!managementView) {
    const nestedViews = [];
    const visitNestedViews = view => {
      for (const collectionKey of ['children', 'tabs']) {
        for (const entry of view?.[collectionKey] ?? []) {
          const nestedView = entry?.inline ?? entry;
          if (!nestedView || typeof nestedView !== 'object') continue;
          nestedViews.push(nestedView);
          visitNestedViews(nestedView);
        }
      }
    };
    for (const view of app.views ?? []) visitNestedViews(view);
    const nestedManagementView = nestedViews.find(view =>
      view?.type === 'EntityList' && isWritableEntityView(view),
    );
    if (nestedManagementView) {
      const existingViewIds = new Set((app.views ?? []).map(view => view?.id).filter(Boolean));
      const baseId = `${nestedManagementView.id ?? nestedManagementView.entity}-management`;
      let promotedId = baseId;
      let suffix = 2;
      while (existingViewIds.has(promotedId)) {
        promotedId = `${baseId}-${suffix}`;
        suffix += 1;
      }
      managementView = { ...nestedManagementView, id: promotedId };
      app.views = [...(app.views ?? []), managementView];
    }
  }
  if (!managementView) return upgraded;
  const roles = authorisedWriteRoles(managementView.entity);
  app.navigation = [
    ...(app.navigation ?? []),
    {
      label: managementView.title ?? managementView.label ?? managementView.id,
      view: managementView.id,
      roles,
    },
  ];
  return upgraded;
}

export function ensureRequiredViewNavigation(appDefinition, requirements = []) {
  const upgraded = structuredClone(appDefinition);
  const app = upgraded?.app ?? upgraded ?? {};
  const viewsById = new Map((app.views ?? []).map(view => [view?.id, view]));
  const reachable = new Set((app.navigation ?? []).map(item => item?.view ?? item?.viewId));
  const requiredViewIds = new Set((requirements ?? [])
    .filter(requirement => requirement?.decision === 'accepted')
    .flatMap(requirement => requirement?.contractKeys ?? [])
    .filter(key => String(key).startsWith('view:'))
    .map(key => String(key).slice('view:'.length)));
  // Which roles a synthesized entry names, and it has to be the question `viewReachableBy`
  // asks or the entry contradicts the router it feeds.
  //
  // `read` alone was the wrong half of it. A submission surface is `read: false, create:
  // true` by design -- a visitor lodges a booking and must not browse everyone else's -- and
  // 38% of the shipped packs declare at least one such role/entity pair. An entry listing
  // only the readers hands the router a whitelist that excludes the exact role the form was
  // built for, and `viewReachableBy` checks that list *before* it looks at a grant. Same
  // capability set as the router, including its `EntityForm` narrowing: a form is the create
  // operation itself, and a read-only role in it can only refuse.
  const rolesFor = view => {
    const capabilities = view?.type === 'EntityForm'
      ? ['create']
      : ['read', 'create', 'update', 'delete'];
    return Object.entries(app.roles?.roles ?? {})
      .filter(([, role]) => {
        if (role?.access === '*' || role?.access === true) return true;
        const grants = role?.entities?.[view?.entity];
        return capabilities.some(capability => grants?.[capability] === true
          || typeof grants?.[capability] === 'string');
      })
      .map(([roleId]) => roleId);
  };
  const additions = [];
  for (const viewId of requiredViewIds) {
    const view = viewsById.get(viewId);
    if (!view || reachable.has(viewId)) continue;
    const roles = rolesFor(view);
    additions.push({
      label: view.title ?? view.label ?? view.id,
      view: view.id,
      ...(roles.length > 0 ? { roles } : {}),
    });
    reachable.add(viewId);
  }
  if (additions.length > 0) app.navigation = [...(app.navigation ?? []), ...additions];
  return upgraded;
}

function seoHead(appDefinition) {
  // `<title>` / `<meta name=description>` / `<meta name=keywords>` from a declared `seo`
  // block, and nothing when none is declared.
  //
  // Deliberately not defaulted from the app definition's own `description` / `keywords`:
  // those are the pack matcher's fields — the description reads "Domain authored from the
  // request: X" and the keywords are entity names — so falling back to them would print
  // build-time bookkeeping into the page's own metadata, which is worse than the template's
  // silence. A request that dictates this copy (5 of 101 in the corpus do, and check it by
  // reading the page source) declares `seo` in the payload; every other product is byte
  // for byte what it was.
  const seo = appDefinition?.app?.seo ?? appDefinition?.seo ?? null;
  if (!seo || typeof seo !== 'object') return { title: null, tags: '' };
  const text = value => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);
  const list = value => (Array.isArray(value)
    ? text(value.filter(entry => typeof entry === 'string').join(', '))
    : text(value));
  const description = text(seo.description);
  const keywords = list(seo.keywords);
  const tags = [
    description ? `    <meta name="description" content="${escapeHtmlText(description)}" />` : null,
    keywords ? `    <meta name="keywords" content="${escapeHtmlText(keywords)}" />` : null,
  ].filter(Boolean);
  return { title: text(seo.title), tags: tags.length > 0 ? `\n${tags.join('\n')}` : '' };
}

function escapeHtmlText(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function inspectOutputRoot(outputRoot, templateRoot) {
  let existingEntries;
  try {
    existingEntries = await readdir(outputRoot, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return { exists: false, entries: [] };
    throw error;
  }

  const templateEntries = new Set(await readdir(templateRoot));
  const conflicts = existingEntries
    .filter(entry => templateEntries.has(entry.name) || (entry.isDirectory() && entry.name !== '.git'))
    .map(entry => entry.name)
    .sort((left, right) => left.localeCompare(right, 'en'));
  if (conflicts.length > 0) {
    throw new Error(`Output directory conflicts with template entries: ${conflicts.join(', ')}`);
  }
  return { exists: true, entries: existingEntries.map(entry => entry.name) };
}

async function writeDeployConfig(outputRoot, template) {
  const configPath = path.join(outputRoot, '.dajgoc.json');
  try {
    await access(configPath);
    return;
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  const deploy =
    template === 'web-static'
      ? { type: 'static', rootDir: '.', outputDir: 'dist' }
      : { type: 'fullstack', rootDir: '.' };
  await writeFile(configPath, `${JSON.stringify({ deploy }, null, 2)}\n`);
}

export function attachVisualAdoptionContractMarkers(source, visualAdoption) {
  if (typeof source !== 'string' || !source.includes('data-visual-contract="')) return source;
  const structure = visualAdoption?.structureContract;
  const tokens = [
    ...(structure?.desktopRegions ?? []).map(region => `layout:${region.id ?? region.viewId}`),
    ...(structure?.mobileRegions ?? []).map(region => `responsive:${region.id ?? region.viewId}`),
    ...(structure?.signature?.id ? [`signature:${structure.signature.id}`] : []),
  ].filter(Boolean);
  let markedSource = tokens.length === 0
    ? source
    : source.replace(
      /data-visual-contract="([^"]*)"/u,
      (_match, current) => `data-visual-contract="${[...new Set([...current.split(/\s+/u), ...tokens])].filter(Boolean).join(' ')}"`,
    );
  const nativeTagsByKind = {
    photography: ['img'],
    video: ['video'],
    canvas: ['canvas'],
    illustration: ['dl', 'ol', 'svg'],
    diagram: ['ol', 'dl', 'svg'],
    chart: ['dl', 'svg'],
  };
  for (const item of visualAdoption?.visualContentPlan?.items ?? []) {
    if (markedSource.includes(`data-visual-media=${JSON.stringify(item.id)}`)) continue;
    for (const tag of nativeTagsByKind[item.kind] ?? []) {
      const pattern = new RegExp(`<${tag}\\b(?![^>]*data-visual-media)`, 'u');
      const nextSource = markedSource.replace(
        pattern,
        `<${tag} data-visual-media=${JSON.stringify(item.id)} data-visual-kind=${JSON.stringify(item.kind)} aria-label=${JSON.stringify(item.accessibilityLabel ?? item.purpose ?? item.id)}`,
      );
      if (nextSource !== markedSource) {
        markedSource = nextSource;
        break;
      }
    }
  }
  return markedSource;
}

export function filterVisualContentPlanForAvailableMedia(app, visualContentPlan) {
  const availableKinds = new Set();
  const visit = value => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (typeof child === 'string' && child.trim()) {
        if (key === 'image') availableKinds.add('photography');
        if (key === 'video') availableKinds.add('video');
        if (['illustration', 'diagram', 'chart', 'canvas'].includes(key)) availableKinds.add(key);
      }
      visit(child);
    }
  };
  visit(app);
  const availableItems = (visualContentPlan?.items ?? []).filter(item =>
    availableKinds.has(item.kind),
  );
  return {
    ...(visualContentPlan ?? {}),
    items: availableItems.length >= 2 ? availableItems : [],
  };
}

// `projectName` is a directory slug (`toc-restaurant`); the contract carries the
// product's own name (`苔庭`). Nothing ever passed projectTitle, so every generated
// storefront branded its header and its browser tab with the slug -- the single
// loudest tell that the page was a scaffold rather than a restaurant.
export function productTitle({ appDefinition, projectTitle, projectName } = {}) {
  const requested = typeof projectTitle === 'string' ? projectTitle.trim() : '';
  const authored = typeof appDefinition?.app?.name === 'string' ? appDefinition.app.name.trim() : '';
  return requested || authored || projectName;
}

export async function createViteApp(options) {
  if (!TEMPLATES.has(options.template))
    throw new Error(`Unsupported template: ${options.template}`);
  const visualRecommendationMode = options.visualRecommendationMode ?? 'advisory';
  if (!VISUAL_RECOMMENDATION_MODES.has(visualRecommendationMode)) {
    throw new Error(`Unsupported visual recommendation mode: ${visualRecommendationMode}`);
  }
  if (!/^[a-z0-9][a-z0-9-]*$/u.test(options.projectName)) {
    throw new Error(`Invalid project name: ${options.projectName}`);
  }
  const templateRoot = path.join(options.templatesRoot, options.template);
  const selected = await selectIndustryPack({
    industryPacksRoot: options.industryPacksRoot,
    packId: options.industryPack,
  });
  const sourceAppDefinition = structuredClone(selected.appDefinition);
  const sourceLocale = inferContractLocale(selected.appDefinition);
  const generationLocale = resolveGenerationLocale({
    locale:
      options.generationLocale?.locale
      ?? options.localization?.locale
      ?? sourceLocale,
    market: options.generationLocale?.market,
    currency: options.generationLocale?.currency,
    timeZone: options.generationLocale?.timeZone,
    direction: options.generationLocale?.direction,
  });
  const localization = options.localization ?? {
    locale: generationLocale.locale,
    messages: {},
  };
  selected.appDefinition = applyContractLocalization(selected.appDefinition, {
    ...localization,
    locale: generationLocale.locale,
  });
  if (options.visualContentPlan) {
    selected.appDefinition.app['design'] = {
      ...(selected.appDefinition.app['design'] ?? {}),
      visualContentPlan: options.visualContentPlan,
    };
  }
  selected.appDefinition = ensureOperationalManagementNavigation(
    ensurePublicSubmissionSurfaces(selected.appDefinition, generationLocale.locale),
  );
  selected.appDefinition = ensureRequiredViewNavigation(
    selected.appDefinition,
    options.requirements,
  );
  // Prompt-scope pruning (SOURCES.md): a sparse prompt keeps only its mapped
  // views plus the smallest coherent operating loop; pack extras stay out.
  // Fixture, planning, and contract-layer scope shrink automatically because
  // they derive from rendered views. The unpruned pack copy is still written
  // to industry/app-definition.json for audit.
  const scopePruning = promptScopePruning(selected.appDefinition, {
    prompt: options.prompt,
    requirements: options.requirements,
    template: options.template,
    // No request to prune against — see `packScope` in prompt-scope-pruning.mjs.
    packScope: options.packScope,
  });
  selected.appDefinition = scopePruning.appDefinition;
  const visualSelection = options.visualReferencePack
    ? await selectIndustryPack({
        industryPacksRoot: options.industryPacksRoot,
        packId: options.visualReferencePack,
      })
    : selected;
  if (
    options.visualReferencePack &&
    (selected.visualRecommendation.audience !== visualSelection.visualRecommendation.audience ||
      selected.visualRecommendation.industry !== visualSelection.visualRecommendation.industry)
  ) {
    throw new Error('visualReferencePack must match the primary pack audience and industry');
  }
  const visualReferenceSource = path.join(visualSelection.root, 'visual-reference.webp');
  const hasVisualReference = await access(visualReferenceSource)
    .then(() => true)
    .catch(() => false);
  if (options.visualReferencePack && !hasVisualReference) {
    throw new Error(`visualReferencePack has no visual-reference.webp: ${options.visualReferencePack}`);
  }
  const visualAdoption = createVisualAdoptionManifest({
    recommendation: selected.visualRecommendation,
    businessPack: options.industryPack,
    visualReferencePack:
      options.visualReferencePack ?? (hasVisualReference ? options.industryPack : null),
    hasVisualReference,
    visualReferenceAnalysis: options.visualReferenceAnalysis,
    visualOverrideReason: options.visualOverrideReason,
    visualOverride: options.visualOverride,
    visualContentPlan: options.visualContentPlan,
  });
  selected.appDefinition.app = {
    ...selected.appDefinition.app,
    design: {
      ...(selected.appDefinition.app?.design ?? {}),
      visualStructureContract: visualAdoption.structureContract,
    },
  };
  selected.appDefinition = persistMissingSemanticVariantIds(selected.appDefinition);
  const componentSelection = selectBusinessComponents({
    requested: options.components,
    pack: selected.pack,
    appDefinition: selected.appDefinition,
    catalog: options.catalog,
  });
  const initialPageFamilyPlan = createPageFamilyPlan({
    appDefinition: selected.appDefinition,
    audience: selected.pack.audience,
  });
  const compilerOwnedViewIds = compilerOwnedSurfaceIds({
    template: options.template,
    appDefinition: selected.appDefinition,
    components: componentSelection.components,
    audience: selected.pack.audience,
  });
  const plannedViewIds = initialPageFamilyPlan.views.map(view => view.viewId);
  const missingSubmissionForms = missingPublicSubmissionForms(selected.appDefinition);
  const deterministicContractComplete =
    plannedViewIds.length > 0 &&
    missingSubmissionForms.length === 0 &&
    plannedViewIds.every(viewId => compilerOwnedViewIds.includes(viewId));
  const fixturePlan = populateOperationalResourceFixtures(
    createFixturePlan(selected.appDefinition),
    selected.appDefinition,
  );
  const rawCompiledFiles = deterministicContractComplete
    ? compileContractApp({
        template: options.template,
        appDefinition: selected.appDefinition,
        components: componentSelection.components,
        projectTitle: productTitle({
          appDefinition: selected.appDefinition,
          projectTitle: options.projectTitle,
          projectName: options.projectName,
        }),
        audience: selected.pack.audience,
        visualReferenceAvailable: hasVisualReference,
        generationLocale,
        localizationMessages: localization.messages ?? {},
        fixturePlan,
      })
    : {};
  const compiledFiles = rawCompiledFiles['client/src/pages/Home.tsx']
    ? {
        ...rawCompiledFiles,
        'client/src/pages/Home.tsx': attachVisualAdoptionContractMarkers(
          rawCompiledFiles['client/src/pages/Home.tsx'],
          visualAdoption,
        ),
      }
    : rawCompiledFiles;
  const compiledHome = compiledFiles['client/src/pages/Home.tsx'] ?? '';
  const componentIsRendered = name =>
    compiledHome.includes(`import { ${name} }`) && compiledHome.includes(`<${name}`);
  const pageFamilyPlan = deterministicContractComplete
    ? createCompiledPageFamilyPlan(
        initialPageFamilyPlan,
        componentSelection.components,
        selected.appDefinition.app?.name ?? options.projectName,
      )
    : initialPageFamilyPlan;
  if (deterministicContractComplete) {
    Object.assign(
      compiledFiles,
      createPageFamilyPresentationFiles(pageFamilyPlan, {
        publicApp:
          options.template === 'web-static' ||
          selected.pack.audience === 'toc' ||
          selected.appDefinition?.audience === 'toc',
      }),
    );
    // The header leaves the frozen shell before the family runtime is attached, so the
    // shell that ships never contains one the batch cannot rewrite.
    const appChrome = extractAppChrome(compiledHome);
    // The public shell hands over its header; the operational one has no header to hand
    // over and hands over its topology instead. Neither shell has both, but the file is
    // composed rather than branched so that a shell which grows one keeps the other.
    const appShell = extractShellTopology(appChrome.source);
    const chromeParts = [
      ...(appChrome.header ? [appChromeSource(appChrome.header, appChrome.props, appChrome.runtimeNames)] : []),
      ...(appShell.shell ? [appShellSource(appShell.shell)] : []),
    ];
    if (chromeParts.length > 0) {
      compiledFiles[APP_CHROME_PATH] =
        `${appShell.shell ? "import type { ReactNode } from 'react';\n" : ''}${chromeParts.join('\n')}`;
    }
    compiledFiles['client/src/pages/Home.tsx'] = attachPageFamilyRenderKeys(
      attachPageFamilyPresentationRuntime(appShell.source),
      pageFamilyPlan,
    );
    selected.appDefinition = persistCompiledSemanticVariants(
      selected.appDefinition,
      pageFamilyPlan,
    );
  }
  const contractLayers = createContractLayerProjections(selected.appDefinition);
  validateContractLayerProjections({
    appDefinition: selected.appDefinition,
    ...contractLayers,
  });
  const componentAdoption = createComponentAdoptionManifest({
    mode: componentSelection.mode,
    candidates: componentSelection.candidates,
  });
  if (deterministicContractComplete) {
    componentAdoption.decisions = componentAdoption.decisions.map(decision =>
      componentIsRendered(decision.name)
        ? {
            ...decision,
            status: 'reuse',
            rationale: '合同编译器直接导入并渲染该业务组件，承载可达行业 View。',
            evidence: ['client/src/pages/Home.tsx'],
          }
        : decision,
    );
  }
  const componentIntegration = createComponentIntegrationManifest({
    appDefinition: selected.appDefinition,
    candidates: componentSelection.candidates,
  });
  if (deterministicContractComplete) {
    componentIntegration.mappings = componentIntegration.mappings.map(mapping =>
      compilerOwnedViewIds.includes(mapping.viewId) && componentIsRendered(mapping.component)
        ? {
            ...mapping,
            status: 'reuse',
            rationale: '合同编译器在产品页中直接渲染该组件并绑定对应 View。',
            evidence: ['client/src/pages/Home.tsx'],
          }
        : mapping,
    );
  }
  const closure = resolveCatalogClosure(componentSelection.components, options.catalog);
  const domainPlan = compileDomainPlan(contractLayers.domain, { template: options.template });
  const implementationRuntimeAuthority = options.databaseCapabilities?.tool === 'supabase_execute_sql'
    ? 'supabase-rls'
    : 'server';
  const initialImplementationCoverage = createImplementationCoverageManifest(
    selected.appDefinition,
    { template: options.template, runtimeAuthority: implementationRuntimeAuthority },
  );
  const requirementSources = [];
  if (options.requirementSource) {
    requirementSources.push(
      await readFile(
        path.resolve(
          options.configPath ? path.dirname(options.configPath) : process.cwd(),
          options.requirementSource,
        ),
        'utf8',
      ),
    );
  }
  if (requirementSources.length === 0) requirementSources.push(String(options.prompt ?? ''));
  const sourceRequirements = extractScopedSourceRequirements(
    requirementSources,
    options.requirementAudience,
  );
  const executionProfile = resolveExecutionProfile({
    requested: options.executionProfile,
    prompt: options.prompt,
  });
  const requirementBaseline = createRequirementBaseline({
    requirements: options.requirements ?? [],
    implementationCoverage: initialImplementationCoverage,
    mode: options.completenessMode ?? 'auto',
    sourceRequirements,
  });
  const requirementCoverage = {
    schemaVersion: 1,
    baselineSha256: requirementBaseline.sha256,
    requirements: requirementBaseline.requirements,
  };
  const requirementVerdict = validateRequirementCoverage({
    contract: selected.appDefinition,
    coverage: requirementCoverage,
    baseline: requirementBaseline,
    template: options.template,
    // Returns the gaps instead of throwing — see `packScope` there.
    packScope: options.packScope,
  });
  const promptBusinessContract = createPromptBusinessContract({
    prompt: options.prompt,
    industryPack: options.industryPack,
    audience: selected.pack.audience,
    generationLocale,
    requirementBaseline,
    implementationCoverage: initialImplementationCoverage,
  });
  validatePromptBusinessContract({
    contract: promptBusinessContract,
    implementationCoverage: initialImplementationCoverage,
    requirementBaseline,
  });
  const databaseCapabilities = options.databaseCapabilities ?? { schemaVersion: 1 };
  const databaseTarget = resolveDatabaseTarget({
    template: options.template,
    requested: options.database,
    existing: options.existingDatabaseTarget,
    capabilities: databaseCapabilities,
    contractDigest: domainPlan.contractDigest,
    intentEvidence: databaseIntentEvidence(options.prompt, options.databaseIntent),
  });
  const serializedCapabilities = databaseTarget ? JSON.stringify(databaseCapabilities) : null;
  if (serializedCapabilities && Buffer.byteLength(serializedCapabilities) > 512) {
    throw new Error('DATABASE_CAPABILITY_INVALID: serialized capabilities exceed 512 bytes');
  }
  const serializedTarget = databaseTarget ? serializeDatabaseTarget(databaseTarget) : null;

  assertDatabaseProviderInstallable(databaseTarget);

  await inspectOutputRoot(options.outputRoot, templateRoot);
  await cp(templateRoot, options.outputRoot, {
    recursive: true,
  });
  await rm(path.join(options.outputRoot, 'client/src/pages/ComponentShowcase.tsx'), {
    force: true,
  });
  const notFoundPath = path.join(options.outputRoot, 'client/src/pages/NotFound.tsx');
  const notFoundSource = await readFile(notFoundPath, 'utf8').catch(error => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (notFoundSource !== null) {
    await writeFile(
      notFoundPath,
      localizeNotFoundSource(notFoundSource, generationLocale.locale),
    );
  }
  await writeDeployConfig(options.outputRoot, options.template);

  const packagePath = path.join(options.outputRoot, 'package.json');
  const packageJson = JSON.parse(await readFile(packagePath, 'utf8'));
  packageJson.name = options.projectName;
  const originalBuild = packageJson.scripts?.build;
  if (typeof originalBuild !== 'string') {
    throw new Error('Selected template is missing a build script');
  }
  packageJson.scripts['verify:generated'] = GENERATED_VERIFY_COMMAND;
  packageJson.scripts.build = `${GENERATED_VERIFY_COMMAND} && ${originalBuild}`;
  await writeFile(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);

  const generatedQualityRoot = path.join(options.outputRoot, '.manus/quality');
  const sourceScriptsRoot = path.dirname(fileURLToPath(import.meta.url));
  await mkdir(generatedQualityRoot, { recursive: true });
  for (const scriptName of GENERATED_QUALITY_SCRIPTS) {
    await cp(path.join(sourceScriptsRoot, scriptName), path.join(generatedQualityRoot, scriptName));
  }

  const projectTitle = productTitle({
    appDefinition: selected.appDefinition,
    projectTitle: options.projectTitle,
    projectName: options.projectName,
  });
  const indexHtmlPath = path.join(options.outputRoot, 'client/index.html');
  try {
    const indexHtml = await readFile(indexHtmlPath, 'utf8');
    await writeFile(
      indexHtmlPath,
      localizeHtmlDocument(
        (() => {
          const seo = seoHead(selected.appDefinition);
          const titled = indexHtml.replaceAll(
            '{{project_title}}', escapeHtmlText(seo.title ?? projectTitle));
          return seo.tags === '' ? titled : titled.replace('</title>', `</title>${seo.tags}`);
        })(),
        generationLocale,
      ),
    );
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      throw error;
    }
  }

  const industryOutput = path.join(options.outputRoot, 'industry');
  await mkdir(industryOutput, { recursive: true });
  for (const [key, fileName] of Object.entries(industryPackAssetNames)) {
    const asset = key === 'appDefinition' ? sourceAppDefinition : selected[key];
    await writeFile(
      path.join(industryOutput, fileName),
      `${JSON.stringify(asset, null, 2)}\n`,
    );
  }
  if (hasVisualReference) {
    // Copied for Discover viewing and adoption evidence only; it is never a
    // runtime asset, so it stays out of client/public.
    await cp(visualReferenceSource, path.join(industryOutput, 'visual-reference.webp'));
    if (!options.visualOverrideReason && options.visualReferenceAnalysis) {
      await writeFile(
        path.join(industryOutput, 'visual-reference-analysis.json'),
        `${JSON.stringify(options.visualReferenceAnalysis, null, 2)}\n`,
      );
    }
  }
  await writeFile(
    path.join(industryOutput, 'visual-adoption.json'),
    `${JSON.stringify(visualAdoption, null, 2)}\n`,
  );
  await writeFile(
    path.join(industryOutput, 'final-app-definition.json'),
    `${JSON.stringify(selected.appDefinition, null, 2)}\n`,
  );
  await writeFile(
    path.join(industryOutput, 'scope-pruning.json'),
    `${JSON.stringify(scopePruning.record, null, 2)}\n`,
  );
  for (const [fileName, value] of [
    ['domain-contract.json', contractLayers.domain],
    ['surface-contract.json', contractLayers.surface],
    ['experience-seed.json', contractLayers.experience],
    ['scope-index.json', contractLayers.scope],
  ]) {
    await writeFile(path.join(industryOutput, fileName), `${JSON.stringify(value, null, 2)}\n`);
  }
  await writeFile(
    path.join(industryOutput, 'generation-locale.json'),
    `${JSON.stringify({
      schemaVersion: 1,
      locale: generationLocale.locale,
      market: generationLocale.market,
      currency: generationLocale.currency,
      timeZone: generationLocale.timeZone,
      direction: generationLocale.direction,
      sourceLocale,
      localizationMessages: Object.keys(localization.messages ?? {}).length,
    }, null, 2)}\n`,
  );
  await writeFile(
    path.join(industryOutput, 'localization.json'),
    `${JSON.stringify({
      schemaVersion: 1,
      locale: generationLocale.locale,
      messages: localization.messages ?? {},
    }, null, 2)}\n`,
  );
  await writeFile(
    path.join(industryOutput, 'domain-plan.json'),
    `${JSON.stringify(domainPlan, null, 2)}\n`,
  );
  await writeFile(
    path.join(industryOutput, 'page-family-plan.json'),
    `${JSON.stringify(pageFamilyPlan, null, 2)}\n`,
  );
  await writeFile(
    path.join(industryOutput, 'fixture-plan.json'),
    `${JSON.stringify(fixturePlan, null, 2)}\n`,
  );
  await writeFile(
    path.join(industryOutput, 'planning-brief.json'),
    `${JSON.stringify(createPlanningBrief({
      appDefinition: selected.appDefinition,
      pageFamilyPlan,
      fixturePlan,
      promptBusinessContract,
    }), null, 2)}\n`,
  );
  await writeFile(
    path.join(industryOutput, 'style-architecture.json'),
    `${JSON.stringify({
      schemaVersion: 1,
      mode: 'ai-authored-styles',
      tokensPath: '',
      shellPaths: [],
      familyStyles: {},
      visualStrategy: {
        audience: '',
        pageJobs: [],
        signature: '',
        typography: '',
        color: '',
        responsiveTopology: '',
        mediaPolicy: '',
        referenceDecision: { decision: 'pending', reason: '' },
      },
    }, null, 2)}\n`,
  );
  await writeFile(
    path.join(industryOutput, 'requirement-baseline.json'),
    `${JSON.stringify(requirementBaseline, null, 2)}\n`,
  );
  await writeFile(
    path.join(industryOutput, 'execution-profile.json'),
    `${JSON.stringify(executionProfile, null, 2)}\n`,
  );
  await writeFile(
    path.join(industryOutput, 'requirement-coverage.json'),
    `${JSON.stringify(requirementCoverage, null, 2)}\n`,
  );
  await writeFile(
    path.join(industryOutput, 'prompt-business-contract.json'),
    `${JSON.stringify(promptBusinessContract, null, 2)}\n`,
  );
  if (serializedCapabilities && serializedTarget) {
    await writeFile(
      path.join(options.outputRoot, '.manus/database-capabilities.json'),
      `${serializedCapabilities}\n`,
    );
    await writeFile(
      path.join(options.outputRoot, '.manus/database-target.json'),
      `${serializedTarget}\n`,
    );
    await installDatabaseProvider({
      outputRoot: options.outputRoot,
      providerAdaptersRoot: path.resolve(sourceScriptsRoot, '../ProviderAdapters'),
      target: databaseTarget,
      plan: domainPlan,
      fixturePlan,
    });
  }
  // Generated files carry the contract of the build that wrote them. When a later
  // build verifies the app, a mismatch shows up as type errors inside files the model
  // does not own (a recorded run: page-family chrome typed against a newer
  // PageFamilyPresentation than the scaffold emitted). Record the author so the
  // failure can say so instead of sending a repair into scaffold output.
  const skillIdentity = installedSkillIdentity(path.dirname(fileURLToPath(import.meta.url)));
  await mkdir(path.join(options.outputRoot, '.manus'), { recursive: true });
  await writeFile(
    path.join(options.outputRoot, '.manus/skill-build.json'),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        name: skillIdentity?.name ?? 'unknown',
        version: skillIdentity?.version ?? 'unknown',
        build: skillIdentity?.build ?? null,
        source: skillIdentity?.source ?? 'unresolved',
        // A source checkout's commit and whether it was clean. Without these an A/B
        // could not attribute an app to the arm that produced it, and a dirty arm was
        // scored as if it were reproducible.
        ...(skillIdentity?.commit ? { commit: skillIdentity.commit } : {}),
        ...(skillIdentity?.dirty === undefined ? {} : { dirty: skillIdentity.dirty }),
      },
      null,
      2,
    )}\n`,
  );
  const implementationCoveragePath = path.join(industryOutput, 'implementation-coverage.json');
  await writeFile(
    implementationCoveragePath,
    `${JSON.stringify(initialImplementationCoverage, null, 2)}\n`,
  );

  const businessComponentsRoot =
    options.businessComponentsRoot ??
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../BusinessComponents');
  const selectedCatalogEntries = (options.catalog ?? []).filter(entry =>
    componentSelection.components.includes(entry.name),
  );
  const sharedShapes = await sharedBindingShapes(businessComponentsRoot);
  const componentApi = createComponentApiManifest(
    componentSelection.components,
    options.catalog,
    componentSelection.candidates,
    await componentRequiredInputs(businessComponentsRoot, selectedCatalogEntries),
    {
      shared: sharedShapes,
      appearance: await appearanceKnobShapes(businessComponentsRoot),
      overrides: await componentBindingShapeOverrides(
        businessComponentsRoot,
        selectedCatalogEntries,
        sharedShapes,
      ),
    },
  );
  await writeFile(
    path.join(industryOutput, 'component-api.json'),
    `${JSON.stringify(componentApi, null, 2)}\n`,
  );
  await writeFile(
    path.join(industryOutput, 'component-adoption.json'),
    `${JSON.stringify(componentAdoption, null, 2)}\n`,
  );
  await writeFile(
    path.join(industryOutput, 'component-integration.json'),
    `${JSON.stringify(componentIntegration, null, 2)}\n`,
  );
  for (const [relativePath, source] of Object.entries(compiledFiles)) {
    const outputPath = path.join(options.outputRoot, relativePath);
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, source);
  }
  await writeFile(
    path.join(industryOutput, 'component-selection.json'),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        executionProfile,
        template: options.template,
        industryPack: options.industryPack,
        componentSelectionMode: componentSelection.mode,
        components: componentSelection.components,
        componentCandidates: componentSelection.candidates,
        catalog: options.catalog
          .filter(item => componentSelection.components.includes(item.name))
          .map(item => ({ name: item.name, copyRoot: item.copyRoot })),
        closure,
        visualRecommendationMode,
        visualReferencePack: options.visualReferencePack ?? null,
        visualReferenceAnalysis: options.visualReferenceAnalysis ?? null,
        visualOverrideReason: options.visualOverrideReason ?? null,
        visualOverride: options.visualOverride ?? null,
        visualContentPlan: options.visualContentPlan,
        generationLocale: {
          locale: generationLocale.locale,
          market: generationLocale.market,
          currency: generationLocale.currency,
          timeZone: generationLocale.timeZone,
          direction: generationLocale.direction,
        },
        extensions: options.extensions ?? {},
      },
      null,
      2,
    )}\n`,
  );
  const baseUiMaterialization = await materializeBaseUi({
    appRoot: options.outputRoot,
    templateRoot,
    reset: true,
  });
  await writeFile(
    path.join(industryOutput, 'component-materialization.json'),
    `${JSON.stringify({
      schemaVersion: 1,
      status: 'pending-batches',
      businessComponents: [],
      baseUiFiles: baseUiMaterialization.copied,
    }, null, 2)}\n`,
  );
  await writeFile(
    path.join(options.outputRoot, '.manus/context-access-policy.json'),
    `${JSON.stringify({
      schemaVersion: 1,
      defaultReadable: [
        'industry/current-domain-slice.json',
        'industry/current-surface-slice.json',
        'industry/component-api.json',
        '.manus/current-batch.json',
        'client/src product files',
        'materialized component files listed by the active batch receipt',
      ],
      forbiddenScans: [
        'entire BusinessComponents library',
        'entire client/src/components/ui library',
        '.manus/quality',
      ],
    }, null, 2)}\n`,
  );

  const discoveredImplementationCoverage = await discoverImplementationEvidence({
    root: options.outputRoot,
    manifest: initialImplementationCoverage,
  });
  await writeFile(
    implementationCoveragePath,
    `${JSON.stringify(discoveredImplementationCoverage, null, 2)}\n`,
  );

  const clientSourceRoot = path.join(options.outputRoot, 'client/src');
  // Explicit style directives in the user prompt override the pack
  // recommendation with user provenance before token compilation.
  const visualDirectives = extractVisualDirectives(options.prompt);
  const { recommendation: themedRecommendation, applied: appliedDirectives } =
    applyVisualDirectives(selected.visualRecommendation, visualDirectives);
  let themeCss;
  try {
    // 产品的语言一起送进去:一个 ar 产品的字体栈要补一族画得出阿拉伯字形的,否则每个字
    // 都掉到访问者操作系统碰巧装着的那个字体上(见 `withArabicCoverage`)。
    themeCss = compileThemeCss(themedRecommendation, { locale: generationLocale?.locale });
  } catch (error) {
    if (visualRecommendationMode === 'compile-tokens') throw error;
    // `advisory` 允许回落到默认调色板 —— 但**不允许没人知道**。
    //
    // 在这一行存在之前,这个 catch 是空的:`compileThemeCss` 抛错(实测:载荷把 typography
    // 的 `family` 写成 `"Inter"` 而不是一整条字体栈,抛 `Invalid font stack: Inter`)之后
    // `themeCss` 保持 undefined,`business-theme.css` 根本不写,产品静静地退回模板自带的
    // 灰色 oklch 调色板。而请求逐字要求「颜色为黑色和橙色」,28 道静态门全绿,浏览器一看
    // 才知道品牌色一个都没落地。
    //
    // 所以这里不改变回落行为,只是把原因留在两个地方:stderr 给跑的人看,
    // `industry/visual-theme-error.json` 给门看。
    const why = error instanceof Error ? error.message : String(error);
    process.stderr.write(
      `WARNING_VISUAL_THEME_NOT_COMPILED: ${why} — 已回落到模板默认调色板,`
      + `声明过的 visualSystem 一个 token 都没有生效\n`,
    );
    await mkdir(industryOutput, { recursive: true });
    await writeFile(
      path.join(industryOutput, VISUAL_THEME_ERROR_FILE),
      `${JSON.stringify({
        schemaVersion: 1,
        code: 'WARNING_VISUAL_THEME_NOT_COMPILED',
        why,
        effect: 'business-theme.css was not written; every page inherits the template default palette',
        declared: themedRecommendation?.visualSystem ?? null,
      }, null, 2)}\n`,
    );
  }
  if (themeCss) {
    await writeFile(path.join(clientSourceRoot, 'business-theme.css'), themeCss);
    const indexCssPath = path.join(clientSourceRoot, 'index.css');
    const indexCss = await readFile(indexCssPath, 'utf8').catch(error => {
      if (error?.code === 'ENOENT') return '';
      throw error;
    });
    if (!THEME_ALREADY_IMPORTED.test(indexCss)) {
      await writeFile(indexCssPath, `@import "./business-theme.css";\n${indexCss}`);
    }
    await injectThemeFontLinks(options.outputRoot, themedRecommendation, { locale: generationLocale?.locale });
    // Persist the effective recommendation so propose-visual can recompile
    // from the same truth later; user decisions lock their fields.
    await writeFile(
      path.join(industryOutput, 'visual-directives.json'),
      `${JSON.stringify({
        schemaVersion: 2,
        effectiveRecommendation: themedRecommendation,
        decisions: appliedDirectives.length > 0
          ? [{
              provenance: 'user',
              source: 'user-prompt',
              applied: appliedDirectives,
              evidence: visualDirectives.evidence,
            }]
          : [],
      }, null, 2)}\n`,
    );
  }
  // 在 `if (themeCss)` **外面**:一个没有编译出主题的产品照样该是可安装的。颜色取不到时
  // 那两个键整个不写(见 `writeWebManifest`),得到的仍是一份合法 manifest —— 而写在块里面
  // 意味着「主题编译失败」会顺手把「可安装」也一起关掉,两件毫无关系的事。
  //
  // `themeCss` 在这里可能是 undefined,这是有意传下去的:那个函数按「取不到就不写这个键」
  // 处理,不需要调用方先判一次。
  await writeWebManifest(options.outputRoot, {
    title: projectTitle,
    locale: generationLocale?.locale ?? null,
    dir: generationLocale?.direction ?? null,
    themeCss,
  });
  prewarmDependencyStore(options.outputRoot);
  const templateMaterializedFiles = await countMaterializedFiles(options.outputRoot);
  await recordCostEvent(options.outputRoot, {
    stage: 'scaffold',
    type: 'operation',
    status: 'passed',
    templateMaterializedFiles,
    authoredFiles: 0,
  });
  return { outputRoot: options.outputRoot, closure, templateMaterializedFiles };
}

// Download the lockfile's tarballs into the pnpm store while the model is
// still authoring Views, so finalize's `pnpm install` becomes a warm-store
// link step instead of a cold network install.
function prewarmDependencyStore(outputRoot) {
  if (process.env.DAJGO_SKIP_PREWARM) return;
  try {
    const child = spawn('pnpm', ['fetch', '--ignore-workspace'], {
      cwd: outputRoot,
      detached: true,
      stdio: 'ignore',
    });
    child.on('error', () => {});
    child.unref();
  } catch {
    // pnpm missing or spawn refused: finalize's own install remains authoritative.
  }
}

async function main() {
  const configPath = process.argv[2];
  const outputRoot = process.argv[3];
  if (!configPath || !outputRoot) {
    throw new Error('Usage: create-vite-app.mjs <config.json> <output-directory>');
  }
  const scriptRoot = path.dirname(fileURLToPath(import.meta.url));
  const config = JSON.parse(await readFile(path.resolve(configPath), 'utf8'));
  const businessComponentsRoot = path.resolve(scriptRoot, '../BusinessComponents');
  const catalog = JSON.parse(
    await readFile(path.join(businessComponentsRoot, 'registry/catalog.json'), 'utf8'),
  );
  const result = await createViteApp({
    ...config,
    configPath: path.resolve(configPath),
    projectName: config.projectName ?? path.basename(path.resolve(outputRoot)),
    outputRoot: path.resolve(outputRoot),
    templatesRoot: path.resolve(scriptRoot, '../templates'),
    industryPacksRoot: config.industryPackRoot
      ? path.resolve(config.industryPackRoot)
      : path.resolve(scriptRoot, '../IndustryPacks'),
    businessComponentsRoot,
    catalog,
  });
  process.stdout.write(`${JSON.stringify(scaffoldPlanningHandoff(result.outputRoot), null, 2)}\n`);
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) await main();
