# Niro ERP — tutarlı Türkçe imalat verisi: sac partileri, reçeteler, iş emirleri, kesim raporları.
import json, sys
d=sys.argv[1].rstrip('/')+'/'
def upd(name, rows):
    j=json.load(open(d+name+'.json',encoding='utf-8'))
    assert len(rows)==len(j['records']), (name,len(rows),len(j['records']))
    for rec,new in zip(j['records'],rows):
        for k in new.pop('_drop',[]): rec.pop(k,None)
        rec.update(new)
    json.dump(j,open(d+name+'.json','w',encoding='utf-8'),ensure_ascii=False,indent=1); return len(j['records'])
upd('Customer',[dict(name='Karadeniz Makina A.Ş.',contact='Satın alma — Selin Aydın',notes='Kabin siparişlerinde RAL7035 standart.'),
 dict(name='Ege Tarım Ekipmanları Ltd.',contact='Proje — Burak Şahin',notes='Yan kapaklar galvaniz istiyor.'),
 dict(name='Marmara Çelik Konstrüksiyon',contact='Üretim — Elif Koç',notes='Şase teslimatları haftalık.'),
 dict(name='Anadolu Isı Sistemleri',contact='Teknik — Murat Öz',notes='Özel reçete: ek havalandırma delikleri.')])
P=[('SAC-DKP-2.0','DKP sac 2,0 mm (1250×2500)','adet','hammadde','Kesim hattının ana sac girdisi.'),('SAC-DKP-3.0','DKP sac 3,0 mm (1500×3000)','adet','hammadde','Şase sacı.'),
 ('CIV-M8x25','Cıvata M8×25 çinko','adet','hammadde','Montaj sarf malzemesi.'),('PAN-KTR-600','Kontrol paneli kabini 600','adet','mamul','Satılan ana mamul.'),
 ('KAP-YAN-01','Yan kapak (kabin)','adet','yari_mamul','Kabin reçetesinin alt parçası.'),('SAS-ANA-01','Ana şase','adet','yari_mamul','Plazma kesim + kaynak.')]
upd('Product',[dict(code=c,name=n,unit=u,kind=k,notes=o) for c,n,u,k,o in P])
V=[('1250x2500','SAC-DKP-2.0','Standart ebat 1250×2500'),('1500x3000','SAC-DKP-3.0','Büyük ebat 1500×3000'),('RAL7035','PAN-KTR-600','Açık gri boya'),
 ('RAL9005','PAN-KTR-600','Siyah boya'),('RAL7035','KAP-YAN-01','Açık gri boya (aynı kod, farklı ürün)'),('STD','SAS-ANA-01','Standart şase')]
VS={(p,c) for c,p,_ in V}
blank=[]  # (entity, index, key): optional relations the plan fills positionally that this record must not carry
# hasStock: aşağıdaki lot listesinden hesaplanır
L=[('LOT-2026-0001','SAC-DKP-2.0','1250x2500','IRS-2026-001',1250,2500,2,7850,36,'satin_alma','kullanilabilir'),
 ('LOT-2026-0002','SAC-DKP-2.0','1250x2500','IRS-2026-002',1250,2500,2,7850,12,'satin_alma','kullanilabilir'),
 ('LOT-2026-0003','SAC-DKP-3.0','1500x3000','IRS-2026-003',1500,3000,3,7850,20,'satin_alma','kullanilabilir'),
 ('LOT-2026-0004','SAC-DKP-3.0','1500x3000','IRS-2026-004',1500,3000,3,7850,0,'satin_alma','tukendi'),
 ('LOT-2026-0005','CIV-M8x25','ZN','IRS-2026-005',0,0,0,0,2400,'satin_alma','kullanilabilir'),
 ('LOT-2026-0006','CIV-M8x25','INOX','IRS-2026-006',0,0,0,0,0,'satin_alma','tukendi'),
 ('LOT-2026-0007','SAC-DKP-2.0','1250x2500','IRS-2026-001',800,1250,2,7850,5,'artik','kullanilabilir'),
 ('LOT-2026-0008','SAC-DKP-3.0','1500x3000','IRS-2026-003',600,1500,3,7850,3,'artik','kullanilabilir'),
 ('LOT-2026-0009','KAP-YAN-01','RAL7035','IRS-2026-007',0,0,0,0,16,'uretim','kullanilabilir'),
 ('LOT-2026-0010','SAS-ANA-01','STD','IRS-2026-008',0,0,0,0,4,'uretim','kullanilabilir'),
 ('LOT-2026-0011','PAN-KTR-600','RAL7035','IRS-2026-009',0,0,0,0,2,'uretim','kullanilabilir'),
 ('LOT-2026-0012','SAC-DKP-2.0','1250x2500','IRS-2026-010',1250,2500,2,7850,0,'satin_alma','tukendi')]
