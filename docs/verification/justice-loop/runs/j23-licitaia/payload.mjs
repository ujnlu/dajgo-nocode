const opt = (...values) => values.map(value => ({ value }));
const st = (...rest) => rest.map(([value, category]) => ({ value, category }));
const UF = ['SP', 'RJ', 'MG', 'RS', 'PR', 'SC', 'BA', 'DF', 'GO', 'PE'];
const MODALITIES = ['Pregão Eletrônico', 'Concorrência', 'Tomada de Preços', 'Dispensa', '待定'];
const payload = {
  name: 'LicitaIA', subtitle: '招标信息聚合与管理：按客户配置过滤规则，同步 AlertaLicitação 数据，一键生成 PDF 报告。', audience: 'tob', locale: 'zh-CN', currency: 'BRL',
  entities: [
    { name: 'Company', label: '客户公司', requestTerm: ['公司', '客户'], primaryField: 'name', fields: [
      { name: 'name', label: '公司名称', type: 'text', required: true }, { name: 'cnpj', label: 'CNPJ', type: 'text' }, { name: 'contactName', label: '联系人', type: 'text' }, { name: 'contactEmail', label: '联系邮箱', type: 'text' }, { name: 'plan', label: '套餐', type: 'text', options: opt('基础', '专业', '企业') },
      { name: 'tenderCount', label: '匹配机会数', type: 'number', derived: true, rollup: { entity: 'Tender', via: 'company', aggregate: 'count' } },
      { name: 'status', label: '状态', type: 'status', options: st(['启用', 'positive'], ['停用', 'neutral']), transitions: [{ from: '启用', to: '停用', label: '停用' }, { from: '停用', to: '启用', label: '启用' }] },
    ] },
    { name: 'User', label: '用户', requestTerm: '用户', primaryField: 'name', fields: [
      { name: 'name', label: '姓名', type: 'text', required: true }, { name: 'login', label: '登录邮箱', type: 'text', required: true }, { name: 'role', label: '角色', type: 'text', required: true, options: opt('admin', 'client') }, { name: 'company', label: '所属公司', type: 'relation', relationEntity: 'Company' }, { name: 'lastLoginAt', label: '最近登录', type: 'datetime' },
      { name: 'status', label: '状态', type: 'status', options: st(['启用', 'positive'], ['停用', 'neutral']), transitions: [{ from: '启用', to: '停用', label: '停用' }, { from: '停用', to: '启用', label: '启用' }] },
    ] },
    { name: 'CompanyRegion', label: '过滤配置', requestTerm: ['公司配置', 'CompanyRegion', '过滤规则', '过滤条件'], primaryField: 'name', fields: [
      { name: 'name', label: '配置名称', type: 'text', required: true }, { name: 'company', label: '客户公司', type: 'relation', relationEntity: 'Company', required: true }, { name: 'keywords', label: '关键词（逗号分隔）', type: 'text', required: true }, { name: 'states', label: '州（UF，多选）', type: 'multiSelect', required: true, options: opt(...UF) }, { name: 'modalities', label: '模态（多选）', type: 'multiSelect', options: opt(...MODALITIES) },
      { name: 'dateFrom', label: '起始日期', type: 'date' }, { name: 'dateTo', label: '截止日期', type: 'date' }, { name: 'lastSyncAt', label: '最近同步', type: 'datetime' },
      { name: 'status', label: '状态', type: 'status', options: st(['启用', 'positive'], ['停用', 'neutral']), transitions: [{ from: '启用', to: '停用', label: '停用' }, { from: '停用', to: '启用', label: '启用' }] },
    ] },
    { name: 'Tender', label: '招标机会', requestTerm: ['招标机会', 'Licitação', '招标信息'], primaryField: 'code', fields: [
      { name: 'code', label: '编号', type: 'text', sourceType: 'autonumber', autonumberFormat: { prefix: 'LIC-', padding: 5 } }, { name: 'title', label: '标题', type: 'text', required: true }, { name: 'agency', label: '采购单位', type: 'text' }, { name: 'state', label: '州（UF）', type: 'text', required: true, options: opt(...UF) }, { name: 'modality', label: '模态', type: 'text', options: opt(...MODALITIES) },
      { name: 'keywords', label: '命中关键词', type: 'text' }, { name: 'description', label: '描述', type: 'longText' }, { name: 'sourceUrl', label: '来源 URL', type: 'url' }, { name: 'publishedAt', label: '发布日期', type: 'date', required: true }, { name: 'deadline', label: '截止日期', type: 'date' }, { name: 'estimatedValue', label: '预估金额', type: 'currency', validation: { min: 0 } },
      { name: 'company', label: '匹配客户', type: 'relation', relationEntity: 'Company' }, { name: 'region', label: '命中配置', type: 'relation', relationEntity: 'CompanyRegion' },
      { name: 'status', label: '状态', type: 'status', options: st(['新增', 'neutral'], ['关注中', 'active'], ['已投标', 'positive'], ['已归档', 'neutral']), transitions: [{ from: '新增', to: '关注中', label: '关注' }, { from: '关注中', to: '已投标', label: '标记已投标' }, { from: '新增', to: '已归档', label: '归档' }, { from: '关注中', to: '已归档', label: '归档' }] },
    ] },
    { name: 'SyncRun', label: '同步记录', requestTerm: ['同步操作记录', '同步', '招标数据集成'], primaryField: 'code', fields: [
      { name: 'code', label: '同步编号', type: 'text', sourceType: 'autonumber', autonumberFormat: { prefix: 'SYNC-', padding: 5 } }, { name: 'region', label: '过滤配置', type: 'relation', relationEntity: 'CompanyRegion' }, { name: 'triggeredBy', label: '触发方式', type: 'text', options: opt('定时', '手动') }, { name: 'states', label: '查询 UF', type: 'text' }, { name: 'keywords', label: '查询关键词', type: 'text' }, { name: 'startedAt', label: '开始时间', type: 'datetime' },
      { name: 'fetched', label: '获取条数', type: 'number', validation: { min: 0 } }, { name: 'inserted', label: '新增条数', type: 'number', validation: { min: 0 } }, { name: 'rateLimited', label: '限速等待(秒)', type: 'number', validation: { min: 0 } }, { name: 'message', label: '结果 / 错误信息', type: 'longText' },
      { name: 'status', label: '状态', type: 'status', options: st(['进行中', 'active'], ['成功', 'positive'], ['失败', 'negative']), transitions: [{ from: '进行中', to: '成功', label: '标记成功' }, { from: '进行中', to: '失败', label: '标记失败' }] },
    ] },
    { name: 'Report', label: 'PDF 报告', requestTerm: ['PDF生成记录', 'PDF报告', '报告'], primaryField: 'code', fields: [
      { name: 'code', label: '报告编号', type: 'text', sourceType: 'autonumber', autonumberFormat: { prefix: 'RPT-', padding: 5 } }, { name: 'tender', label: '招标机会', type: 'relation', relationEntity: 'Tender', required: true }, { name: 'company', label: '客户公司', type: 'relation', relationEntity: 'Company' }, { name: 'generatedAt', label: '生成时间', type: 'datetime' }, { name: 'file', label: 'PDF 文件', type: 'file' }, { name: 'pages', label: '页数', type: 'number' }, { name: 'message', label: '说明', type: 'text' },
      { name: 'status', label: '状态', type: 'status', options: st(['生成中', 'active'], ['已生成', 'positive'], ['失败', 'negative']), transitions: [{ from: '生成中', to: '已生成', label: '标记已生成' }, { from: '生成中', to: '失败', label: '标记失败' }] },
    ] },
    { name: 'Notification', label: '应用内通知', requestTerm: ['通知', '应用内通知'], primaryField: 'title', primaryFieldRepeats: true, fields: [
      { name: 'title', label: '标题', type: 'text', required: true }, { name: 'body', label: '内容', type: 'longText' }, { name: 'user', label: '接收用户', type: 'relation', relationEntity: 'User', required: true }, { name: 'kind', label: '类型', type: 'text', options: opt('报告已生成', '同步完成', '同步失败', '新机会') }, { name: 'createdOn', label: '时间', type: 'datetime' },
      { name: 'status', label: '状态', type: 'status', options: st(['未读', 'active'], ['已读', 'neutral']), transitions: [{ from: '未读', to: '已读', label: '标为已读' }] },
    ] },
  ],
  roles: { defaultRole: 'admin', roles: {
    admin: { label: '管理员', access: '*' },
    client: { label: '普通用户', subject: { entity: 'User', roleField: 'role', tenantField: 'company' }, entities: { Company: { read: true }, CompanyRegion: { read: true }, Tender: { read: true, update: true, transitions: true }, SyncRun: { read: true }, Report: { read: true, create: true }, Notification: { read: true, update: true, transitions: true }, User: { read: true, readFields: ['name', 'role', 'company'] } } },
  } },
  evalAccess: { passcode: 'EvalOnly!2026', accounts: [{ identifier: 'eval.role1@example.test', role: 'admin' }, { identifier: 'eval.role2@example.test', role: 'client', subject: { entity: 'User', id: 'initial-user-2' } }] },
  roleLandingViews: { admin: 'dashboard', client: 'dashboard' },
  integrations: [{ id: 'alerta', kind: 'webhook', label: 'AlertaLicitação API（Header Token，环境变量注入）', config: { urlEnv: 'ALERTA_LICITACAO_URL', tokenEnv: 'ALERTA_LICITACAO_TOKEN' } }],
  queries: [
    { id: 'new-tenders', label: '新增机会', source: 'Tender', where: 'record.status == "新增"' },
    { id: 'watching', label: '关注中', source: 'Tender', where: 'record.status == "关注中"' },
    { id: 'failed-syncs', label: '失败的同步', source: 'SyncRun', where: 'record.status == "失败"' },
    { id: 'generated-reports', label: '已生成报告', source: 'Report', where: 'record.status == "已生成"' },
    { id: 'unread', label: '未读通知', source: 'Notification', where: 'record.status == "未读"' },
    { id: 'active-regions', label: '启用的配置', source: 'CompanyRegion', where: 'record.status == "启用"' },
  ],
  actions: [
    { id: 'sync-now', label: '立即同步', entity: 'CompanyRegion', type: 'run_workflow', workflowId: 'sync-now' },
    { id: 'generate-report', label: '生成报告', entity: 'Tender', type: 'run_workflow', workflowId: 'generate-report' },
  ],
  workflows: [
    { id: 'sync-now', label: '立即同步', enabled: true, trigger: { type: 'record_command', entity: 'CompanyRegion', actionId: 'sync-now', label: '立即同步' }, steps: [
      { id: 'run', type: 'create_record', entity: 'SyncRun', values: { region: '$record.id', triggeredBy: '手动', states: '$record.states', keywords: '$record.keywords', status: '进行中' } },
      { id: 'call', type: 'notify', integration: 'alerta', title: '同步请求 · {{name}}', body: 'UF={{states}} 关键词={{keywords}}（按 UF 过滤，1 次/秒限速）' } ] },
    { id: 'generate-report', label: '生成报告', enabled: true, trigger: { type: 'record_command', entity: 'Tender', actionId: 'generate-report', label: '生成报告' }, steps: [
      { id: 'report', type: 'create_record', entity: 'Report', values: { tender: '$record.id', company: '$record.company', status: '生成中' } } ] },
  ],
  views: [
    { id: 'dashboard', type: 'Dashboard', title: '仪表盘', requestTerm: '仪表盘', entities: ['Tender', 'Report', 'SyncRun', 'Notification'], metrics: [
      { id: 'new', label: '新增机会', entity: 'Tender', aggregate: 'count', query: 'new-tenders' }, { id: 'watching', label: '关注中', entity: 'Tender', aggregate: 'count', query: 'watching' }, { id: 'reports', label: '已生成报告', entity: 'Report', aggregate: 'count', query: 'generated-reports' }, { id: 'failed', label: '失败的同步', entity: 'SyncRun', aggregate: 'count', query: 'failed-syncs' }, { id: 'unread', label: '未读通知', entity: 'Notification', aggregate: 'count', query: 'unread' } ] },
    { id: 'tenders', type: 'EntityList', title: '招标机会', requestTerm: ['招标机会展示', '招标机会'], entity: 'Tender', actions: ['create', 'update', 'delete'], columns: ['code', 'title', 'agency', 'state', 'modality', 'keywords', 'publishedAt', 'deadline', 'estimatedValue', 'company', 'sourceUrl', 'status'], filterFields: ['state', 'modality', 'keywords', 'company', 'status', 'publishedAt'], pageSize: 20 },
    { id: 'tender-detail', type: 'EntityDetail', title: '招标机会详情', entity: 'Tender' },
    { id: 'reports', type: 'EntityList', title: 'PDF 报告', requestTerm: 'PDF报告生成', entity: 'Report', actions: ['create', 'update', 'delete'], columns: ['code', 'tender', 'company', 'generatedAt', 'pages', 'file', 'status'], filterFields: ['status', 'company'] },
    { id: 'regions', type: 'EntityList', title: '管理面板 · 过滤规则', requestTerm: ['管理面板', '过滤规则'], entity: 'CompanyRegion', actions: ['create', 'update', 'delete'], columns: ['name', 'company', 'keywords', 'states', 'modalities', 'dateFrom', 'dateTo', 'lastSyncAt', 'status'], filterFields: ['company', 'status'] },
    { id: 'companies', type: 'EntityList', title: '客户公司', entity: 'Company', actions: ['create', 'update', 'delete'], columns: ['name', 'cnpj', 'contactName', 'plan', 'tenderCount', 'status'] },
    { id: 'users', type: 'EntityList', title: '用户管理', requestTerm: ['用户认证与授权', '用户管理'], entity: 'User', actions: ['create', 'update', 'delete'], columns: ['name', 'login', 'role', 'company', 'lastLoginAt', 'status'] },
    { id: 'sync-runs', type: 'EntityList', title: '同步记录', entity: 'SyncRun', actions: ['create', 'update', 'delete'], columns: ['code', 'region', 'triggeredBy', 'states', 'keywords', 'startedAt', 'fetched', 'inserted', 'rateLimited', 'status', 'message'], filterFields: ['status', 'triggeredBy'] },
    { id: 'notifications', type: 'EntityList', title: '通知', requestTerm: '通知', entity: 'Notification', actions: ['create', 'update', 'delete'], columns: ['title', 'kind', 'user', 'createdOn', 'status'], filterFields: ['status', 'kind'] },
  ],
  navigation: [
    { label: '仪表盘', view: 'dashboard', group: '工作台' }, { label: '招标机会', view: 'tenders', group: '工作台' }, { label: 'PDF 报告', view: 'reports', group: '工作台' }, { label: '通知', view: 'notifications', group: '工作台' },
    { label: '过滤规则', view: 'regions', group: '管理面板' }, { label: '客户公司', view: 'companies', group: '管理面板' }, { label: '用户管理', view: 'users', group: '管理面板' }, { label: '同步记录', view: 'sync-runs', group: '管理面板' },
  ],
  documents: [
    { id: 'proposal', entity: 'Tender', label: '提案文档（Proposta）', kind: 'receipt', fields: [{ label: '招标编号', field: 'code' }, { label: '标题', field: 'title' }, { label: '采购单位', field: 'agency' }, { label: '州', field: 'state' }, { label: '模态', field: 'modality' }, { label: '发布日期', field: 'publishedAt' }, { label: '截止日期', field: 'deadline' }, { label: '预估金额', field: 'estimatedValue', currency: 'BRL' }, { label: '匹配客户', field: 'company' }, { label: '来源', field: 'sourceUrl' }], summary: [{ label: '预估金额', field: 'estimatedValue' }] },
    { id: 'objection', entity: 'Tender', label: '异议文档（Impugnação）', kind: 'receipt', fields: [{ label: '招标编号', field: 'code' }, { label: '标题', field: 'title' }, { label: '采购单位', field: 'agency' }, { label: '模态', field: 'modality' }, { label: '发布日期', field: 'publishedAt' }, { label: '截止日期', field: 'deadline' }, { label: '来源', field: 'sourceUrl' }], summary: [{ label: '截止日期', field: 'deadline' }] },
  ],
  rules: { validation: {
    'deadline-after-publish': { type: 'validation', entity: 'Tender', condition: '截止日期不得早于发布日期', effect: { refuse: 'record.deadline < record.publishedAt', message: '截止日期不得早于发布日期' } },
  } },
};
process.stdout.write(JSON.stringify(payload, null, 1));
