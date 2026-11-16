import fs from 'node:fs';
const p = process.argv[2] || '/tmp/j28/app/generated-app/industry/fixture-plan.json';
const plan = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : { entities: [] };
plan.entities ??= [];
const E = n => { let e = plan.entities.find(x => x.entity === n); if (!e) { e = { entity: n }; plan.entities.push(e); } return e; };
const set = (n, identityField, records) => Object.assign(E(n), { identityField, stateField: null, expectedStates: [], mode: 'initial-data', records });
const url = id => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=800&q=60`;
const shots = ['photo-1554224155-6726b3ff858f', 'photo-1526304640581-d334cdbbf45e', 'photo-1560520653-9e0e4c89eb11', 'photo-1601597111158-2fceff292cdc', 'photo-1611974789855-9c2a0a7236a3', 'photo-1454165804606-c3d57bc86b40'];
set('Rate', 'name', [
  { name: 'Konut kredisi · Ziraat', calcType: 'Konut', bank: 'Ziraat Bankası', monthlyRatePct: 2.19, maxTerm: 120, updatedOn: '2026-09-01' },
  { name: 'Konut kredisi · Vakıfbank', calcType: 'Konut', bank: 'Vakıfbank', monthlyRatePct: 2.34, maxTerm: 120, updatedOn: '2026-09-02' },
  { name: 'Taşıt kredisi · Garanti', calcType: 'Taşıt', bank: 'Garanti BBVA', monthlyRatePct: 3.09, maxTerm: 48, updatedOn: '2026-09-03' },
  { name: 'İhtiyaç · İş Bankası', calcType: 'Faiz', bank: 'İş Bankası', monthlyRatePct: 4.29, maxTerm: 36, updatedOn: '2026-09-03' },
  { name: 'Kâr payı · Kuveyt Türk', calcType: 'Kâr payı', bank: 'Kuveyt Türk', monthlyRatePct: 2.89, maxTerm: 60, updatedOn: '2026-09-04' },
  { name: 'İş yeri kredisi · Halkbank', calcType: 'İş yeri', bank: 'Halkbank', monthlyRatePct: 2.75, maxTerm: 84, updatedOn: '2026-09-04' },
]);
set('NewsItem', 'title', [
  ['TCMB politika faizini sabit tuttu', 'AA', '2026-09-04', 'Merkez Bankası, eylül toplantısında politika faizini değiştirmedi; bankacılık sektöründe kredi fiyatlamalarının kısa vadede sabit kalması bekleniyor.'],
  ['Konut kredisi faizlerinde kademeli gerileme', 'Dünya', '2026-09-03', 'Kamu bankalarının konut kredisi oranlarını indirmesiyle sektör ortalaması aylık %2,20 seviyesine geriledi.'],
  ['Katılım bankacılığında kâr payı rekabeti', 'Ekonomim', '2026-09-02', 'Katılım bankaları yeni dönemde kâr payı oranlarını revize etti; taşıt ve iş yeri finansmanında rekabet arttı.'],
  ['BDDK\'dan kredi tahsis ücretlerine düzenleme', 'Reuters', '2026-09-01', 'Düzenleme, tahsis ücreti ve sigorta kalemlerinin müşteriye ayrı ayrı gösterilmesini zorunlu kılıyor.'],
  ['Dijital bankacılıkta işlem hacmi arttı', 'Bloomberg HT', '2026-08-30', 'Mobil kanallardan yapılan kredi başvuruları yıllık bazda yüzde 38 arttı.'],
  ['Ticari kredilerde vade uzuyor', 'Anadolu', '2026-08-28', 'İş yeri kredilerinde ortalama vade 84 aya çıkarken, bankalar teminat koşullarını sadeleştirdi.'],
].map(([title, source, publishedOn, summary], i) => ({ title, source, publishedOn, summary, link: `https://haber.example.test/bankacilik/${i + 1}`, photo: url(shots[i % shots.length]) })));
// 等额本息：A = P·i·(1+i)^n / ((1+i)^n − 1)
const annuity = (principal, monthlyRatePct, term) => { const i = monthlyRatePct / 100; if (i === 0) return principal / term; const g = (1 + i) ** term; return Math.round((principal * i * g / (g - 1)) * 100) / 100; };
const quotes = [
  ['Ahmet Yılmaz', 'Konut', 2500000, 120, 2.19, 'Güncel oran', [['Komisyon', 12500], ['Tahsis ücreti', 7500], ['Hayat sigortası', 9800]]],
  ['Elif Demir', 'Taşıt', 850000, 36, 3.09, 'Güncel oran', [['Komisyon', 4250], ['Kasko', 18500]]],
  ['Mehmet Kaya', 'Kâr payı', 1200000, 60, 2.89, 'Manuel oran', [['Komisyon', 6000], ['Tahsis ücreti', 3600]]],
  ['Zeynep Şahin', 'İş yeri', 3000000, 84, 2.75, 'Güncel oran', [['Komisyon', 15000], ['Ekspertiz', 4200], ['DASK', 2600]]],
  ['Burak Aydın', 'Faiz', 400000, 24, 4.29, 'Manuel oran', [['Komisyon', 2000]]],
];
set('Quote', 'code', quotes.map(([customer, calcType, principal, termMonths, monthlyRatePct, rateSource, fees], i) => {
  const feeTotal = fees.reduce((sum, [, amount]) => sum + amount, 0);
  const monthlyPayment = annuity(principal, monthlyRatePct, termMonths);
  // 每份teklif的şube logosu：自定义标志本来就是用户放上去的，演示数据每条给一个不同的占位标志。
  const brands = [['Ziraat Şube', '#123a2b', '#7ee2b8'], ['Garanti Şube', '#0d2b4a', '#7ec8f2'], ['Kuveyt Türk', '#2b1330', '#d7a6f2'], ['Halkbank Şube', '#3a2312', '#f2c88a'], ['İş Bankası Şube', '#12233a', '#8ab6f2']];
  const [brandName, brandBg, brandInk] = brands[i % brands.length];
  const logo = 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="180" height="48"><rect width="180" height="48" rx="8" fill="${brandBg}"/><text x="14" y="31" font-family="Helvetica" font-size="16" fill="${brandInk}">${brandName}</text><circle cx="162" cy="24" r="8" fill="${brandInk}"/></svg>`).toString('base64');
  return { code: `TKF-${String(10001 + i).padStart(5, '0')}`, customer, calcType, principal, termMonths, monthlyRatePct, rateSource, logo,
    fees: fees.map(([label, amount]) => `${label}: ${amount.toLocaleString('tr-TR')} TL`).join('\n'), feeTotal, monthlyPayment,
    createdOn: `2026-09-0${i + 1}T09:${String(10 + i * 7).padStart(2, '0')}:00.000Z` };
}));
plan.pendingEntityNames = [];
fs.writeFileSync(p, JSON.stringify(plan, null, 2));
console.log('plan written', plan.entities.map(e => e.entity + ':' + e.records.length).join(' '));
