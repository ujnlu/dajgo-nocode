// 评审把格子写成它自己的列名，`--apply --reviewed` 必须当场拒绝，而不是种进库里等 `verify` 报。
//
// 实测的那次：49 实体的养老台账，apply 把 148 条「value is its own field's label」放进
// `qualityProblems` 里、回 `ok`、照种不误，运行一路往下走到 `verify` 才被 `fixtures` 门拦住
// ——「性别1」「身份证号1」「疾病情况1」印在每一行上，多花一整圈流水线和七分多钟，而 apply
// 早把同样的句子打印过一遍。判据不变，变的是时机。
//
// 另一半同样要钉住：**只有**这一类拒绝。`待补充` 是确定性基线本来就会写的诚实空值，
// 身份证号一类受管制标识是**有意**不编的——把它们也拒了，运行就没有能走完的下一步。
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureQualityProblems, reviewBlockingQualityProblems, LABEL_ECHO } from '../scripts/fixture-quality.mjs';
import { reviewShardNote, UNRESOLVED_TEXT_ZH } from '../scripts/fixtures.mjs';

const FIELDS = new Map([['Resident', [
  { name: 'name', type: 'text', label: '姓名' },
  { name: 'gender', type: 'text', label: '性别' },
  { name: 'idCard', type: 'text', label: '身份证号', required: true },
  { name: 'disease', type: 'text', label: '疾病情况' },
]]]);
const plan = records => [{ entity: 'Resident', identityField: 'name', mode: 'initial-data', records }];

// 评审偷懒时写出来的那份：每一格都是自己的列名加个序号。
const ECHOED = plan([
  { name: '王秀兰', gender: '性别1', idCard: '身份证号1', disease: '疾病情况1' },
  { name: '李国栋', gender: '性别2', idCard: '身份证号2', disease: '疾病情况2' },
]);
// 诚实的那份：能写的写实值，写不出的留标记——受管制标识正是词表**有意**不编的那一类。
const HONEST = plan([
  { name: '王秀兰', gender: '女', idCard: UNRESOLVED_TEXT_ZH, disease: '高血压、2型糖尿病' },
  { name: '李国栋', gender: '男', idCard: UNRESOLVED_TEXT_ZH, disease: '冠心病' },
]);

test('列名回声被判为拒绝项，标记与受管制标识不是', async () => {
  const echoed = await fixtureQualityProblems(ECHOED, FIELDS, { locale: 'zh-CN' });
  if (echoed.ran === false) return; // forge 判据不可导入时这里不判
  const blocking = reviewBlockingQualityProblems(echoed.problems);
  assert.ok(blocking.length >= 6, `六个格子都该报，实得 ${blocking.length}`);
  assert.ok(blocking.every(problem => problem.what === LABEL_ECHO));
  assert.match(JSON.stringify(blocking), /性别1/u);

  const honest = await fixtureQualityProblems(HONEST, FIELDS, { locale: 'zh-CN' });
  assert.deepEqual(reviewBlockingQualityProblems(honest.problems), [],
    '留标记的必填受管制列不能被拒——否则这条路没有能走完的下一步');
});

test('LABEL_ECHO 就是检查器自己发出的那个 what，两边不能各写一份字面量', async () => {
  const echoed = await fixtureQualityProblems(ECHOED, FIELDS, { locale: 'zh-CN' });
  if (echoed.ran === false) return;
  assert.ok(echoed.problems.some(problem => problem.what === LABEL_ECHO));
});

// 豁免/规则只写一端等于没写：拒绝在 apply，写值的人只读得到分片说明。
test('分片说明把这条规则说给写值的人听', () => {
  const note = reviewShardNote(
    { identityField: 'name', expectedStates: [] },
    FIELDS.get('Resident'),
    ECHOED[0].records,
  );
  assert.match(note, /性别1/u, '规则要举出这个形状本身，不能只说一句抽象的话');
  assert.ok(note.includes(UNRESOLVED_TEXT_ZH), '要说清写不出来时的合法答案，否则规则不可终止');
});
