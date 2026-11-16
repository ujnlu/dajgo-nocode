import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleCoverage, moduleCoverageFinding, moduleName, pageSectionIsSilent }
  from '../scripts/lib/module-coverage.mjs';

const request = ({ pages = '本维度未由用户明确约束，由 Builder 在不改变已确认目标的前提下自主设计。' } = {}) => `
# 某产品

## 5. 功能模块
- 用户认证与授权：登录、重置密码。
- 招标机会展示：列表、搜索过滤。
- 管理面板：配置每个客户的过滤规则，管理用户。
- 其他：看板（Kanban）用于跟踪投标进度（当前v1范围外），提案和异议文档生成，仪表盘。

## 7. 页面与信息架构
${pages}
`;

const payload = {
  entities: [{ name: 'Opportunity', label: '招标机会' }, { name: 'User', label: '用户' }],
  views: [{ id: 'opportunities', title: '招标机会' }, { id: 'dashboard', title: '运营仪表盘' }],
  navigation: [{ label: '招标机会', view: 'opportunities' }, { label: '用户管理', view: 'users', roles: ['admin'] }],
  roles: { roles: { admin: { entities: { Opportunity: { read: true, create: true } } }, client: { entities: { Opportunity: { read: true } } } } },
};

// §7 逐条列出页面时,`journey-coverage` 已经在问同一个问题。两处都报等于同一条旅程报两次。
test('the check stands down when the request actually lists its pages', () => {
  const listed = request({ pages: '- 招标机会列表页\n- 招标机会详情页' });
  assert.equal(pageSectionIsSilent(listed), false);
  assert.equal(moduleCoverage(listed, payload), null);
});

test('a boilerplate §7 is what hands this check the question', () => {
  assert.equal(pageSectionIsSilent(request()), true);
  assert.ok(moduleCoverage(request(), payload));
});

test('a module with a surface is covered, and a two-character entity label cannot swallow a long module name', () => {
  const coverage = moduleCoverage(request(), payload);
  assert.ok(coverage.covered.some(row => row.module === '招标机会展示'));
  // 「用户」(2 字)不许吞掉「用户认证与授权」—— 那会把一个真没建的模块判成建好了。
  assert.ok(!coverage.covered.some(row => row.module === '用户认证与授权'));
});

test('what every scaffold ships is named as shipped, not reported as missing', () => {
  const coverage = moduleCoverage(request(), payload);
  const shipped = coverage.shipped.map(row => row.module);
  assert.ok(shipped.includes('用户认证与授权'), JSON.stringify(coverage.shipped));
  // 「管理面板」在产品里叫别的名字,判据看结构(按角色收窄的入口)而不是看名字。
  assert.ok(shipped.includes('管理面板'), JSON.stringify(coverage.shipped));
});

test('a filler heading is split into the modules hiding inside it, and an out-of-scope one is left alone', () => {
  const coverage = moduleCoverage(request(), payload);
  const missing = coverage.uncovered.map(row => row.module);
  assert.ok(missing.includes('提案和异议文档生成'), JSON.stringify(missing));
  assert.ok(!missing.some(row => /看板/u.test(row)), '请求自己写了「当前v1范围外」');
  assert.ok(!missing.includes('其他'), '占位词本身不是模块名');
  assert.ok(!missing.some(row => /仪表盘/u.test(row)), '「运营仪表盘」这张 View 承接了它');
});

test('the finding warns and never blocks', () => {
  const finding = moduleCoverageFinding(request(), payload);
  assert.equal(finding.severity, 'warn');
  assert.equal(finding.code, 'NOCODE_REQUESTED_MODULES_UNSURFACED');
  assert.equal(moduleCoverageFinding(request({ pages: '- 一个页面' }), payload), null);
});

test('a name is a name, not the punctuation around it', () => {
  assert.equal(moduleName('**报价管理**：拖拽排序'), '报价管理');
  assert.equal(moduleName('成员数据。'), '成员数据');
});

// 这个模块跑在 `derive-precheck` 里。一次抛异常会带走整条 derive,给的还是一个和缺声明
// 毫无关系的报错 —— 一个 report-only 的判据没有资格让任何一次 derive 失败。
// `?? []` 挡不住 `navigation: {}`(既不 nullish 也不可迭代),更挡不住 `views: "nope"`
// (可迭代,逐字符,把噪声悄悄当成标签)。
test('a malformed payload is answered, never thrown on', () => {
  const prose = '## 5. 功能模块\n- 甲模块：x\n- 乙模块：y\n\n## 7. 页面与信息架构\n本维度未由用户明确约束。\n';
  const shapes = [
    null, undefined, {}, { app: {} }, { app: null },
    { entities: null, views: 'nope', navigation: {} },
    { app: { entities: [null, { fields: null }], views: [null, { title: null }], navigation: [null], actions: null, roles: 'x' } },
    { app: { roles: { roles: 'x' } } },
  ];
  for (const shape of shapes) {
    assert.doesNotThrow(() => moduleCoverageFinding(prose, shape), `payload ${JSON.stringify(shape)}`);
  }
  // 字符串形状的 `views` 不许贡献标签 —— 否则「甲模块」会被某个字符「命中」。
  const noisy = moduleCoverageFinding(prose, { entities: null, views: 'nope', navigation: {} });
  assert.deepEqual(noisy.uncovered.map(row => row.module), ['甲模块', '乙模块']);
});

