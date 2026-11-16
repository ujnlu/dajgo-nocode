# منصة سند — بيانات عربية متسقة: مزارع، مهام بست حالات، أسواق وسياسات عمولة، مزادات ولوطات ومزايدات، قيود، سوق شعبي، خطط زراعية.
import json, sys
d=sys.argv[1].rstrip('/')+'/'
def money(x): return round(x*100+1e-9)/100 if x>=0 else -round(-x*100+1e-9)/100
def upd(name, rows):
    j=json.load(open(d+name+'.json',encoding='utf-8'))
    assert len(rows)==len(j['records']), (name,len(rows),len(j['records']))
    for rec,new in zip(j['records'],rows):
        for k in new.pop('_drop',[]): rec.pop(k,None)
        rec.update(new)
    json.dump(j,open(d+name+'.json','w',encoding='utf-8'),ensure_ascii=False,indent=1); return len(j['records'])
blank=[]
F=[('مزرعة النخيل الذهبي','القصيم',42,'عبدالله الحربي'),('مزرعة الواحة','الأحساء',35,'ناصر العلي'),('مزرعة الربيع','الخرج',18,'سعد المطيري'),('مزرعة السدرة','المدينة المنورة',27,'يوسف الأحمدي'),('مزرعة الفيحاء','حائل',60,'ماجد الشمري'),('مزرعة الغدير','الجوف',75,'طلال الرويلي')]
upd('Farm',[dict(name=n,region=r,areaHectares=a,ownerName=o,notes='مسجلة في المنصة؛ يديرها المالك مع فريق عمل.') for n,r,a,o in F])
upd('FarmMember',[dict(memberName='سعيد العنزي',farm='مزرعة النخيل الذهبي',memberRole='عامل',phone='05xxxxxx01',status='نشط'),dict(memberName='محمد الشمري',farm='مزرعة النخيل الذهبي',memberRole='مشرف',phone='05xxxxxx02',status='نشط'),
 dict(memberName='فهد الدوسري',farm='مزرعة الواحة',memberRole='عامل',phone='05xxxxxx03',status='مدعو'),dict(memberName='خالد القحطاني',farm='مزرعة الربيع',memberRole='مهندس',phone='05xxxxxx04',status='موقوف')])
T=[('تسميد صف النخيل الشرقي','مزرعة النخيل الذهبي','سعيد العنزي','محمد الشمري','2026-09-20',3,'عادية','بعد مهمة',None,'ري البيت المحمي رقم 3','DORMANT',0,None,None,None,False,'تبدأ تلقائيًا بعد اكتمال مهمة الري.'),
 ('ري البيت المحمي رقم 3','مزرعة النخيل الذهبي','سعيد العنزي','محمد الشمري','2026-09-08',1,'مهمة','دوري',3,None,'ACTIVE',0,'2026-09-05T04:00:00.000Z',None,None,False,'ري بالتنقيط كل ثلاثة أيام.'),
 ('رش مبيد فطري — البيت 1','مزرعة النخيل الذهبي','سعيد العنزي','محمد الشمري','2026-09-01',2,'حرجة','يدوي',None,None,'OVERDUE',1,'2026-08-30T04:00:00.000Z',None,None,False,'تجاوزت الاستحقاق وفترة السماح؛ صُعّدت تلقائيًا.'),
 ('حصاد الطماطم — البيت 2','مزرعة النخيل الذهبي','سعيد العنزي','محمد الشمري','2026-09-05',1,'مهمة','يدوي',None,None,'AWAITING_CONFIRMATION',0,'2026-09-03T04:00:00.000Z','2026-09-05T11:20:00.000Z',None,True,'سلّم العامل صورة الصناديق المحصودة.'),
 ('تنظيف قنوات الري','مزرعة الواحة','فهد الدوسري','محمد الشمري','2026-08-28',2,'عادية','عتبة',None,None,'CRITICAL_CONFIRMATION',2,'2026-08-26T04:00:00.000Z','2026-08-29T15:00:00.000Z',None,True,'التأكيد تأخر أكثر من يومين؛ تصعيد حرج.'),
 ('تركيب شبكة تظليل','مزرعة الربيع','خالد القحطاني','محمد الشمري','2026-08-20',0,'مهمة','يدوي',None,None,'COMPLETED',0,'2026-08-18T04:00:00.000Z','2026-08-19T13:00:00.000Z','2026-08-20T08:30:00.000Z',True,'أُنجزت وأُكدت.'),
 ('جرد المخزن','مزرعة النخيل الذهبي','سعيد العنزي','محمد الشمري','2026-09-15',0,'عادية','يدوي',None,None,'CANCELLED',0,None,None,None,False,'أُلغيت لتكرارها مع مهمة الجرد الشهري.')]
