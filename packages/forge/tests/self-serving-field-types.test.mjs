import test from 'node:test';
import assert from 'node:assert/strict';
import { DECLARED_FIELD_TYPES, payloadHelp } from '../scripts/payload-help.mjs';
import { selfServing, unfillableRequirements } from '../scripts/mutation-readiness.mjs';

// `mutation-readiness` kept a hand-written list of the types browser QA can fill, and it had
// drifted from the vocabulary `payload-help` hands a model by two names: `longText` and
// `video`. The packs hid it — they spell the family `richText`, which was on the list — so
// the corpus false-positive rate was 3 of 3,267 required fields while the derive path, the
// only one that writes `longText`, ran at 2 of 33.
test('every type a payload may declare is fillable, except the relation with its own branch', () => {
  const unfillable = DECLARED_FIELD_TYPES.filter(type => type !== 'relation' && !selfServing(type));
  assert.deepEqual(unfillable, []);
});

// The sentence a model reads and the array code reads were one string until this pin; the
// two can now disagree, so they are checked against each other in both directions. One
// direction alone would let a type added to the sentence stay unknown to every gate that
// reads the array — which is the shape of the defect this file exists for.
test('the declared list and the sentence that teaches it name the same types, in order', () => {
  const listed = String(payloadHelp('derive').types).split(' — ')[0];
  const named = [...listed.matchAll(/`?([A-Za-z][A-Za-z0-9]*)`?(?=,|$|\s*\()/gu)].map(match => match[1]);
  assert.deepEqual(named, DECLARED_FIELD_TYPES);
});

// `entity-form.tsx` renders all four as one `<Textarea>`, and `mutationControlMode` answers
// a `<textarea>` with `fill` — which is exactly what Playwright fills.
test('the whole long-text family is fillable, however the contract spells it', () => {
  for (const type of ['longText', 'longtext', 'richText', 'richtext', 'textarea', 'markdown']) {
    assert.equal(selfServing(type), true, type);
  }
});

// Case decided membership on nothing but the shape of a letter: `richText` sat in camel case
// beside all-lowercase neighbours.
test('spelling a type in another case does not change the answer', () => {
  for (const type of ['TEXT', 'DateTime', 'Currency', ' status ']) {
    assert.equal(selfServing(type), true, type);
  }
});

test('a relation is still not self-serving — its value has to already exist', () => {
  assert.equal(selfServing('relation'), false);
  assert.equal(selfServing(''), false);
  assert.equal(selfServing(undefined), false);
});

// The defect end to end: a required longText on a create View used to be reported as
// unfillable, with "drop `required`" as the advice.
test('a required long text on a create surface is no longer reported unfillable', () => {
  const definition = {
    app: {
      entities: [{
        name: 'ClientQuestion',
        label: '客户留言',
        fields: [
          { name: 'message', label: '留言内容', type: 'longText', required: true },
          { name: 'client', label: '客户', type: 'relation', relationEntity: 'Client', required: true },
        ],
      }],
      views: [{ id: 'clientquestion-list', entity: 'ClientQuestion', actions: ['create'] }],
    },
  };
  const seeded = { entities: [{ entity: 'Client', mode: 'initial-data', records: [{ fullName: '陈伟' }] }] };
  assert.deepEqual(unfillableRequirements({ definition, fixturePlan: seeded }), []);

  // The relation half still reports, so this widening did not silence the gate.
  const unseeded = { entities: [{ entity: 'Client', mode: 'empty-state', records: [] }] };
  const problems = unfillableRequirements({ definition, fixturePlan: unseeded });
  assert.equal(problems.length, 1);
  assert.equal(problems[0].field, 'ClientQuestion.client');
});

// The defect this file's neighbour could not see: the gate reasoned per View and never
// asked which role the create form is drawn for.
//
// Shape taken from a delivered HR console. `candidate` is the self-service applicant: it
// may create a JobApplication and read its own, and it holds no grant on Employee at all
// — which both `recruiter` and `hiringManager` require. `useRelationStates` answers
// `denied` for those two, `entity-form.tsx` draws 当前角色无权选择 where the picker goes,
// and the field stays required, so the applicant's form can never be submitted. Every
// static gate passed on that run.
const HR_CONSOLE = {
  app: {
    entities: [
      {
        name: 'Employee',
        label: '员工档案',
        fields: [{ name: 'name', label: '姓名', type: 'text', required: true }],
      },
      {
        name: 'JobApplication',
        label: '职位申请',
        fields: [
          { name: 'applicationNo', label: '投递编号', type: 'text', required: true },
          { name: 'jobOpening', label: '招聘职位', type: 'relation', relationEntity: 'JobOpening', required: true },
          { name: 'recruiter', label: '招聘负责人', type: 'relation', relationEntity: 'Employee', required: true },
          { name: 'screeningNotes', label: '筛选备注', type: 'longText' },
        ],
      },
      {
        name: 'JobOpening',
        label: '招聘职位',
        fields: [{ name: 'title', label: '职位名称', type: 'text', required: true }],
      },
    ],
    views: [{ id: 'apply-now', entity: 'JobApplication', actions: ['create'] }],
    roles: {
      defaultRole: 'hr-manager',
      roles: {
        'hr-manager': { label: 'HR 经理', access: '*' },
        candidate: {
          label: '候选人门户',
          entities: {
            JobOpening: { read: true },
            JobApplication: { read: 'record.ownerId == user.id', create: true },
          },
        },
      },
    },
  },
};
const SEEDED = {
  entities: [
    { entity: 'Employee', mode: 'initial-data', records: [{ name: '严子涵' }] },
    { entity: 'JobOpening', mode: 'initial-data', records: [{ title: '前端工程师' }] },
  ],
};

test('a required relation the creating role cannot read is reported, per role', () => {
  const problems = unfillableRequirements({ definition: HR_CONSOLE, fixturePlan: SEEDED });
  assert.equal(problems.length, 1);
  assert.equal(problems[0].field, 'JobApplication.recruiter');
  assert.deepEqual(problems[0].roles, ['candidate']);
  // `hr-manager` holds `access: '*'`, so nothing is denied it and it is not named.
  assert.ok(!problems[0].reason.includes('hr-manager'));
  // The relation the role *can* read is not reported, and neither is the optional one.
  assert.ok(!problems.some(problem => problem.field.endsWith('.jobOpening')));
});

// A scoped read is a read. Compared against `true` rather than truthiness, every
// row-scoped role reads as denied and the gate reports pickers that work.
test('a row-scoped read grant does not read as denied', () => {
  const scoped = structuredClone(HR_CONSOLE);
  scoped.app.roles.roles.candidate.entities.Employee = { read: 'record.ownerId == user.id' };
  assert.deepEqual(unfillableRequirements({ definition: scoped, fixturePlan: SEEDED }), []);
});

// The exemption, and it is the runtime's own: a role the contract says *is* the target
// has that record written server-side and is drawn no control at all.
test('a role bound to the target as its own subject is exempt', () => {
  const bound = structuredClone(HR_CONSOLE);
  bound.app.entities[1].fields[2] = {
    name: 'candidate', label: '候选人', type: 'relation', relationEntity: 'Candidate', required: true,
  };
  bound.app.entities.push({
    name: 'Candidate', label: '候选人', fields: [{ name: 'name', label: '姓名', type: 'text', required: true }],
  });
  const seeded = structuredClone(SEEDED);
  seeded.entities.push({ entity: 'Candidate', mode: 'initial-data', records: [{ name: '陈伟' }] });
  assert.deepEqual(unfillableRequirements({ definition: bound, fixturePlan: seeded }), []);
});

// A contract that declares no roles is every contract this gate saw before the branch
// existed, and it must still answer the same way.
test('a contract with no declared roles is unchanged by the role branch', () => {
  const roleless = structuredClone(HR_CONSOLE);
  delete roleless.app.roles;
  assert.deepEqual(unfillableRequirements({ definition: roleless, fixturePlan: SEEDED }), []);
});

// `filledBy` and `required` are each documented on their own and are contradictory
// together: the create form drops the field, then `repository.ts` refuses the create
// because it arrived unset (`nullable` is `field.required !== true`, decided without ever
// reading `filledBy`). Every create of the entity 400s on a form that looks complete.
test('filledBy plus required is reported as the impossible create it is', () => {
  const definition = structuredClone(HR_CONSOLE);
  const application = definition.app.entities.find(entity => entity.name === 'JobApplication');
  application.fields.find(field => field.name === 'recruiter').filledBy = 'hr-user';
  const problems = unfillableRequirements({ definition, fixturePlan: SEEDED });
  assert.equal(problems.length, 1);
  assert.equal(problems[0].field, 'JobApplication.recruiter');
  assert.match(problems[0].reason, /filledBy: hr-user/u);
  // And it replaces the role finding rather than doubling it: the field is unfillable for
  // everyone, not just for the role that cannot read the target.
  assert.equal(problems[0].roles, undefined);
});

// The repair the gate advises has to actually clear it.
test('filledBy without required is the shape that works, and is silent', () => {
  const definition = structuredClone(HR_CONSOLE);
  const recruiter = definition.app.entities
    .find(entity => entity.name === 'JobApplication').fields.find(field => field.name === 'recruiter');
  recruiter.filledBy = 'hr-user';
  delete recruiter.required;
  assert.deepEqual(unfillableRequirements({ definition, fixturePlan: SEEDED }), []);
});