stock={}
for _,p,v,*_r in L:
    q=_r[5]; s=_r[7]
    if s=='kullanilabilir': stock[(p,v)]=stock.get((p,v),0)+q
upd('ProductVariant',[dict(sku=f'{p}-{c}',variantCode=c,product=p,description=desc,hasStock=stock.get((p,c),0)>0) for c,p,desc in V])
upd('WorkCenter',[dict(name='Fiber Lazer 1',code='FL-01',isCutting=True,operationType='kesim',authorizedUsers='Ayşe Yılmaz, Mehmet Kaya',notes='6 kW fiber lazer; sac kesim kuyruğunun ana merkezi.'),
 dict(name='Plazma Kesim',code='PL-01',isCutting=True,operationType='kesim',authorizedUsers='Mehmet Kaya',notes='3 mm ve üzeri şase sacları.'),
 dict(name='Abkant Pres 1',code='AB-01',isCutting=False,operationType='bukme',authorizedUsers='Zeynep Demir',notes='Kabin gövde bükümleri.'),
 dict(name='Abkant Pres 2',code='AB-02',isCutting=False,operationType='bukme',authorizedUsers='Ali Çelik',notes='Kapak bükümleri.'),
 dict(name='Montaj Hattı A',code='MT-A',isCutting=False,operationType='montaj',authorizedUsers='Fatma Arslan, Ali Çelik',notes='Son montaj ve test.'),
 dict(name='Kaynak Robotu',code='KR-01',isCutting=False,operationType='diger',authorizedUsers='Hasan Yıldız',notes='Şase kaynağı; diğer parçalarla paralel çalışır.')])
R=[('PAN-KTR-600 standart reçetesi','PAN-KTR-600',False,None,'Kabin gövde phantom','Standart kabin; gövde phantom şablonunu kullanır.'),
 ('PAN-KTR-600 — Anadolu Isı özel','PAN-KTR-600',False,'Anadolu Isı Sistemleri','Kabin gövde phantom','Ek havalandırma delikleri; müşteriye özel.'),
 ('Kabin gövde phantom','SAS-ANA-01',True,None,None,'Phantom şablon: gövde kesim + bükme operasyonları düz listede saklanır, ekranda ağaç olarak gösterilir.'),
 ('KAP-YAN-01 reçetesi','KAP-YAN-01',False,None,None,'Yan kapak: lazer kesim + bükme.'),
 ('SAS-ANA-01 reçetesi','SAS-ANA-01',False,None,None,'Ana şase: plazma kesim + robot kaynak.'),
 ('Yan kapak phantom','KAP-YAN-01',True,None,None,'Phantom şablon: kapak ölçüleri.')]
rows=[]
for i,(n,o,ph,c,tpl,note) in enumerate(R):
    r=dict(name=n,outputProduct=o,isPhantom=ph,notes=note,_drop=[])
    if c: r['customer']=c
    else: blank.append(('Recipe',i,'customer'))
    if tpl: r['phantomTemplate']=tpl
    else: blank.append(('Recipe',i,'phantomTemplate'))
    rows.append(r)
