// 三条在载荷这一步就能答、答晚了要付一趟 redomain 的检查。每一条都来自同一次实测的 HR 交付：
// seed-coverage-zero 挡住播种（89 秒）、评测账号钉在不存在的行上（两趟 redomain，3 分 46 秒）、
// 以及一张图片都没有（验收扣分）。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';

const base = {
  name: 'MyMoka HR', audience: 'tob', locale: 'zh-CN',
  roles: [{ id: 'admin', label: '管理员', permissions: { Candidate: ['*'], JobApplication: ['*'] } }],
  views: [{ id: 'candidates', type: 'EntityList', entity: 'Candidate' }],
  navigation: [{ view: 'candidates' }],
};
const candidate = identity => ({
  name: 'Candidate', label: '候选人', primaryField: identity,
  fields: [
    { name: 'candidateNo', label: '候选人编号', type: 'text', required: true },
    { name: 'email', label: '邮箱', type: 'email', required: true },
  ],
});
const application = {
  name: 'JobApplication', label: '投递', primaryField: 'applicationNo',
  fields: [
    { name: 'applicationNo', label: '投递编号', type: 'text', required: true },
    { name: 'candidate', label: '候选人', type: 'relation', relationEntity: 'Candidate', required: true },
  ],
};
async function root() {
  const dir = await scratchDir('seed-identity-precheck-');
  await mkdir(path.join(dir, 'forge'), { recursive: true });
  await writeFile(path.join(dir, 'forge/user-prompt.md'), '# MyMoka HR\n候选人投递与招聘。\n');
  return dir;
}
const hits = async (dir, payload, code) =>
  (await derivePrecheck(dir, JSON.stringify(payload))).filter(finding => finding.code === code);

