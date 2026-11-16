// 开箱身份能不能走到它自己有权看的页面。
//
// 应用启动时的身份是 `CONTRACT.defaultRole`，导航由 `viewReachableBy` 过滤，而那个函数
// 按顺序问三件事：显式 visibility 规则 → 导航条目自己的 `roles` → 角色在该 View 实体上的
// 授权。第二步先于第三步，所以一条 `roles` 写窄了的导航条目会把一个**合同明确授了 read
// 的页面**从这个角色的产品里整个拿掉——不是拒绝，是不存在：导航不列它，深链接进去是
// 「无权访问」。
//
// 这不是假想。同一份 PRD 生成的产物实测（`/tmp/run-v7`，62 个 View / 62 条导航）：
//
//     hotel-admin（默认角色）  可达 23/62   其中 39 条它有 read 却被导航挡住
//     analyst                  可达  6/62   37 条同上
//
// 交付出去的样子是「PRD 写了 59 个模块，打开只找得到 23 个」，而每一道静态门都是绿的：
// 页面在、路由在、权限在，只有这两处声明互相矛盾，而没有任何东西把它们放在一起看过。
//
// 判据为什么收窄到 `read`：第一版按 `viewReachableBy` 的完整动词集（read/create/update/
// delete）判「有授权」，在 24 个 shipped pack 的真实脚手架上 **11/24 命中**——全是
// `read:false, create:true` 的提交型角色（访客可以下单，不能浏览别人的单子；语料里 38%
// 的包有这种角色/实体对），把入口给它们反而是错的。改成只看 `read` 之后同一批语料
// **2/24**，而上面那个真实缺陷一条不少（39 条）。
//
// 为什么 fail 还要再加一道量的门槛：剩下的 2 例是 `it-incident-operations` 15 条导航里的
// 1 条，和一个 3 条导航的 toc 落地页——都是产品决定，不是缺陷。所以 fail 只发生在
// **导航 ≥ 8 条且默认角色被挡掉三分之一以上**：40 个 shipped pack 的脚手架上 fail 0 例
// （2 例在 pass 的 detail 里点名），上面那个真实产物 63%，fail。低于这个量的照样报出来，
// 只是不挡路。
//
// 最后一条豁免是 audience：一个 toc 产品的默认身份就是公开访客，后台页面不给它是**对的**
// ——`toc-kids-toy-storefront` 的 visitor 是 1/4，比例过线只是因为导航短。tob 控制台的默认
// 角色是员工或管理员，看不到自己有 read 授权的页面才是缺陷。所以 toc 只报不挡。
// 和 forge 的 `navigationClosedToDefaultRole` 是同一个问题的两半，不是第二份拷贝。那一条
// 只看**不指名实体**的条目（外壳页被 scope 走），并且明确把「有实体的页面」留给权限决定：
// 「消费级产品里的运营台是合法产品」。对——只要默认角色**读不到**那些实体。这里问的是它
// **读得到**的那些，也就是同一份合同的两处声明互相矛盾的那部分。那条注释还写着这件事没法
// 在语料上度量（「navigation 是编译期合成的，416 个预编译包一条都不带」）；本文件头上的
// 40 个真实脚手架就是那次度量，它是在编译后的合同上做的。
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { extractContract } from './render-app.mjs';
import { rolesFromContract } from './lib/relation-readability.mjs';

// fail 的两个门槛，一起校准出来的，改一个就得重测另一个。
export const NAVIGATION_FLOOR = 8;
export const BLOCKED_SHARE = 1 / 3;

// 授权可以是 `true`，也可以是一句行级过滤表达式（`"record.ownerId == user.id"`）——那是
// 带条件的授权，不是拒绝。`=== true` 会把每个带范围的授权读成拒绝。
const granted = grant => grant === true || (typeof grant === 'string' && grant.trim() !== '');

function unrestricted(role) {
  return !role?.entityPermissions || Object.keys(role.entityPermissions).length === 0;
}