upd('Recipe',rows)
upd('RecipeGroup',[dict(name='Gövde sacları',recipe='PAN-KTR-600 standart reçetesi',sequence=10,partKind='sabit'),dict(name='Kapaklar (varyant)',recipe='PAN-KTR-600 standart reçetesi',sequence=20,partKind='varyant'),
 dict(name='Aksesuarlar (opsiyonel)',recipe='PAN-KTR-600 standart reçetesi',sequence=30,partKind='opsiyonel'),dict(name='Kapak sacları',recipe='KAP-YAN-01 reçetesi',sequence=10,partKind='sabit'),
 dict(name='Şase sacları',recipe='SAS-ANA-01 reçetesi',sequence=10,partKind='sabit'),dict(name='Kaynak grubu',recipe='SAS-ANA-01 reçetesi',sequence=20,partKind='sabit')])
O=[('Lazer kesim — gövde','PAN-KTR-600 standart reçetesi','Gövde sacları','Fiber Lazer 1',10,'SAC-DKP-2.0',2,'Gövde sacları 2 adet/kabin.'),
 ('Bükme — gövde','PAN-KTR-600 standart reçetesi','Gövde sacları','Abkant Pres 1',20,None,None,'Kesimden sonra.'),
 ('Montaj — kabin','PAN-KTR-600 standart reçetesi','Aksesuarlar (opsiyonel)','Montaj Hattı A',30,'CIV-M8x25',12,'12 cıvata/kabin; yan kapaklar takılır.'),
 ('Lazer kesim — kapak','KAP-YAN-01 reçetesi','Kapak sacları','Fiber Lazer 1',10,'SAC-DKP-2.0',1,'1 sac/2 kapak.'),
 ('Bükme — kapak','KAP-YAN-01 reçetesi','Kapak sacları','Abkant Pres 2',20,None,None,'Kapak bükümü.'),
 ('Plazma kesim — şase','SAS-ANA-01 reçetesi','Şase sacları','Plazma Kesim',10,'SAC-DKP-3.0',3,'3 sac/şase; kaynak robotu paralel.')]
rows=[]
for i,(n,rc,g,wc,seq,comp,q,note) in enumerate(O):
    r=dict(name=n,recipe=rc,group=g,workCenter=wc,sequence=seq,notes=note,_drop=[] if comp else ['quantityPerUnit'])
    if comp: r['component']=comp; r['quantityPerUnit']=q
    else: blank.append(('RecipeOperation',i,'component'))
    rows.append(r)
upd('RecipeOperation',rows)
G=[('IRS-2026-001','Borçelik','2026-08-03'),('IRS-2026-002','Borçelik','2026-08-10'),('IRS-2026-003','Erdemir Çelik Servis','2026-08-12'),('IRS-2026-004','Erdemir Çelik Servis','2026-07-20'),
 ('IRS-2026-005','Norm Cıvata','2026-08-05'),('IRS-2026-006','Norm Cıvata','2026-07-01'),('IRS-2026-007','İç üretim — Abkant','2026-08-25'),('IRS-2026-008','İç üretim — Kaynak','2026-08-28'),
 ('IRS-2026-009','İç üretim — Montaj','2026-09-01'),('IRS-2026-010','Borçelik','2026-06-15'),('IRS-2026-011','Kocaer Çelik','2026-09-02'),('IRS-2026-012','Norm Cıvata','2026-09-04')]
upd('GoodsReceipt',[dict(number=n,supplier=s,receiptDate=dt,notes='İrsaliye ile kabul edildi; partiler stok partisi olarak açıldı.' if 'İç' not in s else 'Üretimden stoğa giriş.') for n,s,dt in G])
rows=[]
for i,(n,p,vv,r_,l,w,t,dn,q,o,s) in enumerate(L):
    row=dict(lotNumber=n,product=p,receipt=r_,length=l,width=w,thickness=t,density=dn,quantity=q,origin=o,status=s)
    if (p,vv) in VS: row['variant']=f'{p}-{vv}'
    else: blank.append(('Lot',i,'variant'))
    rows.append(row)
