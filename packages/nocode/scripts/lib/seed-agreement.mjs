// 计划说有记录，运行时不播种 —— 把一整类只有浏览器看得见的缺陷变成毫秒级静态检查。
//
// 怎么发现的：coffee 泳道 20 道静态门 16 pass / 2 warn / 0 fail，浏览器判 failed，
// 15 条发现（14 条 `did not render/bind declared field` + 1 条 `missing update entry`）
// 全部落在 `my-orders` / `order-processing` / `visit-processing` 三个页面上。
// 三者的共同点不是渲染器：
//
//   industry/fixture-plan.json   Order  mode=initial-data  records=7
//                                StoreVisit mode=initial-data records=5
//   server 启动日志              「declared records that were not seeded: Order (7), StoreVisit (5)」
//
// 追下去发现的不是「计划写错了」，是两条规则当面顶牛：
//
//   fixtureModeConstraint(Order)  -> initial-data，理由原文「一个不是公开角色的角色读它并被
//                                    授予了它的状态迁移：它渲染的看板或队列开局没有任何行」
//   demo-fixtures.ts              -> 按名字里的「订单」把整个实体丢掉
//   fixtureProblems               -> 于是也不许把它标成 empty-state
//
// 没有第三步。根因是计划侧 `providerBlocksDemoFixtures` 里那条 `operatorManaged` 豁免
// 从来没有到达运行时那一份（已补，见 demo-fixtures.ts 的 `isOperatorManagedEntity`）。
// 浏览器 QA 的 `allowsEmptyState` 读的正是这个 mode（collector 的 `emptyStateEntities`），
// 于是它按「这页应该有记录」去要求字段值，而页面按「这实体没有记录」画空状态 ——
// 一条分歧，15 条读起来全像渲染缺陷的发现。
//
// 这个文件回答的就是这一件事，而且**调用真规则**：它导入的不是某条正则的副本，是
// 应用自己 `server/manus-domain/demo-fixtures.ts` 里那个待会儿真的会跑的 `buildDemoFixtures`。
// 抄一份判据到这里也能得到今天同样的答案，然后在上游第一次改动时开始漂移 ——
// 这次的缺陷本身就是两份判据漂移的产物，用第三份去检查它没有道理。
//
// 缺证据一律 `blocked`，不是 `ok`。一个装载不了规则的检查报「通过」，
// 报的是它没有检查过的东西。
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; }
}

// 应用自带的那一份，不是 assets/ 里的模板源。两者应当一致，而「应当一致」正是
// 这个文件在检查的那类假设 —— 会跑的是应用里的这一份。
//
// 它是 .ts，导入靠 Node 的类型擦除（>=22.18 默认开启，package.json 的 engines 是 >=22）。
// 擦除不可用时抛错，由调用方判 blocked：这条路径静默降级就等于取消检查。
export async function loadSeeder(appRoot) {
  const file = path.join(appRoot, 'server/manus-domain/demo-fixtures.ts');
  // `pathToFileURL`,不是拼字符串:相对路径拼出来的 `file://temp/...` 会把第一段当主机名。
  const module = await import(pathToFileURL(file).href);
  if (typeof module.buildDemoFixtures !== 'function') {
    throw new Error(`${file} exports no buildDemoFixtures`);
  }
  return module.buildDemoFixtures;
}

/**
 * 「就算把话说全,这个实体也进不来吗?」——问播种器自己那条实体级判据的反事实。
 *
 * `entity` 这一档的修法话术从前只有一句「让 `isOperatorManagedEntity` 认它:一个非公开角色
 * 读它、被授予 transitions、且它有状态机」。对一部分实体这句话**永远做不到**:
 * `isOperatorManagedEntity` 的第一行是 `strictlyPrivateEntity(name, label)`,命中就直接
 * `false`,后面那三个条件一个都不会被读到。名字里带 `employee` / `customer` / `patient` /
 * `user` / `account` / 员工 / 客户 / 用户 …… 的实体都在这一档里。
 *
 * 代价是实测出来的:一份 ru-RU 产品的 `Employee` 照着那句话补了状态机、把 `access: '*'` 拆成
 * 逐实体授权、重跑 `redomain` —— 一分半,而结果一个字没变,因为那条路根本不通向它。
 *
 * 分辨方式和这个文件已有的那次一样:**问同一个判据一个反事实**,而不是在这里重写一遍它的
 * 规则(重写就有两份判据,而它们会分家)。造一份把三个条件全部满足的最小 plan 交给它:
 * 仍然 `false`,那么挡住它的只可能是名字。
 *
 * 判据装载不了就返回 `null` —— 「不知道」和「不是」是两件事。
 */
