// `forge/brief.md` is written for the session that is generating the app — its sections are
// `Views to build` and `What the scaffold leaves you`, and on a 9-entity product it is
// 13,649 tokens of which 6,187 are identical on every nocode app. A session that arrives
// later to change one field pays all of it and still does not learn who may do what, which
// commands exist, which row-scoping rule empties a page, or what this run pruned away.
//
// This projects those from the contract instead, at ~2.3k. The tests below hold the three
// properties that make it safe to read: it says what is true *now*, it cannot silently go
// stale, and the shapes it reads are the shapes the contract actually has — two of which
// were guessed wrong in the first draft and printed `0:0 1:0 2:0` for seed counts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import { appSummary } from '../scripts/summary.mjs';
import { scratchDir } from './paths.mjs';

const CONTRACT = {
  app: {
    name: '巡检',
    locale: 'zh-CN',
    entities: [
      {
        name: 'InspectionTask',
        label: '巡检任务',
        primaryField: 'taskNo',
        fields: [
          { name: 'taskNo', label: '编号', type: 'autonumber' },
          { name: 'plot', label: '田块', type: 'relation', required: true },
          {
            name: 'status',
            label: '状态',
            type: 'status',
            options: [{ value: 'Planned' }, { value: 'Completed' }],
          },
        ],
      },
    ],
    relationships: [{ sourceEntity: 'InspectionTask', sourceField: 'plot', targetEntity: 'FieldPlot' }],
    views: [{ id: 'inspection-board', type: 'KanbanBoard', entity: 'InspectionTask', title: '巡检流程' }],
    navigation: [{ view: 'inspection-board' }],
    roles: {
      defaultRole: 'operator',
      roles: {
        admin: { label: '管理员', access: '*' },
        operator: {
          label: '业务人员',
          entities: { InspectionTask: { read: true, create: true, update: true, delete: false, transitions: true } },
        },
        auditor: { label: '审计员', entities: { InspectionTask: { read: true } } },
      },
    },
    actions: [{ id: 'submit_x', type: 'run_workflow', entity: 'InspectionTask', label: '提交' }],
    workflows: [{ id: 'rule_x', trigger: { type: 'record_command', entity: 'InspectionTask' }, steps: [{ type: 'set_state' }] }],
    rules: { sharing: { scope: { entity: 'InspectionTask', condition: 'record.tenant == user.tenantId' } } },
  },
};

async function root(contract = CONTRACT, extra = {}) {
  const dir = await scratchDir('summary-');
  await mkdir(path.join(dir, 'generated-app/industry'), { recursive: true });
  await writeFile(path.join(dir, 'generated-app/industry/final-app-definition.json'), JSON.stringify(contract));
  for (const [file, body] of Object.entries(extra)) {
    await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
    await writeFile(path.join(dir, file), JSON.stringify(body));
  }
  return dir;
}

test('a role with `access: "*"` reads as authorized, not as having no grants at all', async () => {
  const dir = await root();
  const { body } = appSummary(dir);
  // The inversion this guards: a reader that only walks `entities` reports the one role
  // that may do everything as the one role that may do nothing.
  assert.match(body, /`admin`.*every entity, every verb/u);
  // `+t` is not implied by any CRUD verb: the server refuses a transition to a role holding
  // `update` but not `transitions`, and the browser pass then sees every control disabled.
  assert.match(body, /`operator`.*InspectionTask:rcu\+t/u);
  assert.match(body, /`auditor`.*InspectionTask:r(?!cu)/u);
  await rm(dir, { recursive: true, force: true });
});

test('the shapes it reads are the contract’s, not the ones that look right', async () => {
  // `fixture-plan.json` carries `entities` as an ARRAY of {entity, mode, records}. Read as
  // a map it prints the array indices — `0:0 1:0 2:0` — which is what the first draft did.
  const dir = await root(CONTRACT, {
    'generated-app/industry/fixture-plan.json': {
      entities: [
        { entity: 'InspectionTask', mode: 'ai-authored', records: [{}, {}, {}] },
        { entity: 'FieldPlot', mode: 'pending', records: [] },
      ],
    },
  });
  const { body } = appSummary(dir);
  assert.match(body, /rows per entity: InspectionTask:3/u);
  assert.match(body, /not seeded yet.*FieldPlot/u);
  assert.doesNotMatch(body, /\b0:0\b/u, 'array indices are not entity names');
  // relationships are keyed sourceEntity/sourceField/targetEntity — not from/to.
  assert.match(body, /InspectionTask\.plot→FieldPlot/u);
  assert.doesNotMatch(body, /undefined/u);
  await rm(dir, { recursive: true, force: true });
});

