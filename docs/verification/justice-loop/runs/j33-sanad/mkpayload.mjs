import fs from 'node:fs';
const t=(name,label,extra={})=>({name,label,type:'text',...extra});
const opt=(name,label,options,extra={})=>({name,label,type:'text',options,...extra});
const num=(name,label,extra={})=>({name,label,type:'number',validation:{min:0},...extra});
const money=(name,label,extra={})=>({name,label,type:'currency',...extra});
const pct=(name,label,extra={})=>({name,label,type:'percent',validation:{min:0,max:100},...extra});
const date=(name,label,extra={})=>({name,label,type:'date',...extra});
const dt=(name,label,extra={})=>({name,label,type:'datetime',...extra});
const rel=(name,label,relationEntity,extra={})=>({name,label,type:'relation',relationEntity,...extra});
const bool=(name,label,extra={})=>({name,label,type:'boolean',...extra});
const auto=(name,label,prefix)=>({name,label,type:'text',required:true,sourceType:'autonumber',autonumberFormat:{prefix,date:'YYYY',padding:4,separator:'-'}});
const st=(value,label,category)=>({value,label,category});
const CATS=[st('تمور','تمور','positive'),st('خضروات','خضروات','info'),st('فواكه','فواكه','info'),st('أعلاف','أعلاف','neutral'),st('مواشي','مواشي','warning')];
const entities=[
 {name:'Farm',label:'مزرعة',requestTerm:['农场','farms'],primaryField:'name',fields:[t('name','اسم المزرعة',{required:true}),t('region','المنطقة',{required:true}),num('areaHectares','المساحة (هكتار)'),t('ownerName','المالك'),t('notes','ملاحظات',{type:'longText'})]},
 {name:'FarmMember',label:'عضو مزرعة',requestTerm:['农场成员','工人','farm_memberships','邀请'],primaryField:'memberName',fields:[
  t('memberName','اسم العضو',{required:true}),rel('farm','المزرعة','Farm',{required:true}),opt('memberRole','الدور',[st('عامل','عامل','info'),st('مشرف','مشرف','positive'),st('مهندس','مهندس','neutral'),st('محاسب','محاسب','neutral')],{required:true}),
  t('phone','الجوال'),{name:'status',label:'حالة العضوية',type:'status',required:true,options:[st('مدعو','مدعو','pending'),st('نشط','نشط','positive'),st('موقوف','موقوف','negative')],
   transitions:[{from:'مدعو',to:'نشط',label:'قبول الدعوة'},{from:'نشط',to:'موقوف',label:'إيقاف',allowedRoles:['farmer','admin']},{from:'موقوف',to:'نشط',label:'إعادة تفعيل',allowedRoles:['farmer','admin']}]}]},
 {name:'Task',label:'مهمة',requestTerm:['任务','tasks','责任链','触发器','逾期','升级','证据'],primaryField:'title',fields:[
  t('title','عنوان المهمة',{required:true}),rel('farm','المزرعة','Farm',{required:true}),rel('assignee','المكلف','FarmMember'),rel('supervisor','المشرف المسؤول','FarmMember'),
  date('dueDate','تاريخ الاستحقاق',{required:true}),num('gracePeriodDays','فترة السماح (أيام)'),opt('priority','الأولوية',[st('عادية','عادية','neutral'),st('مهمة','مهمة','warning'),st('حرجة','حرجة','negative')],{required:true}),
  opt('triggerType','نوع المشغّل',[st('يدوي','يدوي','neutral'),st('دوري','دوري','info'),st('عتبة','عتبة','warning'),st('بعد مهمة','بعد مهمة','info')]),num('repeatEveryDays','التكرار كل (أيام)'),rel('afterTask','تُفعّل بعد مهمة','Task'),
  {name:'status',label:'الحالة',type:'status',required:true,options:[st('DORMANT','خاملة','neutral'),st('ACTIVE','نشطة','info'),st('OVERDUE','متأخرة','negative'),st('AWAITING_CONFIRMATION','بانتظار التأكيد','pending'),st('CRITICAL_CONFIRMATION','تأكيد حرج','warning'),st('COMPLETED','مكتملة','positive'),st('CANCELLED','ملغاة','negative')],
   transitions:[{from:'DORMANT',to:'ACTIVE',label:'تفعيل',sideEffects:{activatedAt:'{{ $now }}'}},{from:'ACTIVE',to:'OVERDUE',label:'تصعيد (متأخرة)',allowedRoles:['farmer','admin']},
    {from:'ACTIVE',to:'AWAITING_CONFIRMATION',label:'تسليم الدليل',requireFields:['evidence'],sideEffects:{submittedAt:'{{ $now }}'}},{from:'OVERDUE',to:'AWAITING_CONFIRMATION',label:'تسليم الدليل (متأخر)',requireFields:['evidence'],sideEffects:{submittedAt:'{{ $now }}'}},
    {from:'AWAITING_CONFIRMATION',to:'CRITICAL_CONFIRMATION',label:'تصعيد التأكيد',allowedRoles:['farmer','admin']},{from:'AWAITING_CONFIRMATION',to:'COMPLETED',label:'تأكيد الإنجاز',allowedRoles:['farmer','admin','finance'],sideEffects:{completedAt:'{{ $now }}'},terminalType:'completed'},
    {from:'CRITICAL_CONFIRMATION',to:'COMPLETED',label:'تأكيد الإنجاز',allowedRoles:['farmer','admin'],sideEffects:{completedAt:'{{ $now }}'},terminalType:'completed'},{from:'AWAITING_CONFIRMATION',to:'ACTIVE',label:'إعادة للعامل',allowedRoles:['farmer','admin']},
    {from:'DORMANT',to:'CANCELLED',label:'إلغاء',allowedRoles:['farmer','admin'],terminalType:'terminated'},{from:'ACTIVE',to:'CANCELLED',label:'إلغاء',allowedRoles:['farmer','admin'],terminalType:'terminated'},{from:'OVERDUE',to:'CANCELLED',label:'إلغاء',allowedRoles:['farmer','admin'],terminalType:'terminated'}]},
  {name:'evidence',label:'دليل الإنجاز (صورة)',type:'image'},t('evidenceNote','ملاحظة العامل',{type:'longText'}),{name:'escalationLevel',label:'مستوى التصعيد',type:'number',derived:true},dt('activatedAt','وقت التفعيل'),dt('submittedAt','وقت التسليم'),dt('completedAt','وقت الإنجاز'),t('description','الوصف',{type:'longText'})]},
 {name:'Category',label:'فئة المنتجات',requestTerm:['品类','分类','categories'],primaryField:'name',fields:[t('name','الفئة',{required:true}),pct('defaultCommissionPercent','عمولة الفئة الافتراضية (%)'),t('notes','ملاحظات',{type:'longText'})]},
 {name:'Market',label:'سوق',requestTerm:['市场','markets','市场经理','覆盖率'],primaryField:'name',fields:[
  t('name','اسم السوق',{required:true}),t('city','المدينة',{required:true}),t('managerName','مدير السوق'),pct('commissionPercent','عمولة السوق (%)'),bool('deferredPaymentAllowed','السماح بالدفع المؤجل',{required:true}),pct('coverageRate','نسبة التغطية (%)'),
  {name:'status',label:'الحالة',type:'status',required:true,options:[st('نشط','نشط','positive'),st('معلق','معلق','neutral')],transitions:[{from:'نشط',to:'معلق',label:'تعليق السوق',allowedRoles:['admin']},{from:'معلق',to:'نشط',label:'تفعيل السوق',allowedRoles:['admin']}]}]},
 {name:'MarketPolicy',label:'سياسة عمولة',requestTerm:['市场政策','费用政策','佣金比例','四级回退'],primaryField:'name',fields:[
  t('name','اسم السياسة',{required:true}),rel('market','السوق (اختياري)','Market'),rel('category','الفئة (اختياري)','Category'),pct('commissionPercent','نسبة العمولة (%)',{required:true}),
  {name:'scope',label:'نطاق التطبيق',type:'text',derived:true,options:[st('سوق+فئة','سوق + فئة','positive'),st('سوق','سوق','info'),st('فئة','فئة','info'),st('عام','عام (افتراضي)','neutral')]},bool('active','فعّالة',{required:true})]},
 {name:'Broker',label:'دلّال',requestTerm:['经纪人','دلال','auction_dalals','佣金','个人多媒体页面'],primaryField:'name',fields:[t('name','اسم الدلّال',{required:true}),t('phone','الجوال'),pct('sharePercent','حصة الدلّال من العمولة (%)'),{name:'mediaLink',label:'صفحة الدلّال (رابط)',type:'url'},{name:'photo',label:'الصورة',type:'image'},t('bio','نبذة',{type:'longText'})]},
 {name:'Auction',label:'مزاد',requestTerm:['拍卖','auctions','支付条件','延期','轮次','结算','VAT'],primaryField:'title',fields:[
  t('title','عنوان المزاد',{required:true}),rel('farm','المزرعة','Farm',{required:true}),rel('market','السوق','Market',{required:true}),rel('category','الفئة','Category',{required:true}),rel('broker','الدلّال','Broker'),
  opt('paymentTerms','شروط الدفع',[st('نقدي','نقدي','positive'),st('مؤجل','مؤجل','warning')],{required:true}),num('deferredDays','مدة التأجيل (أيام)'),date('auctionDate','تاريخ المزاد',{required:true}),
  {name:'totalSales',label:'إجمالي المبيعات',type:'currency',derived:true,rollup:{entity:'AuctionLot',via:'auction',aggregate:'sum',field:'winningBid'}},
  {name:'commissionPercent',label:'نسبة العمولة المطبقة (%)',type:'percent',derived:true},{name:'commissionAmount',label:'العمولة',type:'currency',derived:true},{name:'vatAmount',label:'ضريبة القيمة المضافة (15%)',type:'currency',derived:true},{name:'netToFarmer',label:'صافي المزارع',type:'currency',derived:true},
  {name:'status',label:'الحالة',type:'status',required:true,options:[st('مسودة','مسودة','neutral'),st('مفتوح','مفتوح','info'),st('مغلق','مغلق','pending'),st('مسوّى','مسوّى','positive')],
   transitions:[{from:'مسودة',to:'مفتوح',label:'فتح المزاد',allowedRoles:['farmer','admin','dalal']},{from:'مفتوح',to:'مغلق',label:'إغلاق المزاد',allowedRoles:['dalal','admin']},{from:'مغلق',to:'مسوّى',label:'تسوية وترحيل القيد',allowedRoles:['admin','finance','dalal'],terminalType:'completed'}]},t('notes','ملاحظات',{type:'longText'})]},
 {name:'AuctionLot',label:'لوط (مجموعة بيع)',requestTerm:['拍品','auction_lots','分配','损坏'],primaryField:'product',primaryFieldRepeats:true,fields:[
  t('product','المنتج',{required:true}),rel('auction','المزاد','Auction',{required:true}),num('quantity','الكمية',{required:true}),opt('unit','الوحدة',['كجم','صندوق','رأس','طن'],{required:true}),money('startingPrice','السعر الافتتاحي',{required:true}),
  {name:'highestBid',label:'أعلى مزايدة',type:'currency',derived:true},{name:'highestBidder',label:'صاحب أعلى مزايدة',type:'text',derived:true},{name:'winningBid',label:'سعر الرسو',type:'currency',derived:true},num('damagedQuantity','كمية تالفة'),
  {name:'status',label:'الحالة',type:'status',required:true,options:[st('معروض','معروض','info'),st('مرسى','مرسى','positive'),st('غير مباع','غير مباع','neutral')],transitions:[{from:'معروض',to:'غير مباع',label:'سحب اللوط',allowedRoles:['dalal','admin','farmer']}]}]},
 {name:'Bid',label:'مزايدة',requestTerm:['出价','轮次','auction_rounds','买方'],primaryField:'bidderName',primaryFieldRepeats:true,fields:[
  t('bidderName','اسم المزايد',{required:true}),rel('lot','اللوط','AuctionLot',{required:true}),num('roundNumber','رقم الجولة',{required:true}),money('amount','مبلغ المزايدة',{required:true,validation:{min:0}}),dt('placedAt','وقت المزايدة'),
  {name:'accepted',label:'الأعلى حاليًا',type:'boolean',derived:true}]},
 {name:'Account',label:'حساب محاسبي',requestTerm:['会计账户','accounts','损益表'],primaryField:'code',fields:[t('code','رمز الحساب',{required:true}),t('name','اسم الحساب',{required:true}),
  opt('type','نوع الحساب',[st('أصول','أصول','info'),st('التزامات','التزامات','warning'),st('إيرادات','إيرادات','positive'),st('مصروفات','مصروفات','negative'),st('حقوق ملكية','حقوق ملكية','neutral')],{required:true}),
  {name:'balance',label:'الرصيد',type:'currency',derived:true},t('notes','ملاحظات',{type:'longText'})]},
 {name:'JournalEntry',label:'قيد يومية',requestTerm:['日记账分录','journal_entries','分录自动生成','反转','天课'],primaryField:'number',fields:[
  auto('number','رقم القيد','JE'),date('date','التاريخ',{required:true}),t('description','البيان',{required:true}),opt('source','المصدر',[st('مزاد','مزاد','positive'),st('أجور','أجور','info'),st('استشارات','استشارات','info'),st('يدوي','يدوي','neutral'),st('عكس','قيد عكسي','warning')],{required:true}),
  rel('auction','المزاد المرتبط','Auction'),{name:'debitTotal',label:'إجمالي المدين',type:'currency',derived:true,rollup:{entity:'JournalLine',via:'entry',aggregate:'sum',field:'debit'}},{name:'creditTotal',label:'إجمالي الدائن',type:'currency',derived:true,rollup:{entity:'JournalLine',via:'entry',aggregate:'sum',field:'credit'}},
  {name:'status',label:'الحالة',type:'status',required:true,options:[st('مرحّل','مرحّل','positive'),st('معكوس','معكوس','negative')],transitions:[{from:'مرحّل',to:'معكوس',label:'عكس القيد',allowedRoles:['finance','admin'],terminalType:'terminated'}]},t('notes','ملاحظات',{type:'longText'})]},
 {name:'JournalLine',label:'سطر قيد',requestTerm:['分录行','journal_lines'],primaryField:'summary',primaryFieldRepeats:true,fields:[t('summary','البيان',{required:true}),rel('entry','القيد','JournalEntry',{required:true}),rel('account','الحساب','Account',{required:true}),money('debit','مدين',{required:true,validation:{min:0}}),money('credit','دائن',{required:true,validation:{min:0}})]},
 {name:'BazaarListing',label:'إعلان السوق الشعبي',requestTerm:['集市广告','bazaar_listings','固定价格','多图上传','评论'],primaryField:'title',fields:[
  t('title','عنوان الإعلان',{required:true}),rel('farm','المزرعة','Farm',{required:true}),rel('category','الفئة','Category',{required:true}),money('price','السعر الثابت',{required:true,validation:{min:0}}),num('quantity','الكمية'),opt('unit','الوحدة',['كجم','صندوق','رأس','طن']),
  {name:'image',label:'الصورة',type:'image'},t('description','الوصف',{type:'longText'}),
  {name:'status',label:'الحالة',type:'status',required:true,options:[st('نشط','نشط','positive'),st('مباع','مباع','neutral'),st('مسحوب','مسحوب','negative')],transitions:[{from:'نشط',to:'مباع',label:'تم البيع',allowedRoles:['farmer','admin']},{from:'نشط',to:'مسحوب',label:'سحب الإعلان',allowedRoles:['farmer','admin']}]}]},
 {name:'Notification',label:'إشعار',requestTerm:['通知','user_notifications','铃铛','偏好'],primaryField:'title',primaryFieldRepeats:true,fields:[
  t('title','العنوان',{required:true}),opt('audience','الجهة',[st('farmer','المزارع','info'),st('worker','العامل','info'),st('buyer','المشتري','info'),st('dalal','الدلّال','info'),st('admin','المدير','info'),st('finance','المالية','info')],{required:true}),
  opt('kind','النوع',[st('مهمة','مهمة','info'),st('مزاد','مزاد','positive'),st('فاتورة','فاتورة','warning'),st('رسالة','رسالة','neutral')],{required:true}),t('body','النص',{type:'longText'}),dt('sentAt','وقت الإرسال'),
  {name:'status',label:'الحالة',type:'status',required:true,options:[st('غير مقروء','غير مقروء','pending'),st('مقروء','مقروء','neutral')],transitions:[{from:'غير مقروء',to:'مقروء',label:'تعليم كمقروء'}]}]},
 {name:'GreenhousePlan',label:'خطة زراعية',requestTerm:['温室计划','greenhouse_plans','产量','饱和度','可信度','种植建议'],primaryField:'title',fields:[
  t('title','عنوان الخطة',{required:true}),rel('farm','المزرعة','Farm',{required:true}),opt('variety','الصنف',[st('طماطم','طماطم','positive'),st('خيار','خيار','info'),st('فلفل','فلفل','warning'),st('تمر خلاص','تمر خلاص','positive'),st('تمر سكري','تمر سكري','positive')],{required:true}),
  date('plantedOn','تاريخ الزراعة',{required:true}),date('expectedHarvest','الحصاد المتوقع'),num('expectedYieldKg','الإنتاج المتوقع (كجم)',{required:true}),pct('confidence','درجة الثقة (%)'),
  {name:'saturation',label:'تشبّع السوق للصنف (%)',type:'percent',derived:true},{name:'advice','الاسم':'','label':'التوصية','type':'text','derived':true},
  {name:'stage',label:'المرحلة',type:'status',required:true,options:[st('مخطط','مخطط','neutral'),st('نمو','نمو','info'),st('حصاد','حصاد','warning'),st('منتهية','منتهية','positive')],transitions:[{from:'مخطط',to:'نمو',label:'بدء الزراعة'},{from:'نمو',to:'حصاد',label:'بدء الحصاد'},{from:'حصاد',to:'منتهية',label:'إنهاء الموسم',terminalType:'completed'}]}]},
];
for (const e of entities) for (const f of e.fields) delete f['الاسم'];
const full={read:true,create:true,update:true,delete:true,transitions:true,actions:true};
const ro={read:true}; const rt={read:true,transitions:true,actions:true}; const rc={read:true,create:true}; const rcu={read:true,create:true,update:true,transitions:true,actions:true};
const all=(g)=>Object.fromEntries(entities.map(e=>[e.name,{...g}]));
const roles={defaultRole:'buyer',roles:{
 buyer:{label:'مشتري',entities:{...all(ro),Bid:{...rc},Notification:{...rt}}},
 farmer:{label:'مزارع',entities:{...all(ro),Farm:{...full},FarmMember:{...full},Task:{...full},Auction:{...full},AuctionLot:{...full},BazaarListing:{...full},GreenhousePlan:{...full},Notification:{...rt},Bid:{...ro}}},
 worker:{label:'عامل',entities:{...all(ro),Task:{...rcu},Notification:{...rt},FarmMember:{...rt}}},
 dalal:{label:'دلّال',entities:{...all(ro),Auction:{...rcu},AuctionLot:{...rcu},Bid:{...rc},Broker:{...rcu},Notification:{...rt}}},
 finance:{label:'مالية / مهندس',entities:{...all(ro),Account:{...full},JournalEntry:{...full},JournalLine:{...full},Auction:{...rt},Task:{...rt},Notification:{...rt}}},
 admin:{label:'مدير المنصة',entities:all(full)},
}};
const list=(id,title,entity,columns,filterFields,extra={})=>({id,route:'/'+id,title,type:'EntityList',entity,actions:['create','update','delete'],columns,filterFields,...extra});
const queries=[
 {id:'open-auctions',label:'المزادات المفتوحة',source:'Auction',where:"record.status == 'مفتوح'",sort:[{field:'auctionDate',dir:'desc'}]},
 {id:'active-listings',label:'الإعلانات النشطة',source:'BazaarListing',where:"record.status == 'نشط'"},
 {id:'open-tasks',label:'المهام المفتوحة',source:'Task',where:"record.status not in ['COMPLETED','CANCELLED']",sort:[{field:'dueDate',dir:'asc'}]},
 {id:'unread',label:'إشعارات غير مقروءة',source:'Notification',where:"record.status == 'غير مقروء'",sort:[{field:'sentAt',dir:'desc'}]},
];
const views=[
 {id:'dashboard',route:'/dashboard',title:'لوحة سند',type:'Dashboard',entities:['Task','Auction','JournalEntry','BazaarListing'],metrics:[
  {id:'tasks',label:'المهام',entity:'Task',aggregate:'count'},{id:'sales',label:'مبيعات المزادات',entity:'Auction',field:'totalSales',aggregate:'sum'},{id:'commission',label:'العمولات',entity:'Auction',field:'commissionAmount',aggregate:'sum'},{id:'listings',label:'إعلانات السوق الشعبي',entity:'BazaarListing',aggregate:'count'}]},
 {id:'tasks-board',route:'/tasks-board',title:'لوحة المهام',type:'KanbanBoard',entity:'Task',stateField:'status',colorField:'status',actions:['create','update'],columns:['title','farm','assignee','dueDate','priority','escalationLevel']},
 list('tasks','المهام','Task',['title','farm','assignee','supervisor','dueDate','gracePeriodDays','priority','triggerType','escalationLevel','status'],['farm','assignee','status','priority','dueDate'],{colorField:'status',query:'open-tasks'}),
 list('all-tasks','كل المهام (بما فيها المكتملة)','Task',['title','farm','assignee','dueDate','status','completedAt'],['farm','status'],{colorField:'status'}),
 {id:'tasks-calendar',route:'/tasks-calendar',title:'تقويم المهام',type:'CalendarView',entity:'Task',schedule:{dateField:'dueDate',categoryField:'priority'}},
 list('farms','المزارع','Farm',['name','region','areaHectares','ownerName'],['region']),
 list('members','أعضاء المزارع والعمال','FarmMember',['memberName','farm','memberRole','phone','status'],['farm','memberRole','status'],{colorField:'status'}),
 list('auctions','المزادات','Auction',['title','farm','market','category','broker','paymentTerms','auctionDate','totalSales','commissionPercent','commissionAmount','vatAmount','netToFarmer','status'],['market','category','status','paymentTerms'],{colorField:'status'}),
 {id:'open-auctions',route:'/open-auctions',title:'المزادات المفتوحة الآن',type:'EntityList',entity:'Auction',readOnly:true,query:'open-auctions',columns:['title','market','category','broker','auctionDate','totalSales','status'],filterFields:['market','category'],colorField:'status'},
 list('lots','اللوطات','AuctionLot',['product','auction','quantity','unit','startingPrice','highestBid','highestBidder','winningBid','damagedQuantity','status'],['auction','status'],{colorField:'status'}),
 list('bids','المزايدات','Bid',['bidderName','lot','roundNumber','amount','placedAt','accepted'],['lot','roundNumber']),
 list('brokers','الدلّالون','Broker',['name','phone','sharePercent','mediaLink'],[]),
 list('markets','الأسواق','Market',['name','city','managerName','commissionPercent','deferredPaymentAllowed','coverageRate','status'],['city','status'],{colorField:'status'}),
 list('policies','سياسات العمولة','MarketPolicy',['name','market','category','commissionPercent','scope','active'],['market','category','scope','active']),
 list('categories','فئات المنتجات','Category',['name','defaultCommissionPercent'],[]),
 list('bazaar','السوق الشعبي (إعلانات)','BazaarListing',['title','farm','category','price','quantity','unit','status'],['category','status','farm'],{colorField:'status',query:'active-listings'}),
 list('bazaar-all','كل الإعلانات','BazaarListing',['title','farm','category','price','status'],['category','status'],{colorField:'status'}),
 list('journal','قيود اليومية','JournalEntry',['number','date','description','source','auction','debitTotal','creditTotal','status'],['source','status','date'],{colorField:'status'}),
 list('journal-lines','سطور القيود','JournalLine',['summary','entry','account','debit','credit'],['entry','account']),
 list('accounts','دليل الحسابات','Account',['code','name','type','balance'],['type']),
 {id:'pnl-chart',route:'/pnl-chart',title:'الإيرادات والمصروفات',type:'Chart',entity:'Account',charts:[{id:'by-type',title:'الأرصدة حسب نوع الحساب',entity:'Account',xField:'type',yField:'balance',chartType:'bar',aggregate:'sum'},{id:'sales-by-market',title:'مبيعات المزادات حسب السوق',entity:'Auction',xField:'market',yField:'totalSales',chartType:'bar',aggregate:'sum'}]},
 list('notifications','مركز الإشعارات','Notification',['title','audience','kind','sentAt','status'],['audience','kind','status'],{colorField:'status',query:'unread'}),
 list('notifications-all','كل الإشعارات','Notification',['title','audience','kind','sentAt','status'],['audience','kind','status'],{colorField:'status'}),
 list('greenhouse','الخطط الزراعية والذكاء الزراعي','GreenhousePlan',['title','farm','variety','plantedOn','expectedHarvest','expectedYieldKg','confidence','saturation','advice','stage'],['farm','variety','stage'],{colorField:'stage'}),
];
const nav=[['اللوحة','dashboard'],['لوحة المهام','tasks-board','المهام'],['المهام المفتوحة','tasks','المهام'],['كل المهام','all-tasks','المهام'],['تقويم المهام','tasks-calendar','المهام'],
 ['المزادات','auctions','المزادات'],['المفتوحة الآن','open-auctions','المزادات'],['اللوطات','lots','المزادات'],['المزايدات','bids','المزادات'],['الدلّالون','brokers','المزادات'],
 ['السوق الشعبي','bazaar','السوق الشعبي'],['كل الإعلانات','bazaar-all','السوق الشعبي'],
 ['قيود اليومية','journal','المحاسبة'],['سطور القيود','journal-lines','المحاسبة'],['دليل الحسابات','accounts','المحاسبة'],['الإيرادات والمصروفات','pnl-chart','المحاسبة'],
 ['الأسواق','markets','الأسواق والسياسات'],['سياسات العمولة','policies','الأسواق والسياسات'],['الفئات','categories','الأسواق والسياسات'],
 ['المزارع','farms','المزارع'],['الأعضاء والعمال','members','المزارع'],['الخطط الزراعية','greenhouse','المزارع'],
 ['الإشعارات','notifications','الإشعارات'],['كل الإشعارات','notifications-all','الإشعارات']].map(([label,view,group])=>group?{label,view,group}:{label,view});
