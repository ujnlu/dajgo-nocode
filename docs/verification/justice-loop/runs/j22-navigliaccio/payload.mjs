const opt = (...values) => values.map(value => ({ value }));
const payload = {
  name: 'Il Navigliaccio', subtitle: 'Il sapore autentico della Toscana — tradizione, carne selezionata e sapori autentici nel cuore di Binasco.', audience: 'toc', locale: 'it-IT', currency: 'EUR',
  visualSystem: { colorTokens: [{ token: 'canvas', value: '#F8F4EE' }, { token: 'surface', value: '#FFFFFF' }, { token: 'text', value: '#222222' }, { token: 'accent', value: '#6E1F27' }, { token: 'border', value: '#EFE3D1' }], typography: [{ role: 'display', family: 'Playfair Display, Georgia, serif' }, { role: 'body', family: 'Inter, system-ui, sans-serif' }, { role: 'utility', family: 'JetBrains Mono, ui-monospace, monospace' }], density: 'spacious', radius: 'soft' },
  entities: [
    { name: 'Dish', label: 'Piatto', requestTerm: ['菜品', '菜单', '特色菜'], primaryField: 'name', fields: [
      { name: 'name', label: 'Piatto', type: 'text', required: true }, { name: 'category', label: 'Categoria', type: 'text', required: true, options: opt('Antipasti', 'Primi', 'Carni', 'Dolci', 'Vini') },
      { name: 'description', label: 'Descrizione', type: 'longText' }, { name: 'photo', label: 'Foto', type: 'image' }, { name: 'featured', label: 'Specialità della casa', type: 'boolean' },
    ] },
    { name: 'Highlight', label: 'Esperienza', requestTerm: ['体验', '品牌价值观'], primaryField: 'title', fields: [
      { name: 'title', label: 'Esperienza', type: 'text', required: true }, { name: 'description', label: 'Descrizione', type: 'longText', required: true }, { name: 'icon', label: 'Icona', type: 'text' },
    ] },
    { name: 'GalleryPhoto', label: 'Foto della galleria', requestTerm: ['图片画廊', '画廊'], primaryField: 'title', fields: [
      { name: 'title', label: 'Titolo', type: 'text', required: true }, { name: 'category', label: 'Categoria', type: 'text', required: true, options: opt('Piatti', 'Carne', 'Sala', 'Vini', 'Dolci', 'Atmosfera') }, { name: 'photo', label: 'Foto', type: 'image', required: true },
    ] },
    { name: 'Review', label: 'Recensione', requestTerm: ['评论', '顾客评论'], primaryField: 'author', fields: [
      { name: 'author', label: 'Autore', type: 'text', required: true }, { name: 'rating', label: 'Valutazione (1–5)', type: 'number', required: true, validation: { min: 1, max: 5 } }, { name: 'text', label: 'Recensione', type: 'longText', required: true }, { name: 'source', label: 'Fonte', type: 'text', options: opt('Google', 'TripAdvisor', 'TheFork') }, { name: 'date', label: 'Data', type: 'date' },
    ] },
    { name: 'Reservation', label: 'Prenotazione', requestTerm: ['预订', '预订入口'], primaryField: 'name', primaryFieldRepeats: true, fields: [
      { name: 'name', label: 'Nome', type: 'text', required: true }, { name: 'phone', label: 'Telefono', type: 'text', required: true }, { name: 'date', label: 'Data', type: 'date', required: true }, { name: 'time', label: 'Orario', type: 'text', required: true, options: opt('12:30', '13:00', '19:30', '20:00', '20:30', '21:00') }, { name: 'guests', label: 'Persone', type: 'number', required: true, validation: { min: 1, max: 20 } }, { name: 'notes', label: 'Note (allergie, occasioni)', type: 'longText' },
      { name: 'status', label: 'Stato', type: 'status', options: [{ value: 'Richiesta', category: 'neutral' }, { value: 'Confermata', category: 'positive' }, { value: 'Annullata', category: 'negative' }], transitions: [{ from: 'Richiesta', to: 'Confermata', label: 'Conferma' }, { from: 'Richiesta', to: 'Annullata', label: 'Annulla' }, { from: 'Confermata', to: 'Annullata', label: 'Annulla' }] },
    ] },
    { name: 'Venue', label: 'Sede', requestTerm: ['餐厅', '联系信息', '地址'], primaryField: 'name', fields: [
      { name: 'name', label: 'Sede', type: 'text', required: true }, { name: 'address', label: 'Indirizzo', type: 'text', required: true }, { name: 'phone', label: 'Telefono', type: 'text' }, { name: 'website', label: 'Sito ufficiale', type: 'url' }, { name: 'hours', label: 'Orari', type: 'text' }, { name: 'priceRange', label: 'Fascia di prezzo', type: 'text' }, { name: 'rating', label: 'Valutazione media', type: 'number', validation: { min: 0, max: 5 } }, { name: 'reviewCount', label: 'Recensioni', type: 'number' }, { name: 'geometry', label: 'Posizione (GeoJSON)', type: 'text' }, { name: 'photo', label: 'Foto', type: 'image' },
    ] },
  ],
  roles: { defaultRole: 'visitor', roles: {
    visitor: { label: 'Ospite', entities: { Dish: { read: true }, Highlight: { read: true }, GalleryPhoto: { read: true }, Review: { read: true }, Venue: { read: true }, Reservation: { create: true } } },
    admin: { label: 'Gestione', entities: { Dish: { read: true, create: true, update: true, delete: true }, Highlight: { read: true, create: true, update: true, delete: true }, GalleryPhoto: { read: true, create: true, update: true, delete: true }, Review: { read: true, create: true, update: true, delete: true }, Venue: { read: true, create: true, update: true, delete: true }, Reservation: { read: true, create: true, update: true, delete: true, transitions: true } } },
  } },
  evalAccess: { scope: 'elevated', passcode: 'EvalOnly!2026', accounts: [{ identifier: 'gestione@ilnavigliaccio.test', role: 'admin' }] },
  roleLandingViews: { visitor: 'home', admin: 'reservations' },
  queries: [
    { id: 'specialties', label: 'Specialità della casa', source: 'Dish', where: 'record.featured == true' },
    { id: 'pending-reservations', label: 'Prenotazioni da confermare', source: 'Reservation', where: 'record.status == "Richiesta"' },
  ],
  support: { notice: '★ 4,6 · 390+ recensioni · Via Giuseppe Garibaldi 5, 20082 Binasco (MI) · Tel. 02 9009 6162 · 40–50 € a persona' },
  views: [
    { id: 'home', type: 'Dashboard', title: 'Home', requestTerm: ['首页', 'Hero'], entities: ['Dish', 'Highlight', 'GalleryPhoto', 'Review', 'Venue'],
      landing: { entity: 'Reservation', ctaLabel: 'Prenota un Tavolo', browseView: 'menu', collections: [
        { id: 'specialita', entity: 'Dish', title: 'Specialità della casa', sortField: 'featured', direction: 'desc', limit: 8 },
        { id: 'esperienza', entity: 'Highlight', title: "L'esperienza", limit: 3 },
        { id: 'galleria', entity: 'GalleryPhoto', title: 'Galleria', limit: 6 },
        { id: 'recensioni', entity: 'Review', title: 'Dicono di noi · ★ 4,6 · 390+ recensioni', sortField: 'rating', direction: 'desc', limit: 3 },
        { id: 'contatti', entity: 'Venue', title: 'Contatti', limit: 2 } ] } },
    { id: 'menu', type: 'GalleryView', title: 'Menù', requestTerm: ['菜单页', '菜单'], entity: 'Dish', columns: ['photo', 'name', 'category', 'description'], filterFields: ['category'] },
    { id: 'specialties', type: 'GalleryView', title: 'Specialità', requestTerm: '特色', entity: 'Dish', query: 'specialties', columns: ['photo', 'name', 'category', 'description'] },
    { id: 'gallery', type: 'GalleryView', title: 'Galleria', requestTerm: '图片画廊', entity: 'GalleryPhoto', columns: ['photo', 'title', 'category'], filterFields: ['category'] },
    { id: 'reviews', type: 'GalleryView', title: 'Recensioni', requestTerm: '评论', entity: 'Review', columns: ['author', 'rating', 'text', 'source', 'date'] },
    { id: 'reserve', type: 'EntityForm', title: 'Prenota un Tavolo', requestTerm: ['预订', 'Prenota'], entity: 'Reservation' },
    { id: 'contact', type: 'Map', title: 'Contatti', requestTerm: ['联系页', '联系', '谷歌地图'], entities: ['Venue'], map: { geometryField: 'geometry', labelField: 'name', styleUrl: 'https://tiles.openfreemap.org/styles/liberty' } },
    { id: 'reservations', type: 'EntityList', title: 'Prenotazioni', entity: 'Reservation', actions: ['create', 'update', 'delete'], columns: ['name', 'phone', 'date', 'time', 'guests', 'notes', 'status'], filterFields: ['status', 'date'] },
    { id: 'dishes', type: 'EntityList', title: 'Gestione piatti', entity: 'Dish', actions: ['create', 'update', 'delete'], columns: ['photo', 'name', 'category', 'featured'] },
    { id: 'photos', type: 'EntityList', title: 'Gestione galleria', entity: 'GalleryPhoto', actions: ['create', 'update', 'delete'], columns: ['photo', 'title', 'category'] },
    { id: 'reviews-admin', type: 'EntityList', title: 'Gestione recensioni', entity: 'Review', actions: ['create', 'update', 'delete'], columns: ['author', 'rating', 'source', 'date'] },
    { id: 'highlights', type: 'EntityList', title: "Gestione esperienza", entity: 'Highlight', actions: ['create', 'update', 'delete'], columns: ['icon', 'title', 'description'] },
    { id: 'venues', type: 'EntityList', title: 'Gestione sedi', entity: 'Venue', actions: ['create', 'update', 'delete'], columns: ['name', 'address', 'phone', 'hours'] },
  ],
  navigation: [
    { label: 'Home', view: 'home' }, { label: 'Menù', view: 'menu' }, { label: 'Specialità', view: 'specialties' }, { label: 'Galleria', view: 'gallery' }, { label: 'Recensioni', view: 'reviews' }, { label: 'Contatti', view: 'contact' }, { label: 'Prenota', view: 'reserve' },
    { label: 'Prenotazioni', view: 'reservations', group: 'Gestione', roles: ['admin'] }, { label: 'Piatti', view: 'dishes', group: 'Gestione', roles: ['admin'] }, { label: 'Galleria (gestione)', view: 'photos', group: 'Gestione', roles: ['admin'] }, { label: 'Recensioni (gestione)', view: 'reviews-admin', group: 'Gestione', roles: ['admin'] }, { label: 'Esperienza', view: 'highlights', group: 'Gestione', roles: ['admin'] }, { label: 'Sedi', view: 'venues', group: 'Gestione', roles: ['admin'] },
  ],
};
process.stdout.write(JSON.stringify(payload, null, 1));