test('契约声明了、计划里一条都没有的实体，要自己说出来', async () => {
  // 这是同一个问题的另一半,而且是上面那行答不了的:一个实体不是 `Supplier:0`,是整条不在。
  // 于是唯一的看法就是拿这行跟上面的实体表用眼睛对 —— 实际发生的是打开
  // `industry/fixture-plan.json` 猜它的形状。一份报告里两次尝试,两次都是
  // `TypeError: Cannot read properties of undefined`:`plan.entities` 是数组、键叫
  // `entity`,既不是以实体名为键的对象,也不是 `{name}`。而它上面的每个页面都开成空态,
  // 所有静态门全绿。
  const withPlot = {
    ...CONTRACT,
    app: {
      ...CONTRACT.app,
      entities: [
        ...CONTRACT.app.entities,
        { name: 'FieldPlot', label: '地块', primaryField: 'plotNo', fields: [{ name: 'plotNo', type: 'text' }] },
      ],
    },
  };
  const dir = await root(withPlot, {
    'generated-app/industry/fixture-plan.json': {
      entities: [{ entity: 'InspectionTask', mode: 'ai-authored', records: [{}, {}, {}] }],
    },
  });
  const { body } = appSummary(dir);
  assert.match(body, /not in the plan at all.*FieldPlot/u);
  // 而在计划里的那个不能出现在这一行 —— 否则这行说的是「全都没种」。
  const line = body.split('\n').find(row => row.includes('not in the plan at all'));
  assert.doesNotMatch(line, /InspectionTask/u);
  await rm(dir, { recursive: true, force: true });
});

test('每个实体都在计划里时，不说那句话', async () => {
  const dir = await root(CONTRACT, {
    'generated-app/industry/fixture-plan.json': {
      entities: [{ entity: 'InspectionTask', mode: 'ai-authored', records: [{}] }],
    },
  });
  const { body } = appSummary(dir);
  assert.doesNotMatch(body, /not in the plan at all/u);
  await rm(dir, { recursive: true, force: true });
});

test('it names what this run dropped, which lives nowhere else after the command ends', async () => {
  // `promptScopePruned` is printed once, by `scaffold`, into that session's stdout. A later
  // session sees a product missing seven declared views with no way to learn why.
  const dir = await root(CONTRACT, {
    'generated-app/industry/scope-pruning.json': { applied: true, prunedViewIds: ['sensor-dashboard', 'agri-agent'] },
  });
  const { body } = appSummary(dir);
  assert.match(body, /sensor-dashboard agri-agent/u);
  assert.match(body, /`nocode restore/u, 'and the way to get one back');
  await rm(dir, { recursive: true, force: true });
});

test('the header says it is derived, current, and which contract it came from', async () => {
  const dir = await root();
  const summary = appSummary(dir);
  assert.match(summary.body, new RegExp(`@${summary.digest} `, 'u'), 'the digest is in the file, for the staleness check');
  assert.match(summary.body, /Editing this file changes nothing/u);
  assert.match(summary.body, /brief\.md.*snapshot/su, 'and which of the two wins when they disagree');
  await rm(dir, { recursive: true, force: true });
});

test('an unscaffolded root is blocked, not summarised into a lie', async () => {
  const dir = await scratchDir('summary-');
  const result = appSummary(dir);
  assert.equal(result.status, 'blocked');
  assert.match(result.why, /nothing has been scaffolded/u);
  await rm(dir, { recursive: true, force: true });
});

test('every command leaves it current, because none of them has to remember to', async () => {
  // Enumerating the commands that change the contract is the version of this that fails:
  // the one that is forgotten leaves a wrong answer on disk. The refresh hangs off `emit`,
  // which every command ends at.
  const cli = await readFile(path.join(path.dirname(path.dirname(new URL(import.meta.url).pathname)), 'nocode.mjs'), 'utf8');
  const emit = cli.slice(cli.indexOf('function emit(value)'));
  // The body, bounded at its own closing brace rather than at a character count: a comment
  // added inside `emit` pushed the call past a 200-character slice and failed this for
  // moving, which is a test measuring the wrong thing.
  const body = emit.slice(0, emit.indexOf('\n}') + 2);
  assert.match(body, /refreshSummary\(\)/u, 'emit refreshes it');
  // And skips the write when the contract has not moved, so a read-only command pays a hash.
  assert.match(emit, /includes\(`@\$\{digest\} `\)/u);
  // A run root it cannot write is not a reason to fail the command that was actually asked for.
  assert.match(emit, /catch \{/u);
});