export async function blockedByEntityName(appRoot, entityName, entityLabel) {
  let isOperatorManagedEntity;
  try {
    const file = path.join(appRoot, 'server/manus-domain/demo-fixtures.ts');
    ({ isOperatorManagedEntity } = await import(pathToFileURL(file).href));
  } catch { return null; }
  if (typeof isOperatorManagedEntity !== 'function') return null;
  const generous = {
    // 三个条件,全部满足:有状态机、有一个非公开角色、那个角色读它并持有 transitions。
    stateMachines: [{ entity: entityName }],
    authorization: {},
    policies: [{
      kind: 'role',
      id: 'seed-agreement-probe-operator',
      definition: { entities: { [entityName]: { read: true, transitions: true, actions: true } } },
    }],
  };
  try { return isOperatorManagedEntity(generous, entityName, entityLabel ?? entityName) === false; }
  catch { return null; }
}

// 计划里「声明了记录」的实体。`empty-state` 不参与：它已经说了自己是空的，
// 运行时不播种它不是分歧，是同意。
export function entitiesClaimingRecords(fixturePlan) {
  return (fixturePlan?.entities ?? [])
    .filter(entry => typeof entry?.entity === 'string'
      && ['initial-data', 'demo'].includes(entry.mode ?? '')
      && (entry.records?.length ?? 0) > 0)
    .map(entry => ({ entity: entry.entity, records: entry.records.length }));
}

/**
 * 对**已落盘的最终计划**核对一遍：谁声明了记录、谁真的会被播种。
 * 这是 verify 侧的门。
 */
export async function seedAgreement(appRoot) {
  const domainPlan = await readJson(path.join(appRoot, 'industry/domain-plan.json'));
  const fixturePlan = await readJson(path.join(appRoot, 'industry/fixture-plan.json'));
  if (!domainPlan) return { status: 'blocked', why: '没有 industry/domain-plan.json —— 无法知道运行时会怎么播种' };
  if (!fixturePlan) return { status: 'blocked', why: '没有 industry/fixture-plan.json —— 没有可核对的计划' };
  // `buildDemoFixtures` 在任何一条 entry 还是 `pending` 时整份放弃计划、改走 bootstrap 种子，
  // 那时它的返回值回答的不是「这份计划会怎样」。这不是通过。
  if ((fixturePlan.entities ?? []).some(entry => entry?.mode === 'pending')) {
    return { status: 'blocked', why: '计划里仍有 `pending` 条目 —— 先跑 `nocode fixtures --apply`' };
  }
  const claiming = entitiesClaimingRecords(fixturePlan);
  if (claiming.length === 0) return { status: 'ok', dropped: [], claiming: [] };

  let buildDemoFixtures;
  try { buildDemoFixtures = await loadSeeder(appRoot); }
  catch (error) { return { status: 'blocked', why: `装载不了应用自己的播种器: ${String(error?.message ?? error).slice(0, 200)}` }; }

  let seeded;
  try {
    seeded = new Set((buildDemoFixtures(domainPlan, undefined, fixturePlan) ?? []).map(row => row.entity));
  } catch (error) {
    return { status: 'blocked', why: `播种器抛错: ${String(error?.message ?? error).slice(0, 200)}` };
  }
  const dropped = claiming.filter(row => !seeded.has(row.entity));
  if (dropped.length === 0) return { status: 'ok', dropped: [], claiming };
  // 一个实体的记录消失有两种原因，而它们要求的修法相反 —— 报错时说错一种，
  // 读的人就会去改另一件事。这一次实测过：一份 tob 产品的 7 个实体全是**记录级**
  // 丢弃，而门只会说「让 `isOperatorManagedEntity` 认它」（那是 toc 的实体级分支，
  // 在 tob 上根本到不了），于是诊断花了 5 分半读生成应用的服务端源码。
  //
  // 分辨方式是问同一个播种器第二个问题：给这个实体一条**只带 identity 值**的探针记录，
  // 它活下来吗？活 => 实体本身是可以播种的，掉的是记录（它们没带 `primaryField` 的值）；
  // 不活 => 是实体级分类把整个实体挡在外面。
  const identityByEntity = new Map((domainPlan.entities ?? []).map(entity => [entity.name, entity.primaryField]));
  const probe = await providerDroppedEntities(appRoot, dropped.map(row => ({
    entity: row.entity,
    identityField: identityByEntity.get(row.entity),
  })));
  const fieldsByEntity = new Map((domainPlan.entities ?? [])
    .map(entity => [entity.name, new Set((entity.fields ?? []).map(field => field.name))]));
  // 第三种原因,而且它排在 identity 前面:实体**根本不在** `industry/domain-plan.json` 里。
  // `buildDemoFixtures` 按名字在 `plan.entities` 里找不到它,整个条目直接返回 `[]`;上面的
  // `identityByEntity.get` 拿到 `undefined`,再往下就会被读成「identity 不是声明字段」,
  // 于是报出「计划把 primaryField 记成 undefined,重新 derive + scaffold」—— 实测一份 HR
  // 交付照这句话查了 12 分钟,而真相是老版 `extend` 重写了 `plan.ts` 与 `domain-contract.json`
  // 却没有写回 `domain-plan.json`。`domain-contract.json` 里有它、这里没有,就是这一档。
  const contract = await readJson(path.join(appRoot, 'industry/domain-contract.json'));
  const inContract = new Set(((contract?.app ?? contract)?.entities ?? [])
    .map(entity => entity?.name).filter(Boolean));
  const classified = dropped.map(row => {
    const identityField = identityByEntity.get(row.entity);
    if (!fieldsByEntity.has(row.entity)) {
      return { ...row, identityField, cause: 'plan-missing', inContract: inContract.has(row.entity) };
    }
    // 最精确的一种：计划给这个实体起的 identity 根本不是它声明过的字段，
    // 于是没有任何一条记录**可能**带上它。`primaryField ?? 'id'` 这个回退就是这样，
    // 因为 `id` 从来不是声明字段 —— 一整个实体的记录全丢，静态门直到 scaffold 之后才看得见。
    if (!fieldsByEntity.get(row.entity)?.has(identityField)) {
      return { ...row, identityField, cause: 'identity' };
    }
    if (probe.status !== 'ok') return { ...row, identityField, cause: 'unknown' };
    return { ...row, identityField, cause: probe.dropped.has(row.entity) ? 'entity' : 'record' };
  });
  // 实体级的那一档再分一次:名字挡住的,和授权挡住的,修法不同,而只有前者的修法在
  // 「补授权」之外。`labelByEntity` 取的是契约自己的标签 —— 判据同时读名字和标签。
  const labelByEntity = new Map((domainPlan.entities ?? []).map(entity => [entity.name, entity.label]));
  for (const row of classified) {
    if (row.cause !== 'entity') continue;
    const byName = await blockedByEntityName(appRoot, row.entity, labelByEntity.get(row.entity));
    if (byName === true) row.cause = 'entity-name';
  }
  return { status: 'disagrees', dropped: classified, claiming };
}