upd('Lot',rows)
S=[('SO-2026-0101','Karadeniz Makina A.Ş.','PAN-KTR-600','RAL7035','KM-24101',4,'2026-08-18',None,'acik',False),
 ('SO-2026-0102','Ege Tarım Ekipmanları Ltd.','KAP-YAN-01','RAL7035','',20,'2026-08-19',None,'acik',False),
 ('SO-2026-0103','Marmara Çelik Konstrüksiyon','SAS-ANA-01','STD','MC-7781',2,'2026-08-20',None,'uretimde',False),
 ('SO-2026-0104','Anadolu Isı Sistemleri','PAN-KTR-600','RAL9005','AI-3305',6,'2026-08-21',None,'uretimde',False),
 ('SO-2026-0105','Karadeniz Makina A.Ş.','PAN-KTR-600','RAL7035','KM-24102',2,'2026-08-24',None,'uretimde',False),
 ('SO-2026-0106','Ege Tarım Ekipmanları Ltd.','KAP-YAN-01','RAL7035','',10,'2026-08-25',None,'acik',False),
 ('SO-2026-0107','Marmara Çelik Konstrüksiyon','SAS-ANA-01','STD','MC-7790',3,'2026-08-26','2026-09-03','teslim_edildi',False),
 ('SO-2026-0108','Anadolu Isı Sistemleri','PAN-KTR-600','RAL7035','AI-3306',1,'2026-08-27','2026-09-04','teslim_edildi',False),
 ('SO-2026-0109','Karadeniz Makina A.Ş.','PAN-KTR-600','RAL9005','KM-24101',1,'2026-08-28',None,'acik',True),
 ('SO-2026-0110','Ege Tarım Ekipmanları Ltd.','KAP-YAN-01','RAL7035','',8,'2026-07-30','2026-08-14','kapandi',False),
 ('SO-2026-0111','Marmara Çelik Konstrüksiyon','SAS-ANA-01','STD','MC-7760',2,'2026-07-22','2026-08-08','kapandi',False),
 ('SO-2026-0112','Anadolu Isı Sistemleri','PAN-KTR-600','RAL9005','AI-3290',3,'2026-08-29',None,'uretimde',False)]
rows=[]
for n,c,p,v,sn,q,od,dd,s,dup in S:
    r=dict(orderNumber=n,customer=c,product=p,variant=f'{p}-{v}',serialNumber=sn,serialDuplicate=dup,quantity=q,orderDate=od,status=s,_drop=[] if dd else ['deliveryDate'],
      notes='Seri no KM-24101 SO-2026-0101 ile aynı — uyarı bayrağı.' if dup else ('Teslim edildi; muhasebe kapatacak.' if s=='teslim_edildi' else 'Kapatıldı; değiştirilemez.' if s=='kapandi' else 'Üretim planına alındı.' if s=='uretimde' else 'Yeni sipariş.'))
    if dd: r['deliveryDate']=dd
    rows.append(r)