rows=[]
for i,(t,f,a,s,due,g,p,tt,rep,after,stt,esc,act,sub,comp,ev,desc) in enumerate(T):
    r=dict(title=t,farm=f,assignee=a,supervisor=s,dueDate=due,gracePeriodDays=g,priority=p,triggerType=tt,status=stt,escalationLevel=esc,description=desc,_drop=[])
    if rep: r['repeatEveryDays']=rep
    else: r['_drop'].append('repeatEveryDays')
    if after: r['afterTask']=after
    else: blank.append(('Task',i,'afterTask'))
    for k,v in (('activatedAt',act),('submittedAt',sub),('completedAt',comp)):
        if v: r[k]=v
        else: r['_drop'].append(k)
    IMGS=['photo-1500937386664-56d1dfef3854','photo-1464226184884-fa280b87c399','photo-1592982537447-6f2a6a0c7c10','photo-1523348837708-15d4a09cfac2','photo-1595855759920-86582396756a','photo-1416879595882-3373a0480b5b','photo-1530836369250-ef72a3f5cda8']
    r['evidence']=f'https://images.unsplash.com/{IMGS[i]}?auto=format&fit=crop&w=800&q=60'  # بوابة الصور ترفض الفراغ: صورة الحقل/المهمة على كل سجل
    if ev: r['evidenceNote']='مرفق صورة الإنجاز.'
    else: r['_drop'].append('evidenceNote')
    rows.append(r)
upd('Task',rows)
upd('Category',[dict(name='تمور',defaultCommissionPercent=5,notes='خلاص، سكري، صقعي.'),dict(name='خضروات',defaultCommissionPercent=7,notes='بيوت محمية وحقول مكشوفة.'),dict(name='فواكه',defaultCommissionPercent=6,notes='مانجو، عنب، حمضيات.'),
 dict(name='أعلاف',defaultCommissionPercent=4,notes='برسيم ورودس.'),dict(name='مواشي',defaultCommissionPercent=3,notes='أغنام وإبل.'),dict(name='زهور وشتلات',defaultCommissionPercent=8,notes='شتلات نخيل ومشاتل.')])
upd('Market',[dict(name='سوق تمور بريدة',city='بريدة',managerName='إبراهيم الصقير',commissionPercent=6,deferredPaymentAllowed=True,coverageRate=85,status='نشط'),
 dict(name='سوق الخضار المركزي',city='الرياض',managerName='عبدالعزيز العمري',commissionPercent=8,deferredPaymentAllowed=False,coverageRate=70,status='نشط'),
 dict(name='سوق الأحساء',city='الهفوف',managerName='حسين البقشي',commissionPercent=5,deferredPaymentAllowed=True,coverageRate=60,status='نشط'),
 dict(name='سوق الشمال',city='حائل',managerName='بدر الشمري',commissionPercent=0,deferredPaymentAllowed=False,coverageRate=40,status='معلق')])
P=[('بريدة — تمور','سوق تمور بريدة','تمور',4.5,True),('سوق الخضار — عام',"سوق الخضار المركزي",None,8,True),('فئة تمور — افتراضي',None,'تمور',5,True),('عام — المنصة',None,None,5,True),
 ('الأحساء — خضروات (موقوفة)','سوق الأحساء','خضروات',6,False),('الشمال — أعلاف','سوق الشمال','أعلاف',3.5,True)]
rows=[]
for i,(n,m,c,pc,act) in enumerate(P):
    r=dict(name=n,commissionPercent=pc,active=act,scope=('سوق+فئة' if m and c else 'سوق' if m else 'فئة' if c else 'عام'))
    if m: r['market']=m
    else: blank.append(('MarketPolicy',i,'market'))
    if c: r['category']=c
    else: blank.append(('MarketPolicy',i,'category'))
    rows.append(r)
