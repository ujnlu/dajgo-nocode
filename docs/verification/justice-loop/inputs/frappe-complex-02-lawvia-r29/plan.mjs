// Lawvia Pro — elle yazılmış örnek veri. Her bildirilmiş durum en az bir kez, kimlik alanları
// benzersiz, zorunlu alanlar dolu, her avukatın farklı ve erişilebilir bir fotoğrafı.
import fs from 'node:fs';
const PLAN = '/home/ubuntu/lhs/dajago/justice-apps/lawvia-r2/app/generated-app/industry/planning-response.json';
const P = id => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=800&q=60`;

const avukatlar = [
 ['Av. Selin Arslan','Yönetici Avukat','İstanbul Barosu','34-11284','+90 212 344 1801','selin.arslan@lawvia.example','Çalışıyor','1573496359142-b8d87734a5a2'],
 ['Av. Mehmet Doğan','Kıdemli Avukat','İstanbul Barosu','34-14907','+90 212 344 1802','mehmet.dogan@lawvia.example','Çalışıyor','1560250097-0b93528c311a'],
 ['Av. Elif Kaya','Kıdemsiz Avukat','İstanbul Barosu','34-20153','+90 212 344 1803','elif.kaya@lawvia.example','Çalışıyor','1494790108377-be9c29b29330'],
 ['Av. Burak Şahin','Kıdemsiz Avukat','Ankara Barosu','06-9042','+90 312 455 1804','burak.sahin@lawvia.example','İzinde','1500648767791-00dcc994a43e'],
 ['Av. Deniz Yıldırım','Kıdemli Avukat','İzmir Barosu','35-7761','+90 232 466 1805','deniz.yildirim@lawvia.example','Çalışıyor','1544005313-94ddf0286df2'],
 ['Av. Onur Çetin','Stajyer Avukat','İstanbul Barosu','34-25580','+90 212 344 1806','onur.cetin@lawvia.example','Ayrıldı','1519085360753-af0119f7cbe7'],
].map(([ad,unvan,baro,baroSicil,telefon,eposta,durum,pid])=>({ad,foto:P(pid),unvan,baro,baroSicil,telefon,eposta,durum}));

const musteriler = [
 ['Aydın İnşaat Sanayi A.Ş.','Tüzel Kişi','1234567801','+90 212 511 2201','muhasebe@aydininsaat.example','Levent Mah. Büyükdere Cad. No:112 Şişli / İstanbul','2021-03-14','Aktif'],
 ['Karadeniz Lojistik Ltd. Şti.','Tüzel Kişi','1234567802','+90 462 322 2202','finans@karadenizlojistik.example','Liman Cad. No:8 Ortahisar / Trabzon','2022-06-02','Aktif'],
 ['Hatice Demirtaş','Gerçek Kişi','23456789011','+90 532 700 2203','hatice.demirtas@ornek.example','Bahçelievler Mah. 7. Sok. No:12 Ankara','2023-01-19','Aktif'],
 ['Ege Tekstil Kollektif Şirketi','Tüzel Kişi','1234567803','+90 232 488 2204','hukuk@egetekstil.example','Atatürk Organize Sanayi Bölgesi 10038 Sok. No:4 İzmir','2020-09-08','Aktif'],
 ['Mustafa Erdoğmuş','Gerçek Kişi','23456789012','+90 505 611 2205','mustafa.erdogmus@ornek.example','Cumhuriyet Mah. İnönü Cad. No:33 Bursa','2024-02-27','Aktif'],
 ['Bursa Büyükşehir Belediyesi','Kamu Kurumu','1234567804','+90 224 716 2206','hukukmusavirligi@bursa.example','Zafer Mah. Ankara Yolu Cad. No:1 Osmangazi / Bursa','2019-11-05','Aktif'],
 ['Zeynep Aksoy','Gerçek Kişi','23456789013','+90 543 822 2207','zeynep.aksoy@ornek.example','Kültür Mah. 1420 Sok. No:9 Antalya','2025-04-11','Pasif'],
 ['Anadolu Gıda Pazarlama A.Ş.','Tüzel Kişi','1234567805','+90 322 933 2208','idari@anadolugida.example','Yeni Sanayi Sitesi 12. Blok No:6 Adana','2023-08-23','Aktif'],
].map(([ad,tur,vergiNo,telefon,eposta,adres,acilisTarihi,durum])=>({ad,tur,vergiNo,telefon,eposta,adres,acilisTarihi,durum}));

const ikame = [
 ['Av. Gökhan Uysal','Trabzon','Trabzon Barosu','+90 462 340 3301','gokhan.uysal@ornek.example',4500,'Duruşma başına sabit ücret; yol ve konaklama ayrıca fatura edilir.','Anlaşıldı'],
 ['Av. Pınar Aydın','İzmir','İzmir Barosu','+90 232 471 3302','pinar.aydin@ornek.example',3800,'Aylık üç duruşmaya kadar sabit; fazlası duruşma başına ücretlendirilir.','Anlaşıldı'],
 ['Av. Serkan Bulut','Antalya','Antalya Barosu','+90 242 512 3303','serkan.bulut@ornek.example',4200,'Ön inceleme duruşmaları için ücret indirimli uygulanır.','Görüşülüyor'],
 ['Av. Nihal Tekin','Diyarbakır','Diyarbakır Barosu','+90 412 603 3304','nihal.tekin@ornek.example',3600,'Dosya başına aylık raporlama şartıyla anlaşılmıştır.','Anlaşıldı'],
 ['Av. Cem Polat','Erzurum','Erzurum Barosu','+90 442 714 3305','cem.polat@ornek.example',3200,'Anlaşma 2025 yılı sonunda karşılıklı olarak sona erdirildi.','Sona Erdi'],
].map(([ad,sehir,baro,telefon,eposta,anlasilanUcret,notlar,durum])=>({ad,sehir,baro,telefon,eposta,anlasilanUcret,notlar,durum}));

const hesaplar = [
 ['Ana Ofis Hesabı','Türkiye İş Bankası','TR33 0006 1005 1978 6457 8413 26','TRY',185000,'Aktif'],
 ['Müvekkil Emanet Hesabı','Yapı Kredi','TR12 0006 7010 0000 0011 2233 44','TRY',420000,'Aktif'],
 ['Döviz Hesabı','Garanti BBVA','TR64 0006 2000 1230 0006 2998 77','EUR',38000,'Aktif'],
 ['Kapatılan Şube Hesabı','Akbank','TR90 0004 6001 0088 8000 1234 56','TRY',0,'Kapalı'],
].map(([hesapAdi,banka,iban,paraBirimi,acilisBakiyesi,durum])=>({hesapAdi,banka,iban,paraBirimi,acilisBakiyesi,durum}));

const D = n => `DVA-2026-${String(n).padStart(4,'0')}`;
const davalar = [
 [1,'Kat karşılığı inşaat sözleşmesinden kaynaklanan alacak','Aydın İnşaat Sanayi A.Ş.','İstanbul 7. Asliye Ticaret Mahkemesi','7. Asliye Ticaret','2026/418','','Yargılama','Av. Selin Arslan','2026-02-10','Av. Kerem Aydoğdu','+90 212 555 4401','İstanbul 12. Noterliği 2026/03118 sayılı genel vekâletname'],
 [2,'Taşıma sözleşmesine aykırılık nedeniyle tazminat','Karadeniz Lojistik Ltd. Şti.','Trabzon 2. Asliye Ticaret Mahkemesi','2. Asliye Ticaret','2026/207','','Yargılama','Av. Mehmet Doğan','2026-03-22','Av. Fatma Şen','+90 462 555 4402','Trabzon 4. Noterliği 2026/01477 sayılı dava vekâletnamesi'],
 [3,'İşe iade istemli hizmet tespiti','Hatice Demirtaş','Ankara 15. İş Mahkemesi','15. İş Mahkemesi','2026/1132','','İstinaf','Av. Burak Şahin','2025-11-04','Av. Uğur Kılıçoğlu','+90 312 555 4403','Ankara 21. Noterliği 2025/09214 sayılı vekâletname'],
 [4,'Marka hakkına tecavüzün önlenmesi','Ege Tekstil Kollektif Şirketi','İzmir 1. Fikri ve Sınai Haklar Hukuk Mahkemesi','1. FSHHM','2026/86','','Yargılama','Av. Deniz Yıldırım','2026-01-18','Av. Sinem Tanrıverdi','+90 232 555 4404','İzmir 9. Noterliği 2026/00612 sayılı vekâletname'],
 [5,'Trafik kazasından kaynaklanan maddi tazminat','Mustafa Erdoğmuş','Bursa 4. Asliye Hukuk Mahkemesi','4. Asliye Hukuk','2026/954','2026/311','Karar','Av. Mehmet Doğan','2025-09-30','Av. Rıza Öztürk','+90 224 555 4405','Bursa 6. Noterliği 2025/07733 sayılı vekâletname'],
 [6,'Kamulaştırmasız el atma bedelinin tahsili','Bursa Büyükşehir Belediyesi','Bursa 2. İdare Mahkemesi','2. İdare Mahkemesi','2026/275','','Yargıtay','Av. Selin Arslan','2025-05-14','Av. Hakan Yavuz','+90 224 555 4406','Bursa Büyükşehir Belediyesi 2025/44 sayılı temsil yetki belgesi'],
 [7,'Kira bedelinin uyarlanması','Zeynep Aksoy','Antalya 3. Sulh Hukuk Mahkemesi','3. Sulh Hukuk','2026/612','2026/489','Kapandı','Av. Elif Kaya','2025-07-21','Av. Melis Sarı','+90 242 555 4407','Antalya 11. Noterliği 2025/05128 sayılı vekâletname'],
 [8,'Haksız rekabetin tespiti ve men’i','Anadolu Gıda Pazarlama A.Ş.','Adana 1. Asliye Ticaret Mahkemesi','1. Asliye Ticaret','2026/143','','Dava Açılışı','Av. Elif Kaya','2026-08-26','Av. Barış Ekinci','+90 322 555 4408','Adana 3. Noterliği 2026/02890 sayılı vekâletname'],
 [9,'Ödeme emrine itiraz ve borca itiraz','Aydın İnşaat Sanayi A.Ş.','İstanbul 12. İcra Hukuk Mahkemesi','12. İcra Hukuk','2026/501','','Dava Açılışı','Av. Deniz Yıldırım','2026-08-30','Av. Tolga Bayram','+90 212 555 4409','İstanbul 12. Noterliği 2026/03118 sayılı genel vekâletname'],
 [10,'İş kazası nedeniyle destekten yoksun kalma tazminatı','Hatice Demirtaş','Ankara 9. İş Mahkemesi','9. İş Mahkemesi','2026/778','','Yargılama','Av. Selin Arslan','2026-04-06','Av. Ayla Korkmaz','+90 312 555 4410','Ankara 21. Noterliği 2025/09214 sayılı vekâletname'],
].map(([n,konu,musteri,mahkeme,birim,esasNo,kararNo,asama,sorumluAvukat,acilisTarihi,karsiTarafAvukati,karsiAvukatTelefon,vekaletBilgisi])=>{
  const r={dosyaNo:D(n),konu,musteri,mahkeme,birim,esasNo,vekaletBilgisi,karsiTarafAvukati,karsiAvukatTelefon,sorumluAvukat,acilisTarihi,asama};
  if(kararNo) r.kararNo=kararNo;
  if(asama==='İstinaf'||asama==='Yargıtay') r.redNedeni='İlk derece mahkemesi kararına karşı süresinde kanun yoluna başvurulmuştur.';
  if(n===2) r.ikameAvukat='Av. Gökhan Uysal';
  if(n===4) r.ikameAvukat='Av. Pınar Aydın';
  if(n===7) r.ikameAvukat='Av. Serkan Bulut';
  return r;});

const taraflar=[];
const T=(ad,dava,rol,sira,kimlikNo,telefon,vekili,adres)=>taraflar.push({ad,dava,rol,sira,kimlikNo,telefon,vekili,adres});
T('Aydın İnşaat Sanayi A.Ş.',D(1),'Davacı',1,'1234567801','+90 212 511 2201','Av. Selin Arslan','Levent Mah. Büyükdere Cad. No:112 Şişli / İstanbul');
T('Aydın Yapı Denetim Ltd. Şti.',D(1),'Davacı',2,'1234567806','+90 212 511 2210','Av. Selin Arslan','Levent Mah. Büyükdere Cad. No:114 Şişli / İstanbul');
T('Marmara Konut Yatırım A.Ş.',D(1),'Davalı',1,'1234567807','+90 216 400 5501','Av. Kerem Aydoğdu','Bostancı Mah. Bağdat Cad. No:501 Kadıköy / İstanbul');
T('Marmara Gayrimenkul Geliştirme A.Ş.',D(1),'Davalı',2,'1234567808','+90 216 400 5502','Av. Kerem Aydoğdu','Bostancı Mah. Bağdat Cad. No:503 Kadıköy / İstanbul');
T('Karadeniz Lojistik Ltd. Şti.',D(2),'Davacı',1,'1234567802','+90 462 322 2202','Av. Mehmet Doğan','Liman Cad. No:8 Ortahisar / Trabzon');
T('Doğu Nakliyat Ticaret Ltd. Şti.',D(2),'Davalı',1,'1234567809','+90 462 322 5503','Av. Fatma Şen','Sanayi Mah. 3. Cad. No:22 Ortahisar / Trabzon');
T('Kuzey Sigorta A.Ş.',D(2),'Davalı',2,'1234567810','+90 212 400 5504','Av. Fatma Şen','Maslak Mah. Büyükdere Cad. No:245 Sarıyer / İstanbul');
T('Hatice Demirtaş',D(3),'Davacı',1,'23456789011','+90 532 700 2203','Av. Burak Şahin','Bahçelievler Mah. 7. Sok. No:12 Ankara');
T('Başkent Temizlik Hizmetleri Ltd. Şti.',D(3),'Davalı',1,'1234567811','+90 312 455 5505','Av. Uğur Kılıçoğlu','Ostim Mah. 1234. Sok. No:7 Yenimahalle / Ankara');
T('Sosyal Güvenlik Kurumu Ankara İl Müdürlüğü',D(3),'Davalı',2,'1234567812','+90 312 455 5506','Av. Uğur Kılıçoğlu','Ziyabey Cad. No:6 Çankaya / Ankara');
T('Ege Tekstil Kollektif Şirketi',D(4),'Davacı',1,'1234567803','+90 232 488 2204','Av. Deniz Yıldırım','Atatürk Organize Sanayi Bölgesi 10038 Sok. No:4 İzmir');
T('Batı Moda Konfeksiyon Ltd. Şti.',D(4),'Davalı',1,'1234567813','+90 232 488 5507','Av. Sinem Tanrıverdi','Çınarlı Mah. 1444 Sok. No:18 Konak / İzmir');
T('Bornova Tekstil Pazarlama A.Ş.',D(4),'Davalı',2,'1234567814','+90 232 488 5508','Av. Sinem Tanrıverdi','Kazımdirik Mah. 372 Sok. No:5 Bornova / İzmir');
T('Mustafa Erdoğmuş',D(5),'Davacı',1,'23456789012','+90 505 611 2205','Av. Mehmet Doğan','Cumhuriyet Mah. İnönü Cad. No:33 Bursa');
T('Sinem Erdoğmuş',D(5),'Davacı',2,'23456789014','+90 505 611 2211','Av. Mehmet Doğan','Cumhuriyet Mah. İnönü Cad. No:33 Bursa');
T('Uludağ Turizm Taşımacılık A.Ş.',D(5),'Davalı',1,'1234567815','+90 224 716 5509','Av. Rıza Öztürk','Panayır Mah. Yeni Yalova Yolu No:400 Osmangazi / Bursa');
T('Bursa Büyükşehir Belediyesi',D(6),'Davacı',1,'1234567804','+90 224 716 2206','Av. Selin Arslan','Zafer Mah. Ankara Yolu Cad. No:1 Osmangazi / Bursa');
T('Nilüfer Arsa Yatırım Ltd. Şti.',D(6),'Davalı',1,'1234567816','+90 224 716 5510','Av. Hakan Yavuz','Ertuğrul Mah. Kırım Cad. No:26 Nilüfer / Bursa');
T('Zeynep Aksoy',D(7),'Davacı',1,'23456789013','+90 543 822 2207','Av. Elif Kaya','Kültür Mah. 1420 Sok. No:9 Antalya');
T('Akdeniz Gayrimenkul Kiralama Ltd. Şti.',D(7),'Davalı',1,'1234567817','+90 242 512 5511','Av. Melis Sarı','Fener Mah. Özgürlük Bulvarı No:88 Muratpaşa / Antalya');
T('Anadolu Gıda Pazarlama A.Ş.',D(8),'Davacı',1,'1234567805','+90 322 933 2208','Av. Elif Kaya','Yeni Sanayi Sitesi 12. Blok No:6 Adana');
T('Çukurova Gıda Dağıtım Ltd. Şti.',D(8),'Davalı',1,'1234567818','+90 322 933 5512','Av. Barış Ekinci','Karasoku Mah. Abidinpaşa Cad. No:41 Seyhan / Adana');
T('Aydın İnşaat Sanayi A.Ş.',D(9),'Davacı',1,'1234567801','+90 212 511 2201','Av. Deniz Yıldırım','Levent Mah. Büyükdere Cad. No:112 Şişli / İstanbul');
T('Boğaziçi Yapı Malzemeleri Ltd. Şti.',D(9),'Davalı',1,'1234567819','+90 212 511 5513','Av. Tolga Bayram','İkitelli OSB Mah. Giyim Sanatkârları Sit. 3. Blok No:12 Başakşehir / İstanbul');
T('Hatice Demirtaş',D(10),'Davacı',1,'23456789011','+90 532 700 2203','Av. Selin Arslan','Bahçelievler Mah. 7. Sok. No:12 Ankara');
T('Anadolu Metal Sanayi A.Ş.',D(10),'Davalı',1,'1234567820','+90 312 455 5514','Av. Ayla Korkmaz','İvedik OSB Mah. 1122. Cad. No:34 Yenimahalle / Ankara');
T('Ankara İş Sağlığı Denetim Ltd. Şti.',D(10),'Müdahil',1,'1234567821','+90 312 455 5515','Av. Ayla Korkmaz','Balgat Mah. Ceyhun Atuf Kansu Cad. No:100 Çankaya / Ankara');

const durusmalar = [
 ['DVA-2026-0001 ön inceleme duruşması',D(1),'2026-09-11T09:30:00.000Z','İstanbul 7. Asliye Ticaret Mahkemesi','Salon 3','Ön İnceleme','Av. Selin Arslan','Planlandı','Bilirkişi raporuna karşı beyanlar sunulacak.'],
 ['DVA-2026-0002 tahkikat duruşması',D(2),'2026-09-17T10:00:00.000Z','Trabzon 2. Asliye Ticaret Mahkemesi','Salon 1','Tahkikat','Av. Mehmet Doğan','Planlandı','Muhabir avukat Av. Gökhan Uysal katılacaktır.'],
 ['DVA-2026-0003 istinaf duruşması',D(3),'2026-09-24T11:00:00.000Z','Ankara Bölge Adliye Mahkemesi 8. Hukuk Dairesi','Salon 2','İstinaf Duruşması','Av. Burak Şahin','Planlandı','İstinaf dilekçesindeki hukuki sebepler sözlü olarak açıklanacaktır.'],
 ['DVA-2026-0004 tahkikat duruşması',D(4),'2026-09-29T14:00:00.000Z','İzmir 1. Fikri ve Sınai Haklar Hukuk Mahkemesi','Salon 4','Tahkikat','Av. Deniz Yıldırım','Planlandı','Tanık dinlenecektir.'],
 ['DVA-2026-0010 ön inceleme duruşması',D(10),'2026-10-06T09:00:00.000Z','Ankara 9. İş Mahkemesi','Salon 5','Ön İnceleme','Av. Selin Arslan','Planlandı','Müdahil talebi değerlendirilecektir.'],
 ['DVA-2026-0008 ön inceleme duruşması',D(8),'2026-10-13T10:30:00.000Z','Adana 1. Asliye Ticaret Mahkemesi','Salon 2','Ön İnceleme','Av. Elif Kaya','Planlandı','Delil listesi sunulacaktır.'],
 ['DVA-2026-0005 karar duruşması',D(5),'2026-08-19T09:30:00.000Z','Bursa 4. Asliye Hukuk Mahkemesi','Salon 1','Karar Duruşması','Av. Mehmet Doğan','Yapıldı','Davanın kısmen kabulüne karar verildi.'],
 ['DVA-2026-0007 karar duruşması',D(7),'2026-07-15T11:00:00.000Z','Antalya 3. Sulh Hukuk Mahkemesi','Salon 3','Karar Duruşması','Av. Elif Kaya','Yapıldı','Kira bedelinin uyarlanmasına karar verildi.'],
 ['DVA-2026-0006 tahkikat duruşması',D(6),'2026-08-05T13:30:00.000Z','Bursa 2. İdare Mahkemesi','Salon 2','Tahkikat','Av. Selin Arslan','Yapıldı','Keşif tutanağı dosyaya girdi.'],
 ['DVA-2026-0001 tahkikat duruşması',D(1),'2026-08-12T09:30:00.000Z','İstanbul 7. Asliye Ticaret Mahkemesi','Salon 3','Tahkikat','Av. Selin Arslan','Ertelendi','Bilirkişi raporu gelmediğinden duruşma ertelendi.'],
 ['DVA-2026-0009 ön inceleme duruşması',D(9),'2026-09-08T15:00:00.000Z','İstanbul 12. İcra Hukuk Mahkemesi','Salon 1','Ön İnceleme','Av. Deniz Yıldırım','Ertelendi','Tebligat usulsüzlüğü nedeniyle ertelendi.'],
 ['DVA-2026-0004 ön inceleme duruşması',D(4),'2026-07-28T10:00:00.000Z','İzmir 1. Fikri ve Sınai Haklar Hukuk Mahkemesi','Salon 4','Ön İnceleme','Av. Deniz Yıldırım','Yapıldı','Ön inceleme tamamlandı, tahkikata geçildi.'],
].map(([baslik,dava,tarih,mahkeme,salon,tur,katilanAvukat,durum,notlar])=>({baslik,dava,tarih,mahkeme,salon,tur,katilanAvukat,notlar,durum}));

const gorevler = [
 ['Bilirkişi raporuna itiraz dilekçesi hazırla',D(1),'Av. Selin Arslan','2026-09-09','Yüksek','Devam Ediyor','Rapordaki hesap hatası kalemleri tek tek karşılanacak.'],
 ['Taşıma irsaliyelerini dosyaya sun',D(2),'Av. Mehmet Doğan','2026-09-15','Orta','Bekliyor','Müvekkilden gelen 14 adet irsaliye taranıp sunulacak.'],
 ['İstinaf duruşma hazırlığı notu çıkar',D(3),'Av. Burak Şahin','2026-09-22','Yüksek','Bekliyor','Sözlü açıklama için maddeler halinde not hazırlanacak.'],
 ['Marka tescil belgelerini temin et',D(4),'Av. Deniz Yıldırım','2026-09-26','Orta','Devam Ediyor','TÜRKPATENT kayıtlarının onaylı örneği istenecek.'],
 ['Karar örneğini müvekkile tebliğ et',D(5),'Av. Mehmet Doğan','2026-09-05','Düşük','Tamamlandı','Karar örneği e-posta ve posta ile gönderildi.'],
 ['Temyiz dilekçesi süre takibi',D(6),'Av. Selin Arslan','2026-09-19','Yüksek','Devam Ediyor','Yargıtay başvuru süresi 26 Eylül’de doluyor.'],
 ['Dosya kapanış yazışmalarını arşivle',D(7),'Av. Elif Kaya','2026-08-29','Düşük','Tamamlandı','Fiziki dosya arşive kaldırıldı.'],
 ['Haksız rekabet delillerini derle',D(8),'Av. Elif Kaya','2026-10-09','Orta','Bekliyor','Rakip ürün ambalajlarının noter tespiti yapılacak.'],
 ['İcra dosyası hesap tablosu çıkar',D(9),'Av. Deniz Yıldırım','2026-09-12','Yüksek','Bekliyor','Faiz ve masraf kalemleri ayrıştırılacak.'],
 ['İş kazası bilirkişi soru listesi hazırla',D(10),'Av. Selin Arslan','2026-10-02','Orta','Bekliyor','Kusur oranına ilişkin sorular yazılacak.'],
 ['Aylık müvekkil bilgilendirme yazıları',null,'Av. Elif Kaya','2026-09-30','Düşük','Bekliyor','Tüm aktif dosyalar için standart bilgilendirme gönderilecek.'],
 ['Baro aidat ödemesini takip et',null,'Av. Mehmet Doğan','2026-09-18','Düşük','İptal','Ödeme muhasebe tarafından yapıldığı için görev iptal edildi.'],
 ['Muhabir avukat sözleşmelerini yenile',null,'Av. Selin Arslan','2026-10-15','Orta','Bekliyor','Üç şehirdeki anlaşmalar yıl sonunda yenilenecek.'],
 ['Vekâletname örneklerini dijital arşive taşı',null,'Av. Burak Şahin','2026-09-25','Düşük','Devam Ediyor','Tüm aktif dosyaların vekâletnameleri taranacak.'],
].map(([baslik,dava,atanan,sonTarih,oncelik,durum,aciklama])=>{
  const r={baslik,atanan,sonTarih,oncelik,aciklama,durum}; if(dava) r.dava=dava; return r;});

const belgeler = [
 ['Alacak davası dava dilekçesi',D(1),'Dilekçe Şablonu','2026-02-10','Av. Selin Arslan','Kat karşılığı inşaat sözleşmesine dayalı alacak talebini içeren dava dilekçesi.'],
 ['Bilirkişi raporu (birinci)',D(1),'Bilirkişi Raporu','2026-07-30','Av. Selin Arslan','Hesap bilirkişisi tarafından düzenlenen 24 sayfalık rapor.'],
 ['Taşıma sözleşmesi',D(2),'Sözleşme','2026-03-22','Av. Mehmet Doğan','Taraflar arasındaki çerçeve taşıma sözleşmesinin imzalı örneği.'],
 ['Hizmet tespiti istinaf dilekçesi',D(3),'Dilekçe Şablonu','2026-08-14','Av. Burak Şahin','İlk derece kararına karşı istinaf başvuru dilekçesi.'],
 ['Marka tescil belgesi',D(4),'Mahkeme Belgesi','2026-01-18','Av. Deniz Yıldırım','TÜRKPATENT tescil belgesinin onaylı örneği.'],
 ['Bursa 4. Asliye Hukuk kararı',D(5),'Mahkeme Belgesi','2026-08-19','Av. Mehmet Doğan','Gerekçeli karar örneği.'],
 ['Kamulaştırma keşif tutanağı',D(6),'Mahkeme Belgesi','2026-08-05','Av. Selin Arslan','Keşif sırasında düzenlenen tutanak.'],
 ['Kira uyarlama kararı',D(7),'Mahkeme Belgesi','2026-07-15','Av. Elif Kaya','Kesinleşme şerhli karar örneği.'],
 ['Genel vekâletname örneği',D(8),'Vekâletname','2026-08-26','Av. Elif Kaya','Adana 3. Noterliği tarafından düzenlenen vekâletname.'],
 ['İtiraz dilekçesi taslağı',D(9),'Dilekçe Şablonu','2026-08-30','Av. Deniz Yıldırım','Ödeme emrine itiraz dilekçesinin ilk taslağı.'],
].map(([ad,dava,tur,yuklemeTarihi,yukleyen,aciklama],i)=>({ad,dava,tur,yuklemeTarihi,yukleyen,aciklama,
   dosya:[ 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
           'https://pdfobject.com/pdf/sample.pdf',
           'https://www.orimi.com/pdf-test.pdf',
           'https://css4.pub/2015/icelandic/dictionary.pdf' ][i % 4] }));

const finans = [
 ['Aydın İnşaat vekâlet ücreti birinci taksit','Gelir','Vekâlet Ücreti',85000,'2026-03-05','Aydın İnşaat Sanayi A.Ş.',D(1),'Ana Ofis Hesabı','FT-2026-0101','Tahsil Edildi'],
 ['Aydın İnşaat vekâlet ücreti ikinci taksit','Gelir','Vekâlet Ücreti',85000,'2026-09-05','Aydın İnşaat Sanayi A.Ş.',D(1),'Ana Ofis Hesabı','FT-2026-0102','Beklemede'],
 ['Karadeniz Lojistik vekâlet ücreti','Gelir','Vekâlet Ücreti',62000,'2026-04-02','Karadeniz Lojistik Ltd. Şti.',D(2),'Ana Ofis Hesabı','FT-2026-0103','Tahsil Edildi'],
 ['Hatice Demirtaş işçilik davası ücreti','Gelir','Vekâlet Ücreti',38000,'2026-01-15','Hatice Demirtaş',D(3),'Ana Ofis Hesabı','FT-2026-0104','Tahsil Edildi'],
 ['Ege Tekstil marka davası ücreti','Gelir','Vekâlet Ücreti',74000,'2026-02-20','Ege Tekstil Kollektif Şirketi',D(4),'Ana Ofis Hesabı','FT-2026-0105','Beklemede'],
 ['Bursa Büyükşehir danışmanlık bedeli (Ağustos)','Gelir','Danışmanlık',45000,'2026-08-01','Bursa Büyükşehir Belediyesi',null,'Ana Ofis Hesabı','FT-2026-0106','Tahsil Edildi'],
 ['Bursa Büyükşehir danışmanlık bedeli (Eylül)','Gelir','Danışmanlık',45000,'2026-09-01','Bursa Büyükşehir Belediyesi',null,'Ana Ofis Hesabı','FT-2026-0107','Beklemede'],
 ['Anadolu Gıda haksız rekabet davası ücreti','Gelir','Vekâlet Ücreti',56000,'2026-08-28','Anadolu Gıda Pazarlama A.Ş.',D(8),'Ana Ofis Hesabı','FT-2026-0108','Beklemede'],
 ['Mustafa Erdoğmuş tazminat davası ücreti','Gelir','Vekâlet Ücreti',41000,'2026-08-20','Mustafa Erdoğmuş',D(5),'Müvekkil Emanet Hesabı','FT-2026-0109','Tahsil Edildi'],
 ['Zeynep Aksoy kira davası ücreti','Gelir','Vekâlet Ücreti',22000,'2026-07-18','Zeynep Aksoy',D(7),'Ana Ofis Hesabı','FT-2026-0110','Tahsil Edildi'],
 ['Ofis kirası (Ağustos)','Gider','Kira',48000,'2026-08-05',null,null,'Ana Ofis Hesabı','GD-2026-0201','Ödendi'],
 ['Ofis kirası (Eylül)','Gider','Kira',48000,'2026-09-05',null,null,'Ana Ofis Hesabı','GD-2026-0202','Beklemede'],
 ['Personel maaş ödemeleri (Ağustos)','Gider','Personel',162000,'2026-08-31',null,null,'Ana Ofis Hesabı','GD-2026-0203','Ödendi'],
 ['Mahkeme harç ve masrafları','Gider','Harç ve Masraf',18400,'2026-08-14',null,D(3),'Ana Ofis Hesabı','GD-2026-0204','Ödendi'],
 ['Muhabir avukat duruşma ücreti (Trabzon)','Gider','Muhabir Avukat Ücreti',4500,'2026-08-18',null,D(2),'Ana Ofis Hesabı','GD-2026-0205','Ödendi'],
 ['Muhabir avukat duruşma ücreti (İzmir)','Gider','Muhabir Avukat Ücreti',3800,'2026-07-29',null,D(4),'Ana Ofis Hesabı','GD-2026-0206','Ödendi'],
 ['Ofis kırtasiye ve baskı giderleri','Gider','Ofis Gideri',6700,'2026-08-22',null,null,'Ana Ofis Hesabı','GD-2026-0207','Ödendi'],
 ['UYAP ve yazılım abonelikleri','Gider','Ofis Gideri',9200,'2026-09-02',null,null,'Ana Ofis Hesabı','GD-2026-0208','Beklemede'],
 ['Yurt dışı tahkim danışmanlık gideri','Gider','Diğer',12500,'2026-09-03',null,null,'Döviz Hesabı','GD-2026-0209','Beklemede'],
 ['İptal edilen bilirkişi avans faturası','Gider','Harç ve Masraf',5000,'2026-08-08',null,D(6),'Ana Ofis Hesabı','GD-2026-0210','İptal'],
].map(([aciklama,tur,kategori,tutar,tarih,musteri,dava,bankaHesabi,belgeNo,durum])=>{
  const r={aciklama,tur,kategori,tutar,tarih,bankaHesabi,belgeNo,durum};
  if(musteri) r.musteri=musteri; if(dava) r.dava=dava; return r;});

const masraflar = [
 ['Bilirkişi ücreti avansı (DVA-2026-0001)','Avans',9000,'2026-06-12',D(1),'Aydın İnşaat Sanayi A.Ş.','Av. Selin Arslan','Mahsup Edildi'],
 ['Keşif ve yol masrafı (DVA-2026-0006)','Masraf',5400,'2026-08-05',D(6),'Bursa Büyükşehir Belediyesi','Av. Selin Arslan','Mahsup Edildi'],
 ['Dosya harç avansı (DVA-2026-0008)','Avans',7800,'2026-08-26',D(8),'Anadolu Gıda Pazarlama A.Ş.','Av. Elif Kaya','Açık'],
 ['Tebligat ve posta masrafı (DVA-2026-0009)','Masraf',1250,'2026-08-30',D(9),'Aydın İnşaat Sanayi A.Ş.','Av. Deniz Yıldırım','Açık'],
 ['Tanık gider avansı (DVA-2026-0004)','Avans',3200,'2026-07-28',D(4),'Ege Tekstil Kollektif Şirketi','Av. Deniz Yıldırım','Açık'],
 ['Noter tespit masrafı (DVA-2026-0008)','Masraf',4100,'2026-09-01',D(8),'Anadolu Gıda Pazarlama A.Ş.','Av. Elif Kaya','Açık'],
 ['Ulaşım ve konaklama (Trabzon duruşması)','Masraf',6300,'2026-08-18',D(2),'Karadeniz Lojistik Ltd. Şti.','Av. Mehmet Doğan','Mahsup Edildi'],
 ['Fazla alınan bilirkişi avansı iadesi','Avans',2500,'2026-08-22',D(5),'Mustafa Erdoğmuş','Av. Mehmet Doğan','İade Edildi'],
 ['İstinaf başvuru harcı avansı','Avans',6900,'2026-08-14',D(3),'Hatice Demirtaş','Av. Burak Şahin','Mahsup Edildi'],
 ['Dosya fotokopi ve tarama masrafı','Masraf',900,'2026-09-02',D(10),'Hatice Demirtaş','Av. Selin Arslan','Açık'],
].map(([aciklama,tur,tutar,tarih,dava,musteri,talepEden,durum])=>({aciklama,tur,tutar,tarih,dava,musteri,talepEden,durum}));

const BY = { Musteri:musteriler, Avukat:avukatlar, IkameAvukat:ikame, BankaHesabi:hesaplar,
  Dava:davalar, Taraf:taraflar, Durusma:durusmalar, Gorev:gorevler, Belge:belgeler,
  FinansKaydi:finans, MasrafAvans:masraflar };
const idField = { Musteri:'ad', Avukat:'ad', IkameAvukat:'ad', BankaHesabi:'hesapAdi', Dava:'dosyaNo',
  Taraf:'ad', Durusma:'baslik', Gorev:'baslik', Belge:'ad', FinansKaydi:'aciklama', MasrafAvans:'aciklama' };

const plan = JSON.parse(fs.readFileSync(PLAN,'utf8'));
for (const e of plan.fixtures.entities) {
  const rows = BY[e.entity];
  if (!rows) { console.log('!! yok:', e.entity); continue; }
  e.records = rows;
}
for (const rel of plan.fixtures.relationships ?? []) {
  const rows = BY[rel.sourceEntity] ?? []; const cov=[];
  for (const row of rows) { const v=row[rel.sourceField]; if(v==null||v==='') continue;
    cov.push({sourceRecordId: row[idField[rel.sourceEntity]], targetRecordId: v}); if(cov.length>=4) break; }
  rel.sourceRecordIdField = idField[rel.sourceEntity];
  rel.targetRecordIdField = idField[rel.targetEntity];
  rel.coverage = cov;
}
fs.writeFileSync(PLAN, JSON.stringify(plan,null,2));
console.log('rows:', Object.entries(BY).map(([k,v])=>`${k}=${v.length}`).join(' '));
for (const [k,v] of Object.entries(BY)) { const f=idField[k]; const s=new Set(v.map(r=>r[f]));
  if (s.size!==v.length) console.log('!! yinelenen kimlik:', k, v.length-s.size); }