const pres={Farm:'Farm directory',FarmMember:'Members and workers under their farm with invitation status',Task:'Task ledger with the six-state lifecycle, evidence photo and escalation level',Category:'Product categories with default commission',Market:'Market list with commission, deferred-payment switch and coverage',MarketPolicy:'Commission policy rows resolved market+category → market → category → global',Broker:'Broker profile with commission share and media link',Auction:'Auction header with settlement figures (sales, commission, VAT, net)',AuctionLot:'Lots under an auction with highest bid and hammer price',Bid:'Bid rounds under a lot',Account:'Chart of accounts with running balance',JournalEntry:'Voucher with lines and debit/credit totals',JournalLine:'Two-column money lines under a voucher',BazaarListing:'Fixed-price listing cards with photo',Notification:'Notification inbox per audience',GreenhousePlan:'Planting plan with yield forecast, confidence and market saturation advice'};
const payload={name:'منصة سند',subtitle:'المزارع والمهام والمزادات والسوق الشعبي والمحاسبة في منصة واحدة',audience:'tob',locale:'ar-SA',languages:['ar'],currency:'SAR',roles,views,queries,navigation:nav,
 roleLandingViews:{buyer:'open-auctions',farmer:'dashboard',worker:'tasks',dalal:'auctions',finance:'journal',admin:'dashboard'},
 entityPresentation:entities.map(e=>({entityName:e.name,preferredPattern:pres[e.name],rationale:'Named in the request as a core table'})),
 evalAccess:{passcode:'EvalOnly!2026',loginPath:'/login',accounts:[{identifier:'eval.role1@example.test',role:'farmer'},{identifier:'eval.role2@example.test',role:'worker'},{identifier:'eval.role3@example.test',role:'buyer'},{identifier:'eval.role4@example.test',role:'dalal'},{identifier:'eval.role5@example.test',role:'admin'},{identifier:'eval.role6@example.test',role:'finance'}]},
 entities};
fs.writeFileSync('/home/ubuntu/lhs/jt-runs/sanad08/payload.json',JSON.stringify(payload,null,1));
console.log('entities',entities.length,'fields',entities.reduce((n,e)=>n+e.fields.length,0),'views',views.length);
