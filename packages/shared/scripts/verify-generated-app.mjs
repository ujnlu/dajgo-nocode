import { createHash } from "node:crypto";
import { access, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { visualAuthorityIsModel } from './execution-profile.mjs';
import { largeNavigationFailures } from './navigation-shape.mjs';
import { unregisteredRouteTargets } from './route-targets.mjs';
import {
  assertSingleLanguageContract,
  languageMix,
  unformattedLocaleFields,
  untranslatedShellChrome,
  visibleCopyStrings,
} from './generation-locale.mjs';
import { consumerFacing as isConsumerFacing, contractRequiresRoleSwitcher } from './contract-runtime.mjs';
import { withoutNegatedPlaceholderCopy } from './placeholder-copy.mjs';

export { contractRequiresRoleSwitcher } from './contract-runtime.mjs';
export { withoutNegatedPlaceholderCopy } from './placeholder-copy.mjs';

import { verifyComponentAdoption } from "./component-adoption.mjs";
import {
  componentCandidatesFromApi,
  verifyComponentIntegration,
} from "./component-integration.mjs";
import { assertCopiedAssetReachability } from "./component-materialization.mjs";
import { validateContractLayerProjections } from "./contract-layer-projections.mjs";
import { resolveDatabaseTarget, verifyDatabaseTarget } from "./database-target.mjs";
import { verifyDomainPlan } from "./domain-plan.mjs";
import { validatePageFamilyPlan } from "./page-family-plan.mjs";
import { validatePromptBusinessContract } from "./prompt-business-contract.mjs";
import { validateRequirementCoverage } from "./requirement-coverage.mjs";
import {
  stableContractValue,
  verifyImplementationCoverage,
} from "./sync-implementation-coverage.mjs";
import {
  assertedRecordShapes,
  detailRegionRendered,
  entityMutationGaps,
  mutationWiringByEntity,
  verifyPreBrowserInteractionContract,
} from "./mutation-wiring.mjs";

export { verifyPreBrowserInteractionContract };
import { verifyVisualAdoption } from "./sync-visual-adoption.mjs";
import { validateAppContract } from "./validate-app-contract.mjs";

const SOURCE_EXTENSIONS = new Set([".css", ".js", ".jsx", ".mjs", ".ts", ".tsx"]);
const IMPORT_SPECIFIER =
  /(?:\b(?:import|export)\s+(?:[^"'`()]*?\bfrom\s+)?|\b(?:import|require)\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)?)["'`]([^"'`]+)["'`]/gu;
const PUBLIC_DAJGO_PACKAGES = new Set(["@dajgo/auth-js"]);
const DEMO_AUTH_BYPASS = /\/api\/dev-login\b/u;
const REQUIRED_ASSETS = [
  "industry/pack.json",
  "industry/app-definition.json",
  "industry/visual-recommendation.json",
  "industry/final-app-definition.json",
  "industry/domain-contract.json",
  "industry/surface-contract.json",
  "industry/experience-seed.json",
  "industry/scope-index.json",
  "industry/implementation-coverage.json",
  "industry/requirement-baseline.json",
  "industry/prompt-business-contract.json",
  "industry/component-api.json",
  "industry/component-adoption.json",
  "industry/component-integration.json",
  "industry/visual-adoption.json",
  "industry/page-family-plan.json",
  "industry/execution-profile.json",
];
const STARTER_UI_HANDOFF = /data-ai-ui-handoff\s*=\s*["']pending["']|AI product UI pending/iu;
const ROOT_VISUAL_PLAN_PLACEHOLDER = /\bdata-visual-plan\s*=\s*["']true["']/iu;
const LEGACY_RECORD_EDIT_STRIP = /\bdata-update-entry-(?:list|actions)\s*=\s*["']true["']/iu;
const TEST_SOURCE_PATH = /(?:^|\/)(?:__tests__|tests?)(?:\/|$)|\.(?:test|spec)\.[cm]?[jt]sx?$/u;
const SOURCE_READING_TEST_COPY =
  /(?:from\s+["'](?:node:)?fs(?:\/promises)?["']|\b(?:readFile|readFileSync)\s*\()/u;
const INTERACTION_BAIT_COPY =
  /(?:\brender(?:ToStaticMarkup)?\s*\(|\buserEvent\b|\bfireEvent\b|\bpage\.goto\b|\.click\s*\()/u;
const NON_PRODUCT_SOURCE_PATH =
  /(?:^|\/)(?:components\/ui|manus-business-components|pages\/ComponentShowcase)(?:\/|$|\.)/u;
const SEARCH_COPY = /search|搜索|检索|查找/iu;
const NOTIFICATION_COPY = /notification|notifications|bell|提醒|通知|告警/iu;
const NOTIFICATION_ACTION_CONTROL =
  /<(?:button|Button)\b[^>]*>[\s\S]{0,300}?(?:notification|notifications|bell|提醒|通知|告警)[\s\S]{0,300}?<\/(?:button|Button)>/iu;
const EXPORT_ACTION_CONTROL =
  /<(?:button|Button)\b[^>]*>(?![^<]{0,160}(?:下载推广(?:页|平台)|download\s+promotion))[\s\S]{0,300}?(?:\bexport\b|导出|下载)[\s\S]{0,300}?<\/(?:button|Button)>/iu;
const DATE_FILTER_COPY =
  /type\s*=\s*["']date["']|date\s*range|startDate|endDate|开始日期|结束日期|日期范围/iu;
const DATE_FILTER_CONTROL_TYPE = /type\s*=\s*["']date["']/iu;
const DATE_FILTER_CONTROL_SEMANTICS =
  /date\s*range|startDate|endDate|filter|range|开始日期|结束日期|日期范围|筛选|过滤/iu;
const DETAIL_ACTION_CONTROL =
  /<(?:button|Button)\b[^>]*>[\s\S]{0,300}?(?:查看|详情|\bview\b|\bdetails?\b)[\s\S]{0,300}?<\/(?:button|Button)>/iu;
const STATE_MANAGEMENT_COPY =
  /transitionRecord|updateRecordStatus|allowedTransitions|stateMachine|status-pill|管理记录|状态管理|状态迁移|推进状态|MoreHorizontal|Ellipsis/iu;
const HARD_CODED_LIFECYCLE_TARGET = /updateRecordStatus\s*\([^)]*,\s*["'][^"']+["']\s*\)/gu;
const ROLE_ACCOUNT_COPY =
  /currentRole|setRole|onRoleChange|allowedRoles|filterVisibleModules|persona|permission|角色|账号|权限/iu;
const INFERRED_FIELD_TYPE_VALIDATION = /\brequired\s*=\s*\{[^}\n]*(?:field|column)\.type\b/iu;
const MOUSEDOWN_LISTENER = /addEventListener\(\s*["']mousedown["']/u;
const CLOSES_INTERACTIVE_SURFACE =
  /(?:setOpen|onOpenChange|setActivePanel)\s*\(\s*(?:false|null)\s*\)/u;
const HIDDEN_SEARCH_INPUT =
  /(?:search|搜索)[^{]*\binput\b[^{]*\{(?=[^}]*opacity\s*:\s*0)(?=[^}]*pointer-events\s*:\s*none)[^}]*\}/iu;
const MOBILE_HIDDEN_SEARCH_SURFACE =
  /@media\s*\([^)]*max-width[^)]*\)\s*\{[\s\S]{0,8000}?[.#][\w-]*search[\w-]*[^{}]{0,500}\{[^}]*\bdisplay\s*:\s*none\b/iu;
const MOBILE_HIDDEN_ROLE_ACCOUNT_CONTROL =
  /@media\s*\([^)]*max-width[^)]*\)\s*\{[\s\S]{0,8000}?[.#][\w-]*(?:role|account|persona|scope)[\w-]*[^{}]{0,500}(?:select|combobox)?[^{}]{0,500}\{[^}]*\bdisplay\s*:\s*none\b/iu;
const MOBILE_HIDDEN_ROW_ACTION =
  /@media\s*\([^)]*max-width[^)]*\)\s*\{[\s\S]{0,8000}?(?:(?:td|th)\s*:\s*last-child|[.#][\w-]*(?:row|record|table)[-_]?(?:action|operation)[\w-]*)[^{}]{0,500}\{[^}]*\bdisplay\s*:\s*none\b/iu;
const EXPLICIT_SEARCH_TRIGGER =
  /<(?:button|Button)\b[^>]*aria-label\s*=\s*["'][^"']*(?:(?:打开|展开)[^"']*(?:搜索|检索)|(?:open|show)[^"']*(?:search|find))[^"']*["']/iu;
const ROLE_BEHAVIOR_TEST_COPY =
  /filterVisibleModules|visibleModules|allowedRoles|persona|permission|角色|账号|权限/iu;
const SCOPED_SELECTION_SURFACE =
  /\bset(?:Tenant|Account|Persona|Scope)\s*\([\s\S]{0,2400}\bselected(?:Id|Record|Item)\b|\bselected(?:Id|Record|Item)\b[\s\S]{0,2400}\bset(?:Tenant|Account|Persona|Scope)\s*\(/iu;
const SCOPED_SELECTION_TEST_COPY =
  /(?=[\s\S]*(?:tenant|account|persona|role|scope|租户|账号|角色|作用域))(?=[\s\S]*selected)(?=[\s\S]*(?:reset|fallback|visible|hidden|stale|重置|回退|可见|隐藏|失效))/iu;
const FEEDBACK_ONLY_HANDLER =
  /\bonClick\s*=\s*\{\s*\(\s*\)\s*=>\s*(?:set(?:Toast|Feedback|Tip|Message)|show\w*Toast|alert)\s*\(/iu;
const DEEP_VIEW_GRID_SPAN =
  /(?:\[&_\[data-view-id(?:=[^\]]+)?\]\]|\[&[^\]]*data-view-id[^\]]*\])\s*:\s*(?:col-span|col-start|col-end)-|\b(?:col-span|col-start|col-end)-\S+[^\n]{0,320}\[data-view-id/iu;

export function deepViewGridSpanFailures(source) {
  return DEEP_VIEW_GRID_SPAN.test(String(source ?? ''))
    ? ['Deep data-view-id descendants cannot control an outer grid track; apply the grid span to the direct View wrapper or use display: contents']
    : [];
}

const ACTIVE_BUSINESS_SURFACE_REQUIRED_CLASS = /\bclassName\s*=\s*["'][^"']*\bcol-span-full\b[^"']*\bw-full\b[^"']*\bmax-w-full\b[^"']*["']/iu;
const ACTIVE_BUSINESS_SURFACE_OUTER_GRID = /\bgrid-cols-(?:[2-9]|1[0-2]|\[[^\]]+\])/iu;

export function activeBusinessSurfaceLayoutFailures(source) {
  const failures = [];
  for (const { source: tag } of jsxOpeningTags(String(source ?? ''), ['div', 'main', 'section'])) {
    if (!/\bdata-active-view-surface\b/u.test(tag)) continue;
    if (!ACTIVE_BUSINESS_SURFACE_REQUIRED_CLASS.test(tag)) {
      failures.push('Active business surface must preserve an immutable full-width col-span boundary');
    }
    if (ACTIVE_BUSINESS_SURFACE_OUTER_GRID.test(tag)) {
      failures.push('Active business surface cannot define outer grid columns; place page topology inside the selected business component');
    }
  }
  return [...new Set(failures)];
}

function hasRepositoryPrivateImport(source) {
  return [...source.matchAll(IMPORT_SPECIFIER)].some(([, specifier]) =>
    !PUBLIC_DAJGO_PACKAGES.has(specifier)
    && (specifier.startsWith("@dajgo") || specifier.includes("components/web/app-runtime")),
  );
}
const NO_OP_ACTION_HANDLER =
  /\bonClick\s*=\s*\{\s*(?:(?:\([^)]*\)|[\w$]+)\s*=>\s*(?:\{\s*(?:return\s+)?(?:undefined|null)?\s*;?\s*\}|(?:undefined|null|true|false)\b)|function\b[^({]*\([^)]*\)\s*\{\s*\})\s*\}/iu;
const NAMED_WRITE_ACTION_HANDLER =
  /(?:const\s+([\w$]*(?:create|add|save|submit|edit|update|delete|remove|open|show|assign|adjust|allocate|book|reserve)[\w$]*)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>|function\s+([\w$]*(?:create|add|save|submit|edit|update|delete|remove|open|show|assign|adjust|allocate|book|reserve)[\w$]*)\s*\([^)]*\))\s*\{([\s\S]{0,2400}?)\n?\s*\}/giu;
const NAMED_FEEDBACK_ONLY_EXPRESSION =
  /const\s+([\w$]*(?:create|add|save|submit|edit|update|delete|remove|open|show|assign|adjust|allocate|book|reserve)[\w$]*)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>\s*(?:toast(?:\.\w+)?|set(?:Toast|Feedback|Tip|Message)|show\w*Toast|alert)\s*\(/giu;
const FEEDBACK_CALL_COPY =
  /\b(?:toast(?:\.\w+)?|set(?:Toast|Feedback|Tip|Message)|show\w*Toast|alert)\s*\(/iu;
const WRITE_EFFECT_COPY =
  /(?:\b(?:create|insert|update|delete|remove|save|submit|mutate|persist|upsert|refetch|invalidate|dispatch|onSave|onCreate|onUpdate|onDelete)[A-Z_$\w]*|\.(?:create|insert|update|delete|remove|save|mutate|upsert))\s*\(/u;
const MUTATION_ACTION_CONTROL =
  /<(?:button|Button)\b[^>]*>[\s\S]{0,300}?(?:\bcreate\b|\badd\b|\bsave\b|\bsubmit\b|\bedit\b|\bupdate\b|\bdelete\b|\bremove\b|新建|新增|创建|保存|提交|编辑|更新|删除)[\s\S]{0,300}?<\/(?:button|Button)>/iu;
const BUSINESS_COMMAND_LABEL =
  /(?:\b(?:create|add|save|submit|edit|update|delete|remove|assign|adjust|allocate|book|reserve|approve|reject|dispatch|sync|execute|confirm|resolve|export|view)\b|新建|新增|创建|保存|提交|编辑|更新|删除|分配|调整|安排|预约|预订|发起|同步|派发|确认|处理|推进|审批|驳回|导出|查看)/iu;
const BUSINESS_COMMAND_RESULT_TEST_COPY =
  /(?:status|state|dialog|drawer|modal|route|record|query|download|result|状态|结果|弹窗|抽屉|路由|记录|查询|下载|协同|节拍|瓶颈)/iu;
const BUSINESS_COMMAND_CONTRACT_MARKER =
  /\bdata-business-(?:action|capability|utility)\s*=/u;
const ROLE_SWITCHER_CONTRACT_MARKER = /\bdata-role-switcher\s*=/u;
const ACTIVE_ROLE_CONTRACT_MARKER = /\bdata-active-role\s*=/u;
const MUTATION_RESULT_TEST_COPY =
  /(?=[\s\S]*(?:create|add|save|submit|edit|update|delete|remove|新建|新增|创建|保存|提交|编辑|更新|删除))(?=[\s\S]*(?:record|row|item|list|query|result|记录|行|条目|列表|查询|结果))(?=[\s\S]*(?:persist|reload|refetch|query|database|server|刷新|重载|持久|查询|数据库|服务端))/iu;
const EMPTY_STATE_COPY =
  /(?:>\s*(?:暂无数据|暂无记录|无数据|no\s+data|no\s+records?)\s*<|["'](?:暂无数据|暂无记录|无数据|no\s+data|no\s+records?)["'])/iu;
const EMPTY_STATE_RECOVERY_COPY =
  /(?:请先|尚未|还没有|可前往|调整筛选|清除筛选|创建首条|加载演示|导入数据|(?:button|Button|a|Link)\b[^>]*>[\s\S]{0,240}?(?:新建|新增|创建|导入|重试|刷新|清除|返回|前往|create|add|import|retry|refresh|clear|back|go\s+to)[\s\S]{0,120}?<\/)/iu;
const CLOSE_CONTROL_COPY = /\baria-label\s*=\s*["'][^"']*(?:关闭|close|dismiss)[^"']*["']/iu;
const UNRESOLVED_TEMPLATE_TOKEN = /\{\{[a-z_][\w.-]*\}\}/iu;
const DEAD_HASH_LINK = /<(?:a|Link)\b[^>]*(?:href|to)\s*=\s*["']#["']/iu;
const NESTED_INTERACTIVE_CONTROL =
  /<(a|Link)\b[^>]*>(?:(?!<\/\1>)[\s\S]){0,800}<(?:a|button|Button|Link)\b/iu;
const ICON_ONLY_BUTTON =
  /<(button|Button)\b([^>]*)>\s*<(?:Menu|MenuIcon|Menu2|Bars3|Hamburger|MoreHorizontal|Ellipsis|Bell|Search|X)\b[^>]*\/?\s*>\s*<\/\1>/giu;
const CONDITIONAL_ICON_ONLY_BUTTON =
  /<(button|Button)\b([^>]*)>\s*\{[^{}]{0,300}\?\s*<[A-Z][\w$]*\b[^>]*\/?\s*>\s*:\s*(?:null|false)\s*\}\s*<\/\1>/giu;
const NAVIGATION_TEST_COPY =
  /navigation|route|href|link|\bnav\b|\bcta\b|导航|路由|跳转|链接|注册|登录/iu;
const RENDERED_NAVIGATION_RESULT_TEST_COPY =
  /(?=[\s\S]*(?:render\s*\(|userEvent|fireEvent|page\.goto|\.click\s*\())(?=[\s\S]*(?:getByRole|findByRole|locator|toHaveURL))(?=[\s\S]*(?:heading|main|region|list|table|page\s*identity|domain\s*result|页面(?:标题|身份|内容)|业务结果|记录))(?=[\s\S]*(?:toHaveTextContent|toBeInTheDocument|toHaveURL|\.not\.))/iu;
const SERVER_RENDERED_NAVIGATION_RESULT_TEST_COPY =
  /(?=[\s\S]*renderToStaticMarkup\s*\()(?=[\s\S]*data-view-id)(?=[\s\S]*(?:heading|<h1|页面身份|业务结果))(?=[\s\S]*(?:toContain|toMatch))(?=[\s\S]*(?:viewId|destination))/iu;
const GENERIC_CROSS_ENTITY_COLUMNS = [
  /(?:名称\s*\/\s*编号|name\s*\/\s*(?:number|code|id))/iu,
  /(?:客户来源|customer\s+source)/iu,
  /(?:金额\s*\/\s*指标|amount\s*\/\s*(?:metric|indicator))/iu,
];
const RAW_COMPONENT_HEADING =
  /<(?:h[1-6]|strong|span)\b[^>]*>\s*[A-Z][A-Za-z0-9]*(?:View|Panel|Board)\s*<\//u;
const GENERIC_CATCH_ALL_BUSINESS_FORM = [
  /<form\b/u,
  /业务标题/u,
  /客户名称/u,
  /负责人/u,
  /金额（?元）?/u,
];
const PARAMETERIZED_CRUD_SHELL = /(?=[\s\S]*\bmodule\.(?:name|title|path|action)\b)(?=[\s\S]*<table\b)(?=[\s\S]*<form\b)/iu;
const MODULE_COLUMN_PROJECTION = /\bmodule\.(?:columns|columnDefinitions|viewColumns)\b/iu;
const MODULE_FIELD_PROJECTION = /\bmodule\.(?:fields|fieldDefinitions|formFields)\b/iu;
const PLACEHOLDER_ENTITY_RECORD =
  /(?:示例|样例)(?:记录|数据)\s*[A-Z甲乙丙一二三]?|sample\s+record\s+[A-Z0-9]|example\s+record\s*[A-Z0-9]?/iu;
const USER_FACING_IMPLEMENTATION_COPY =
  />[^<]{0,500}(?:route-[a-f0-9]{6,}|persona-[a-z0-9-]+|\bPRD\b|\bportable\s+business\s+workflow\b|\bevaluation\s+workspace\b|一级入口|叶子模块|模块业务责任|独立叶子能力|实现覆盖|验收(?:范围|状态)|可复用业务工作流)[^<]{0,500}</iu;
const HIDDEN_CONTRACT_ANCHOR =
  /(?:contract|evidence)[-_ ](?:anchor|only)|(?:anchor|compatibility)[-_ ]contract/iu;
const ASSERTION_COPY = /\b(?:expect|assert)\s*\(/u;
const DOWNLOAD_RESULT_TEST_COPY =
  /filename|file\s*name|blob|createObjectURL|csv|xlsx|download|文件名|文件内容|下载/iu;
const FILTER_RESULT_TEST_COPY = /filter|result|range|query|结果|范围|筛选|过滤/iu;
const DETAIL_RESULT_TEST_COPY =
  /detailRoute|detail\s*(?:dialog|drawer|modal|route)|navigate|navigation|详情(?:弹窗|抽屉|路由|导航)|详情导航/iu;
const NOTIFICATION_DESTINATION_TEST_COPY =
  /notificationDestination|notification\s*(?:route|panel|drawer|center)|navigate|navigation|通知(?:路由|面板|抽屉|中心|导航)|提醒(?:路由|面板|抽屉|中心|导航)/iu;
const MOBILE_TEST_COPY = /390\s*x\s*844|mobile|移动端|手机/iu;
const ROW_CRITICAL_TEST_COPY =
  /row\s*action|primary\s*action|status|detail|reachable|行操作|主操作|状态|详情|可达/iu;
const NONDETERMINISTIC_GENERATED_DATA =
  /(?:records?|fixtures?|seeds?|mocks?|amount|total|price|count|date|charts?|series|metrics?|tables?|记录|金额|日期|图表|指标)[\s\S]{0,240}\bMath\.random\s*\(/iu;
const SERIALIZED_BROWSER_STORAGE =
  /\b(?:localStorage|sessionStorage)\.setItem\s*\([\s\S]{0,240}\bJSON\.stringify\s*\(\s*([A-Za-z_$][\w$]*)?/giu;
const UI_PREFERENCE_VARIABLE =
  /^(?:uiPreferences?|theme|appearance|colorScheme|locale|sidebarState|layoutPreference)$/iu;
const DYNAMIC_ROUTE_DECLARATION = /(?:path|to)\s*=\s*["'][^"']*:\w+[^"']*["']/iu;
const DYNAMIC_ROUTE_PARAMETER_USE =
  /\buseParams\s*\(|\b(?:params|routeParams|match\.params)\??\.\w+/iu;
const DYNAMIC_ROUTE_TEST_COPY =
  /(?=[\s\S]*(?:route|param|identity|record\s*id|路由|参数|标识|记录\s*ID))(?=[\s\S]*(?:missing|unknown|not\s+found|404|不存在|未找到|缺失))/iu;
const FIXTURE_DIVERSITY_TEST_COPY =
  /(?=[\s\S]*(?:fixture|demo|seed|演示|样例|种子)[\s_-]*(?:diversity|difference|差异|多样))(?=[\s\S]*(?:\.not\.toEqual|\.not\.toMatchObject|new\s+Set\s*\())/iu;

function stableFixtureValue(value) {
  if (Array.isArray(value)) return value.map(stableFixtureValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value).sort().map(key => [key, stableFixtureValue(value[key])]),
  );
}

function fixturePlanProvesDiversity(entities) {
  const records = entities.flatMap(entity =>
    (entity.records ?? []).map(record => ({
      entity: entity.entity,
      identityField: entity.identityField,
      record,
    })),
  );
  if (records.length === 0) return false;
  const identities = [];
  const tuples = [];
  for (const { entity, identityField, record } of records) {
    const entries = Object.entries(record ?? {});
    const declaredIdentityEntry = identityField && Object.hasOwn(record ?? {}, identityField)
      ? [identityField, record[identityField]]
      : null;
    const identityEntry = declaredIdentityEntry
      ?? entries.find(([key]) => /(?:^id$|id$|no$|number$|code$|编号$)/iu.test(key));
    if (!identityEntry || identityEntry[1] === null || identityEntry[1] === undefined) return false;
    identities.push(`${entity}:${String(identityEntry[1])}`);
    const valueEntries = entries.filter(([key]) => key !== identityEntry[0]);
    if (valueEntries.length === 0) return false;
    tuples.push(JSON.stringify(stableFixtureValue(Object.fromEntries(valueEntries))));
  }
  return new Set(identities).size === identities.length && new Set(tuples).size === tuples.length;
}
const TABS_SURFACE =
  /<(?:Tabs|TabsList|TabsTrigger|TabsContent)\b|role\s*=\s*["']tab(?:list)?["']/iu;
const TABS_RESULT_TEST_COPY =
  /(?=[\s\S]*(?:tab|selected|active|选项卡|标签页|选中))(?=[\s\S]*(?:panel|content|tabpanel|面板|内容))(?=[\s\S]*\brender\s*\()(?=[\s\S]*(?:(?:fireEvent|userEvent)\.click|\.click\s*\())/iu;
const PLACEHOLDER_CONTACT_COPY =
  /(?:电话|热线|手机|微信|邮箱|地址|phone|hotline|email|address)[^\n<]{0,100}(?:X{3,}|x{3,}|example\.(?:com|org|cn)|待补充|TODO)/iu;
const FABRICATED_PAYMENT_CREDENTIAL =
  /(?:账号|卡号|收款账户|对公账户|银行账户|account(?:\s+number)?)[^\n<]{0,80}\b\d{8,}\b/iu;
const MARKETING_METRIC_COPY =
  /(?:\d+\+\s*(?:客户|用户)|(?:超过|高达|达到)\s*\d+(?:\.\d+)?%|(?:成功率|回报率|增长率|节省)[^\n<]{0,24}\d+(?:\.\d+)?%?)/iu;
const TRACEABLE_METRIC_SOURCE = /(?:数据来源|统计口径|引用来源|sourceUrl|citation)\s*[:=：]/iu;
const EAGER_AUTH_REDIRECT_DEFAULT = /\bredirectPath\s*=\s*getLoginUrl\s*\(\s*\)/u;
const OFF_CANVAS_NAVIGATION = [
  /(?:<aside\b|\bsidebar\b)/iu,
  /translateX\s*\(\s*-?100%\s*\)/iu,
];
const OFF_CANVAS_ACCESSIBILITY_STATE =
  /<aside\b[^>]*(?:aria-hidden|\binert\b)|(?:aria-hidden|\binert\b)\s*=\s*\{[^}]*(?:open|visible|expanded|navigation|sidebar)/iu;
const UNSCOPED_RESPONSIVE_NAVIGATION_INERT =
  /<(?:aside|nav|div)\b(?=[^>]*\binert\s*=\s*\{(?![^}]*(?:isMobile|mobileViewport|mobileQuery|matches\b))[^}]*(?:mobileNavigationOpen|navigationOpen|sidebarOpen)[^}]*\})(?=[^>]*(?:md|lg|xl):(?:block|flex|grid))[^>]*>/iu;
const CONTRACT_VIEW_TARGET = /\bdata-view-target\s*=/u;
const CONTRACT_VIEW_ID = /\bdata-view-id\s*=/u;
const RESOURCE_ALLOCATION_SURFACE =
  /(?:(?:lock|reserve|book|allocate|assign|hold|锁定|预订|预约|占用|分配)[\s\S]{0,100}(?:table|seat|room|slot|inventory|desk|桌台|桌位|座位|房间|厅位|库存|档期)|(?:table|seat|room|slot|inventory|desk|桌台|桌位|座位|房间|厅位|库存|档期)[\s\S]{0,100}(?:lock|reserve|book|allocate|assign|hold|锁定|预订|预约|占用|分配))/iu;
const RESOURCE_CONFLICT_TEST_COPY =
  /(?=[\s\S]*(?:conflict|unavailable|occupied|already\s+(?:reserved|booked|locked)|disabled|reject|冲突|不可用|已预订|已占用|已锁定|禁用|拒绝))(?=[\s\S]*(?:reserve|book|lock|allocate|create|预订|预约|锁定|分配|创建))(?=[\s\S]*(?:expect|assert)\s*\()/iu;

function matchesAll(source, patterns) {
  return patterns.every(pattern => pattern.test(source));
}

function businessCommandHasContractMarker(source, tagMatch) {
  if (BUSINESS_COMMAND_CONTRACT_MARKER.test(tagMatch.source)) return true;
  if (/\btype\s*=\s*["']submit["']/u.test(tagMatch.source)) return true;
  const openingContext = source.slice(Math.max(0, tagMatch.index - 240), tagMatch.index);
  return /<[^>]*\bdata-business-(?:action|capability|utility)\s*=[^>]*>[^<]*$/u.test(openingContext);
}

function relativeSourcePath(root, file) {
  return path.relative(root, file).split(path.sep).join("/");
}

function hasExecutableButton(tag) {
  return (
    /\bon(?:Click|Mouse|Pointer|Key|Touch)\s*=/u.test(tag) ||
    /\btype\s*=\s*["'](?:submit|reset)["']/u.test(tag) ||
    /\bformAction\s*=/u.test(tag) ||
    /\bdisabled(?:\s|=|>)/u.test(tag) ||
    /\{\.\.\./u.test(tag)
  );
}

// `Inert button in <file>: <tag>` states the verdict and never the fix, so a repair
// phase holding four of them has to infer what this check accepts -- and a tile that
// was only ever a <button> for its hover styling gets an invented onClick instead of
// becoming a <div>. Name both remedies once, above the list, where the 21-line
// diagnostic budget always keeps them.
function inertButtonRemedy(violations) {
  if (!violations.some(entry => entry.startsWith("Inert button in "))) return [];
  return [
    'Repair each inert button either way: wire the action it promises (onClick/onKeyDown, type="submit", formAction, or disabled while it cannot run), or render it as a div/span when it is decoration and promises no action.',
  ];
}

function hasExecutableSearchControl(tag) {
  return (
    /\bon(?:Change|Input|Key|Submit)\s*=/u.test(tag) ||
    /\bform\s*=/u.test(tag) ||
    /\{\.\.\./u.test(tag)
  );
}

function staticJsxAttributeValue(tag, attribute) {
  const escaped = attribute.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return tag.match(new RegExp(`\\b${escaped}\\s*=\\s*["']([^"']+)["']`, "u"))?.[1] ?? "";
}

function hasUnmarkedMappedSelector(source) {
  const mappedControls = /\{\s*[\w.]+\.map\s*\([\s\S]{0,1800}?<(?:button|Button)\b[\s\S]{0,1200}?<\/(?:button|Button)>[\s\S]{0,160}?\)\s*\}/giu;
  return [...source.matchAll(mappedControls)].some(match => {
    const block = match[0];
    return /\bonClick\s*=\s*\{[^}]{0,240}\bset[A-Z]\w*\s*\(/u.test(block)
      && /\bclassName\s*=\s*\{[^}]{0,360}(?:===|==|\.includes\s*\()/u.test(block)
      && !/data-result-selector-(?:group|option)|data-view-target|role\s*=\s*["']tab(?:list)?["']/u.test(block);
  });
}

function jsxOpeningTags(source, names) {
  const tags = [];
  const escapedNames = names.map(name => name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"));
  const pattern = new RegExp(`<(${escapedNames.join("|")})\\b`, "gu");
  for (const match of source.matchAll(pattern)) {
    let quote = null;
    let escaped = false;
    let braceDepth = 0;
    let end = match.index + match[0].length;
    for (; end < source.length; end += 1) {
      const character = source[end];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (quote) {
        if (character === "\\") escaped = true;
        else if (character === quote) quote = null;
        continue;
      }
      if (character === '"' || character === "'" || character === "`") {
        quote = character;
        continue;
      }
      if (character === "{") braceDepth += 1;
      else if (character === "}") braceDepth = Math.max(0, braceDepth - 1);
      else if (character === ">" && braceDepth === 0) {
        tags.push({ index: match.index, name: match[1], source: source.slice(match.index, end + 1) });
        break;
      }
    }
  }
  return tags;
}

function hasDateFilterSurface(source) {
  const nativeControls = jsxOpeningTags(source, ["input", "Input"]);
  if (
    nativeControls.some(
      tag =>
        DATE_FILTER_CONTROL_TYPE.test(tag.source) &&
        DATE_FILTER_CONTROL_SEMANTICS.test(tag.source),
    )
  ) {
    return true;
  }
  return jsxOpeningTags(source, ["DateRangePicker", "DateRangeFilter"]).length > 0;
}

// `查看 {record.name} 的详情` used to stitch into the phantom label `查看 的详情`,
// which no rendered control ever carries and no test could name, so the batch was
// asked for click-result evidence naming a string that does not exist. The DOM
// contract already declares the authoritative label; read it, and otherwise keep only
// one static fragment instead of gluing two across the hole.
function visibleButtonLabel(source, tag) {
  const declared = staticJsxAttributeValue(tag.source, 'data-business-action-label');
  if (declared) return declared.replace(/\s+/gu, ' ').trim();
  const close = `</${tag.name}>`;
  const contentStart = tag.index + tag.source.length;
  const closeIndex = source.indexOf(close, contentStart);
  if (closeIndex < 0 || closeIndex - contentStart > 800) return '';
  const content = source.slice(contentStart, closeIndex);
  const fragments = content
    .split(/\{[\s\S]*?\}/gu)
    .map(fragment =>
      fragment
        .replace(/<[^>]+>/gu, ' ')
        .replace(/&nbsp;/gu, ' ')
        .replace(/\s+/gu, ' ')
        .trim(),
    )
    .filter(Boolean);
  if (fragments.length === 0) return '';
  if (fragments.length === 1) return fragments[0];
  return (
    fragments.find(fragment => BUSINESS_COMMAND_LABEL.test(fragment))
    ?? fragments.reduce((longest, fragment) => (fragment.length > longest.length ? fragment : longest))
  );
}

function semanticBusinessActionTerms(label) {
  const normalized = String(label ?? '').trim().replace(/\s+/gu, ' ');
  const command = normalized.match(BUSINESS_COMMAND_LABEL)?.[0] ?? normalized;
  const subject = normalized
    .replace(command, '')
    .replace(/(?:当前|此|该|所选|选中|首个|首条|首(?=单|票|条|项|笔|张)|第一|第\s*\d+|\bfirst\b)/giu, '')
    .replace(/[A-Z]{1,8}[-_]?\d[\w-]*|\b\d[\w-]*\b/giu, '')
    .trim();
  return [...new Set([command, subject].filter(Boolean))];
}

function hasLabelSpecificClickResultEvidence(source, label) {
  if (hasFabricatedInteractionDriver(source) || hasStringOnlyResultAssertion(source)) return false;
  return (
    semanticBusinessActionTerms(label).every(term => (
      new RegExp(term.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'iu').test(source)
    )) &&
    /(?:userEvent|fireEvent|page|locator)[\s\S]{0,500}?(?:\.click\s*\(|click\s*\()/u.test(source) &&
    ASSERTION_COPY.test(source) &&
    BUSINESS_COMMAND_RESULT_TEST_COPY.test(source)
  );
}

function hasFabricatedInteractionDriver(source) {
  const sourceFile = ts.createSourceFile(
    "generated-interaction-test.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let importedUserEvent = false;
  let declaredUserEvent = false;
  for (const statement of sourceFile.statements) {
    if (
      ts.isImportDeclaration(statement)
      && ts.isStringLiteral(statement.moduleSpecifier)
      && statement.moduleSpecifier.text === "@testing-library/user-event"
    ) {
      importedUserEvent = true;
    }
    if (ts.isVariableStatement(statement)) {
      declaredUserEvent ||= statement.declarationList.declarations.some(
        declaration => ts.isIdentifier(declaration.name) && declaration.name.text === "userEvent",
      );
    }
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === "userEvent") {
      declaredUserEvent = true;
    }
  }
  return declaredUserEvent && !importedUserEvent;
}

function hasStringOnlyResultAssertion(source) {
  const sourceFile = ts.createSourceFile(
    "generated-interaction-test.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let stringOnly = false;
  function visit(node) {
    if (
      ts.isCallExpression(node)
      && ts.isIdentifier(node.expression)
      && node.expression.text === "expect"
      && node.arguments.length === 1
    ) {
      const argument = node.arguments[0];
      if (
        ts.isArrayLiteralExpression(argument)
        && argument.elements.length > 0
        && argument.elements.every(element => ts.isStringLiteralLike(element))
      ) {
        stringOnly = true;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return stringOnly;
}

function selectItemHasInvalidValue(tag) {
  const valueAttribute = tag.match(/\bvalue\s*=\s*(?:(["'])(.*?)\1|\{\s*([\s\S]*?)\s*\})/u);
  if (!valueAttribute) return true;
  const value = valueAttribute[2] ?? valueAttribute[3] ?? "";
  const normalized = value.trim();
  return (
    normalized === "" ||
    /^(?:undefined|null)$/u.test(normalized) ||
    /^(["'`])\s*\1$/u.test(normalized)
  );
}

function declaredRoleEntries(rolePolicy) {
  if (!rolePolicy) return [];
  const source = Array.isArray(rolePolicy) ? rolePolicy : (rolePolicy.roles ?? rolePolicy);
  if (Array.isArray(source)) {
    return source
      .map(role =>
        typeof role === "string"
          ? { id: role, label: role }
          : { id: role.id ?? role.name ?? role.value, label: role.label ?? role.name ?? role.id },
      )
      .filter(role => role.id);
  }
  return Object.entries(source)
    .filter(([id]) => !["accessPolicy", "defaultRole", "roles"].includes(id))
    .map(([id, role]) => ({
      id,
      label: typeof role === "object" && role !== null ? (role.label ?? id) : id,
    }));
}

function sourceNamesRole(source, role) {
  return [role.id, role.label]
    .filter(Boolean)
    .some(name =>
      new RegExp(
        `(?:^|[^\\p{L}\\p{N}_-])${name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(?:$|[^\\p{L}\\p{N}_-])`,
        "iu",
      ).test(source),
    );
}

function hasConditionalReturnBeforeHook(source) {
  const sourceFile = ts.createSourceFile(
    "generated.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const hookName = /^use(?:State|Effect|Memo|Callback|Ref|Reducer|Context|LayoutEffect|ImperativeHandle|Transition|DeferredValue|Id|SyncExternalStore)$/u;
  const candidateName = /^(?:[A-Z]|use[A-Z])/u;

  function callableName(node) {
    if (node.name && ts.isIdentifier(node.name)) return node.name.text;
    if (
      (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
      ts.isVariableDeclaration(node.parent) &&
      ts.isIdentifier(node.parent.name)
    ) {
      return node.parent.name.text;
    }
    return "";
  }

  function callableHasViolation(callable) {
    if (!callable.body || !ts.isBlock(callable.body)) return false;
    const hooks = [];
    const conditionalReturns = [];

    function visit(node, conditionalDepth = 0) {
      if (node !== callable && ts.isFunctionLike(node)) return;
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        hookName.test(node.expression.text)
      ) {
        hooks.push(node.getStart(sourceFile));
      }
      if (ts.isReturnStatement(node) && conditionalDepth > 0) {
        conditionalReturns.push(node.getStart(sourceFile));
      }
      if (ts.isIfStatement(node)) {
        visit(node.expression, conditionalDepth);
        visit(node.thenStatement, conditionalDepth + 1);
        if (node.elseStatement) visit(node.elseStatement, conditionalDepth + 1);
        return;
      }
      if (
        ts.isForStatement(node) ||
        ts.isForInStatement(node) ||
        ts.isForOfStatement(node) ||
        ts.isWhileStatement(node) ||
        ts.isDoStatement(node) ||
        ts.isSwitchStatement(node)
      ) {
        ts.forEachChild(node, child => visit(child, conditionalDepth + 1));
        return;
      }
      ts.forEachChild(node, child => visit(child, conditionalDepth));
    }

    visit(callable.body);
    const firstHook = Math.min(...hooks);
    return Number.isFinite(firstHook) && conditionalReturns.some(position => position < firstHook);
  }

  let violation = false;
  function visitCallables(node) {
    if (violation) return;
    if (ts.isFunctionLike(node) && candidateName.test(callableName(node))) {
      violation = callableHasViolation(node);
    }
    ts.forEachChild(node, visitCallables);
  }
  visitCallables(sourceFile);
  return violation;
}

function hasModuleScopeCredentialThrow(source) {
  if (!/(?:import\.meta|process)\.env/u.test(source)) return false;
  const sourceFile = ts.createSourceFile(
    "generated.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const credentialFailure = /missing|required|credential|environment|supabase|oauth|配置|凭证|环境变量/iu;

  function containsCredentialThrow(node) {
    if (node !== sourceFile && ts.isFunctionLike(node)) return false;
    if (ts.isThrowStatement(node)) {
      return credentialFailure.test(node.getText(sourceFile));
    }
    let found = false;
    ts.forEachChild(node, child => {
      if (!found && containsCredentialThrow(child)) found = true;
    });
    return found;
  }

  return sourceFile.statements.some(statement => containsCredentialThrow(statement));
}

function hasNavigationFeedbackHandler(source) {
  const sourceFile = ts.createSourceFile(
    "generated.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const navigationCall = /^(?:navigate|goTo|setLocation|setPath|setRoute|setCurrent(?:View|Page|Route|Tab|Section|Module|Category)|setActive(?:View|Page|Route|Tab|Section|Module|Category)|setSelected(?:View|Page|Route|Tab|Section|Module|Category)|(?:router|history)\.(?:push|replace)|location\.(?:assign|replace))$/iu;
  const directSuccessFeedbackCall = /^(?:toast\.success|showSuccess(?:Toast|Notice|Message))$/iu;
  const genericFeedbackCall = /^(?:alert|toast|set(?:Toast|Feedback|Tip|Message|Notice|Notification)|show(?:Toast|Notice|Message))$/iu;
  const navigationSuccessCopy = /(?:已切换|已打开|已跳转|切换到|打开了|跳转到|switched|opened|navigated|now\s+viewing)/iu;

  function callName(expression) {
    if (ts.isIdentifier(expression)) return expression.text;
    if (ts.isPropertyAccessExpression(expression)) {
      const owner = ts.isIdentifier(expression.expression) ? expression.expression.text : "";
      return owner ? `${owner}.${expression.name.text}` : expression.name.text;
    }
    return "";
  }

  function callableHasViolation(callable) {
    let navigates = false;
    let reportsSuccess = false;
    function visit(node) {
      if (node !== callable && ts.isFunctionLike(node)) return;
      if (ts.isCallExpression(node)) {
        const name = callName(node.expression);
        navigates ||= navigationCall.test(name);
        const feedbackCopy = node.arguments[0]?.getText(sourceFile) ?? "";
        reportsSuccess ||=
          directSuccessFeedbackCall.test(name) ||
          (genericFeedbackCall.test(name) && navigationSuccessCopy.test(feedbackCopy));
      }
      ts.forEachChild(node, visit);
    }
    if (callable.body) visit(callable.body);
    return navigates && reportsSuccess;
  }

  let violation = false;
  function visitCallables(node) {
    if (violation) return;
    if (ts.isFunctionLike(node) && callableHasViolation(node)) {
      violation = true;
      return;
    }
    ts.forEachChild(node, visitCallables);
  }
  visitCallables(sourceFile);
  return violation;
}

/**
 * Rejects interaction-shaped decoration in generated apps. Industry packs
 * describe business facts; visible controls must still be wired and tested by
 * the generated host application.
 */
export async function verifyInteractionIntegrity(root, finalContract = undefined) {
  const files = await collectSourceFiles(path.join(root, "client/src"));
  const serverFiles = await collectSourceFiles(path.join(root, "server")).catch(error => {
    if (error?.code === "ENOENT") return [];
    throw error;
  });
  const productionSources = [];
  const testSources = [];
  const serverTestSources = [];
  const fixturePlan = await readFile(path.join(root, "industry/fixture-plan.json"), "utf8")
    .then(JSON.parse)
    .catch(error => {
      if (error?.code === "ENOENT") return undefined;
      throw error;
    });

  for (const file of files) {
    const relativePath = relativeSourcePath(root, file);
    const source = await readFile(file, "utf8");
    if (TEST_SOURCE_PATH.test(relativePath)) {
      testSources.push({ relativePath, source });
      continue;
    }
    if (!NON_PRODUCT_SOURCE_PATH.test(relativePath)) {
      productionSources.push({ relativePath, source });
    }
  }

  for (const file of serverFiles) {
    const relativePath = relativeSourcePath(root, file);
    if (!TEST_SOURCE_PATH.test(relativePath)) continue;
    serverTestSources.push({ relativePath, source: await readFile(file, "utf8") });
  }

  const violations = [];
  let searchSurfaces = 0;
  const searchTargets = [];
  let notificationSurfaces = 0;
  let exportSurfaces = 0;
  let dateFilterSurfaces = 0;
  let detailSurfaces = 0;
  let dataTableSurfaces = 0;
  let stateManagementSurfaces = 0;
  let roleAccountSurfaces = 0;
  let navigationSurfaces = 0;
  let scopedSelectionSurfaces = 0;
  let mutationSurfaces = 0;
  let emptyStateSurfaces = 0;
  let tabSurfaces = 0;
  const contractBindingViolations = [];
  const businessActionLabels = new Set();
  for (const { relativePath, source } of productionSources) {
    if (ROOT_VISUAL_PLAN_PLACEHOLDER.test(source)) {
      violations.push(
        `Root visual-plan placeholder in ${relativePath}; visual plans are advisory and must be composed into a route-specific product region instead of prepended to the application shell`,
      );
    }
    if (LEGACY_RECORD_EDIT_STRIP.test(source)) {
      violations.push(
        `Legacy record edit strip in ${relativePath}; record editing must use the owning business surface or one compact record picker instead of exposing one edit pill per record`,
      );
    }
    for (const assertion of assertedRecordShapes(source)) {
      violations.push(
        `Asserted record shape in ${relativePath}: \`${assertion}\`; every business surface reads record.values[field], and an assertion is a claim the compiler stopped checking -- build the record as { id: String(row.id), values: <declared fields> } so the shape is real`,
      );
    }
    if (hasUnmarkedMappedSelector(source)) {
      violations.push(
        `Mapped selector in ${relativePath} requires data-result-selector-group, data-result-selector-option, and a bound data-result-region`,
      );
    }
    if (HIDDEN_CONTRACT_ANCHOR.test(source)) {
      violations.push(
        `Hidden contract or evidence anchor in ${relativePath}; prove coverage through reachable product UI and behavior tests`,
      );
    }
    if (hasConditionalReturnBeforeHook(source)) {
      violations.push(
        `React hook appears after a conditional return in ${relativePath}; call hooks unconditionally before route or state branches`,
      );
    }
    if (hasModuleScopeCredentialThrow(source)) {
      violations.push(
        `Client startup must not throw when optional external credentials are absent in ${relativePath}; use a demo-safe fallback or configuration state`,
      );
    }
    if (hasNavigationFeedbackHandler(source)) {
      violations.push(
        `Ordinary in-app navigation must not show success feedback in ${relativePath}; change the selected View or Tab directly and reserve feedback for consequential results or failures`,
      );
    }
    if (UNRESOLVED_TEMPLATE_TOKEN.test(source)) {
      violations.push(`Unresolved template token in ${relativePath}`);
    }
    if (DEAD_HASH_LINK.test(source)) {
      violations.push(
        `Dead hash link in ${relativePath}; remove it or provide the promised destination`,
      );
    }
    if (NESTED_INTERACTIVE_CONTROL.test(source)) {
      violations.push(
        `Nested interactive control in ${relativePath}; render one semantic link or button`,
      );
    }
    if (matchesAll(source, GENERIC_CROSS_ENTITY_COLUMNS)) {
      violations.push(
        `Generic cross-entity columns in ${relativePath}; project labels from the active entity or View`,
      );
    }
    if (RAW_COMPONENT_HEADING.test(source)) {
      violations.push(
        `Raw component name exposed to end users in ${relativePath}; use an industry task heading`,
      );
    }
    if (matchesAll(source, GENERIC_CATCH_ALL_BUSINESS_FORM)) {
      violations.push(
        `Generic catch-all business form in ${relativePath}; derive fields and actions from the active entity or View`,
      );
    }
    if (PARAMETERIZED_CRUD_SHELL.test(source)
      && (!MODULE_COLUMN_PROJECTION.test(source) || !MODULE_FIELD_PROJECTION.test(source))) {
      violations.push(
        `Parameterized CRUD shell in ${relativePath} must derive columns and form fields from each module contract`,
      );
    }
    if (PLACEHOLDER_ENTITY_RECORD.test(withoutNegatedPlaceholderCopy(source))) {
      violations.push(
        `Placeholder entity records in ${relativePath}; use contract-derived fixtures or an intentional empty state`,
      );
    }
    if (USER_FACING_IMPLEMENTATION_COPY.test(source)) {
      violations.push(
        `Implementation language exposed to end users in ${relativePath}; replace internal routes, personas, planning, and evaluation vocabulary with audience-facing copy`,
      );
    }
    if (NONDETERMINISTIC_GENERATED_DATA.test(source)) {
      violations.push(
        `Nondeterministic generated data in ${relativePath}; fixtures, metrics, charts, and visible business values must remain stable across reloads`,
      );
    }
    const serializedStorage = [...source.matchAll(SERIALIZED_BROWSER_STORAGE)];
    if (serializedStorage.some(match => !UI_PREFERENCE_VARIABLE.test(match[1]))) {
      violations.push(
        `Browser storage used as business persistence in ${relativePath}; persist records through server authority and reserve local storage for non-sensitive UI preferences`,
      );
    }
    if (PLACEHOLDER_CONTACT_COPY.test(source)) {
      violations.push(
        `Placeholder contact in ${relativePath}; omit unavailable contact details instead of publishing template values`,
      );
    }
    if (FABRICATED_PAYMENT_CREDENTIAL.test(source)) {
      violations.push(
        `Fabricated payment credential in ${relativePath}; payment instructions must come from configured authoritative data`,
      );
    }
    if (MARKETING_METRIC_COPY.test(source) && !TRACEABLE_METRIC_SOURCE.test(source)) {
      violations.push(
        `Untraceable marketing metric in ${relativePath}; remove the claim, label it as demonstration content, or provide a traceable source and measurement scope`,
      );
    }
    if (EAGER_AUTH_REDIRECT_DEFAULT.test(source)) {
      violations.push(
        `OAuth redirect URLs must be resolved lazily in ${relativePath}; unconfigured public or admin routes must not crash while evaluating hook defaults`,
      );
    }
    for (const match of source.matchAll(ICON_ONLY_BUTTON)) {
      const attributes = match[2] ?? "";
      if (!/\b(?:aria-label|aria-labelledby|title)\s*=/iu.test(attributes)) {
        violations.push(`Icon-only button requires an accessible name in ${relativePath}`);
      }
    }
    ICON_ONLY_BUTTON.lastIndex = 0;
    for (const match of source.matchAll(CONDITIONAL_ICON_ONLY_BUTTON)) {
      const attributes = match[2] ?? "";
      if (!/\b(?:aria-label|aria-labelledby|title)\s*=/iu.test(attributes)) {
        violations.push(`Conditional icon button requires an accessible name in ${relativePath}`);
      }
    }
    CONDITIONAL_ICON_ONLY_BUTTON.lastIndex = 0;
    if (/<(?:a|Link)\b/iu.test(source)) {
      navigationSurfaces += 1;
    }
    if (INFERRED_FIELD_TYPE_VALIDATION.test(source)) {
      violations.push(
        `Validation inferred from field type in ${relativePath}; use final contract validation facts`,
      );
    }
    if (MOUSEDOWN_LISTENER.test(source) && CLOSES_INTERACTIVE_SURFACE.test(source)) {
      violations.push(
        `Popover closes on mousedown in ${relativePath}; selected actions must execute before close`,
      );
    }
    if (HARD_CODED_LIFECYCLE_TARGET.test(source)) {
      violations.push(
        `Hard-coded lifecycle target in ${relativePath}; resolve an allowed transition before mutating state`,
      );
    }
    HARD_CODED_LIFECYCLE_TARGET.lastIndex = 0;
    if (STATE_MANAGEMENT_COPY.test(source) && /<(?:button|Button)\b/u.test(source)) {
      stateManagementSurfaces += 1;
    }
    if (ROLE_ACCOUNT_COPY.test(source) && /<select\b|onRoleChange|setRole\s*\(/u.test(source)) {
      roleAccountSurfaces += 1;
    }
    if (SCOPED_SELECTION_SURFACE.test(source)) scopedSelectionSurfaces += 1;
    if (MUTATION_ACTION_CONTROL.test(source)) mutationSurfaces += 1;
    if (EMPTY_STATE_COPY.test(source)) {
      emptyStateSurfaces += 1;
      if (!EMPTY_STATE_RECOVERY_COPY.test(source)) {
        violations.push(
          `Bare empty state in ${relativePath}; explain why it is empty and provide the next valid action`,
        );
      }
    }
    for (const match of source.matchAll(NAMED_WRITE_ACTION_HANDLER)) {
      const handlerName = match[1] ?? match[2] ?? "";
      const handlerBody = match[3] ?? "";
      if (FEEDBACK_CALL_COPY.test(handlerBody) && !WRITE_EFFECT_COPY.test(handlerBody)) {
        violations.push(
          `Feedback-only named action ${handlerName} in ${relativePath}; mutate or navigate before reporting success`,
        );
      }
    }
    NAMED_WRITE_ACTION_HANDLER.lastIndex = 0;
    for (const match of source.matchAll(NAMED_FEEDBACK_ONLY_EXPRESSION)) {
      violations.push(
        `Feedback-only named action ${match[1]} in ${relativePath}; mutate or navigate before reporting success`,
      );
    }
    NAMED_FEEDBACK_ONLY_EXPRESSION.lastIndex = 0;
    for (const tagMatch of jsxOpeningTags(source, ["button", "Button"])) {
      const delegatedTrigger =
        /Trigger\s+asChild\s*>\s*$/u.test(
          source.slice(Math.max(0, tagMatch.index - 160), tagMatch.index),
        ) || /\basChild\b/u.test(tagMatch.source);
      if (!delegatedTrigger && !hasExecutableButton(tagMatch.source)) {
        violations.push(
          `Inert button in ${relativePath}: ${tagMatch.source.replace(/\s+/gu, " ").slice(0, 120)}`,
        );
      }
      if (NO_OP_ACTION_HANDLER.test(tagMatch.source)) {
        violations.push(
          `No-op action handler in ${relativePath}: ${tagMatch.source.replace(/\s+/gu, " ").slice(0, 120)}`,
        );
      }
      if (
        FEEDBACK_ONLY_HANDLER.test(tagMatch.source) &&
        !CLOSE_CONTROL_COPY.test(tagMatch.source)
      ) {
        violations.push(
          `Feedback-only action in ${relativePath}; mutate or navigate before reporting success`,
        );
      }
      const label = visibleButtonLabel(source, tagMatch);
      if (
        label
        && BUSINESS_COMMAND_LABEL.test(label)
        && !/\bdata-business-utility\s*=/u.test(tagMatch.source)
      ) {
        businessActionLabels.add(label);
        if (finalContract?.app && !businessCommandHasContractMarker(source, tagMatch)) {
          contractBindingViolations.push(
            `Business command requires a contract capability marker in ${relativePath}: ${label}`,
          );
        }
      }
    }
    for (const { source: tag } of jsxOpeningTags(source, ["input", "Input"])) {
      if (!SEARCH_COPY.test(tag)) continue;
      searchSurfaces += 1;
      if (!hasExecutableSearchControl(tag)) {
        violations.push(
          `Inert search control in ${relativePath}: ${tag.replace(/\s+/gu, " ").slice(0, 120)}`,
        );
      }
      const searchTarget = staticJsxAttributeValue(tag, "data-search-target");
      if (!searchTarget) {
        // Naming neither marker sent a recorded run through four wrong ones -- aria-controls,
        // data-result-region, data-result-selector, data-result-selector-group -- because
        // the nearest guidance line describes result selectors (tabs, chips, filters),
        // which is a different contract with different attributes. The pair this check
        // reads is the only thing that satisfies it, so the failure says the pair.
        violations.push(
          `Search control must declare a bound result region in ${relativePath}: add data-search-target="<name>" to this input and data-search-results="<name>" to the element that renders its results, using the same literal on both. This is not the data-result-selector-group / data-result-selector-option contract, which belongs to tabs, chips and filters`,
        );
      } else searchTargets.push({ relativePath, searchTarget });
    }
    for (const { source: tag } of jsxOpeningTags(source, [
      "SelectItem",
      "Select.Item",
      "SelectPrimitive.Item",
    ])) {
      if (selectItemHasInvalidValue(tag)) {
        violations.push(
          `Select item requires a non-empty value in ${relativePath}: ${tag.replace(/\s+/gu, " ").slice(0, 120)}`,
        );
      }
    }
    if (NOTIFICATION_ACTION_CONTROL.test(source)) {
      notificationSurfaces += 1;
    }
    if (EXPORT_ACTION_CONTROL.test(source)) exportSurfaces += 1;
    if (hasDateFilterSurface(source)) dateFilterSurfaces += 1;
    if (DETAIL_ACTION_CONTROL.test(source)) detailSurfaces += 1;
    if (/<(?:table|Table)\b/u.test(source)) dataTableSurfaces += 1;
    if (TABS_SURFACE.test(source)) tabSurfaces += 1;
  }

  const productionSource = productionSources.map(item => item.source).join("\n");
  // A deep descendant's col-span controls no outer track whatever the design is, so
  // this one is a CSS-mechanics bug and stays. The full-width boundary below is a
  // style opinion -- it bans a multi-column business surface by class name, never by
  // measuring one. Under model visual authority the rendered browser-QA checks decide
  // that instead: they fail a surface that is actually crushed into a narrow track,
  // and pass a two-column page that reads fine.
  violations.push(...deepViewGridSpanFailures(productionSource));
  const executionProfile = await readFile(path.join(root, "industry/execution-profile.json"), "utf8")
    .then(JSON.parse)
    .catch(error => {
      if (error?.code === "ENOENT") return undefined;
      throw error;
    });
  if (!visualAuthorityIsModel(executionProfile)) {
    violations.push(...activeBusinessSurfaceLayoutFailures(productionSource));
  }
  for (const { relativePath, searchTarget } of searchTargets) {
    const escapedTarget = searchTarget.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    if (!new RegExp(`\\bdata-search-results\\s*=\\s*["']${escapedTarget}["']`, "u").test(productionSource)) {
      violations.push(
        `Search target ${searchTarget} in ${relativePath} has no matching bound result region: no element carries data-search-results="${searchTarget}". The two literals must match exactly`,
      );
    }
  }
  const app = finalContract?.app ?? finalContract;
  const navigationCount = Array.isArray(app?.navigation) ? app.navigation.length : 0;
  const contractedLeafViewIds = new Set(
    (app?.navigation ?? [])
      .map(item => item?.view ?? item?.viewId)
      .filter(Boolean),
  );
  if (
    contractedLeafViewIds.size > 0
    && (!CONTRACT_VIEW_TARGET.test(productionSource) || !CONTRACT_VIEW_ID.test(productionSource))
  ) {
    violations.push(
      "Contract leaf navigation must expose data-view-target controls and rendered data-view-id destinations; module or capability directories cannot replace leaf business Views",
    );
  }
  const missingContractedViewIds = [...contractedLeafViewIds]
    .filter(viewId => !productionSource.includes(String(viewId)))
    .sort((left, right) => String(left).localeCompare(String(right), "en"));
  if (missingContractedViewIds.length > 0) {
    violations.push(
      `PRODUCT_IDENTITY_DRIFT: product source is missing contracted View identities ${missingContractedViewIds.join(", ")}`,
    );
  }
  if (
    matchesAll(productionSource, OFF_CANVAS_NAVIGATION) &&
    !OFF_CANVAS_ACCESSIBILITY_STATE.test(productionSource)
  ) {
    violations.push(
      "Off-canvas navigation must toggle aria-hidden or inert so closed mobile navigation is absent from assistive technology",
    );
  }
  if (UNSCOPED_RESPONSIVE_NAVIGATION_INERT.test(productionSource)) {
    violations.push("Responsive navigation inert state must be scoped to the mobile viewport");
  }
  // The compiled shell has never built the module directory for a consumer product, so
  // requiring one of an authored consumer product asked for chrome the other path would
  // never produce -- a business-module search over a memorial portal's own sections.
  const unformattedFields = unformattedLocaleFields(app, productionSources);
  if (unformattedFields.length > 0) {
    violations.push(
      `Declared date and currency fields are rendered without locale formatting: ${unformattedFields.join(", ")}. \`1938-09-12\` is the storage format, not a date in this product's market -- render displayed values through Intl.DateTimeFormat/Intl.NumberFormat or toLocaleDateString with the generation locale, and keep the ISO value only inside the form input that edits it`,
    );
  }
  const consumerFacing = isConsumerFacing(finalContract) || app?.audience === "toc";
  // A count from the business contract deciding that navigation must look like a search
  // box, grouped sections and an aria-live total is the contract dictating a design.
  // What has to be true -- every destination reachable, its own pathname, its View
  // rendered -- browser QA already establishes by clicking all of them, whatever shape
  // they are in. So this holds where the pack directs appearance and steps aside where
  // the model does, the same way the active-surface layout rule does.
  if (!consumerFacing && !visualAuthorityIsModel(executionProfile)) {
    violations.push(
      ...largeNavigationFailures(productionSource, navigationCount, {
        shellPath: "client/src/pages/Home.tsx",
      }),
    );
  }
  if (
    DYNAMIC_ROUTE_DECLARATION.test(productionSource) &&
    !DYNAMIC_ROUTE_PARAMETER_USE.test(productionSource)
  ) {
    violations.push("Dynamic route must consume its route parameter to preserve record identity");
  }
  // A declared route that ignores its parameter loses record identity; a link with no
  // declared route at all loses the destination. Both are checked, because a product
  // reaches the 404 page either way.
  violations.push(...unregisteredRouteTargets(productionSources));
  if (
    HIDDEN_SEARCH_INPUT.test(productionSource) &&
    !EXPLICIT_SEARCH_TRIGGER.test(productionSource)
  ) {
    violations.push("Hidden search input requires an explicit open button with an accessible name");
  }
  if (
    MOBILE_HIDDEN_SEARCH_SURFACE.test(productionSource) &&
    !EXPLICIT_SEARCH_TRIGGER.test(productionSource)
  ) {
    violations.push("Mobile-hidden search requires an explicit trigger with an accessible name");
  }
  if (MOBILE_HIDDEN_ROLE_ACCOUNT_CONTROL.test(productionSource)) {
    violations.push(
      "Mobile CSS hides a role or account switcher; keep permission context and persona switching reachable at every supported viewport",
    );
  }
  if (MOBILE_HIDDEN_ROW_ACTION.test(productionSource)) {
    violations.push(
      "Mobile CSS hides a primary row action; keep it reachable in a card, disclosure, or labelled scroll region",
    );
  }
  if (
    /<(?:table|Table)\b/u.test(productionSource) &&
    !/\bdata-label\s*=/u.test(productionSource) &&
    !/<[^>]+role\s*=\s*["']region["'][^>]+aria-label\s*=/u.test(productionSource) &&
    !/<[^>]+aria-label\s*=[^>]+role\s*=\s*["']region["']/u.test(productionSource)
  ) {
    violations.push(
      "Data table lacks a mobile presentation contract; use labelled cards or a labelled scroll region",
    );
  }

  if (violations.length > 0) {
    throw new Error(
      `Generated app contains non-functional controls:\n${[...inertButtonRemedy(violations), ...violations].join("\n")}`,
    );
  }

  const behaviorTestSource = testSources.map(item => item.source).join("\n");
  const interactionTestSources = testSources.filter(
    item => !SOURCE_READING_TEST_COPY.test(item.source),
  );
  const interactionBehaviorTestSource = interactionTestSources.map(item => item.source).join("\n");
  const mutationBehaviorTestSource = [...testSources, ...serverTestSources]
    .map(item => item.source)
    .join("\n");
  const behaviorViolations = [];
  const fabricatedInteractionTests = interactionTestSources.filter(item =>
    hasFabricatedInteractionDriver(item.source),
  );
  if (fabricatedInteractionTests.length > 0) {
    behaviorViolations.push(
      `Tests must use a real rendered product interaction; fabricated interaction driver found in ${fabricatedInteractionTests.map(item => item.relativePath).join(", ")}`,
    );
  }
  const stringOnlyInteractionTests = interactionTestSources.filter(item =>
    hasStringOnlyResultAssertion(item.source),
  );
  if (stringOnlyInteractionTests.length > 0) {
    behaviorViolations.push(
      `Business actions require a rendered business result; string-array assertions are not interaction evidence: ${stringOnlyInteractionTests.map(item => item.relativePath).join(", ")}`,
    );
  }
  if (
    RESOURCE_ALLOCATION_SURFACE.test(productionSource) &&
    !RESOURCE_CONFLICT_TEST_COPY.test(mutationBehaviorTestSource)
  ) {
    behaviorViolations.push(
      "Reservable resources require conflict and unavailable-state behavior tests before allocation can pass verification",
    );
  }
  const renderedEntityNames = new Set();
  const viewNodes = [...(app?.views ?? [])];
  while (viewNodes.length > 0) {
    const node = viewNodes.pop();
    if (!node || typeof node !== "object") continue;
    if (typeof node.entity === "string" && node.entity.length > 0) {
      renderedEntityNames.add(node.entity);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        viewNodes.push(...value.filter(item => item && typeof item === "object"));
      } else if (value && typeof value === "object") {
        viewNodes.push(value);
      }
    }
  }
  const schemaProjectionEntities = (app?.entities ?? []).filter(entity =>
    renderedEntityNames.has(entity.name),
  );
  if (schemaProjectionEntities.length > 1) {
    const missingEntityEvidence = schemaProjectionEntities.filter(entity => {
      const namedEntity = new RegExp(`\\b${entity.name}\\b`, "u").test(behaviorTestSource);
      const fieldNames = (entity.fields ?? []).map(field => field.name).filter(Boolean);
      const namedFields = fieldNames.filter(field =>
        new RegExp(`\\b${field}\\b`, "u").test(behaviorTestSource),
      );
      return !namedEntity || namedFields.length < Math.min(2, fieldNames.length);
    });
    if (
      missingEntityEvidence.length > 0 ||
      !/Object\.keys|schema\s*projection|字段投影/iu.test(behaviorTestSource)
    ) {
      behaviorViolations.push(
        `Multi-entity apps require schema-projection behavior tests naming each entity and its declared fields: ${missingEntityEvidence.map(entity => entity.name).join(", ") || "projection assertion missing"}`,
      );
    }
    const populatedFixtureEntities = fixturePlan?.entities?.filter(entity =>
      renderedEntityNames.has(entity.entity) && Array.isArray(entity.records) && entity.records.length > 0,
    ) ?? [];
    const fixtureDiversityProven = populatedFixtureEntities.length <= 1
      || fixturePlanProvesDiversity(populatedFixtureEntities);
    if (!fixtureDiversityProven && !FIXTURE_DIVERSITY_TEST_COPY.test(mutationBehaviorTestSource)) {
      behaviorViolations.push(
        "Fixture entities reuse or omit distinct record identities and value tuples; fix industry/fixture-plan.json rather than authoring proof-only tests",
      );
    }
  }
  const sourceReadingInteractionTests = testSources.filter(
    item => SOURCE_READING_TEST_COPY.test(item.source) && INTERACTION_BAIT_COPY.test(item.source),
  );
  if (sourceReadingInteractionTests.length > 0) {
    behaviorViolations.push(
      `Source-reading or string-anchor tests cannot prove user interaction: ${sourceReadingInteractionTests.map(item => item.relativePath).join(", ")}`,
    );
  }
  if (
    searchSurfaces > 0 &&
    !(
      SEARCH_COPY.test(interactionBehaviorTestSource)
      && ASSERTION_COPY.test(interactionBehaviorTestSource)
    )
  ) {
    behaviorViolations.push("Search surfaces require a behavior test with result assertions");
  }
  if (
    notificationSurfaces > 0 &&
    !(
      NOTIFICATION_COPY.test(interactionBehaviorTestSource) &&
      NOTIFICATION_DESTINATION_TEST_COPY.test(interactionBehaviorTestSource) &&
      ASSERTION_COPY.test(interactionBehaviorTestSource)
    )
  ) {
    behaviorViolations.push(
      "Notification surfaces require behavior tests for read state and the promised destination",
    );
  }
  if (
    exportSurfaces > 0 &&
    !(
      /export|导出/iu.test(interactionBehaviorTestSource) &&
      DOWNLOAD_RESULT_TEST_COPY.test(interactionBehaviorTestSource) &&
      ASSERTION_COPY.test(interactionBehaviorTestSource)
    )
  ) {
    behaviorViolations.push("Export surfaces require download behavior tests with file result assertions");
  }
  if (
    dateFilterSurfaces > 0 &&
    !(
      DATE_FILTER_COPY.test(interactionBehaviorTestSource) &&
      FILTER_RESULT_TEST_COPY.test(interactionBehaviorTestSource) &&
      ASSERTION_COPY.test(interactionBehaviorTestSource)
    )
  ) {
    behaviorViolations.push("Date filter surfaces require range behavior tests with result assertions");
  }
  if (
    detailSurfaces > 0 &&
    !(
      DETAIL_RESULT_TEST_COPY.test(interactionBehaviorTestSource)
      && ASSERTION_COPY.test(interactionBehaviorTestSource)
    )
  ) {
    behaviorViolations.push(
      "View and detail actions require destination or populated-detail behavior tests",
    );
  }
  if (
    dataTableSurfaces > 0 &&
    !(
      MOBILE_TEST_COPY.test(interactionBehaviorTestSource) &&
      ROW_CRITICAL_TEST_COPY.test(interactionBehaviorTestSource) &&
      ASSERTION_COPY.test(interactionBehaviorTestSource)
    )
  ) {
    behaviorViolations.push(
      "Data tables require mobile behavior tests that keep business state and primary row actions reachable",
    );
  }
  if (
    stateManagementSurfaces > 0 &&
    !(
      STATE_MANAGEMENT_COPY.test(interactionBehaviorTestSource)
      && ASSERTION_COPY.test(interactionBehaviorTestSource)
    )
  ) {
    behaviorViolations.push(
      "State and management surfaces require a behavior test with transition assertions",
    );
  }
  if (
    roleAccountSurfaces > 0 &&
    !(
      ROLE_BEHAVIOR_TEST_COPY.test(interactionBehaviorTestSource)
      && ASSERTION_COPY.test(interactionBehaviorTestSource)
    )
  ) {
    behaviorViolations.push("Role and account surfaces require permission behavior tests");
  }
  if (
    scopedSelectionSurfaces > 0 &&
    !(
      SCOPED_SELECTION_TEST_COPY.test(interactionBehaviorTestSource)
      && ASSERTION_COPY.test(interactionBehaviorTestSource)
    )
  ) {
    behaviorViolations.push(
      "Scoped record selection requires behavior tests that reset an inaccessible selected record to a visible fallback or safe empty state",
    );
  }
  const declaredRoles = declaredRoleEntries(app?.roles);
  if (contractRequiresRoleSwitcher(app) && roleAccountSurfaces === 0) {
    behaviorViolations.push(
      "Multi-role contract requires a discoverable account or role switcher",
    );
  }
  if (
    contractRequiresRoleSwitcher(app)
    && roleAccountSurfaces > 0
    && (!ROLE_SWITCHER_CONTRACT_MARKER.test(productionSource)
      || !ACTIVE_ROLE_CONTRACT_MARKER.test(productionSource))
  ) {
    behaviorViolations.push(
      "Role switcher requires data-role-switcher and data-active-role projection markers",
    );
  }
  if (roleAccountSurfaces > 0 && declaredRoles.length > 0) {
    const missingRoles = declaredRoles.filter(
      role => !sourceNamesRole(interactionBehaviorTestSource, role),
    );
    if (missingRoles.length > 0) {
      behaviorViolations.push(
        `Role behavior tests must exercise every declared persona: ${missingRoles.map(role => role.id).join(", ")}`,
      );
    }
  }
  if (
    navigationSurfaces > 0 &&
    !(
      NAVIGATION_TEST_COPY.test(interactionBehaviorTestSource) &&
      ASSERTION_COPY.test(interactionBehaviorTestSource) &&
      (RENDERED_NAVIGATION_RESULT_TEST_COPY.test(interactionBehaviorTestSource) ||
        SERVER_RENDERED_NAVIGATION_RESULT_TEST_COPY.test(interactionBehaviorTestSource))
    )
  ) {
    behaviorViolations.push(
      "Navigation tests must render each destination View identity and a distinct domain result; route-string self-equality is not evidence",
    );
  }
  if (
    mutationSurfaces > 0 &&
    !(
      MUTATION_RESULT_TEST_COPY.test(mutationBehaviorTestSource) &&
      ASSERTION_COPY.test(mutationBehaviorTestSource)
    )
  ) {
    behaviorViolations.push(
      "Create, edit, and delete surfaces require behavior tests that assert the resulting record or query and persistence across reload",
    );
  }
  if (
    DYNAMIC_ROUTE_DECLARATION.test(productionSource) &&
    !(
      DYNAMIC_ROUTE_TEST_COPY.test(interactionBehaviorTestSource)
      && ASSERTION_COPY.test(interactionBehaviorTestSource)
    )
  ) {
    behaviorViolations.push("Dynamic routes require identity and missing-record behavior tests");
  }
  if (
    tabSurfaces > 0 &&
    !(
      TABS_RESULT_TEST_COPY.test(interactionBehaviorTestSource)
      && ASSERTION_COPY.test(interactionBehaviorTestSource)
    )
  ) {
    behaviorViolations.push("Tabs require behavior tests that assert the selected panel content changes");
  }
  for (const label of businessActionLabels) {
    if (!interactionTestSources.some(item => hasLabelSpecificClickResultEvidence(item.source, label))) {
      behaviorViolations.push(
        `Business action requires label-specific click-result evidence: ${label}`,
      );
    }
  }

  behaviorViolations.push(...contractBindingViolations);

  if (behaviorViolations.length > 0) {
    throw new Error(`Generated app lacks behavior evidence:\n${behaviorViolations.join("\n")}`);
  }

  return {
    buttonsChecked: productionSources.reduce(
      (count, item) => count + jsxOpeningTags(item.source, ["button", "Button"]).length,
      0,
    ),
    searchSurfaces,
    notificationSurfaces,
    exportSurfaces,
    dateFilterSurfaces,
    detailSurfaces,
    dataTableSurfaces,
    stateManagementSurfaces,
    roleAccountSurfaces,
    scopedSelectionSurfaces,
    mutationSurfaces,
    emptyStateSurfaces,
    tabSurfaces,
    declaredPersonas: declaredRoles.length,
    navigationSurfaces,
    schemaProjectionEntities: schemaProjectionEntities.length,
    behaviorTests: testSources.length,
    businessActionLabels: [...businessActionLabels].sort((left, right) =>
      left.localeCompare(right, 'zh-CN'),
    ),
    mutationWiring: {
      create: /manusDomain\.create\.useMutation/u.test(productionSource),
      update: /manusDomain\.update\.useMutation/u.test(productionSource),
      transition: /manusDomain\.transition\.useMutation/u.test(productionSource),
      remove: /manusDomain\.remove\.useMutation/u.test(productionSource),
      detail:
        detailSurfaces > 0
        || DYNAMIC_ROUTE_DECLARATION.test(productionSource)
        || detailRegionRendered(finalContract?.app, productionSources),
    },
    mutationWiringByEntity: mutationWiringByEntity(finalContract?.app, productionSources),
  };
}



async function collectSourceFiles(root) {
  const files = [];
  const visit = async directory => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(absolutePath);
      else if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) files.push(absolutePath);
    }
  };
  await visit(root);
  return files.sort();
}

export function verifyPageFamilyImplementation({ familyPlan, sources }) {
  const sourceText = (sources ?? [])
    .map(item => `${item.path ?? ""}\n${item.source ?? ""}`)
    .join("\n");
  const assignedFamilyIds = new Set(
    (familyPlan?.assignments ?? []).map(assignment => assignment.familyId),
  );
  const missing = (familyPlan?.families ?? [])
    .filter(family => assignedFamilyIds.has(family.id))
    .filter(family => {
      const markers = [family.renderKey, family.implementationPath].filter(Boolean);
      return !markers.some(marker => sourceText.includes(marker));
    })
    .map(family => family.id);
  if (missing.length > 0) {
    throw new Error(`PAGE_FAMILY_IMPLEMENTATION_GAP: ${missing.join(", ")}`);
  }
  return {
    families: (familyPlan?.families ?? []).length,
    implemented: (familyPlan?.families ?? []).length - missing.length,
  };
}

async function optionalJson(filePath) {
  try {
    return JSON.parse(await readFile(filePath, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return undefined;
    throw error;
  }
}

async function sha256File(filePath) {
  const contents = await readFile(filePath);
  return createHash("sha256").update(contents).digest("hex");
}

export function platformDatabaseClientIsBound(sources) {
  return sources.some(({ relativePath, source }) => (
    !relativePath.endsWith("client/src/lib/manus-supabase.ts")
    && (
      /(?:from|import\s*\()\s*["'][^"']*manus-supabase["']/u.test(source)
      || /\b(?:manusSupabase|listManusRecords|createManusRecord|updateManusRecord)\b/u.test(source)
    )
  ));
}

async function verifyDatabasePlanning(root, {
  template,
  contract,
  domainContract = contract,
  promptDigest,
  required,
}) {
  const planPath = path.join(root, "industry/domain-plan.json");
  const coveragePath = path.join(root, "industry/requirement-coverage.json");
  const baselinePath = path.join(root, "industry/requirement-baseline.json");
  const capabilitiesPath = path.join(root, ".manus/database-capabilities.json");
  const targetPath = path.join(root, ".manus/database-target.json");
  const providerManifestPath = path.join(root, ".manus/provider-manifest.json");
  const [plan, coverage, baseline, capabilities, target, providerManifest] = await Promise.all([
    optionalJson(planPath),
    optionalJson(coveragePath),
    optionalJson(baselinePath),
    optionalJson(capabilitiesPath),
    optionalJson(targetPath),
    optionalJson(providerManifestPath),
  ]);
  if (!plan && !coverage && !baseline && !capabilities && !target && !required) {
    return { status: "legacy-scaffold" };
  }
  if (!plan || !coverage || !baseline) {
    throw new Error("DATABASE_PLANNING_MISSING: Domain Plan, requirement baseline, and requirement coverage are required");
  }
  const domain = verifyDomainPlan(domainContract, plan);
  const requirements = validateRequirementCoverage({ contract, coverage, baseline, template });
  if (template === "web-static") {
    if (capabilities || target) {
      throw new Error("DATABASE_TARGET_INVALID: static app cannot declare database artifacts");
    }
    return { status: "not-required", domain, requirements };
  }
  if (!capabilities || !target) {
    throw new Error("DATABASE_PLANNING_MISSING: persistent app target and capabilities are required");
  }
  verifyDatabaseTarget(target, {
    template,
    contractDigest: plan.contractDigest,
    promptDigest,
  });
  const expected = resolveDatabaseTarget({
    template,
    requested: {
      provider: target.provider,
      schemaMode: target.schemaMode,
      localOnly: target.localOnly,
      intentSource: target.intentSource,
    },
    capabilities,
    contractDigest: plan.contractDigest,
    intentEvidence: target.provider === 'local-sqlite'
      ? { source: target.intentSource, promptDigest }
      : undefined,
  });
  if (
    JSON.stringify(stableContractValue(target)) !==
    JSON.stringify(stableContractValue(expected))
  ) {
    throw new Error("DATABASE_TARGET_INVALID: target conflicts with declared capabilities");
  }
  if (required && requirements.accepted < 1) {
    throw new Error("REQUIREMENT_COVERAGE_INVALID: persistent app needs an accepted requirement");
  }
  if (
    Buffer.byteLength(JSON.stringify(capabilities)) > 512 ||
    Buffer.byteLength(JSON.stringify(target)) > 512
  ) {
    throw new Error("DATABASE_TARGET_INVALID: database planning artifact exceeds 512 bytes");
  }
  if (target.provider === "local-sqlite") {
    if (!providerManifest) {
      throw new Error("DATABASE_PROVIDER_MISSING: local SQLite provider manifest is absent");
    }
    if (
      !providerManifest.installed ||
      providerManifest.provider !== target.provider ||
      providerManifest.runtimeAuthority !== target.runtimeAuthority ||
      providerManifest.contractDigest !== plan.contractDigest ||
      providerManifest.localOnly !== true ||
      providerManifest.intentSource !== target.intentSource ||
      providerManifest.intentPromptDigest !== promptDigest ||
      providerManifest.platformDatabaseReady !== false
    ) {
      throw new Error(
        `DATABASE_PROVIDER_STALE: expected local SQLite provider ${target.provider}, authority ${target.runtimeAuthority}, contract ${plan.contractDigest}, intent ${target.intentSource}, prompt ${promptDigest}`,
      );
    }
    const runtimeFiles = [
      "server/manus-domain/database.ts",
      "server/manus-domain/repository.ts",
      "server/manus-domain/router.ts",
      "server/manus-domain/plan.ts",
    ];
    for (const relativePath of runtimeFiles) {
      try {
        await access(path.join(root, relativePath));
      } catch (error) {
        throw new Error(`DATABASE_PROVIDER_MISSING: ${relativePath}`, { cause: error });
      }
    }
  }
  if (target.provider === "supabase-postgres") {
    const receiptPath = path.join(root, ".manus/platform-database-receipt.json");
    const sqlPath = path.join(root, ".manus/platform-database.sql");
    const clientPath = path.join(root, "client/src/lib/manus-supabase.ts");
    const receipt = await optionalJson(receiptPath);
    let schemaDigest;
    try {
      schemaDigest = await sha256File(sqlPath);
      await access(clientPath);
    } catch (error) {
      throw new Error("DATABASE_PLATFORM_NOT_READY: Supabase adapter or schema plan is missing", {
        cause: error,
      });
    }
    if (
      !providerManifest?.installed
      || providerManifest.provider !== target.provider
      || providerManifest.runtimeAuthority !== target.runtimeAuthority
      || providerManifest.platformCapability !== target.platformCapability
      || providerManifest.contractDigest !== plan.contractDigest
      || providerManifest.platformDatabaseReady !== false
      || providerManifest.provisioningRequired !== true
      || receipt?.schemaVersion !== 1
      || receipt.issuer !== target.platformCapability
      || receipt.provider !== target.provider
      || receipt.platformCapability !== target.platformCapability
      || receipt.contractDigest !== plan.contractDigest
      || receipt.schemaDigest !== schemaDigest
      || receipt.platformDatabaseReady !== true
      || typeof receipt.projectId !== "string"
      || receipt.projectId.trim().length === 0
      || receipt.inspection?.table !== "public.manus_records"
      || receipt.inspection?.rlsEnabled !== true
    ) {
      throw new Error(
        "DATABASE_PLATFORM_NOT_READY: provision with supabase_project_status and supabase_execute_sql, then record matching schema and RLS inspection evidence",
      );
    }
    if (required) {
      const clientFiles = await collectSourceFiles(path.join(root, "client/src"));
      const clientSources = await Promise.all(clientFiles.map(async file => ({
        relativePath: path.relative(root, file),
        source: await readFile(file, "utf8"),
      })));
      if (!platformDatabaseClientIsBound(clientSources)) {
        throw new Error(
          "DATABASE_PLATFORM_NOT_BOUND: product source must consume the generated Supabase record adapter; provisioning alone is not persistence",
        );
      }
    }
    return {
      status: "platform-database-ready",
      provider: target.provider,
      platformDatabaseReady: true,
      domain,
      requirements,
    };
  }
  return {
    status: providerManifest?.installed ? "local-runtime-installed" : "planned",
    provider: target.provider,
    platformDatabaseReady: false,
    domain,
    requirements,
  };
}

function stableLocalizedContractValues(contract) {
  const values = new Set();
  for (const entity of contract?.app?.entities ?? []) {
    for (const field of entity?.fields ?? []) {
      for (const option of field?.options ?? []) {
        const value = typeof option === "string" ? option : option?.value;
        if (typeof value === "string" && value.trim()) values.add(value);
      }
    }
  }
  return [...values].sort((left, right) => right.length - left.length);
}

export async function verifyGenerationLocale(root) {
  const manifest = await optionalJson(path.join(root, "industry/generation-locale.json"));
  if (!manifest) return { status: "not-configured" };
  if (typeof manifest.locale !== "string" || typeof manifest.direction !== "string") {
    throw new Error("GENERATION_LOCALE_INVALID: locale and direction are required");
  }
  const indexHtml = await readFile(path.join(root, "client/index.html"), "utf8");
  const htmlLocale = indexHtml.match(/<html\b[^>]*\blang=["']([^"']+)["']/iu)?.[1];
  const htmlDirection = indexHtml.match(/<html\b[^>]*\bdir=["']([^"']+)["']/iu)?.[1];
  if (htmlLocale !== manifest.locale || htmlDirection !== manifest.direction) {
    throw new Error(
      `GENERATION_LOCALE_HTML_MISMATCH: expected ${manifest.locale}/${manifest.direction}, received ${htmlLocale ?? "missing"}/${htmlDirection ?? "missing"}`,
    );
  }
  const language = manifest.locale.split("-")[0].toLowerCase();
  const contract = await optionalJson(path.join(root, "industry/final-app-definition.json"));
  // Runs for every locale. The Han sweep below is skipped for zh and ja, which makes
  // those two the only locales a half-translated product could hide behind -- and the
  // recorded failure was one of them.
  if (contract) assertSingleLanguageContract(contract, manifest.locale);
  const stableValues = stableLocalizedContractValues(contract);
  const files = await collectSourceFiles(path.join(root, "client/src"));
  const productSources = [];
  for (const file of files) {
    const relativePath = relativeSourcePath(root, file);
    if (TEST_SOURCE_PATH.test(relativePath)) continue;
    productSources.push({ relativePath, source: await readFile(file, "utf8") });
  }
  const disallowHan = !["zh", "ja"].includes(language);
  if (disallowHan) {
    for (const { relativePath, source } of productSources) {
      const presentationSource = stableValues.reduce(
        (current, value) => current.replaceAll(value, ""),
        source,
      );
      const leaked = presentationSource.match(/[\p{Script=Han}]{2,}/u)?.[0];
      if (leaked) {
        throw new Error(`GENERATION_LOCALE_LEAK: ${relativePath} contains ${leaked}`);
      }
    }
  }
  // The Han sweep answers "is there Chinese here", which zh and ja can never fail and
  // which cannot see Portuguese prose inside a Chinese product either. Measuring the
  // split runs for every locale, so no target language is a place to hide.
  // Vendored primitives and copied business components ship their own English and
  // Chinese copy that no batch chose; counting it would fire this gate on every app.
  const authoredSources = productSources.filter(
    ({ relativePath }) => !NON_PRODUCT_SOURCE_PATH.test(relativePath),
  );
  const visibleMix = languageMix(
    authoredSources.flatMap(({ source }) => visibleCopyStrings(source)),
  );
  if (visibleMix.minority.length > 0) {
    const quote = group =>
      `${group.script} (${group.count}): ${group.samples.map(sample => JSON.stringify(sample)).join(", ")}`;
    throw new Error(
      `GENERATION_LOCALE_MIXED: the product's visible copy is split across languages, so no reader can read the whole page. Declared locale ${manifest.locale}. ${quote(visibleMix.dominant)} beside ${visibleMix.minority.map(quote).join(" and ")}. Rewrite the minority copy into the declared locale.`,
    );
  }
  // Neither sweep can see English chrome in a Portuguese product -- both are Latin --
  // so the compiler's own fallback copy is checked by name.
  const untranslatedChrome = untranslatedShellChrome(authoredSources, manifest.locale);
  if (untranslatedChrome.length > 0) {
    const quoted = [...new Set(untranslatedChrome.map(entry => entry.value))];
    throw new Error(
      `GENERATION_LOCALE_CHROME_UNTRANSLATED: ${untranslatedChrome[0].relativePath} renders shell chrome the compiler could not translate into ${manifest.locale}: ${quoted.slice(0, 8).map(value => JSON.stringify(value)).join(", ")}${quoted.length > 8 ? ` (+${quoted.length - 8})` : ""}. Add the Chinese source strings these fall back from to localization.messages, or rewrite the copy in the product's own language.`,
    );
  }
  return {
    status: "configured",
    locale: manifest.locale,
    market: manifest.market,
    currency: manifest.currency,
    timeZone: manifest.timeZone,
    direction: manifest.direction,
  };
}

export async function verifyGeneratedApp(root, options = {}) {
  const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  if (typeof packageJson.scripts?.build !== "string") {
    throw new Error("Generated app is missing a build script");
  }
  for (const asset of REQUIRED_ASSETS) {
    try {
      await access(path.join(root, asset));
    } catch (error) {
      throw new Error(`Generated app is missing ${asset}`, { cause: error });
    }
  }
  const files = await collectSourceFiles(path.join(root, "client/src"));
  for (const file of files) {
    const source = await readFile(file, "utf8");
    if (hasRepositoryPrivateImport(source)) {
      throw new Error(`Repository-private import in ${path.relative(root, file)}`);
    }
    if (DEMO_AUTH_BYPASS.test(source)) {
      throw new Error(`Generated demo-auth bypass in ${path.relative(root, file)}`);
    }
  }
  const finalContract = JSON.parse(
    await readFile(path.join(root, "industry/final-app-definition.json"), "utf8"),
  );
  const [domainContract, surfaceContract, experienceSeed, scopeIndex] = await Promise.all([
    "domain-contract",
    "surface-contract",
    "experience-seed",
    "scope-index",
  ].map(name => readFile(path.join(root, "industry", `${name}.json`), "utf8").then(JSON.parse)));
  const contractLayers = validateContractLayerProjections({
    appDefinition: finalContract,
    domain: domainContract,
    surface: surfaceContract,
    experience: experienceSeed,
    scope: scopeIndex,
  });
  const contract = validateAppContract(finalContract);
  const implementationManifest = JSON.parse(
    await readFile(path.join(root, "industry/implementation-coverage.json"), "utf8"),
  );
  const promptBusinessContract = JSON.parse(
    await readFile(path.join(root, "industry/prompt-business-contract.json"), "utf8"),
  );
  const requirementBaseline = JSON.parse(
    await readFile(path.join(root, "industry/requirement-baseline.json"), "utf8"),
  );
  const plan = await optionalJson(path.join(root, "industry/domain-plan.json"));
  const template = implementationManifest.template ?? plan?.template ?? "web-static";
  if (options.phase === "scaffold") {
    const databasePlanning = await verifyDatabasePlanning(root, {
      template,
      contract: finalContract,
      domainContract,
      promptDigest: promptBusinessContract.prompt?.digest,
      required: false,
    });
    const businessScope = validatePromptBusinessContract({
      contract: promptBusinessContract,
      implementationCoverage: implementationManifest,
      requirementBaseline,
    });
    return {
      sourceFiles: files.length,
      industryAssets: REQUIRED_ASSETS.length,
      contract,
      contractLayers,
      businessScope,
      databasePlanning,
      visual: await verifyVisualAdoption(root, { phase: options.phase }),
    };
  }

  const gateResults = {};
  const gateFailures = [];
  const runGate = async (name, operation) => {
    try {
      gateResults[name] = await operation();
    } catch (error) {
      gateFailures.push(`${name}: ${String(error?.message ?? error).trim().slice(0, 2_000)}`);
    }
  };
  await runGate("ai-authored-ui", async () => {
    const familyPlan = JSON.parse(
      await readFile(path.join(root, "industry/page-family-plan.json"), "utf8"),
    );
    try {
      validatePageFamilyPlan(familyPlan, finalContract);
    } catch (error) {
      throw new Error(`AI_AUTHORED_UI_INVALID: page-family ${error.message}`, { cause: error });
    }
    for (const file of files) {
      const source = await readFile(file, "utf8");
      if (STARTER_UI_HANDOFF.test(source)) {
        throw new Error(
          `AI_AUTHORED_UI_INVALID: starter handoff remains in ${path.relative(root, file)}`,
        );
      }
    }
    const familyImplementation = verifyPageFamilyImplementation({
      familyPlan,
      sources: await Promise.all(
        files.map(async file => ({
          path: path.relative(root, file),
          source: await readFile(file, "utf8"),
        })),
      ),
    });
    return {
      families: familyPlan.families.length,
      assignments: familyPlan.assignments.length,
      implementedFamilies: familyImplementation.implemented,
    };
  });
  await runGate("implementation", async () =>
    verifyImplementationCoverage({
      root,
      contract: finalContract,
      manifest: implementationManifest,
    }),
  );
  await runGate("database-planning", () =>
    verifyDatabasePlanning(root, {
      template,
      contract: finalContract,
      domainContract,
      promptDigest: promptBusinessContract.prompt?.digest,
      required: template === "web-db-user",
    }),
  );
  await runGate("business-scope", () => validatePromptBusinessContract({
    contract: promptBusinessContract,
    implementationCoverage: implementationManifest,
    requirementBaseline,
  }));
  await runGate("component-adoption", async () =>
    verifyComponentAdoption(
      root,
      JSON.parse(await readFile(path.join(root, "industry/component-adoption.json"), "utf8")),
    ),
  );
  await runGate("component-integration", async () => {
    const componentApi = JSON.parse(
      await readFile(path.join(root, "industry/component-api.json"), "utf8"),
    );
    return verifyComponentIntegration({
      root,
      appDefinition: finalContract,
      candidates: componentCandidatesFromApi(componentApi),
      manifest: JSON.parse(
        await readFile(path.join(root, "industry/component-integration.json"), "utf8"),
      ),
    });
  });
  await runGate("component-assets", () => assertCopiedAssetReachability(root));
  await runGate("visual", () => verifyVisualAdoption(root, {
    phase: options.phase,
    blockPending: true,
  }));
  await runGate("generation-locale", () => verifyGenerationLocale(root));
  await runGate("interaction", () => verifyInteractionIntegrity(root, finalContract));
  await runGate("pre-browser-interaction", () => verifyPreBrowserInteractionContract(
    finalContract.app,
    gateResults.interaction,
  ));
  if (gateFailures.length > 0) {
    throw new Error(`Generated app final verification failed:\n- ${gateFailures.join("\n- ")}`);
  }
  return {
    sourceFiles: files.length,
    industryAssets: REQUIRED_ASSETS.length,
    contract,
    visual: gateResults.visual,
    interactions: gateResults.interaction,
    preBrowserInteraction: gateResults["pre-browser-interaction"],
    implementation: gateResults.implementation,
    databasePlanning: gateResults["database-planning"],
    businessScope: gateResults["business-scope"],
    componentAdoption: gateResults["component-adoption"],
    componentIntegration: gateResults["component-integration"],
    aiAuthoredUi: gateResults["ai-authored-ui"],
    generationLocale: gateResults["generation-locale"],
  };
}

export function shouldSkipGeneratedVerify(env = process.env) {
  return env.MANUS_SKIP_GENERATED_VERIFY === "1";
}

async function main() {
  const root = process.argv[2];
  if (!root) throw new Error("Usage: verify-generated-app.mjs <generated-app-directory>");
  if (shouldSkipGeneratedVerify()) {
    process.stdout.write(`${JSON.stringify({ status: "skipped", reason: "workflow-finalize" })}\n`);
    return;
  }
  process.stdout.write(
    `${JSON.stringify(await verifyGeneratedApp(path.resolve(root)), null, 2)}\n`,
  );
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedScript === fileURLToPath(import.meta.url)) await main();