upd('MarketPolicy',rows)
upd('Broker',[dict(name='أبو فهد الدلّال',phone='05xxxxxx11',sharePercent=40,mediaLink='https://sanad.example/dalal/abu-fahd',bio='دلّال تمور وأعلاف منذ 2009؛ يدير جولات المزاد الحي.'),dict(name='سالم المطيري',phone='05xxxxxx12',sharePercent=35,mediaLink='https://sanad.example/dalal/salem',bio='دلّال خضار ومواشي في الرياض والأحساء.')])
# auctions + lots + bids (settlement numbers follow the server rule: commission by 4-level policy, VAT 15% on commission)
A=[('مزاد تمور خلاص — الدفعة الأولى','مزرعة النخيل الذهبي','سوق تمور بريدة','تمور','أبو فهد الدلّال','نقدي',None,'2026-08-20','مسوّى',31700,4.5),
 ('مزاد خضار الرياض — أغسطس','مزرعة الربيع','سوق الخضار المركزي','خضروات','سالم المطيري','نقدي',None,'2026-08-25','مسوّى',9100,8),
 ('مزاد أعلاف حائل','مزرعة الفيحاء','سوق الشمال','أعلاف','أبو فهد الدلّال','نقدي',None,'2026-09-03','مغلق',0,0),
 ('مزاد مواشي الأحساء','مزرعة الواحة','سوق الأحساء','مواشي','سالم المطيري','مؤجل',30,'2026-09-06','مفتوح',0,0),
 ('مزاد فواكه الواحة','مزرعة الواحة','سوق الأحساء','فواكه','أبو فهد الدلّال','نقدي',None,'2026-09-07','مفتوح',0,0),
 ('مزاد تمور سكري — الدفعة الثانية','مزرعة النخيل الذهبي','سوق تمور بريدة','تمور','أبو فهد الدلّال','مؤجل',15,'2026-09-10','مسودة',0,0),
 ('مزاد الخضار — سبتمبر','مزرعة السدرة','سوق الخضار المركزي','خضروات','سالم المطيري','نقدي',None,'2026-09-12','مسودة',0,0),
 ('مزاد أعلاف الجوف','مزرعة الغدير','سوق الشمال','أعلاف','سالم المطيري','نقدي',None,'2026-08-28','مغلق',0,0)]
rows=[]
for t,f,m,c,b,pt,dd,ad,s,total,pc in A:
    com=money(total*pc/100) if s=='مسوّى' else 0; vat=money(com*0.15); net=money(total-com-vat) if s=='مسوّى' else 0
    r=dict(title=t,farm=f,market=m,category=c,broker=b,paymentTerms=pt,auctionDate=ad,status=s,commissionPercent=pc if s=='مسوّى' else 0,commissionAmount=com,vatAmount=vat,netToFarmer=net,_drop=[],
      notes={'مسوّى':'تمت التسوية وترحيل القيد تلقائيًا.','مغلق':'أُغلق بانتظار التسوية.','مفتوح':'المزايدة جارية.','مسودة':'لم يُفتح بعد.'}[s])
    if dd: r['deferredDays']=dd
    else: r['_drop'].append('deferredDays')
    rows.append(r)
upd('Auction',rows)
L=[('تمر خلاص درجة أولى','مزاد تمور خلاص — الدفعة الأولى',2000,'كجم',15000,18500,'مؤسسة الواحة للتمور',18500,0,'مرسى'),
 ('تمر سكري فاخر','مزاد تمور خلاص — الدفعة الأولى',1000,'كجم',12000,13200,'تجار التمور المتحدة',13200,0,'مرسى'),
 ('طماطم بيوت محمية','مزاد خضار الرياض — أغسطس',500,'صندوق',8000,9100,'سوبرماركت الدانوب',9100,12,'مرسى'),
 ('برسيم مضغوط','مزاد أعلاف حائل',40,'طن',30000,0,'',0,0,'غير مباع'),
 ('أغنام نعيمي','مزاد مواشي الأحساء',60,'رأس',90000,96000,'شركة الرعاة',0,0,'معروض'),
 ('مانجو محلي','مزاد فواكه الواحة',300,'صندوق',6000,0,'',0,0,'معروض')]
upd('AuctionLot',[dict(product=p,auction=a,quantity=q,unit=u,startingPrice=sp,highestBid=hb,highestBidder=hbr,winningBid=wb,damagedQuantity=dmg,status=s) for p,a,q,u,sp,hb,hbr,wb,dmg,s in L])
B=[('شركة الرعاة','أغنام نعيمي',1,92000,'2026-09-06T08:10:00.000Z',False),('مزارع الخير','أغنام نعيمي',1,94000,'2026-09-06T08:14:00.000Z',False),('شركة الرعاة','أغنام نعيمي',2,96000,'2026-09-06T08:21:00.000Z',True),
 ('تجار التمور المتحدة','تمر خلاص درجة أولى',1,17000,'2026-08-20T09:00:00.000Z',False),('مؤسسة الواحة للتمور','تمر خلاص درجة أولى',2,18500,'2026-08-20T09:12:00.000Z',True),('سوبرماركت الدانوب','طماطم بيوت محمية',1,9100,'2026-08-25T10:05:00.000Z',True)]