upd('SalesOrder',rows)
rep_ok=lambda parts: 'Malzeme yeterli — 2026-09-05 09:00\n'+'\n'.join(parts)
W=[('WO-2026-0001','SO-2026-0101','PAN-KTR-600 standart reçetesi','PAN-KTR-600',None,4,0,0,'kontrol_edilmedi','','taslak',None,None,'','Yeni açıldı; malzeme kontrolü bekliyor.'),
 ('WO-2026-0002','SO-2026-0104','PAN-KTR-600 — Anadolu Isı özel','PAN-KTR-600',None,6,0,0,'yeterli',rep_ok(['SAC-DKP-2.0 DKP sac 2,0 mm: gerekli 12 adet, kullanılabilir 53 adet → yeterli','CIV-M8x25 Cıvata M8×25: gerekli 72 adet, kullanılabilir 2400 adet → yeterli']),'kontrol_edildi',None,None,'','Rapor alındı; serbest bırakılabilir.'),
 ('WO-2026-0003','SO-2026-0105','PAN-KTR-600 standart reçetesi','PAN-KTR-600',None,2,0,0,'eksik','Malzeme EKSİK (1 parça) — 2026-09-04 14:10\nSAC-DKP-2.0 DKP sac 2,0 mm: gerekli 4 adet, kullanılabilir 0 adet → EKSİK 4\nCIV-M8x25 Cıvata M8×25: gerekli 24 adet, kullanılabilir 2400 adet → yeterli\nAçılan alt iş emirleri: WO-2026-0011, WO-2026-0012','taslak',None,None,'','Kontrol sırasında sac yoktu; alt iş emirleri açıldı (sonra irsaliye geldi).'),
 ('WO-2026-0004','SO-2026-0102','KAP-YAN-01 reçetesi','KAP-YAN-01',None,20,0,0,'yeterli',rep_ok(['SAC-DKP-2.0 DKP sac 2,0 mm: gerekli 20 adet, kullanılabilir 53 adet → yeterli']),'serbest',None,None,'','Kesim kuyruğunda.'),
 ('WO-2026-0005','SO-2026-0103','PAN-KTR-600 standart reçetesi','PAN-KTR-600',None,3,1,33,'yeterli',rep_ok(['SAC-DKP-2.0 DKP sac 2,0 mm: gerekli 6 adet, kullanılabilir 53 adet → yeterli','CIV-M8x25 Cıvata M8×25: gerekli 36 adet, kullanılabilir 2400 adet → yeterli']),'devam_ediyor','2026-09-03T06:10:00.000Z',None,'Ayşe Yılmaz','Kesim bitti, bükme sürüyor.'),
 ('WO-2026-0006','SO-2026-0103','SAS-ANA-01 reçetesi','SAS-ANA-01',None,2,0,0,'yeterli',rep_ok(['SAC-DKP-3.0 DKP sac 3,0 mm: gerekli 6 adet, kullanılabilir 23 adet → yeterli']),'devam_ediyor','2026-09-04T07:30:00.000Z',None,'Mehmet Kaya','Plazma kesim sürüyor.'),
 ('WO-2026-0007','SO-2026-0107','SAS-ANA-01 reçetesi','SAS-ANA-01',None,3,3,100,'yeterli',rep_ok(['SAC-DKP-3.0 DKP sac 3,0 mm: gerekli 9 adet, kullanılabilir 32 adet → yeterli']),'tamamlandi','2026-08-27T06:00:00.000Z','2026-09-01T14:20:00.000Z','Hasan Yıldız','Teslim edildi.'),
 ('WO-2026-0008','SO-2026-0108','PAN-KTR-600 standart reçetesi','PAN-KTR-600',None,1,1,100,'yeterli',rep_ok(['SAC-DKP-2.0 DKP sac 2,0 mm: gerekli 2 adet, kullanılabilir 55 adet → yeterli','CIV-M8x25 Cıvata M8×25: gerekli 12 adet, kullanılabilir 2412 adet → yeterli']),'tamamlandi','2026-08-28T06:00:00.000Z','2026-09-03T15:00:00.000Z','Fatma Arslan','Teslim edildi.'),
 ('WO-2026-0009','SO-2026-0112','PAN-KTR-600 — Anadolu Isı özel','PAN-KTR-600',None,3,0,0,'kontrol_edilmedi','','taslak',None,None,'','Planlamacı kontrol edecek.'),
 ('WO-2026-0010','SO-2026-0110','KAP-YAN-01 reçetesi','KAP-YAN-01',None,8,8,100,'yeterli',rep_ok(['SAC-DKP-2.0 DKP sac 2,0 mm: gerekli 8 adet, kullanılabilir 61 adet → yeterli']),'tamamlandi','2026-08-05T06:00:00.000Z','2026-08-12T12:00:00.000Z','Ali Çelik','Kapatılan siparişin iş emri.'),
 ('WO-2026-0011','SO-2026-0105','KAP-YAN-01 reçetesi','KAP-YAN-01','WO-2026-0003',4,0,0,'kontrol_edilmedi','','taslak',None,None,'','Ana iş emri WO-2026-0003 için eksik parça: 4 adet'),
 ('WO-2026-0012','SO-2026-0105','SAS-ANA-01 reçetesi','SAS-ANA-01','WO-2026-0003',2,0,0,'yeterli',rep_ok(['SAC-DKP-3.0 DKP sac 3,0 mm: gerekli 6 adet, kullanılabilir 23 adet → yeterli']),'kontrol_edildi',None,None,'','Ana iş emri WO-2026-0003 için alt iş emri; rapor yeterli.')]
