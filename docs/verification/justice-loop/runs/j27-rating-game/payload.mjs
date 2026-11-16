const payload = {
  name: '有趣指数评分游戏', subtitle: '点「回答」生成有趣指数与 6 个变量，去掉最大最小后相乘计分，一轮四次，随时重置。', audience: 'toc', locale: 'zh-CN',
  visualSystem: { colorTokens: [{ token: 'canvas', value: '#0f172a' }, { token: 'surface', value: '#1e293b' }, { token: 'text', value: '#e2e8f0' }, { token: 'accent', value: '#38bdf8' }, { token: 'border', value: '#334155' }], typography: [{ role: 'display', family: 'Inter, system-ui, sans-serif' }, { role: 'body', family: 'Inter, system-ui, sans-serif' }, { role: 'utility', family: 'JetBrains Mono, ui-monospace, monospace' }], density: 'compact', radius: 'medium' },
  entities: [
    { name: 'Round', label: '回答记录', requestTerm: ['得分历史', '游戏回合', '每次得分'], primaryField: 'code', fields: [
      { name: 'code', label: '编号', type: 'text', sourceType: 'autonumber', autonumberFormat: { prefix: 'R-', padding: 5 } },
      { name: 'turn', label: '第几次', type: 'number', required: true, validation: { min: 1, max: 4 } },
      { name: 'funIndexPct', label: '有趣指数(%)', type: 'number', required: true, validation: { min: 0, max: 100 } },
      { name: 'variables', label: '6 个变量', type: 'text', required: true },
      { name: 'score', label: '本次得分', type: 'number', required: true, validation: { min: 0, max: 100 } },
      { name: 'allThrees', label: '全为 3', type: 'boolean' },
      { name: 'playedAt', label: '时间', type: 'datetime' },
    ] },
  ],
  roles: { defaultRole: 'player', roles: { player: { label: '玩家', entities: { Round: { read: true, create: true } } }, admin: { label: '管理', access: '*' } } },
  evalAccess: { scope: 'elevated', passcode: 'EvalOnly!2026', accounts: [{ identifier: 'admin@game.test', role: 'admin' }] },
  roleLandingViews: { player: 'dashboard', admin: 'dashboard' },
  views: [
    { id: 'dashboard', type: 'Dashboard', title: '评分游戏', requestTerm: ['评分游戏', '回答按钮', '变量显示'], entities: ['Round'] },
    { id: 'history', type: 'EntityList', title: '历史记录', requestTerm: '历史记录', entity: 'Round', columns: ['code', 'turn', 'funIndexPct', 'variables', 'score', 'allThrees', 'playedAt'], filterFields: ['turn', 'allThrees'], pageSize: 20 },
    { id: 'manage', type: 'EntityList', title: '管理记录', entity: 'Round', actions: ['create', 'update', 'delete'], columns: ['code', 'turn', 'funIndexPct', 'score', 'playedAt'] },
  ],
  navigation: [{ label: '评分游戏', view: 'dashboard' }, { label: '历史记录', view: 'history' }, { label: '管理', view: 'manage', roles: ['admin'] }],
};
process.stdout.write(JSON.stringify(payload, null, 1));