upd('Bid',[dict(bidderName=n,lot=l,roundNumber=r,amount=a,placedAt=at,accepted=acc) for n,l,r,a,at,acc in B])
# accounting: JE-0001 settles auction 1 (31700 / 4.5%), JE-0002 wages 4000
acc=[('1010','النقدية','أصول'),('2010','مستحقات المزارعين','التزامات'),('4010','إيراد عمولات المزاد','إيرادات'),('2020','ضريبة القيمة المضافة المستحقة','التزامات'),('5010','أجور العمال','مصروفات')]
lines=[('نقدية مزاد تمور خلاص — الدفعة الأولى','JE-2026-0001','1010',31700,0),('صافي مستحق المزارع','JE-2026-0001','2010',0,30059.52),('عمولة المنصة 4.5%','JE-2026-0001','4010',0,1426.5),('ضريبة القيمة المضافة 15% على العمولة','JE-2026-0001','2020',0,213.98),
 ('أجور سبتمبر — مزرعة النخيل','JE-2026-0002','5010',4000,0),('صرف أجور نقدًا','JE-2026-0002','1010',0,4000)]
bal={c:0 for c,_,_ in acc}
for _,_,c,dbt,crd in lines:
    typ=next(t for cc,_,t in acc if cc==c); bal[c]+= (dbt-crd) if typ in ('أصول','مصروفات') else (crd-dbt)
upd('Account',[dict(code=c,name=n,type=t,balance=money(bal[c]),notes='رصيد محسوب من سطور القيود.') for c,n,t in acc])
JE=[('JE-2026-0001','2026-08-20','تسوية مزاد تمور خلاص — الدفعة الأولى — عمولة 4.5% (سوق+فئة)','مزاد','مزاد تمور خلاص — الدفعة الأولى','مرحّل'),('JE-2026-0002','2026-09-01','أجور العمال — سبتمبر','أجور',None,'مرحّل'),
 ('JE-2026-0003','2026-08-25','تسوية مزاد خضار الرياض — أغسطس — عمولة 8% (سوق)','مزاد','مزاد خضار الرياض — أغسطس','مرحّل'),('JE-2026-0004','2026-08-10','أتعاب استشارة زراعية — مزرعة الواحة','استشارات',None,'مرحّل'),
 ('JE-2026-0005','2026-08-12','قيد تسوية خاطئ (عُكس)','يدوي',None,'معكوس'),('JE-2026-0006','2026-08-12','عكس القيد JE-2026-0005','عكس',None,'مرحّل'),
 ('JE-2026-0007','2026-08-15','مصروف صيانة مضخات','يدوي',None,'مرحّل'),('JE-2026-0008','2026-08-18','أتعاب مهندس ري','استشارات',None,'مرحّل'),
 ('JE-2026-0009','2026-08-22','أجور موسمية — الحصاد','أجور',None,'مرحّل'),('JE-2026-0010','2026-08-30','رسوم اشتراك السوق','يدوي',None,'مرحّل'),
 ('JE-2026-0011','2026-09-02','قيد زكاة تقديري (ربع سنوي)','يدوي',None,'مرحّل'),('JE-2026-0012','2026-09-04','تعديل ضريبة القيمة المضافة','يدوي',None,'مرحّل')]
rows=[]
for i,(n,dt,desc,src,auc,s) in enumerate(JE):
    r=dict(number=n,date=dt,description=desc,source=src,status=s,notes='قيد بسطور مفصّلة.' if n in ('JE-2026-0001','JE-2026-0002') else 'قيد ملخّص (السطور غير مدرجة في بيانات العرض).')
    if auc: r['auction']=auc
    else: blank.append(('JournalEntry',i,'auction'))
    rows.append(r)
upd('JournalEntry',rows)
upd('JournalLine',[dict(summary=s,entry=e,account=a,debit=dbt,credit=crd) for s,e,a,dbt,crd in lines])
upd('BazaarListing',[dict(title='تمر خلاص فاخر — عبوة 5 كجم',farm='مزرعة النخيل الذهبي',category='تمور',price=95,quantity=200,unit='صندوق',status='نشط',description='تمر خلاص قصيمي درجة أولى، تعبئة كرتون 5 كجم، التوصيل داخل القصيم.'),
 dict(title='خيار بلدي — بيوت محمية',farm='مزرعة الربيع',category='خضروات',price=5,quantity=300,unit='كجم',status='مباع',description='بيع كامل الكمية لمطعم في الخرج.'),
 dict(title='شتلات نخيل سكري',farm='مزرعة السدرة',category='زهور وشتلات',price=120,quantity=50,unit='رأس',status='مسحوب',description='سُحب الإعلان بعد بيع الشتلات خارج المنصة.')])