// `viewReachableBy` 的第三步，原样：无 entityPermissions 的角色不受限；不指名实体的 View
// 是外壳不是记录面，谁都能进；`EntityForm` 就是新建动作本身，只看 create。
function grantsInto(view, role, views = []) {
  if (unrestricted(role)) return true;
  const entities = Array.isArray(view?.entities) ? view.entities : [];
  if (entities.length === 0) return true;
  if (view?.archetype === 'EntityForm') {
    return entities.some(entity => granted(role.entityPermissions[entity]?.create));
  }
  // 与客户端 `viewReachableBy` 同一条规则:记录面由读得到它的角色进;「只会新建的角色把列表
  // 当表单」这条回退只在产品没为该实体声明 EntityForm 时保留。一份配送平台的访客只被授予注册,
  // 回退无条件时它进到了两张审批队列:smoke 把它在那里的注册判成「保存了没落库」(行在,访客
  // 读不回),judge --url 对没有行也没有空态的页面记了两条 major。
  const formExistsFor = entity => views.some(candidate =>
    candidate?.archetype === 'EntityForm' && (candidate.entities ?? []).includes(entity));
  return entities.some(entity => {
    const grants = role.entityPermissions[entity];
    if (!grants) return false;
    if (granted(grants.read)) return true;
    return ['create', 'update', 'delete'].some(capability => granted(grants[capability]))
      && !formExistsFor(entity);
  });
}

// 「为了下拉而读」不是「为了浏览而读」。
//
// 一个角色对某实体**只有 read、没有任何写动词**,而这个实体是它能写的另一个实体上 relation
// 字段的目标 —— 这条 read 是 `relation-access` 那道门逼出来的(「表单里那一格是个空的禁用框」),
// 给的是选项,不是页面。把它当成「这个角色读得到这张页面」去补导航,会把只对管理员开的页面
// 放给它:外部评审(2026-09-09,经销商销售台)记成 D0 blocker「Personel 可进入系统管理面板并
// 读取 12 家经销商摘要」—— Personel 对 Dealer 的 read 只为了新建销售单时选经销商。
//
// 三条全中才算「仅为选项」;词汇从 `rolesFromContract` 读,别在这里重新遍历 fields。
// 一个只读的审计角色对任何实体都没有写动词,第二条不成立,它的页面照旧被补回来。
function optionOnlyRead(contract, role, entity) {
  const grant = role?.entityPermissions?.[entity];
  if (!grant || typeof grant !== 'object') return false;
  if (['create', 'update', 'delete'].some(verb => granted(grant[verb]))) return false;
  const { roles, entities } = rolesFromContract(contract);
  const self = roles.find(candidate => candidate.id === role.id);
  if (!self) return false;
  const writable = target => {
    const grants = self.grants[target];
    return !!grants && typeof grants === 'object' && ['create', 'update'].some(verb => granted(grants[verb]));
  };
  return entities.some(source => source.name !== entity && writable(source.name)
    && (source.fields ?? []).some(field => field?.relationEntity === entity));
}

// 发现用的那一问，比可达性窄：这个角色**读得到**这个页面吗。见文件头。
function readsInto(view, role) {
  if (unrestricted(role)) return true;
  const entities = Array.isArray(view?.entities) ? view.entities : [];
  if (entities.length === 0) return true;
  return entities.some(entity => granted(role.entityPermissions[entity]?.read));
}

/**
 * 每个角色在导航里能走到哪儿，以及它被自己的导航挡在门外的那些页面。
 *
 * @param {object} contract 编译后的 `client/src/contract.ts`
 * @param {Record<string, readonly string[]>} visibility viewId -> 被 visibility 规则显式
 *   授予的角色。`viewReachableBy` 的第一步优先于导航条目的 `roles`，而这条信息只在
 *   `industry/final-app-definition.json` 的 `rules.visibility` 里，合同里没有。
 */
