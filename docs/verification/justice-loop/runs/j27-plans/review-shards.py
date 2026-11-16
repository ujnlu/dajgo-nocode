import json, sys
d=sys.argv[1].rstrip('/')+'/'
def upd(name, rows):
    j=json.load(open(d+name,encoding='utf-8'))
    for rec,new in zip(j['records'],rows):
        for k in new.pop('_drop',[]): rec.pop(k,None)
        rec.update(new)
    json.dump(j,open(d+name,'w',encoding='utf-8'),ensure_ascii=False,indent=1); return len(j['records'])
n1=upd('Team.json',[
 dict(name='U14 Erkek Takimi', ageGroup='U14', season='2026-27', notes='Haftada uc antrenman, cumartesi mac.'),
 dict(name='U16 Kiz Takimi', ageGroup='U16', season='2026-27', notes='Teknik gelisim odakli sezon.'),
 dict(name='U12 Karma', ageGroup='U12', season='2026-27', notes='Oyun agirlikli, kisa seanslar.'),
 dict(name='U18 Erkek', ageGroup='U18', season='2026-27', notes='Lig hazirligi, kondisyon oncelikli.'),
 dict(name='Yetiskin Amator', ageGroup='Yetiskin', season='2026-27', notes='Aksam antrenmanlari.'),
 dict(name='U14 Kiz', ageGroup='U14', season='2026-27', notes='Yeni kurulan kadro.'),
])
n2=upd('WeeklyPlan.json',[
 dict(title='Sezon oncesi hazirlik haftasi', team='U14 Erkek Takimi', weekStart='2026-09-07', status='draft', notes='Isinma ve temel teknik tekrarlari.', _drop=['publishedAt']),
 dict(title='Teknik agirlikli hafta', team='U16 Kiz Takimi', weekStart='2026-09-14', status='draft', notes='Pas ve top kontrolu.', _drop=['publishedAt']),
 dict(title='Lig oncesi son hafta', team='U18 Erkek', weekStart='2026-08-31', status='published', publishedAt='2026-08-30T18:00:00.000Z', notes='Mac temposu ve set oyunlari.'),
 dict(title='Kondisyon haftasi', team='U12 Karma', weekStart='2026-09-21', status='draft', notes='Dayaniklilik ve ceviklik.', _drop=['publishedAt']),
])
n3=upd('Session.json',[
 dict(title='Pazartesi teknik seansi', plan='Sezon oncesi hazirlik haftasi', day='Pazartesi', startTime='18:00', duration=90, location='Ana saha', notes='Top ile isinma.'),
 dict(title='Carsamba kondisyon', plan='Sezon oncesi hazirlik haftasi', day='Carsamba', startTime='18:30', duration=75, location='Atletizm pisti', notes='Interval kosu.'),
 dict(title='Cuma taktik calismasi', plan='Sezon oncesi hazirlik haftasi', day='Cuma', startTime='18:00', duration=90, location='Ana saha', notes='Savunma dizilisi.'),
 dict(title='Sali pas antrenmani', plan='Teknik agirlikli hafta', day='Sali', startTime='17:30', duration=80, location='Kapali salon', notes='Kisa pas kombinasyonlari.'),
 dict(title='Persembe bitiricilik', plan='Teknik agirlikli hafta', day='Persembe', startTime='17:30', duration=80, location='Ana saha', notes='Kaleye sut calismasi.'),
 dict(title='Cumartesi hazirlik maci', plan='Lig oncesi son hafta', day='Cumartesi', startTime='11:00', duration=120, location='Ilce stadi', notes='11e11 hazirlik maci.'),
 dict(title='Pazar toparlanma', plan='Lig oncesi son hafta', day='Pazar', startTime='10:00', duration=45, location='Kulup tesisi', notes='Hafif kosu ve esneme.'),
])
n4=upd('Drill.json',[
 dict(title='Rondo 4e2', session='Pazartesi teknik seansi', description='Dar alanda pas ve baski.', duration=15, category='Isinma', sortOrder=1),
 dict(title='Top surme slalomu', session='Pazartesi teknik seansi', description='Konilerin arasindan top surme.', duration=20, category='Teknik', sortOrder=2),
 dict(title='Interval kosu 4x4', session='Carsamba kondisyon', description='4 dakika yuksek tempo, 3 dakika dinlenme.', duration=30, category='Kondisyon', sortOrder=1),
 dict(title='Savunma blok calismasi', session='Cuma taktik calismasi', description='Dortlu savunma hattinin kaydirilmasi.', duration=25, category='Taktik', sortOrder=1),
 dict(title='Kisa pas ucgeni', session='Sali pas antrenmani', description='Ucgen pas ve pozisyon degisimi.', duration=20, category='Teknik', sortOrder=1),
 dict(title='Esneme ve sogutma', session='Pazar toparlanma', description='Statik esneme.', duration=15, category='Sogutma', sortOrder=1),
])
print('shards edited', n1,n2,n3,n4)