test('身份列被播种器剥离、又被别的表指着 —— 拒绝，并点名那条关系', async () => {
  const dir = await root();
  try {
    const [hit] = await hits(dir, { ...base, entities: [candidate('email'), application] },
      'NOCODE_SEED_IDENTITY_UNWRITABLE');
    assert.ok(hit, '应当命中');
    assert.equal(hit.severity, 'block');
    assert.deepEqual(hit.entities, [{ entity: 'Candidate', primaryField: 'email', type: 'email',
      pointedAt: ['JobApplication.candidate'] }]);
    assert.match(hit.detail, /seed-coverage-zero/u);
    assert.match(hit.fix, /primaryField/u);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('同一张表没人指向时不响 —— 等访客来填的候补名单本来就该空着', async () => {
  const dir = await root();
  try {
    assert.equal((await hits(dir, { ...base, entities: [candidate('email')] },
      'NOCODE_SEED_IDENTITY_UNWRITABLE')).length, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('身份换成播种器写得出来的列之后不响', async () => {
  const dir = await root();
  try {
    assert.equal((await hits(dir, { ...base, entities: [candidate('candidateNo'), application] },
      'NOCODE_SEED_IDENTITY_UNWRITABLE')).length, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('评测账号钉在业务编号上 —— 拒绝，并给出播种器真正会写的那个 id', async () => {
  const dir = await root();
  try {
    const payload = { ...base, entities: [candidate('candidateNo'), application],
      evalAccess: { passcode: 'EvalOnly!2026',
        accounts: [{ identifier: 'a@mymoka.local', role: 'admin', subject: { entity: 'Candidate', id: 'CAN-1003' } }] } };
    const [hit] = await hits(dir, payload, 'NOCODE_EVAL_SUBJECT_ID_INVENTED');
    assert.ok(hit);
    assert.equal(hit.severity, 'block');
    assert.deepEqual(hit.accounts, [{ role: 'admin', entity: 'Candidate', id: 'CAN-1003',
      expected: 'initial-candidate-1' }]);
    assert.match(hit.fix, /activeWhen/u, '要顺带说清终态那一步');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('位置式 id 通过，多词实体按小写去分隔拼', async () => {
  const dir = await root();
  try {
    const entities = [candidate('candidateNo'), application,
      { name: 'JobLevel', label: '职级', primaryField: 'name',
        fields: [{ name: 'name', label: '职级名称', type: 'text', required: true }] }];
    const payload = { ...base, entities,
      evalAccess: { passcode: 'EvalOnly!2026', accounts: [
        { identifier: 'a@mymoka.local', role: 'admin', subject: { entity: 'Candidate', id: 'initial-candidate-1' } },
        { identifier: 'b@mymoka.local', role: 'admin', subject: { entity: 'JobLevel', id: 'initial-joblevel-12' } },
      ] } };
    assert.equal((await hits(dir, payload, 'NOCODE_EVAL_SUBJECT_ID_INVENTED')).length, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('没有 subject.id 的账号不归这道门管', async () => {
  const dir = await root();
  try {
    const payload = { ...base, entities: [candidate('candidateNo'), application],
      evalAccess: { passcode: 'EvalOnly!2026', accounts: [{ identifier: 'a@mymoka.local', role: 'admin' }] } };
    assert.equal((await hits(dir, payload, 'NOCODE_EVAL_SUBJECT_ID_INVENTED')).length, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('一个 image 字段都没有时报警 —— 图片是扣分项', async () => {
  const dir = await root();
  try {
    const [hit] = await hits(dir, { ...base, entities: [candidate('candidateNo'), application] },
      'NOCODE_NO_IMAGE_FIELD');
    assert.ok(hit);
    assert.equal(hit.severity, 'warn', '报告，不是拒绝');
    assert.match(hit.detail, /扣分项/u);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('声明了 image 之后不响', async () => {
  const dir = await root();
  try {
    const withPhoto = { ...candidate('candidateNo') };
    withPhoto.fields = [...withPhoto.fields, { name: 'photo', label: '照片', type: 'image' }];
    assert.equal((await hits(dir, { ...base, entities: [withPhoto, application] },
      'NOCODE_NO_IMAGE_FIELD')).length, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('必填的 email/phone 普通列:报出播种器不写、审校补了也白补,并给出改 text 的修法', async () => {
  const dir = await root();
  const withEmail = { ...base, entities: [candidate('candidateNo'), application] };
  const found = await hits(dir, withEmail, 'NOCODE_REQUIRED_CONTACT_UNSEEDED');
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'warn', '语料 157/417 带这种列,是报告不是拒绝');
  assert.deepEqual(found[0].fields.map(row => `${row.entity}.${row.field}`), ['Candidate.email']);
  assert.match(found[0].fix, /"type": "text"/u);
  assert.match(found[0].fix, /providerStripsField/u, '要说清 review 里补的值会被剥掉');
  // 改成 text、或去掉 required,这句都不再出现。
  const asText = { ...withEmail, entities: [{ ...candidate('candidateNo'), fields: [
    { name: 'candidateNo', label: '候选人编号', type: 'text', required: true },
    { name: 'email', label: '邮箱', type: 'text', required: true },
  ] }, application] };
  assert.equal((await hits(dir, asText, 'NOCODE_REQUIRED_CONTACT_UNSEEDED')).length, 0);
  const optional = { ...withEmail, entities: [{ ...candidate('candidateNo'), fields: [
    { name: 'candidateNo', label: '候选人编号', type: 'text', required: true },
    { name: 'email', label: '邮箱', type: 'email' },
  ] }, application] };
  assert.equal((await hits(dir, optional, 'NOCODE_REQUIRED_CONTACT_UNSEEDED')).length, 0);
  // 身份列归 NOCODE_SEED_IDENTITY_UNWRITABLE,这里不重复报。
  const asIdentity = { ...withEmail, entities: [candidate('email'), application] };
  assert.equal((await hits(dir, asIdentity, 'NOCODE_REQUIRED_CONTACT_UNSEEDED')).length, 0);
  await rm(dir, { recursive: true, force: true });
});

test('允许重名的身份被别的表指着:种子关系二义,在载荷上就说', async () => {
  const dir = await root();
  const repeating = {
    ...base,
    roles: [{ id: 'admin', label: '管理员', permissions: { Candidate: ['*'], JobApplication: ['*'], Interview: ['*'] } }],
    entities: [
      candidate('candidateNo'),
      { ...application, primaryField: 'candidateName', primaryFieldRepeats: true,
        fields: [{ name: 'candidateName', label: '候选人姓名', type: 'text', required: true }, ...application.fields.slice(1)] },
      { name: 'Interview', label: '面试', primaryField: 'title', fields: [
        { name: 'title', label: '主题', type: 'text', required: true },
        { name: 'application', label: '投递', type: 'relation', relationEntity: 'JobApplication', required: true },
      ] },
    ],
  };
  const found = await hits(dir, repeating, 'NOCODE_REPEATING_IDENTITY_IS_A_RELATION_TARGET');
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].entities[0].pointedAt, ['Interview.application']);
  assert.match(found[0].fix, /applicationNo/u);
  // 没人指着它时,重名是业务事实,不报。
  const alone = { ...repeating, entities: repeating.entities.slice(0, 2) };
  assert.equal((await hits(dir, alone, 'NOCODE_REPEATING_IDENTITY_IS_A_RELATION_TARGET')).length, 0);
  await rm(dir, { recursive: true, force: true });
});