export function navigationAccess(contract, visibility = {}) {
  const navigation = Array.isArray(contract?.navigation) ? contract.navigation : [];
  const viewById = new Map((contract?.views ?? []).map(view => [view.id, view]));
  const roles = (contract?.roles ?? []).map(role => {
    const reachable = [];
    const blocked = [];
    for (const entry of navigation) {
      const view = viewById.get(entry.view);
      if ((visibility[entry.view] ?? []).includes(role.id)) {
        reachable.push(entry.view);
        continue;
      }
      const scoped = Array.isArray(entry.roles) && entry.roles.length > 0;
      if (scoped && !entry.roles.includes(role.id)) {
        // 只在它读得到的时候才算「被挡」——一个它本来就读不到的页面，导航不列它是对的。
        if (readsInto(view, role)) blocked.push(entry.view);
        continue;
      }
      if (grantsInto(view, role, contract?.views ?? [])) reachable.push(entry.view);
    }
    // 被挡的页面分两种，而只有一种是「需求里写了这些模块，打开找不到」。
    //
    // 一个洗车店产品：客户读得到 Servicio，走得到「我的服务」和「我的票据」；洗车工的
    // 「洗车队列」和老板的「看板」也是 Servicio 的页面，导航只列了那两个角色。按「有 read 却被
    // roles 挡住」数，客户被挡 5/11，门 fail —— 而它给的两条修法一条都不对：把客户加进老板的
    // 看板是把两个角色的导航混成一份（persona 那次实测），收回客户对 Servicio 的 read 是让
    // 「我的服务」变空。同一个实体，另一个角色的页面，不是丢掉的模块。
    //
    // 所以再分一层：一个被挡的页面，如果它的每一个（这个角色读得到的）实体，都已经有一个这个
    // 角色**走得到**的页面在画，它只是别人的视角（`shadowed`）；一个没有任何可达页面画的实体，
    // 才是真丢了的模块（`uncovered`）。不带实体的页面（Dashboard、报表）是 chrome：角色走得到
    // 至少一个页面，它就不算丢。`blocked` 仍然是两者之和，报出来；门槛只数 `uncovered`。
    const paintedEntities = new Set(reachable
      .flatMap(id => (Array.isArray(viewById.get(id)?.entities) ? viewById.get(id).entities : [])));
    const uncovered = blocked.filter(id => {
      const view = viewById.get(id);
      const entities = Array.isArray(view?.entities) ? view.entities : [];
      if (entities.length === 0) return reachable.length === 0;
      const readable = unrestricted(role)
        ? entities
        : entities.filter(entity => granted(role.entityPermissions[entity]?.read)
          // 为了下拉选项才有的 read 不构成「丢了的模块」—— 见 `optionOnlyRead`。
          && !optionOnlyRead(contract, role, entity));
      return readable.some(entity => !paintedEntities.has(entity));
    });
    const shadowed = blocked.filter(id => !uncovered.includes(id));
    return {
      role: role.id, label: role.label ?? role.id, reach: reachable.length, blocked, uncovered, shadowed,
    };
  });
  const defaultRole = contract?.defaultRole ?? roles[0]?.role ?? null;
  return {
    total: navigation.length,
    defaultRole,
    roles,
    default: roles.find(row => row.role === defaultRole) ?? null,
  };
}

// `rules.visibility` 里 `effect.visible === true` 的那些条目，按 View 归并。
export function visibilityGrants(definition) {
  const rules = definition?.app?.rules ?? definition?.rules ?? {};
  const declared = rules?.visibility ?? {};
  const grants = {};
  for (const rule of Object.values(declared)) {
    const view = rule?.effect?.view;
    if (!view || rule?.effect?.visible !== true) continue;
    const roles = Array.isArray(rule.roles) ? rule.roles : [];
    grants[view] = [...new Set([...(grants[view] ?? []), ...roles])];
  }
  return grants;
}

// 括号里数的是 `uncovered`——`business-score.mjs` 的 `roleReach` 从这一行读「有权却进不去 N」
// 算 granted = reach + N，所以别人视角的页面不能混进这个数；它们另起一个括号。
function table(report) {
  return report.roles
    .map(row => {
      const uncovered = row.uncovered ?? row.blocked;
      const shadowed = row.shadowed ?? [];
      return `${row.role} ${row.reach}/${report.total}`
        + (uncovered.length > 0 ? `（有权却进不去 ${uncovered.length}）` : '')
        + (shadowed.length > 0 ? `（另有 ${shadowed.length} 个是别的角色的视角）` : '');
    })
    .join('，');
}

