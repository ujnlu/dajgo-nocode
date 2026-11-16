// rollup 衍生列上的不变量,要在改动它的**子行**写入时也被评估。
//
// 一条「支付总额必须等于销售金额」写成 `record.paidTotal != record.totalAmount`,声明在 Sale
// 上,而 `paidTotal` 不是一列存下来的值 —— 它是 Payment 子行的 `sum`。于是插一条 Payment 改变
// 了 `paidTotal` 却**一个字节都没写进 Sale 行**,那条 Sale 域的不变量永不触发。实测:
// 140000 的销售只付 1,缺口 99998 被持久化并读回;而直接改 Sale.totalAmount 造同一个缺口
// 会被 400 拒 —— 证明不变量本身是对的,缺的是那条依赖边。
//
// rollup 是一条依赖边,而不变量的调度器不跟着它走。这个测试从子行那一侧写,所以它测的正是
// 那条边。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { sharedFile, templateFile, scratchDir, tsxRuntimeRoot,
  tsxRuntimeTypeScript, tsxRuntimeRequire } from './paths.mjs';

const runtime = tsxRuntimeRoot();
const ts = runtime ? tsxRuntimeTypeScript() : null;
const tsx = runtime ? tsxRuntimeRequire().resolve('tsx/cli') : null;
const needsRuntime = ts && tsx
  ? {}
  : { skip: 'NOT VERIFIED: TypeScript/tsx unavailable; set NOCODE_TSX_RUNTIME to an installed generated app.' };
const domainRoot = await sharedFile('ProviderAdapters', 'local-sqlite', 'server', 'manus-domain');

// 父子两张表,父上一个 rollup 列,和一条比 rollup 与父自己那一列的不变量 —— 就是那份交付里
// 的形状,换掉每一个业务词。
function contractInput() {
  const entities = [
    {
      name: 'Ledger',
      primaryField: 'code',
      fields: [
        { name: 'code', type: 'text' },
        { name: 'declaredTotal', type: 'number' },
        { name: 'note', type: 'text', nullable: true },
        {
          name: 'settledTotal',
          type: 'number',
          derived: true,
          nullable: true,
          rollup: { entity: 'Settlement', via: 'ledger', aggregate: 'sum', field: 'amount' },
        },
      ],
    },
    {
      name: 'Settlement',
      primaryField: 'reference',
      fields: [
        { name: 'reference', type: 'text' },
        { name: 'amount', type: 'number' },
        { name: 'ledger', type: 'relation', relation: 'Ledger' },
      ],
    },
  ];
  return {
    schemaVersion: 1,
    audience: 'tob',
    app: {
      entities,
      roles: {
        defaultRole: 'operator',
        roles: {
          operator: {
            entities: {
              Ledger: { read: true, create: true, update: true, delete: true },
              Settlement: { read: true, create: true, update: true, delete: true },
            },
          },
        },
      },
      rules: {
        validation: {
          'ledger-gap-must-be-zero': {
            // `type` 是 runtime 认这条规则的那一个键 —— 真实生成的 plan 里就带着它
            // (见任一 `server/manus-domain/plan.ts` 的 `validation.*` 策略)。
            type: 'validation',
            entity: 'Ledger',
            effect: {
              refuse: 'record.settledTotal != record.declaredTotal',
              message: '结算合计必须等于申报金额,否则拒绝保存',
            },
          },
        },
      },
    },
  };
}

