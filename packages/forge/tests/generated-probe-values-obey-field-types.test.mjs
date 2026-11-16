// 生成的行为测试给探针值时要过这份契约自己的校验:email 列要像地址,带 min/max 的数值列要落在区间里。
// 实测一份试听预订产品:`childAge` 声明 `validation.min: 4` 塞 1 被拒,`parentEmail` 是 email 列塞
// 'domain-behaviour-probe' 被产品的格式规则拒 —— 两条都在 verify 的 product-tests 里红过,红的是生成器。
import test from 'node:test';
import assert from 'node:assert/strict';
import { bumpLastDigitRun, domainBehaviourModule } from '../../shared/scripts/compile-database-provider.mjs';

const plan = fields => ({
  entities: [{ name: 'TrialBooking', primaryField: 'childName', fields: [
    { name: 'childName', sourceType: 'text', logicalType: 'text', nullable: false },
    ...fields,
    { name: 'notes', sourceType: 'text', logicalType: 'text' } ] }],
  policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
  stateMachines: [],
});

test('an email column gets an address, a url column a URL, a phone column a number', () => {
  const source = domainBehaviourModule(plan([
    { name: 'parentEmail', sourceType: 'email', logicalType: 'text', nullable: false },
    { name: 'site', sourceType: 'url', logicalType: 'text', nullable: false },
    { name: 'phone', sourceType: 'phone', logicalType: 'text', nullable: false } ]));
  assert.match(source, /"parentEmail": 'domain-behaviour-probe@example\.test'/u);
  assert.match(source, /"site": 'https:\/\/example\.test\/domain-behaviour-probe'/u);
  assert.match(source, /"phone": '\+12025550143'/u);
});

test('a numeric column with a declared range gets a value inside it', () => {
  const source = domainBehaviourModule(plan([
    { name: 'childAge', sourceType: 'number', logicalType: 'number', nullable: false, validation: { min: 4, max: 17 } },
    { name: 'discount', sourceType: 'number', logicalType: 'number', nullable: false, validation: { max: 0 } },
    { name: 'seats', sourceType: 'number', logicalType: 'number', nullable: false } ]));
  assert.match(source, /"childAge": 4,/u);
  assert.match(source, /"discount": 0,/u);
  assert.match(source, /"seats": 1,/u);
});

