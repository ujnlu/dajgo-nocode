const opt = (...values) => values.map(value => ({ value }));
const THEMES = ['Feijoada', 'Churrasco', 'Frango assado', 'Bife acebolado', 'Carne de panela', 'Peixe', 'Macarrão', 'Saladas', 'Arroz', 'Feijão', 'Farofa', 'Sobremesas', 'Suco natural', 'Ambiente', 'Buffet', 'Pratos montados'];
const payload = {
  name: 'Garota do Vilar', subtitle: 'O verdadeiro sabor da comida caseira. Todos os dias servimos refeições preparadas com ingredientes selecionados, tempero caseiro e aquele sabor que lembra almoço em família.', audience: 'toc', locale: 'pt-BR', currency: 'BRL',
  visualSystem: { colorTokens: [{ token: 'canvas', value: '#FBF6EE' }, { token: 'surface', value: '#FFFFFF' }, { token: 'text', value: '#2B1F17' }, { token: 'accent', value: '#8B2E1E' }, { token: 'border', value: '#E8D9C3' }], typography: [{ role: 'display', family: 'Playfair Display, Georgia, serif' }, { role: 'body', family: 'Inter, system-ui, sans-serif' }, { role: 'utility', family: 'JetBrains Mono, ui-monospace, monospace' }], density: 'spacious', radius: 'soft' },
  entities: [
    { name: 'Dish', label: 'Prato', requestTerm: ['菜肴', '菜单', 'Cardápio'], primaryField: 'name', fields: [
      { name: 'name', label: 'Prato', type: 'text', required: true }, { name: 'category', label: 'Categoria', type: 'text', required: true, options: opt('Feijoada', 'Churrasco', 'Carnes', 'Peixe', 'Massas', 'Saladas', 'Acompanhamentos', 'Sobremesas', 'Bebidas') }, { name: 'description', label: 'Descrição', type: 'longText' }, { name: 'photo', label: 'Foto', type: 'image' }, { name: 'daily', label: 'Todos os dias', type: 'boolean' },
    ] },
    { name: 'Special', label: 'Especial', requestTerm: ['特别推荐', 'Especial', '周五铁板炖菜'], primaryField: 'title', fields: [
      { name: 'title', label: 'Especial', type: 'text', required: true }, { name: 'badge', label: 'Selo', type: 'text' }, { name: 'weekday', label: 'Dia', type: 'text', options: opt('Sexta-feira', 'Sábado', 'Domingo') }, { name: 'text', label: 'Texto', type: 'longText', required: true }, { name: 'photo', label: 'Foto', type: 'image' },
    ] },
    { name: 'Differential', label: 'Diferencial', requestTerm: ['差异化优势', 'Diferenciais'], primaryField: 'title', fields: [
      { name: 'title', label: 'Diferencial', type: 'text', required: true }, { name: 'icon', label: 'Ícone', type: 'text' }, { name: 'description', label: 'Descrição', type: 'longText', required: true },
    ] },
    { name: 'Section', label: 'Nossa história', requestTerm: ['品牌故事', '我们的故事', '自助服务', 'Nossa História', 'Self-Service'], primaryField: 'title', fields: [
      { name: 'title', label: 'Título', type: 'text', required: true }, { name: 'kind', label: 'Bloco', type: 'text', options: opt('Nossa História', 'Self-Service', 'Convite') }, { name: 'body', label: 'Texto', type: 'longText', required: true }, { name: 'photo', label: 'Foto', type: 'image' },
    ] },
    { name: 'GalleryPhoto', label: 'Foto da galeria', requestTerm: ['画廊', 'Galeria', '美食画廊'], primaryField: 'title', fields: [
      { name: 'title', label: 'Foto', type: 'text', required: true }, { name: 'theme', label: 'Tema', type: 'text', required: true, options: opt(...THEMES) }, { name: 'photo', label: 'Imagem', type: 'image', required: true },
    ] },
    { name: 'Testimonial', label: 'Depoimento', requestTerm: ['顾客评价', 'Depoimentos'], primaryField: 'author', fields: [
      { name: 'author', label: 'Cliente', type: 'text', required: true }, { name: 'rating', label: 'Estrelas (1–5)', type: 'number', required: true, validation: { min: 1, max: 5 } }, { name: 'text', label: 'Depoimento', type: 'longText', required: true },
    ] },
    { name: 'Venue', label: 'Informações', requestTerm: ['联系信息', '地址', 'Informações', '地图'], primaryField: 'name', fields: [
      { name: 'name', label: 'Local', type: 'text', required: true }, { name: 'address', label: 'Endereço', type: 'text', required: true }, { name: 'phone', label: 'Telefone', type: 'text' }, { name: 'whatsapp', label: 'WhatsApp', type: 'url' }, { name: 'maps', label: 'Como chegar (Google Maps)', type: 'url' }, { name: 'hours', label: 'Horário', type: 'text' }, { name: 'tagline', label: 'Descrição', type: 'text' }, { name: 'geometry', label: 'Posição (GeoJSON)', type: 'text' }, { name: 'photo', label: 'Foto', type: 'image' },
    ] },
  ],
  roles: { defaultRole: 'visitor', roles: { visitor: { label: 'Visitante', entities: { Dish: { read: true }, Special: { read: true }, Differential: { read: true }, Section: { read: true }, GalleryPhoto: { read: true }, Testimonial: { read: true }, Venue: { read: true } } }, admin: { label: 'Administração', access: '*' } } },
  evalAccess: { scope: 'elevated', passcode: 'EvalOnly!2026', accounts: [{ identifier: 'admin@garotadovilar.test', role: 'admin' }] },
  roleLandingViews: { visitor: 'home', admin: 'dishes' },
  support: { notice: 'Av. Automóvel Clube, 1263 · Vilar dos Teles, São João de Meriti – RJ · (21) 97995-4701 · Self-service sem balança, todos os dias', feedback: { label: 'Peça informações pelo WhatsApp', url: 'https://wa.me/5521979954701?text=Ol%C3%A1%2C%20quero%20informa%C3%A7%C3%B5es' } },
  views: [
    { id: 'home', type: 'Dashboard', title: 'Início', requestTerm: ['Hero', '首屏'], entities: ['Special', 'Differential', 'Section', 'GalleryPhoto', 'Testimonial', 'Venue'],
      landing: { entity: 'Dish', ctaLabel: 'Ver Cardápio', browseView: 'menu', collections: [
        { id: 'especial', entity: 'Special', title: 'Especial de Sexta-feira', limit: 2 },
        { id: 'diferenciais', entity: 'Differential', title: 'Diferenciais', limit: 6 },
        { id: 'historia', entity: 'Section', title: 'Nossa História', limit: 3 },
        { id: 'galeria', entity: 'GalleryPhoto', title: 'Galeria', limit: 8 },
        { id: 'depoimentos', entity: 'Testimonial', title: 'Depoimentos', sortField: 'rating', direction: 'desc', limit: 4 },
        { id: 'informacoes', entity: 'Venue', title: 'Informações · Como chegar', limit: 2 } ] } },
    { id: 'menu', type: 'GalleryView', title: 'Cardápio', requestTerm: ['Ver Cardápio', '菜单'], entity: 'Dish', columns: ['photo', 'name', 'category', 'description', 'daily'], filterFields: ['category'] },
    { id: 'gallery', type: 'GalleryView', title: 'Galeria', requestTerm: '画廊', entity: 'GalleryPhoto', columns: ['photo', 'title', 'theme'], filterFields: ['theme'] },
    { id: 'testimonials', type: 'GalleryView', title: 'Depoimentos', entity: 'Testimonial', columns: ['author', 'rating', 'text'] },
    { id: 'contact', type: 'Map', title: 'Como Chegar', requestTerm: ['Como Chegar', '联系信息', 'Google Maps'], entities: ['Venue'], map: { geometryField: 'geometry', labelField: 'name', styleUrl: 'https://tiles.openfreemap.org/styles/liberty' } },
    { id: 'dishes', type: 'EntityList', title: 'Gerenciar cardápio', entity: 'Dish', actions: ['create', 'update', 'delete'], columns: ['photo', 'name', 'category', 'daily'] },
    { id: 'photos', type: 'EntityList', title: 'Gerenciar galeria', entity: 'GalleryPhoto', actions: ['create', 'update', 'delete'], columns: ['photo', 'title', 'theme'] },
    { id: 'testimonials-admin', type: 'EntityList', title: 'Gerenciar depoimentos', entity: 'Testimonial', actions: ['create', 'update', 'delete'], columns: ['author', 'rating', 'text'] },
    { id: 'specials', type: 'EntityList', title: 'Gerenciar especiais', entity: 'Special', actions: ['create', 'update', 'delete'], columns: ['photo', 'title', 'weekday', 'badge'] },
    { id: 'sections', type: 'EntityList', title: 'Gerenciar textos', entity: 'Section', actions: ['create', 'update', 'delete'], columns: ['photo', 'title', 'kind'] },
    { id: 'differentials', type: 'EntityList', title: 'Gerenciar diferenciais', entity: 'Differential', actions: ['create', 'update', 'delete'], columns: ['icon', 'title', 'description'] },
    { id: 'venues', type: 'EntityList', title: 'Gerenciar informações', entity: 'Venue', actions: ['create', 'update', 'delete'], columns: ['name', 'address', 'phone', 'whatsapp', 'maps', 'hours'] },
  ],
  navigation: [
    { label: 'Início', view: 'home' }, { label: 'Ver Cardápio', view: 'menu' }, { label: 'Galeria', view: 'gallery' }, { label: 'Depoimentos', view: 'testimonials' }, { label: 'Como Chegar', view: 'contact' },
    { label: 'Cardápio', view: 'dishes', group: 'Administração', roles: ['admin'] }, { label: 'Galeria (admin)', view: 'photos', group: 'Administração', roles: ['admin'] }, { label: 'Depoimentos (admin)', view: 'testimonials-admin', group: 'Administração', roles: ['admin'] }, { label: 'Especiais', view: 'specials', group: 'Administração', roles: ['admin'] }, { label: 'Textos', view: 'sections', group: 'Administração', roles: ['admin'] }, { label: 'Diferenciais', view: 'differentials', group: 'Administração', roles: ['admin'] }, { label: 'Informações', view: 'venues', group: 'Administração', roles: ['admin'] },
  ],
};
process.stdout.write(JSON.stringify(payload, null, 1));