// 两个修法不等价，而哪个对是从被挡条目本身读得出来的。
//
// 这道门原来把它们并列成一句「加进 roles，或者收回 read 授权」。一趟真实交付照着第一个
// 改了：8 个客户个人区页面（我的训练、上传练习视频、身体进展、初始问卷、咨询教练…）的
// `roles` 里加上了 super 和 staff，门过了，验收报告随即记下 **「角色导航混乱：SUPER 和
// STAFF 同时看到大量客户个人区导航；Client 能看到管理入口，产品边界不清晰」**。门把产品
// 推成了更差的样子，而且是按它自己给的第一条建议推的。
//
// 分开说，因为证据是分开的：一个条目如果**只**scope 给某一个非默认角色，它就是那个角色
// 自己的区域——把默认角色加进去等于把客户的个人页面搬进教练的侧栏。一个 scope 给好几个
// 角色、只是漏了默认角色的条目，才是名单写窄了。
function personaScopedAdvice(contract, blocked, defaultRole) {
  const rolesOf = new Map((contract?.navigation ?? [])
    .map(entry => [entry.view, Array.isArray(entry.roles) ? entry.roles : []]));
  // 成组，而不是单条。一个 scope 给 `['staff']` 的 食谱库 是名单写窄了；八个都 scope 给
  // `['client']` 的页面是那个角色自己的区域。区别在数量上，而且这条线两个实测样本都落在
  // 正确的一侧——所以按「同一个单角色名单下有没有第二个页面」分，不额外发明阈值。
  const owners = new Map();
  for (const view of blocked) {
    const roles = rolesOf.get(view) ?? [];
    if (roles.length !== 1 || roles[0] === defaultRole) continue;
    if (!owners.has(roles[0])) owners.set(roles[0], []);
    owners.get(roles[0]).push(view);
  }
  const persona = [...owners].filter(([, views]) => views.length >= 2);
  const personaViews = new Set(persona.flatMap(([, views]) => views));
  const widen = blocked.filter(view => !personaViews.has(view));
  const advice = [];
  for (const [owner, views] of persona) {
    advice.push(
      `其中 ${views.length} 个只 scope 给了 ${owner} 一个角色，是 ${owner} 自己的区域：`
      + `${views.slice(0, 8).join('、')}。这些**不要**把 ${defaultRole} 加进 \`roles\`——`
      + '加了门会过，产品会变成一份混着两个角色页面的导航（实测被验收记为「角色导航混乱：'
      + `SUPER 和 STAFF 同时看到大量客户个人区导航」）。对齐另一边：收回 ${defaultRole} 在这些`
      + '实体上的 read 授权，或者接受这个分叉并在交付说明里写清楚。',
    );
  }
  if (widen.length > 0) {
    advice.push(
      `${persona.length > 0 ? '另外 ' : '修法：'}${widen.length} 个的 \`roles\` 只是漏了 `
      + `${defaultRole}：${widen.slice(0, 8).join('、')}。把 ${defaultRole} 加进这些条目的 `
      + '\`navigation[].roles\`（payload 里改，然后 derive 重跑），或者收回它在这些实体上的 '
      + 'read 授权——两处声明对齐哪一边都行，但不能互相矛盾。',
    );
  }
  return advice;
}

// 一个角色**一条导航都走不到**，而合同又把 read 授给了它。
//
// 和上面那两个阈值不是同一类判断，所以不受它们管：`NAVIGATION_FLOOR` 和 `BLOCKED_SHARE`
// 回答的是「被挡掉的量到没到产品决定之外」，而可达 0 没有量可言——切到这个身份，侧栏是空的，
// 没有任何一种产品设计需要一个能登进来、什么都打不开的角色。
//
// 416 个 shipped pack 全部 brief+scaffold 之后在编译合同上实测（不是包上的静态读法，
// 导航的 `roles` 会被编译期改写）：
//   非默认角色可达 0        24/416 个产物（tob 18、toc 6），33 个角色实例，全部 blocked>0
//   默认角色可达 0           1/416（`tob/app-promo-operations`，visitor 0/2）
// 那 33 个里有 20 个是同一个写法：`auditor` 被授了满仓 read，却一条导航条目都没列它。
//
// 只有默认角色那一种 fail。非默认角色的只报——修法有三条（把角色加进 `roles`、收回它的
// read 授权、或者这个角色本来就不该在产品里），哪条对取决于产品，而 `personaScopedAdvice`
// 上面记着的那次实测说明：门逼着人选第一条时，产品会变差。
export function strandedRoles(report) {
  return report.roles.filter(row => row.reach === 0 && row.blocked.length > 0);
}