test('a request that is not a string, or names no modules, is answered with null', () => {
  assert.equal(moduleCoverageFinding(null, { app: {} }), null);
  assert.equal(moduleCoverageFinding('', { app: {} }), null);
  assert.equal(moduleCoverageFinding('## 5. 功能模块\n', { app: {} }), null);
});

// 跨语言那一半。模块名写在**请求**的语言里,产品的标签写在**产品**的语言里 —— 两串字符
// 永远不会互相包含。`requestTerm` 是作者对这件事的显式声明(「请求管这个实体叫员工」),
// 而「员工管理」是员工的**面**,「用户认证与授权」不是用户的面:差别在后缀。
// 实测两道题各证一半:JobbrLink(法语产品/中文请求)里三条被误判成没建,LicitaIA 里
// 「用户认证与授权」必须**不**被 User 实体吞掉。只放宽长度会修好前者、弄坏后者。
test('a request-language module name reaches a product-language surface through requestTerm', () => {
  const prose = '## 5. 功能模块\n- 员工管理：CRUD 支持。\n- 工地模块：列表、创建、详情。\n'
    + '\n## 7. 页面与信息架构\n本维度未由用户明确约束。\n';
  const payload = {
    entities: [
      { name: 'Employee', label: 'Employé', requestTerm: ['employees', '员工'] },
      { name: 'Job', label: 'Chantier', requestTerm: ['jobs', '工地'] },
    ],
    views: [{ id: 'employees', title: 'Employés' }, { id: 'jobs', title: 'Chantiers' }],
    navigation: [{ label: 'Employés', view: 'employees' }, { label: 'Chantiers', view: 'jobs' }],
  };
  const coverage = moduleCoverage(prose, payload);
  assert.deepEqual(coverage.uncovered.map(row => row.module), [], JSON.stringify(coverage.uncovered));
  assert.equal(coverage.covered.length, 2);
});

test('a capability that merely starts with an entity term is not that entity’s surface', () => {
  const prose = '## 5. 功能模块\n- 用户认证与授权：登录、重置密码。\n- 用户管理：新增、停用。\n'
    + '\n## 7. 页面与信息架构\n本维度未由用户明确约束。\n';
  const payload = {
    entities: [{ name: 'User', label: '用户', requestTerm: '用户' }],
    views: [{ id: 'users', title: '用户管理' }],
    navigation: [{ label: '用户管理', view: 'users' }],
  };
  const coverage = moduleCoverage(prose, payload);
  // 「用户管理」是用户的面;「用户认证与授权」是登录,由脚手架的门承接,不许算成 User 实体建好了。
  assert.ok(coverage.covered.some(row => row.module === '用户管理'), JSON.stringify(coverage.covered));
  assert.ok(!coverage.covered.some(row => row.module === '用户认证与授权'), JSON.stringify(coverage.covered));
  assert.ok(coverage.shipped.some(row => row.module === '用户认证与授权'), JSON.stringify(coverage.shipped));
});

// 视图上的 `requestTerm`,与实体上的同一件事:英文界面、中文请求,「进度分析」永远包含不进
// 「Progress analytics」。作者在视图上写下请求自己的词,判据就认。
test('a view names the request\'s own word for it through requestTerm', () => {
  const text = request().replace('- 招标机会展示：列表、搜索过滤。', '- 进度分析：柱状图与圆环图。');
  const english = { ...payload, views: [{ id: 'analytics', title: 'Progress analytics', requestTerm: '进度分析' }] };
  const coverage = moduleCoverage(text, english);
  assert.ok(coverage.covered.some(row => row.module === '进度分析' && row.by === '进度分析'));
});

// 「多语言切换」不是一个页面:`translations` 非空时外壳自己画语言菜单。没声明第二套标签,
// 这个模块就是真的没做,照旧列在 uncovered 里。
test('a language menu is shipped by translations, and missing without them', () => {
  const text = request().replace('- 招标机会展示：列表、搜索过滤。', '- 多语言切换：顶部下拉菜单提供阿拉伯语、法语选项。');
  const withTable = moduleCoverage(text, { ...payload, translations: { 'ar-SA': { entities: {} } } });
  assert.ok(withTable.shipped.some(row => row.module === '多语言切换'));
  const without = moduleCoverage(text, payload);
  assert.ok(without.uncovered.some(row => row.module === '多语言切换'));
});