// 复合 `unique` 里的闭集列不能加后缀:`unique: ["dava", "rol", "sira"]` 说的是元组唯一,而每一个
// 被点名的列都会走到唯一化那一支 —— 其中 `rol` 是个 select。`"Davacı" + probeSuffix()` 不在选项里,
// 服务端按契约拒(「Taraf Rolü mevcut seçeneklerden biri değil」),product-tests 里那条「推得动状态」
// 整条红,而契约本身没有问题。实测:Lawvia Pro 的 案件 要求先有两个 当事人 子记录才能推进。
test('a closed-option column named in a composite unique keeps its option verbatim', () => {
  const partyPlan = {
    entities: [{ name: 'Taraf', primaryField: 'ad', fields: [
      { name: 'ad', sourceType: 'text', logicalType: 'text', nullable: false },
      { name: 'rol', sourceType: 'text', logicalType: 'text', nullable: false,
        options: [{ value: 'Davacı' }, { value: 'Davalı' }] },
      { name: 'sira', sourceType: 'number', logicalType: 'number', nullable: false } ]}],
    policies: [
      { kind: 'role', id: 'admin', definition: { access: '*' } },
      { kind: 'rule', group: 'validation', definition: { type: 'validation', entity: 'Taraf',
        effect: { unique: ['ad', 'rol', 'sira'] } } }],
    stateMachines: [],
  };
  const source = domainBehaviourModule(partyPlan);
  assert.doesNotMatch(source, /"rol": [^,\n]*probeSuffix\(\)/u, 'a select must not take a suffix');
  // 值必须是这一列真的收的取值。同伴在 round 44 把这条判据做得更好：不是原样留着，而是换
  // 一个**别的**声明过的取值，这样单列的 unique 也还是不同的一对；元组里另一列（这里是
  // `sira`）继续承担剩下的区分。两种答案都满足这条测试要问的事：闭集列里出去的值合法。
  assert.match(source, /"rol": "?'?(Davacı|Davalı)"?'?,/u, 'it is one of the declared options');
});

// `requiresChildren` 的 `min: 2` 要建两条子记录,而它们此前一模一样 —— 子实体自己的复合 `unique`
// 会把第二条挡回来。数值列按序号抬一格,并且是**替换**掉原来那一行(同名键写两遍在更严的
// TypeScript 配置下是 ts(1117))。
test('two required children differ in the numeric column their unique rule names', () => {
  const casePlan = {
    entities: [
      { name: 'Dava', primaryField: 'dosyaNo', requiresChildren: [{ entity: 'Taraf', via: 'dava', min: 2 }],
        fields: [
          { name: 'dosyaNo', sourceType: 'text', logicalType: 'text', nullable: false },
          { name: 'asama', sourceType: 'text', logicalType: 'text', nullable: false,
            options: [{ value: 'Açılış' }, { value: 'Yargılama' }] } ] },
      { name: 'Taraf', primaryField: 'ad', fields: [
        { name: 'ad', sourceType: 'text', logicalType: 'text', nullable: false },
        { name: 'sira', sourceType: 'number', logicalType: 'number', nullable: false },
        { name: 'dava', sourceType: 'relation', logicalType: 'text', relation: { entity: 'Dava' } } ] } ],
    policies: [
      { kind: 'role', id: 'admin', definition: { access: '*' } },
      { kind: 'rule', group: 'validation', definition: { type: 'validation', entity: 'Taraf',
        effect: { unique: ['dava', 'sira'] } } } ],
    stateMachines: [{ entity: 'Dava', field: 'asama', lifecycle: true,
      states: ['Açılış', 'Yargılama'], transitions: [{ from: 'Açılış', to: 'Yargılama', label: 'Geç' }] }],
  };
  const source = domainBehaviourModule(casePlan);
  // 只数「推状态」那一条里的两个孩子。同一份文件后来还会生成一条唯一性用例
  // (`refuses a second Taraf on the columns the contract declares unique`),它**按设计**把同一个
  // `sira` 送两遍 —— 那正是它要触发的拒绝。全文数会把那两个也数进来,于是这条断言红在一个
  // 与它无关的、而且正确的生成物上;问的从来是「补齐子记录的那一对彼此不同」。
  const at = source.indexOf('moves a record to a state');
  assert.notEqual(at, -1, 'the state-move case must be generated at all');
  const stateMove = source.slice(at);
  const bumped = [...stateMove.matchAll(/"sira": (\d+),/gu)].map(match => match[1]);
  assert.deepEqual(bumped, ['1', '2'], 'the two children differ in the unique numeric column');
  // 同名键只写一遍。只看**内联对象字面量**那几处:唯一性用例里第二次 create 送的是一个变量
  // (`create("Taraf", again, actor)`),那一处根本没有字面量可数,按字面量切会把它连着后文一起
  // 当成 body,数出 0 个 `"sira":` 然后红在一个不存在的重复键上。
  const literals = source.split('domainRepository.create("Taraf", {').slice(1);
  assert.ok(literals.length >= 2, 'the two children are created with inline object literals');
  for (const block of literals) {
    const body = block.slice(0, block.indexOf('}, '));
    assert.equal((body.match(/"sira":/gu) ?? []).length, 1, 'no duplicate key in the object literal');
  }
});

// 标识列或 unique 列带 `validation.pattern` 时不能加后缀:`"2025-09" + probeSuffix()` 是
// `2025-09-pmf3k0`,服务端按格式拒,product-tests 门整份红。改成按位数抬最后一段数字。
test('an identity column under a pattern is varied by bumping its last digit run, not by a suffix', () => {
  const monthPlan = {
    entities: [{ name: 'MonthlyHeadcount', primaryField: 'month', fields: [
      { name: 'month', sourceType: 'text', logicalType: 'text', nullable: false, validation: { pattern: '^\\d{4}-\\d{2}$' } },
      { name: 'headcount', sourceType: 'number', logicalType: 'number', nullable: false } ] }],
    policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
    stateMachines: [],
  };
  const source = domainBehaviourModule(monthPlan, { entities: [{ entity: 'MonthlyHeadcount', records: [{ month: '2025-09', headcount: 118 }] }] });
  assert.match(source, /probePatternVariant\("2025-09", "\^\\\\d\{4\}-\\\\d\{2\}\$"\)/u);
  assert.doesNotMatch(source, /"2025-09" \+ probeSuffix\(\)/u);
  assert.match(source, /const probePatternVariant = /u, 'the helper is emitted alongside its first use');
  assert.equal(bumpLastDigitRun('2025-09', 1), '2025-10');
  assert.equal(bumpLastDigitRun('2025-99', 1), '2025-00');
  assert.equal(bumpLastDigitRun('ABC-0007', 3), 'ABC-0010');
  // 没有数字的样本仍然走后缀:模式救不了它,但也不该把它写坏。
  const namePlan = { ...monthPlan, entities: [{ name: 'Tag', primaryField: 'code', fields: [
    { name: 'code', sourceType: 'text', logicalType: 'text', nullable: false, validation: { pattern: '^[a-z-]+$' } } ] }] };
  const named = domainBehaviourModule(namePlan, { entities: [{ entity: 'Tag', records: [{ code: 'alpha' }] }] });
  assert.match(named, /"alpha" \+ probeSuffix\(\)/u);
});

test('a column under a rules.validation unique rule is recognised in the compiled spelling (kind rule / group validation) and never copied verbatim', () => {
  const cnpjPlan = {
    entities: [{ name: 'Account', primaryField: 'name', fields: [
      { name: 'name', sourceType: 'text', logicalType: 'text', nullable: false },
      { name: 'cnpj', sourceType: 'text', logicalType: 'text', nullable: false, validation: { pattern: '^\\d{2}\\.\\d{3}\\.\\d{3}/\\d{4}-\\d{2}$' } } ] }],
    policies: [
      { kind: 'role', id: 'admin', definition: { access: '*' } },
      { kind: 'rule', group: 'validation', id: 'validation.account-cnpj-unique', definition: { type: 'validation', entity: 'Account', effect: { unique: ['cnpj'], message: 'duplicado' } } },
    ],
    stateMachines: [],
  };
  const source = domainBehaviourModule(cnpjPlan, { entities: [{ entity: 'Account', records: [{ name: 'Oficina Central', cnpj: '12.345.678/0001-90' }] }] });
  assert.match(source, /probePatternVariant\("12\.345\.678\/0001-90"/u, 'the unique CNPJ must vary per probe, or the second probe is refused by the rule the contract declares');
  assert.doesNotMatch(source, /"cnpj": "12\.345\.678\/0001-90"/u);
});

// 日期标识列同理不能加后缀:`"2026-08-03" + probeSuffix()` 不是日期,`field-values` 按类型拒
// (「Date doit être une date」),rollup 探针红在一份算术正确的工时台上。改成按天步进。
test('a date identity column is stepped by the calendar, not suffixed', () => {
  const dayPlan = {
    entities: [
      { name: 'Timesheet', primaryField: 'number', fields: [
        { name: 'number', sourceType: 'text', logicalType: 'text', nullable: false },
        { name: 'totalHours', sourceType: 'number', logicalType: 'number', derived: true, rollup: { entity: 'TimesheetDay', via: 'timesheet', aggregate: 'sum', field: 'workedHours' } } ] },
      { name: 'TimesheetDay', primaryField: 'workDate', primaryFieldRepeats: true, fields: [
        { name: 'workDate', sourceType: 'date', logicalType: 'date', nullable: false },
        { name: 'timesheet', sourceType: 'relation', logicalType: 'relation', relation: 'Timesheet', nullable: false },
        { name: 'workedHours', sourceType: 'number', logicalType: 'number', nullable: false } ] } ],
    policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
    stateMachines: [],
  };
  const source = domainBehaviourModule(dayPlan, { entities: [{ entity: 'TimesheetDay', records: [{ workDate: '2026-08-03', workedHours: 8 }] }] });
  assert.match(source, /probeDateStep\("2026-08-03"\)/u);
  assert.doesNotMatch(source, /"2026-08-03" \+ probeSuffix\(\)/u);
  assert.match(source, /const probeDateStep = /u, 'the helper is emitted alongside its first use');
});