export async function navigationAccessGate(appRoot) {
  let contract;
  let visibility = {};
  let audience = null;
  try {
    contract = extractContract(await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8'));
  } catch (error) {
    return {
      gate: 'navigation-access',
      status: 'fail',
      detail: '读不出 client/src/contract.ts，无法核对导航与角色授权是否一致',
      problems: [String(error?.message ?? error).slice(0, 300)],
    };
  }
  try {
    const definition = JSON.parse(
      await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8'));
    visibility = visibilityGrants(definition);
    audience = definition.audience ?? null;
  } catch {
    // 没有 app-definition 就当没有 visibility 规则：语料里 79% 的包一条都不声明，
    // 而少数声明了的会因此多报几条，不会漏报。
  }
  const report = navigationAccess(contract, visibility);
  const row = report.default;
  if (!row || report.total === 0) {
    return { gate: 'navigation-access', status: 'pass', detail: '没有导航条目可核对' };
  }
  // 门槛只数没有任何可达页面覆盖其实体的那些；同一实体在别的角色页面上的（`shadowed`）
  // 只在 detail 里报一句 —— 见 `navigationAccess` 里的注释。
  const blocked = row.uncovered ?? row.blocked;
  const shadowed = row.shadowed ?? [];
  const shadowedNote = shadowed.length > 0
    ? `；另有 ${shadowed.length} 个页面画的是它已走得到的实体，只是别的角色的视角（${shadowed.slice(0, 8).join('、')}），不计入`
    : '';
  const share = blocked.length / report.total;
  const detail = `默认角色 ${row.role} 可达 ${row.reach}/${report.total} 个导航目的地`;
  const overThreshold = blocked.length > 0
    && report.total >= NAVIGATION_FLOOR && share >= BLOCKED_SHARE;
  const stranded = strandedRoles(report);
  const strandedOthers = stranded.filter(other => other.role !== row.role);
  // 只报不挡的那半，写成自己一行而不是混进逗号表：`auditor 0/19（有权却进不去 19）` 在
  // 一行六个角色的可达数里读不出来，而它说的是「这个身份切过去是空的」。
  const strandedNote = strandedOthers.length > 0
    ? `另有 ${strandedOthers.length} 个角色一条导航都走不到，而合同把 read 授给了它们：`
      + `${strandedOthers.map(other => `${other.role}（0/${report.total}，有权 ${other.blocked.length} 个）`).join('、')}。`
      + '切到这个身份是一张空产品。三条修法选一条：把它加进这些条目的 `navigation[].roles`、'
      + '收回它在这些实体上的 read 授权，或者这个角色本来就不该在产品里。'
    : null;
  // 默认角色可达 0 不走量的门槛：应用打开时的身份走不到任何地方，没有「未达 1/3 按产品
  // 决定处理」可言。`NAVIGATION_FLOOR` 正是放它过去的那道地板——语料里那一例 nav 只有 2 条。
  if (row.reach === 0 && blocked.length > 0 && audience !== 'toc') {
    return {
      gate: 'navigation-access',
      status: 'fail',
      detail: `${detail}——应用打开时的身份一条导航都走不到`,
      problems: [
        `${report.total} 个导航目的地，默认角色 ${row.role} 一个都进不去，而合同把其中 `
        + `${blocked.length} 个页面的实体 read 授给了它。打开应用看到的是一张空产品。`,
        ...personaScopedAdvice(contract, blocked, row.role),
        ...(strandedNote ? [strandedNote] : []),
        `每个角色的可达数：${table(report)}`,
      ],
    };
  }
  if (overThreshold && audience !== 'toc') {
    return {
      gate: 'navigation-access',
      status: 'fail',
      detail: `${detail}；另有 ${blocked.length} 个页面它有 read 授权，却被导航条目的 \`roles\` 挡在外面`,
      problems: [
        `应用打开时的身份是 ${row.role}，${report.total} 个导航目的地里它只能走到 ${row.reach} 个。`
        + `被挡住的 ${blocked.length} 个不是权限拒绝——合同把这些实体的 read 授给了它，是导航条目的 `
        + '`roles` 没有列它。产品交付出去的样子是「需求里写了这些模块，打开找不到」。',
        ...personaScopedAdvice(contract, blocked, row.role),
        ...(strandedNote ? [strandedNote] : []),
        `被挡的页面：${blocked.slice(0, 20).join('、')}${blocked.length > 20 ? ` 等 ${blocked.length} 个` : ''}`,
        `每个角色的可达数：${table(report)}`,
      ],
    };
  }
  return {
    gate: 'navigation-access',
    status: 'pass',
    ...(strandedNote ? { problems: [strandedNote] } : {}),
    detail: overThreshold
      ? `${detail}；${blocked.length} 个它有 read 授权的页面被导航挡住。这是一个 toc 产品，`
        + '默认身份是公开访客，后台页面不给它通常是对的——只报不挡：'
        + `${blocked.slice(0, 8).join('、')}`
      : blocked.length > 0
      ? `${detail}；${blocked.length} 个它有 read 授权的页面被导航挡住（未达 ${Math.round(BLOCKED_SHARE * 100)}% 的量，`
        + `按产品决定处理）：${blocked.slice(0, 8).join('、')}`
      : `${detail}；${table(report)}${shadowedNote}`,
  };
}