rows=[]
for i,(n,o,rc,p,parent,q,cq,pr,ms,rep,s,st,en,wk,note) in enumerate(W):
    r=dict(number=n,order=o,recipe=rc,product=p,quantity=q,completedQuantity=cq,progress=pr,materialStatus=ms,materialReport=rep,status=s,worker=wk,notes=note,_drop=[])
    if parent: r['parentWorkOrder']=parent
    else: blank.append(('WorkOrder',i,'parentWorkOrder'))
    for k,v in (('startedAt',st),('endedAt',en)):
        if v: r[k]=v
        else: r['_drop'].append(k)
    rows.append(r)
upd('WorkOrder',rows)
OPS=[('Lazer kesim — gövde','WO-2026-0005','Fiber Lazer 1',1,'kesim',True,'bitti','2026-09-03T06:10:00.000Z','2026-09-03T09:40:00.000Z','Ayşe Yılmaz',3),
 ('Bükme — gövde','WO-2026-0005','Abkant Pres 1',2,'bukme',False,'devam_ediyor','2026-09-04T06:00:00.000Z',None,'Zeynep Demir',1),
 ('Montaj — kabin','WO-2026-0005','Montaj Hattı A',3,'montaj',False,'bekliyor',None,None,'',0),
 ('Lazer kesim — kapak','WO-2026-0004','Fiber Lazer 1',1,'kesim',True,'bekliyor',None,None,'',0),
 ('Bükme — kapak','WO-2026-0004','Abkant Pres 2',2,'bukme',False,'bekliyor',None,None,'',0),
 ('Plazma kesim — şase','WO-2026-0006','Plazma Kesim',1,'kesim',True,'devam_ediyor','2026-09-04T07:30:00.000Z',None,'Mehmet Kaya',1)]
rows=[]
for n,wo,wc,seq,ot,cut,s,st,en,wk,cq in OPS:
    r=dict(name=n,workOrder=wo,workCenter=wc,sequence=seq,operationType=ot,isCutting=cut,status=s,worker=wk,completedQuantity=cq,_drop=[])
    for k,v in (('startedAt',st),('endedAt',en)):
        if v: r[k]=v
        else: r['_drop'].append(k)
    rows.append(r)
