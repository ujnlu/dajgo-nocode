const opt = (...values) => values.map(value => ({ value }));
const payload = {
  name: 'Quiz Theraplay', subtitle: 'Quattro domande per trovare le attività di co-regolazione e Theraplay adatte al tuo bambino (dai 18 mesi).', audience: 'toc', locale: 'it-IT',
  visualSystem: { colorTokens: [{ token: 'canvas', value: '#fff2ee' }, { token: 'surface', value: '#ffffff' }, { token: 'text', value: '#2b2224' }, { token: 'accent', value: '#843947' }, { token: 'border', value: '#ead2d6' }], typography: [{ role: 'display', family: 'Nunito, system-ui, sans-serif' }, { role: 'body', family: 'Nunito, system-ui, sans-serif' }, { role: 'utility', family: 'JetBrains Mono, ui-monospace, monospace' }], density: 'spacious', radius: 'soft' },
  entities: [
    { name: 'Activity', label: 'Attività', requestTerm: ['活动', 'attività'], primaryField: 'nome', fields: [
      { name: 'nome', label: 'Nome', type: 'text', required: true },
      { name: 'descrizione', label: 'Descrizione (passo per passo)', type: 'longText', required: true },
      { name: 'eta', label: 'Età', type: 'multiSelect', required: true, options: opt('18 mesi – 3 anni', '3 – 5 anni', '5 – 8 anni', '8+ anni') },
      { name: 'momento', label: 'Momento della giornata', type: 'multiSelect', required: true, options: opt('Mattina', 'Pomeriggio', 'Sera', 'Prima di dormire') },
      { name: 'obiettivo', label: 'Obiettivo', type: 'text', required: true, options: opt('Calma e rilassamento', 'Energia e movimento', 'Connessione', 'Concentrazione') },
      { name: 'profiloSensoriale', label: 'Profilo sensoriale', type: 'multiSelect', required: true, options: opt('Seeker', 'Avoider', 'Misto') },
      { name: 'categoriaTheraplay', label: 'Categoria Theraplay', type: 'text', required: true, options: opt('Struttura', 'Coinvolgimento', 'Nutrimento', 'Sfida') },
      { name: 'materiali', label: 'Materiali', type: 'text' },
      { name: 'durataMinuti', label: 'Durata (minuti)', type: 'number', required: true, validation: { min: 1, max: 120 } },
    ] },
  ],
  roles: { defaultRole: 'user', roles: { user: { label: 'Genitore', entities: { Activity: { read: true } } }, admin: { label: 'Redazione', access: '*' } } },
  evalAccess: { scope: 'elevated', passcode: 'EvalOnly!2026', accounts: [{ identifier: 'eval.role1@example.test', role: 'user' }, { identifier: 'redazione@theraplay.test', role: 'admin' }] },
  roleLandingViews: { user: 'dashboard', admin: 'dashboard' },
  views: [
    { id: 'dashboard', type: 'Dashboard', title: 'Quiz', requestTerm: ['测验', '测验页', '结果页'], entities: ['Activity'] },
    { id: 'activities', type: 'GalleryView', title: 'Tutte le attività', requestTerm: ['活动', '过滤'], entity: 'Activity', columns: ['nome', 'categoriaTheraplay', 'durataMinuti', 'eta', 'momento', 'obiettivo', 'profiloSensoriale', 'descrizione'], filterFields: ['eta', 'momento', 'obiettivo', 'profiloSensoriale'] },
    { id: 'manage', type: 'EntityList', title: 'Gestione attività', entity: 'Activity', actions: ['create', 'update', 'delete'], columns: ['nome', 'categoriaTheraplay', 'obiettivo', 'durataMinuti', 'eta', 'momento', 'profiloSensoriale'] },
  ],
  navigation: [{ label: 'Quiz', view: 'dashboard' }, { label: 'Tutte le attività', view: 'activities' }, { label: 'Gestione', view: 'manage', roles: ['admin'] }],
};
process.stdout.write(JSON.stringify(payload, null, 1));
