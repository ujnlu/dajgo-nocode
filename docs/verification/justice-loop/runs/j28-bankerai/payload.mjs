const opt = (...values) => values.map(value => ({ value }));
const TYPES = ['Kâr payı', 'Faiz', 'Konut', 'Taşıt', 'İş yeri'];
const payload = {
  name: 'BankerAi', subtitle: 'Türk bankacılığı için hesaplama ve teklif aracı: güncel oranlar, manuel oran, masraf kalemleri ve PDF teklif.', audience: 'tob', locale: 'tr-TR', currency: 'TRY',
  visualSystem: { colorTokens: [{ token: 'canvas', value: '#0b1220' }, { token: 'surface', value: '#151d2e' }, { token: 'text', value: '#e6edf7' }, { token: 'accent', value: '#2f9e6e' }, { token: 'border', value: '#28324a' }], typography: [{ role: 'display', family: 'Inter, system-ui, sans-serif' }, { role: 'body', family: 'Inter, system-ui, sans-serif' }, { role: 'utility', family: 'JetBrains Mono, ui-monospace, monospace' }], density: 'compact', radius: 'medium' },
  entities: [
    { name: 'Rate', label: 'Güncel oran', requestTerm: ['当前费率', '费率'], primaryField: 'name', fields: [
      { name: 'name', label: 'Oran', type: 'text', required: true },
      { name: 'calcType', label: 'Hesaplama türü', type: 'text', required: true, options: opt(...TYPES) },
      { name: 'bank', label: 'Banka', type: 'text' },
      { name: 'monthlyRatePct', label: 'Aylık oran (%)', type: 'number', required: true, validation: { min: 0, max: 20 } },
      { name: 'maxTerm', label: 'Azami vade (ay)', type: 'number', validation: { min: 1, max: 360 } },
      { name: 'updatedOn', label: 'Güncelleme', type: 'date' },
    ] },
    { name: 'NewsItem', label: 'Haber', requestTerm: ['新闻', '资讯', '银行业动态'], primaryField: 'title', fields: [
      { name: 'title', label: 'Başlık', type: 'text', required: true },
      { name: 'source', label: 'Kaynak', type: 'text' },
      { name: 'publishedOn', label: 'Tarih', type: 'date', required: true },
      { name: 'summary', label: 'Özet', type: 'longText', required: true },
      { name: 'link', label: 'Bağlantı', type: 'url' },
      { name: 'photo', label: 'Görsel', type: 'image' },
    ] },
    { name: 'Quote', label: 'Teklif', requestTerm: ['报价单', '报价'], primaryField: 'code', fields: [
      { name: 'code', label: 'Teklif no', type: 'text', sourceType: 'autonumber', autonumberFormat: { prefix: 'TKF-', padding: 5 } },
      { name: 'customer', label: 'Müşteri', type: 'text', required: true },
      { name: 'calcType', label: 'Hesaplama türü', type: 'text', required: true, options: opt(...TYPES) },
      { name: 'principal', label: 'Anapara', type: 'currency', required: true, validation: { min: 0 } },
      { name: 'termMonths', label: 'Vade (ay)', type: 'number', required: true, validation: { min: 1, max: 360 } },
      { name: 'monthlyRatePct', label: 'Aylık oran (%)', type: 'number', required: true, validation: { min: 0, max: 20 } },
      { name: 'rateSource', label: 'Oran kaynağı', type: 'text', options: opt('Güncel oran', 'Manuel oran') },
      { name: 'fees', label: 'Masraf kalemleri', type: 'longText' },
      { name: 'feeTotal', label: 'Masraf toplamı', type: 'currency' },
      { name: 'monthlyPayment', label: 'Aylık taksit', type: 'currency' },
      // 月供由页面按等额本息算出（formula 只有四则运算，算不了幂），总额与月供、期数、masraf 的关系是四则的：交给契约算。
      { name: 'totalPayment', label: 'Toplam geri ödeme', type: 'currency', derived: true, formula: 'monthlyPayment * termMonths + feeTotal' },
      { name: 'logo', label: 'Logo', type: 'image' },
      { name: 'pdf', label: 'PDF teklif', type: 'file' },
      { name: 'createdOn', label: 'Tarih', type: 'datetime' },
    ] },
  ],
  roles: { defaultRole: 'banker', roles: { banker: { label: 'Bankacı', entities: { Rate: { read: true }, NewsItem: { read: true }, Quote: { read: true, create: true, update: true, delete: true } } }, admin: { label: 'Yönetim', access: '*' } } },
  evalAccess: { passcode: 'EvalOnly!2026', accounts: [{ identifier: 'eval.role1@example.test', role: 'banker' }, { identifier: 'yonetim@bankerai.test', role: 'admin' }] },
  roleLandingViews: { banker: 'dashboard', admin: 'dashboard' },
  support: { notice: 'Tasarım: @mcytasarimhizmetleri · @mevlutcanyazici' },
  views: [
    { id: 'dashboard', type: 'Dashboard', title: 'Hesaplama ve teklif', requestTerm: ['计算器', '计算/报价页面'], entities: ['Rate', 'Quote'] },
    { id: 'news', type: 'GalleryView', title: 'Bankacılık haberleri', requestTerm: ['新闻', '新闻列表'], entity: 'NewsItem', columns: ['photo', 'title', 'source', 'publishedOn', 'summary', 'link'], filterFields: ['source'] },
    { id: 'quotes', type: 'EntityList', title: 'Teklifler', requestTerm: '报价单', entity: 'Quote', actions: ['create', 'update', 'delete'], columns: ['code', 'customer', 'calcType', 'principal', 'termMonths', 'monthlyRatePct', 'feeTotal', 'monthlyPayment', 'totalPayment', 'pdf', 'createdOn'], filterFields: ['calcType', 'rateSource'] },
    { id: 'rates', type: 'EntityList', title: 'Güncel oranlar', requestTerm: '当前费率', entity: 'Rate', actions: ['create', 'update', 'delete'], columns: ['name', 'calcType', 'bank', 'monthlyRatePct', 'maxTerm', 'updatedOn'], filterFields: ['calcType', 'bank'] },
    { id: 'news-admin', type: 'EntityList', title: 'Haber yönetimi', entity: 'NewsItem', actions: ['create', 'update', 'delete'], columns: ['title', 'source', 'publishedOn'] },
  ],
  navigation: [{ label: 'Hesaplama', view: 'dashboard' }, { label: 'Haberler', view: 'news' }, { label: 'Teklifler', view: 'quotes' }, { label: 'Güncel oranlar', view: 'rates' }, { label: 'Haber yönetimi', view: 'news-admin', roles: ['admin'] }],
};
process.stdout.write(JSON.stringify(payload, null, 1));