upd('WorkOrderOperation',rows)
N=[('NEST-2026-0001','WO-2026-0004','LOT-2026-0001',10,20,'Fiber lazer 6 kW — 2 mm nozul',95,None,None,None,None,None,'planlandi','Kapak yerleşimi; 2 kapak/sac.'),
 ('NEST-2026-0002','WO-2026-0005','LOT-2026-0001',6,6,'Fiber lazer 6 kW — 2 mm nozul',70,6,6,800,1250,2,'kesildi','Gövde sacları kesildi; 2 artık parça LOT-2026-0007 ile birleşti.'),
 ('NEST-2026-0003','WO-2026-0006','LOT-2026-0003',6,2,'Plazma — 3 mm',55,3,1,None,None,None,'planlandi','Şase yerleşimi; yarısı kesildi.'),
 ('NEST-2026-0004','WO-2026-0007','LOT-2026-0003',9,3,'Plazma — 3 mm',80,9,3,600,1500,3,'kesildi','Şase; artık LOT-2026-0008.'),
 ('NEST-2026-0005','WO-2026-0008','LOT-2026-0002',2,2,'Fiber lazer 6 kW',25,2,2,0,0,0,'kesildi','Tek kabin; artık yok.'),
 ('NEST-2026-0006','WO-2026-0010','LOT-2026-0012',8,16,'Fiber lazer 6 kW',60,8,16,0,0,0,'kesildi','Kapak partisi; sac tükendi.'),
 ('NEST-2026-0007','WO-2026-0004','LOT-2026-0002',10,20,'Fiber lazer 6 kW — 2 mm nozul',95,None,None,None,None,None,'planlandi','İkinci parti kapak.'),
 ('NEST-2026-0008','WO-2026-0006','LOT-2026-0008',3,1,'Plazma — 3 mm',30,None,None,None,None,None,'planlandi','Artık sactan şase parçası.'),
 ('NEST-2026-0009','WO-2026-0002','LOT-2026-0001',12,12,'Fiber lazer 6 kW — 2 mm nozul',120,None,None,None,None,None,'planlandi','Serbest bırakılınca kesilecek.'),
 ('NEST-2026-0010','WO-2026-0005','LOT-2026-0007',2,2,'Fiber lazer 6 kW',20,2,2,0,0,0,'kesildi','Artık sactan ek gövde parçası.'),
 ('NEST-2026-0011','WO-2026-0012','LOT-2026-0003',6,2,'Plazma — 3 mm',55,None,None,None,None,None,'planlandi','Alt iş emri; kontrol yeterli.'),
 ('NEST-2026-0012','WO-2026-0007','LOT-2026-0004',4,2,'Plazma — 3 mm',40,4,2,0,0,0,'kesildi','Eski parti tükendi.')]
rows=[]
for n,wo,lot,ps,pp,tool,em,as_,ap,rl,rw,rq,s,note in N:
    r=dict(number=n,workOrder=wo,lot=lot,plannedSheets=ps,plannedParts=pp,tool=tool,estimatedMinutes=em,status=s,notes=note,_drop=[])
    for k,v in (('actualSheets',as_),('actualParts',ap),('remnantLength',rl),('remnantWidth',rw),('remnantQuantity',rq)):
        if v is None: r['_drop'].append(k)
        else: r[k]=v
    rows.append(r)
upd('NestingReport',rows)
upd('UnplannedPart',[dict(name='Gövde yan sacı — fazla kesim',product='SAC-DKP-2.0',report='NEST-2026-0002',quantity=2,status='tamponda',notes='Yerleşimde boşluk kaldığı için fazladan kesildi; bir sonraki kabinde kullanılır.'),
 dict(name='Kapak plakası — fazla',product='KAP-YAN-01',report='NEST-2026-0006',quantity=4,status='kullanildi',notes='WO-2026-0004 için kullanıldı.'),
 dict(name='Şase köşebent',product='SAC-DKP-3.0',report='NEST-2026-0004',quantity=3,status='tamponda',notes='Plazma artığından kesildi.'),
 dict(name='Havalandırma ızgarası',product='SAC-DKP-2.0',report='NEST-2026-0010',quantity=6,status='tamponda',notes='Anadolu Isı özel reçetesi için hazır.')])
app=d.rsplit('/industry/',1)[0]+'/industry/'
if '--patch-plan' in sys.argv:
    path=app+'fixture-plan.json'; j=json.load(open(path,encoding='utf-8')); ents=j['entities']
    for ent,i,k in blank:
        e=next(x for x in ents if x['entity']==ent); e['records'][i].pop(k,None)
    json.dump(j,open(path,'w',encoding='utf-8'),ensure_ascii=False,indent=1)
    print('plan patched: blanked',len(blank))
print('shards edited')