upd('Notification',[dict(title='تصعيد: رش مبيد فطري — البيت 1',audience='farmer',kind='مهمة',body='المهمة تجاوزت الاستحقاق 2026-09-01 — مستوى التصعيد 1',sentAt='2026-09-04T03:05:00.000Z',status='غير مقروء'),
 dict(title='بانتظار تأكيدك: حصاد الطماطم — البيت 2',audience='farmer',kind='مهمة',body='سلّم العامل دليل الإنجاز',sentAt='2026-09-05T11:21:00.000Z',status='غير مقروء'),
 dict(title='مهمة جديدة: ري البيت المحمي رقم 3',audience='worker',kind='مهمة',body='الاستحقاق 2026-09-08 — مهمة',sentAt='2026-09-05T04:01:00.000Z',status='مقروء'),
 dict(title='رسا عليك لوط تمر خلاص درجة أولى',audience='buyer',kind='مزاد',body='المبلغ 18500 ر.س في مزاد تمور خلاص — الدفعة الأولى',sentAt='2026-08-20T12:00:00.000Z',status='مقروء'),
 dict(title='تمت تسوية مزاد تمور خلاص — الدفعة الأولى',audience='farmer',kind='مزاد',body='الإجمالي 31700 ر.س، العمولة 1426.5 ر.س (4.5% · سوق+فئة)، الضريبة 213.98 ر.س، صافيك 30059.52 ر.س',sentAt='2026-08-20T12:05:00.000Z',status='مقروء'),
 dict(title='قيد جديد JE-2026-0001',audience='finance',kind='فاتورة',body='تم ترحيل قيد تسوية مزاد تمور خلاص — الدفعة الأولى تلقائيًا',sentAt='2026-08-20T12:05:00.000Z',status='غير مقروء')])
DEM={'طماطم':120000,'خيار':80000,'فلفل':40000,'تمر خلاص':200000,'تمر سكري':150000}
G=[('طماطم البيت 1 — موسم الخريف','مزرعة النخيل الذهبي','طماطم','2026-08-15','2026-11-10',36000,80,'نمو'),('طماطم البيت 2','مزرعة النخيل الذهبي','طماطم','2026-07-01','2026-09-05',30000,90,'حصاد'),
 ('خيار الواحة','مزرعة الواحة','خيار','2026-08-20','2026-10-15',24000,70,'نمو'),('فلفل ملون — الربيع','مزرعة الربيع','فلفل','2026-09-01','2026-12-01',12000,60,'مخطط'),
 ('تمر خلاص — نخيل السدرة','مزرعة السدرة','تمر خلاص','2026-03-01','2026-09-20',90000,85,'حصاد'),('تمر سكري — الفيحاء','مزرعة الفيحاء','تمر سكري','2026-03-10','2026-09-25',70000,80,'حصاد'),
 ('طماطم الغدير — موسم مبكر','مزرعة الغدير','طماطم','2026-05-01','2026-07-20',42000,95,'منتهية'),('خيار الربيع','مزرعة الربيع','خيار','2026-09-05','2026-11-01',20000,50,'مخطط')]
def sat(v):
    planned=sum(y*(c/100 if c>0 else 1) for _,_,vv,_,_,y,c,s in G if vv==v and s in ('نمو','حصاد','مخطط'))
    return round(planned/DEM[v]*1000)/10
adv=lambda s: 'السوق مشبّع — يُنصح بتغيير الصنف أو تأجيل الزراعة' if s>=100 else 'اقتراب من التشبّع — قلّل الكمية أو نوّع الأصناف' if s>=70 else 'طلب متاح — الزراعة مناسبة'
upd('GreenhousePlan',[dict(title=t,farm=f,variety=v,plantedOn=p,expectedHarvest=h,expectedYieldKg=y,confidence=c,saturation=sat(v),advice=adv(sat(v)),stage=s) for t,f,v,p,h,y,c,s in G])
app=d.rsplit('/industry/',1)[0]+'/industry/'
if '--patch-plan' in sys.argv:
    path=app+'fixture-plan.json'; j=json.load(open(path,encoding='utf-8')); ents=j['entities']
    for ent,i,k in blank:
        e=next(x for x in ents if x['entity']==ent); e['records'][i].pop(k,None)
    json.dump(j,open(path,'w',encoding='utf-8'),ensure_ascii=False,indent=1); print('plan patched: blanked',len(blank))
print('shards edited')
