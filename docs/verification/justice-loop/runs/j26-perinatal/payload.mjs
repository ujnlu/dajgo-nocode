const payload = {
  name: 'Bussola Perinatale', subtitle: 'Qualche domanda per orientarti tra i servizi di psicologia perinatale e consulenza IBCLC: alla fine trovi il servizio adatto, con prenotazione e telefono.', audience: 'toc', locale: 'it-IT',
  visualSystem: { colorTokens: [{ token: 'canvas', value: '#f7efe9' }, { token: 'surface', value: '#ffffff' }, { token: 'text', value: '#3a2f2f' }, { token: 'accent', value: '#b76e79' }, { token: 'border', value: '#dde5d3' }], typography: [{ role: 'display', family: 'Nunito, system-ui, sans-serif' }, { role: 'body', family: 'Nunito, system-ui, sans-serif' }, { role: 'utility', family: 'JetBrains Mono, ui-monospace, monospace' }], density: 'spacious', radius: 'soft' },
  entities: [
    { name: 'Service', label: 'Servizio', requestTerm: ['服务', '围产期服务'], primaryField: 'name', fields: [
      { name: 'number', label: 'Numero', type: 'number', required: true, validation: { min: 1, max: 8 } },
      { name: 'name', label: 'Servizio', type: 'text', required: true },
      { name: 'audience', label: 'Per chi', type: 'text', options: [{ value: 'Gravidanza' }, { value: 'Bambino' }, { value: 'Genitore' }, { value: 'Famiglia' }] },
      { name: 'tagline', label: 'In una frase', type: 'text' },
      { name: 'description', label: 'Descrizione rassicurante', type: 'longText', required: true },
      { name: 'calendlyUrl', label: 'Prenota (Calendly)', type: 'url', required: true },
      { name: 'phone', label: 'Telefono', type: 'text', required: true },
      { name: 'duration', label: 'Durata del primo incontro', type: 'text' },
    ] },
  ],
  roles: { defaultRole: 'user', roles: { user: { label: 'Genitore', entities: { Service: { read: true } } }, admin: { label: 'Studio', access: '*' } } },
  evalAccess: { scope: 'elevated', passcode: 'EvalOnly!2026', accounts: [{ identifier: 'eval.role1@example.test', role: 'user' }, { identifier: 'studio@bussola.test', role: 'admin' }] },
  roleLandingViews: { user: 'dashboard', admin: 'dashboard' },
  views: [
    { id: 'dashboard', type: 'Dashboard', title: 'Quiz di orientamento', requestTerm: ['测验', '测验视图', '结果视图'], entities: ['Service'] },
    { id: 'services', type: 'GalleryView', title: 'I nostri servizi', requestTerm: '服务', entity: 'Service', columns: ['number', 'name', 'audience', 'tagline', 'description', 'calendlyUrl', 'phone', 'duration'], filterFields: ['audience'] },
    { id: 'manage', type: 'EntityList', title: 'Gestione servizi', entity: 'Service', actions: ['create', 'update', 'delete'], columns: ['number', 'name', 'audience', 'calendlyUrl', 'phone'] },
  ],
  navigation: [{ label: 'Quiz', view: 'dashboard' }, { label: 'I nostri servizi', view: 'services' }, { label: 'Gestione', view: 'manage', roles: ['admin'] }],
};
process.stdout.write(JSON.stringify(payload, null, 1));