/**
 * 反事实：在记录**还没写**的时候问同一个播种器，「如果我给这些实体写记录，它们会被留下吗」。
 * 这是 fixtures 侧的前移 —— 与其写 12 条会被扔掉的记录再让浏览器发现，不如一开始
 * 就把它们标成 `empty-state`，产品的行为一模一样，计划却说了实话。
 *
 * 探针记录只带 identity 字段：`buildDemoFixtures` 还会逐条丢弃没有 primaryField 值的记录，
 * 那是**记录级**的丢弃，与这里要问的**实体级**的丢弃是两件事。探针带上 identity，
 * 回答里就只剩实体级那一件。
 */
export async function providerDroppedEntities(appRoot, candidates) {
  const rows = candidates.filter(row => row?.entity);
  if (rows.length === 0) return { status: 'ok', dropped: new Set() };
  const domainPlan = await readJson(path.join(appRoot, 'industry/domain-plan.json'));
  if (!domainPlan) return { status: 'blocked', why: '没有 industry/domain-plan.json', dropped: new Set() };

  let buildDemoFixtures;
  try { buildDemoFixtures = await loadSeeder(appRoot); }
  catch (error) {
    return { status: 'blocked', why: `装载不了应用自己的播种器: ${String(error?.message ?? error).slice(0, 200)}`, dropped: new Set() };
  }
  const identityByEntity = new Map((domainPlan.entities ?? []).map(entity => [entity.name, entity.primaryField]));
  const probe = {
    schemaVersion: 1,
    mode: 'demo',
    entities: rows.map(row => {
      const identity = row.identityField ?? identityByEntity.get(row.entity) ?? 'id';
      return { entity: row.entity, mode: 'initial-data', records: [{ [identity]: `probe-${row.entity}` }] };
    }),
  };
  let seeded;
  try {
    seeded = new Set((buildDemoFixtures(domainPlan, undefined, probe) ?? []).map(fixture => fixture.entity));
  } catch (error) {
    return { status: 'blocked', why: `播种器抛错: ${String(error?.message ?? error).slice(0, 200)}`, dropped: new Set() };
  }
  return { status: 'ok', dropped: new Set(rows.filter(row => !seeded.has(row.entity)).map(row => row.entity)) };
}
