const opt = (...values) => values.map(value => ({ value }));
const DEVICE = ['Chave FU', 'Chave FA', 'Religador RE', 'Transformador KVA', 'RT', 'Banco de capacitores BC', 'Desconhecido'];
const payload = {
  name: 'Inspeção Pro', subtitle: 'Inspeção de rede elétrica em campo: mapa com KML, defeitos, podas, chaves, trajetos e equipe.', audience: 'tob', locale: 'pt-BR',
  visualSystem: { colorTokens: [{ token: 'canvas', value: '#0d1117' }, { token: 'surface', value: '#161b22' }, { token: 'text', value: '#e6edf3' }, { token: 'accent', value: '#f0883e' }, { token: 'border', value: '#30363d' }], typography: [{ role: 'display', family: 'Inter, system-ui, sans-serif' }, { role: 'body', family: 'Inter, system-ui, sans-serif' }, { role: 'utility', family: 'JetBrains Mono, ui-monospace, monospace' }], density: 'compact', radius: 'medium' },
  entities: [
    { name: 'MapFile', label: 'Arquivo KML/KMZ', requestTerm: ['文件元数据', 'KML'], primaryField: 'fileName', fields: [
      { name: 'fileName', label: 'Arquivo', type: 'text', required: true }, { name: 'featureCount', label: 'Nº de features', type: 'number', required: true, validation: { min: 0 } },
      { name: 'visibility', label: 'Visibilidade', type: 'text', required: true, options: opt('Público', 'Privado') }, { name: 'uploadedBy', label: 'Enviado por', type: 'text', required: true },
      { name: 'city', label: 'Cidade', type: 'text' }, { name: 'uploadedOn', label: 'Enviado em', type: 'datetime' }, { name: 'kml', label: 'Arquivo KML', type: 'file' },
    ] },
    { name: 'Feature', label: 'Equipamento', requestTerm: ['Feature', '设备'], primaryField: 'name', fields: [
      { name: 'name', label: 'Equipamento', type: 'text', required: true }, { name: 'deviceType', label: 'Tipo', type: 'text', required: true, options: opt(...DEVICE) },
      { name: 'status', label: 'Estado', type: 'status', options: [{ value: 'NA', category: 'positive' }, { value: 'NF', category: 'negative' }, { value: 'Desconhecido', category: 'neutral' }], transitions: [{ from: 'Desconhecido', to: 'NA', label: 'Marcar NA' }, { from: 'Desconhecido', to: 'NF', label: 'Marcar NF' }, { from: 'NA', to: 'NF', label: 'Abrir (NF)' }, { from: 'NF', to: 'NA', label: 'Fechar (NA)' }] },
      { name: 'file', label: 'Arquivo', type: 'relation', relationEntity: 'MapFile' }, { name: 'operativeNumber', label: 'CPFL_NUM_OPERATIVO', type: 'text' },
      { name: 'city', label: 'Cidade', type: 'text' }, { name: 'feeder', label: 'Alimentador', type: 'text' }, { name: 'geometry', label: 'Posição (GeoJSON)', type: 'text' },
    ] },
    { name: 'Defect', label: 'Defeito na rede', requestTerm: ['缺陷标记', '缺陷'], primaryField: 'code', fields: [
      { name: 'code', label: 'Defeito', type: 'text', sourceType: 'autonumber', autonumberFormat: { prefix: 'DEF-', padding: 5 } },
      { name: 'createdBy', label: 'Criado por', type: 'text', required: true }, { name: 'city', label: 'Cidade', type: 'text', required: true }, { name: 'feeder', label: 'Alimentador', type: 'text', required: true },
      { name: 'geometry', label: 'Traçado (GeoJSON)', type: 'text', required: true }, { name: 'color', label: 'Cor', type: 'text', options: opt('#f0883e', '#e5534b', '#3fb950') },
      { name: 'note', label: 'Observação', type: 'longText' }, { name: 'markedOn', label: 'Marcado em', type: 'datetime' },
      { name: 'status', label: 'Situação', type: 'status', options: [{ value: 'Aberto', category: 'negative' }, { value: 'Em execução', category: 'active' }, { value: 'Resolvido', category: 'positive' }], transitions: [{ from: 'Aberto', to: 'Em execução', label: 'Iniciar' }, { from: 'Em execução', to: 'Resolvido', label: 'Resolver' }, { from: 'Aberto', to: 'Resolvido', label: 'Resolver' }] },
    ] },
    { name: 'Poda', label: 'Poda', requestTerm: ['修剪记录', '修剪'], primaryField: 'code', fields: [
      { name: 'code', label: 'Poda', type: 'text', sourceType: 'autonumber', autonumberFormat: { prefix: 'POD-', padding: 5 } },
      { name: 'city', label: 'Cidade', type: 'text', required: true }, { name: 'geometry', label: 'Posição (GeoJSON)', type: 'text', required: true },
      { name: 'report', label: 'Relatório', type: 'longText', required: true }, { name: 'snapshot', label: 'Foto', type: 'image' }, { name: 'markedOn', label: 'Marcado em', type: 'datetime' },
      { name: 'status', label: 'Situação', type: 'status', options: [{ value: 'Pendente', category: 'active' }, { value: 'Concluída', category: 'positive' }], transitions: [{ from: 'Pendente', to: 'Concluída', label: 'Concluir' }] },
    ] },
    { name: 'Chave', label: 'Chave', requestTerm: ['钥匙'], primaryField: 'number', fields: [
      { name: 'number', label: 'Nº da chave', type: 'text', required: true }, { name: 'city', label: 'Cidade', type: 'text' }, { name: 'geometry', label: 'Posição (GeoJSON)', type: 'text' },
      { name: 'status', label: 'Estado', type: 'status', options: [{ value: 'Fechada', category: 'positive' }, { value: 'Aberta', category: 'negative' }], transitions: [{ from: 'Fechada', to: 'Aberta', label: 'Abrir' }, { from: 'Aberta', to: 'Fechada', label: 'Fechar' }] },
      { name: 'commentCount', label: 'Comentários', type: 'number', derived: true, rollup: { entity: 'Comentario', via: 'chave', aggregate: 'count' } },
    ] },
    { name: 'Comentario', label: 'Comentário', requestTerm: ['评论'], primaryField: 'code', fields: [
      { name: 'code', label: 'Comentário', type: 'text', sourceType: 'autonumber', autonumberFormat: { prefix: 'COM-', padding: 5 } },
      { name: 'chave', label: 'Chave', type: 'relation', relationEntity: 'Chave', required: true }, { name: 'author', label: 'Autor', type: 'text', required: true },
      { name: 'text', label: 'Comentário', type: 'longText', required: true }, { name: 'photo', label: 'Foto', type: 'image' }, { name: 'postedOn', label: 'Em', type: 'datetime' },
    ] },
    { name: 'ChatMessage', label: 'Mensagem', requestTerm: ['聊天消息', '聊天'], primaryField: 'code', fields: [
      { name: 'code', label: 'Mensagem', type: 'text', sourceType: 'autonumber', autonumberFormat: { prefix: 'MSG-', padding: 6 } },
      { name: 'kind', label: 'Tipo', type: 'text', required: true, options: opt('Sistema', 'Público', 'Privado') },
      { name: 'sender', label: 'De', type: 'text', required: true }, { name: 'recipient', label: 'Para', type: 'text' }, { name: 'body', label: 'Mensagem', type: 'longText', required: true },
      { name: 'dedupeKey', label: 'Chave de deduplicação', type: 'text' }, { name: 'sentOn', label: 'Enviada', type: 'datetime' },
    ] },
    { name: 'Trajeto', label: 'Trajeto GPS', requestTerm: ['轨迹记录', '轨迹'], primaryField: 'code', fields: [
      { name: 'code', label: 'Trajeto', type: 'text', sourceType: 'autonumber', autonumberFormat: { prefix: 'TRJ-', padding: 5 } },
      { name: 'author', label: 'Eletricista', type: 'text', required: true }, { name: 'city', label: 'Cidade', type: 'text' },
      { name: 'geometry', label: 'Linha (GeoJSON)', type: 'text', required: true }, { name: 'distanceKm', label: 'Distância (km)', type: 'number' },
      { name: 'points', label: 'Pontos', type: 'number' }, { name: 'recordedOn', label: 'Registrado', type: 'datetime' },
    ] },
    { name: 'Weather', label: 'Tempo', requestTerm: ['天气'], primaryField: 'city', fields: [
      { name: 'city', label: 'Cidade', type: 'text', required: true }, { name: 'condition', label: 'Condição', type: 'text', required: true, options: opt('Sol', 'Parcialmente nublado', 'Nublado', 'Chuva', 'Tempestade') },
      { name: 'temperatureC', label: 'Temperatura (°C)', type: 'number', required: true }, { name: 'windKmh', label: 'Vento (km/h)', type: 'number' }, { name: 'humidityPct', label: 'Umidade (%)', type: 'number' }, { name: 'observedOn', label: 'Observado', type: 'datetime' },
    ] },
  ],
  roles: { defaultRole: 'eletricista', roles: {
    eletricista: { label: 'Eletricista', entities: { MapFile: { read: true, create: true }, Feature: { read: true, create: true, update: true, transitions: true }, Defect: { read: true, create: true, update: true, delete: true, transitions: true }, Poda: { read: true, create: true, update: true, transitions: true }, Chave: { read: true, create: true, update: true, transitions: true }, Comentario: { read: true, create: true }, ChatMessage: { read: true, create: true }, Trajeto: { read: true, create: true }, Weather: { read: true } } },
    coordenador: { label: 'Coordenador', access: '*' },
  } },
  evalAccess: { passcode: 'EvalOnly!2026', accounts: [{ identifier: 'eval.role1@example.test', role: 'eletricista' }, { identifier: 'eval.role2@example.test', role: 'coordenador' }] },
  roleLandingViews: { eletricista: 'dashboard', coordenador: 'dashboard' },
  queries: [
    { id: 'open-defects', label: 'Defeitos abertos', source: 'Defect', where: 'record.status == "Aberto"' },
    { id: 'pending-podas', label: 'Podas pendentes', source: 'Poda', where: 'record.status == "Pendente"' },
    { id: 'open-chaves', label: 'Chaves abertas', source: 'Chave', where: 'record.status == "Aberta"' },
  ],
  views: [
    { id: 'mapa', type: 'Dashboard', title: 'Mapa de campo', requestTerm: ['地图可视化', '地图', 'KML/KMZ解析', '缺陷标记', '轨迹记录', '天气'], entities: ['Feature', 'Defect', 'Poda', 'Chave', 'Weather'] },
    { id: 'dashboard', type: 'Dashboard', title: 'Painel', requestTerm: ['报告导出'], entities: ['Defect', 'Poda', 'Chave', 'ChatMessage'], metrics: [
      { id: 'defeitos', label: 'Defeitos abertos', entity: 'Defect', aggregate: 'count', query: 'open-defects' },
      { id: 'podas', label: 'Podas pendentes', entity: 'Poda', aggregate: 'count', query: 'pending-podas' },
      { id: 'chaves', label: 'Chaves abertas', entity: 'Chave', aggregate: 'count', query: 'open-chaves' },
      { id: 'msgs', label: 'Mensagens', entity: 'ChatMessage', aggregate: 'count' } ] },
    { id: 'defeitos', type: 'EntityList', title: 'Defeitos', entity: 'Defect', actions: ['create', 'update', 'delete'], columns: ['code', 'createdBy', 'city', 'feeder', 'note', 'markedOn', 'status'], filterFields: ['city', 'feeder', 'status'] },
    { id: 'podas', type: 'EntityList', title: 'Podas', entity: 'Poda', actions: ['create', 'update', 'delete'], columns: ['code', 'city', 'report', 'snapshot', 'markedOn', 'status'], filterFields: ['city', 'status'] },
    { id: 'chaves', type: 'EntityList', title: 'Chaves', entity: 'Chave', actions: ['create', 'update', 'delete'], columns: ['number', 'city', 'status', 'commentCount'], filterFields: ['city', 'status'] },
    { id: 'chave-detalhe', type: 'EntityDetail', title: 'Chave', entity: 'Chave' },
    { id: 'chat', type: 'EntityList', title: 'Chat da equipe', entity: 'ChatMessage', actions: ['create', 'delete'], columns: ['kind', 'sender', 'recipient', 'body', 'sentOn'], filterFields: ['kind', 'sender'], pageSize: 30 },
    { id: 'arquivos', type: 'EntityList', title: 'Arquivos KML', entity: 'MapFile', actions: ['create', 'update', 'delete'], columns: ['fileName', 'featureCount', 'visibility', 'uploadedBy', 'city', 'kml', 'uploadedOn'], filterFields: ['visibility', 'city'] },
    { id: 'trajetos', type: 'EntityList', title: 'Trajetos', entity: 'Trajeto', actions: ['create', 'delete'], columns: ['code', 'author', 'city', 'distanceKm', 'points', 'recordedOn'] },
    { id: 'equipamentos-lista', type: 'EntityList', title: 'Lista de equipamentos', entity: 'Feature', actions: ['create', 'update', 'delete'], columns: ['name', 'deviceType', 'status', 'operativeNumber', 'city', 'feeder', 'file'], filterFields: ['deviceType', 'status', 'city', 'feeder'], pageSize: 25 },
  ],
  navigation: [
    { label: 'Mapa de campo', view: 'mapa' }, { label: 'Defeitos', view: 'defeitos' }, { label: 'Podas', view: 'podas' }, { label: 'Chaves', view: 'chaves' }, { label: 'Chat', view: 'chat' }, { label: 'Trajetos', view: 'trajetos' },
    { label: 'Painel', view: 'dashboard', group: 'Coordenação' }, { label: 'Arquivos KML', view: 'arquivos', group: 'Coordenação' }, { label: 'Lista de equipamentos', view: 'equipamentos-lista', group: 'Coordenação' },
  ],
};
process.stdout.write(JSON.stringify(payload, null, 1));