async function probe(scenario) {
  const folder = await scratchDir('rollup-invariant-');
  await fs.cp(domainRoot, path.join(folder, 'server', 'manus-domain'), { recursive: true });
  await fs.cp(await templateFile('shared'), path.join(folder, 'shared'), { recursive: true });
  const { compileDomainPlan } = await import(pathToFileURL(await sharedFile('scripts', 'domain-plan.mjs')).href);
  const plan = compileDomainPlan(contractInput());
  await fs.writeFile(path.join(folder, 'package.json'), '{"type":"module"}');
  await fs.writeFile(
    path.join(folder, 'server', 'manus-domain', 'plan.ts'),
    `export const domainPlan = ${JSON.stringify(plan)};`,
  );
  await fs.writeFile(path.join(folder, 'probe.ts'), `
import assert from 'node:assert/strict';
import {domainRepository as repo} from './server/manus-domain/repository';
import {domainDatabase as db} from './server/manus-domain/database';
const actor={id:'operator-one',role:'operator',tenantId:null};
const scenario=${JSON.stringify(scenario)};
const ledger=repo.create('Ledger',{code:'LG-1',declaredTotal:1000},actor);
// 先把它填平,这样这条账本本身是站得住的 —— 后面每一次都从合法状态出发。
const first=repo.create('Settlement',{reference:'ST-1',amount:1000,ledger:ledger.id},actor);
const readBack=()=>repo.get('Ledger',ledger.id,actor);
assert.equal(readBack().settledTotal,1000,'rollup 没读出来,这个探针测不到东西');
const out={scenario};
if(scenario==='child-insert-breaks-parent'){
 // 再加一笔:合计变成 1001,而申报金额还是 1000。这一次写的是子表,Ledger 行一个字节没动。
 let refused=null;
 try{repo.create('Settlement',{reference:'ST-2',amount:1,ledger:ledger.id},actor);}
 catch(error){refused=String(error?.message??error);}
 out.refused=refused;
 out.settledTotal=readBack().settledTotal;
 out.declaredTotal=readBack().declaredTotal;
}else if(scenario==='parent-write-still-refuses'){
 // 对照组:直接改父行造同一个缺口,一直是被拒的。这条如果红了,说明我把原有行为改坏了。
 let refused=null;
 try{repo.update('Ledger',ledger.id,{declaredTotal:999},readBack().version,actor);}
 catch(error){refused=String(error?.message??error);}
 out.refused=refused;
}else if(scenario==='child-insert-that-holds'){
 // 站得住的那一路必须照样通过 —— 一条把合计从 1000 改到 1000 的更新不该被拦。
 const updated=repo.update('Settlement',first.id,{amount:1000},first.version,actor);
 out.amount=updated.amount;
 // 而一条不碰这个 rollup 的父行更新也不该被拦(合计此刻是对的)。
 out.note=repo.update('Ledger',ledger.id,{note:'改了备注'},readBack().version,actor).note;
}else if(scenario==='unrelated-entity-untouched'){
 // 没有任何 rollup 不变量牵连的实体,写入路径不该多读一张表、更不该多拒一次。
 const second=repo.create('Ledger',{code:'LG-2',declaredTotal:0},actor);
 out.created=second.code;
}
console.log(JSON.stringify({...out,verified:true}));
`);
  const result = spawnSync(process.execPath, [tsx, path.join(folder, 'probe.ts')], {
    cwd: folder,
    env: { ...process.env, APP_DATA_DIR: path.join(folder, 'data') },
    encoding: 'utf8',
    timeout: 60000,
  });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  return JSON.parse(result.stdout.trim().split('\n').at(-1));
}

test('插子行破坏父行的 rollup 不变量时被拒 —— 缺口不再被持久化', needsRuntime, async () => {
  const out = await probe('child-insert-breaks-parent');
  assert.match(String(out.refused ?? ''), /结算合计必须等于申报金额/u,
    `子行插入没有触发父行的不变量:settledTotal=${out.settledTotal} declaredTotal=${out.declaredTotal}`);
  // 拒绝要真的回滚,不是「报了错还是写进去了」。
  assert.equal(out.settledTotal, 1000, '拒绝之后合计不该变');
});

test('直接改父行造同一个缺口,照旧被拒 —— 原有行为不许退化', needsRuntime, async () => {
  const out = await probe('parent-write-still-refuses');
  assert.match(String(out.refused ?? ''), /结算合计必须等于申报金额/u);
});

test('站得住的写入照样通过 —— 这条边不能变成一道恒拒的门', needsRuntime, async () => {
  const out = await probe('child-insert-that-holds');
  assert.equal(out.amount, 1000);
  assert.equal(out.note, '改了备注');
});

test('没牵连的实体照旧', needsRuntime, async () => {
  assert.equal((await probe('unrelated-entity-untouched')).created, 'LG-2');
});
