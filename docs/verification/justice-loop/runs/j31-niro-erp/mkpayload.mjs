import fs from 'node:fs';
const t=(name,label,extra={})=>({name,label,type:'text',...extra});
const opt=(name,label,options,extra={})=>({name,label,type:'text',options,...extra});
const num=(name,label,extra={})=>({name,label,type:'number',validation:{min:0},...extra});
const rel=(name,label,relationEntity,extra={})=>({name,label,type:'relation',relationEntity,...extra});
const bool=(name,label,extra={})=>({name,label,type:'boolean',...extra});
const dt=(name,label,extra={})=>({name,label,type:'datetime',...extra});
const auto=(name,label,prefix)=>({name,label,type:'text',required:true,sourceType:'autonumber',autonumberFormat:{prefix,date:'YYYY',padding:4,separator:'-'}});
const st=(value,label,category)=>({value,label,category});
const entities=[
 {name:'Customer',label:'Müşteri',requestTerm:['客户','客户特定配方'],primaryField:'name',fields:[t('name','Müşteri adı',{required:true}),t('contact','İletişim'),t('notes','Notlar',{type:'longText'})]},
 {name:'Product',label:'Ürün',requestTerm:['产品','Product','产品代码'],primaryField:'code',fields:[
  t('code','Ürün kodu',{required:true}),t('name','Ürün adı',{required:true}),opt('unit','Birim',['adet','kg','m'],{required:true}),
  opt('kind','Ürün türü',[st('mamul','Mamul','positive'),st('yari_mamul','Yarı mamul','info'),st('hammadde','Hammadde / sac','neutral')],{required:true}),
  {name:'stockQuantity',label:'Toplam stok',type:'number',derived:true,rollup:{entity:'Lot',via:'product',aggregate:'sum',field:'quantity'}},t('notes','Notlar',{type:'longText'})]},
 {name:'ProductVariant',label:'Ürün varyantı',requestTerm:['变体','变体码','VariantCode','变体解析'],primaryField:'sku',fields:[
  {name:'sku',label:'SKU (ürün + varyant)',type:'text',derived:true},t('variantCode','Varyant kodu',{required:true}),rel('product','Ürün','Product',{required:true}),t('description','Açıklama'),
  {name:'stockQuantity',label:'Varyant stoku',type:'number',derived:true,rollup:{entity:'Lot',via:'variant',aggregate:'sum',field:'quantity'}},
  {name:'hasStock',label:'Stokta var',type:'boolean',derived:true}]},
 {name:'WorkCenter',label:'İş merkezi',requestTerm:['工作中心','工作站','WorkCenter','IsCutting'],primaryField:'name',fields:[
  t('name','İş merkezi adı',{required:true}),t('code','Kod'),bool('isCutting','Kesim merkezi (IsCutting)',{required:true}),
  opt('operationType','Operasyon türü',[st('kesim','Kesim','warning'),st('bukme','Bükme','info'),st('montaj','Montaj','positive'),st('diger','Diğer','neutral')],{required:true}),
  t('authorizedUsers','Yetkili kullanıcılar'),t('notes','Notlar',{type:'longText'})]},
 {name:'Recipe',label:'Reçete (BOM)',requestTerm:['配方','Recipe','多级BOM','phantom'],primaryField:'name',fields:[
  t('name','Reçete adı',{required:true}),rel('outputProduct','Çıktı ürün','Product',{required:true}),bool('isPhantom','Phantom (şablon)'),
  rel('customer','Müşteriye özel','Customer'),rel('phantomTemplate','Referans phantom reçete','Recipe'),t('notes','Notlar',{type:'longText'})]},
 {name:'RecipeGroup',label:'Reçete grubu',requestTerm:['组','Group','固定、变体、可选部件'],primaryField:'name',primaryFieldRepeats:true,fields:[
  t('name','Grup adı',{required:true}),rel('recipe','Reçete','Recipe',{required:true}),num('sequence','Sıra',{required:true}),
  opt('partKind','Parça türü',[st('sabit','Sabit','positive'),st('varyant','Varyant','info'),st('opsiyonel','Opsiyonel','neutral')],{required:true})]},
 {name:'RecipeOperation',label:'Reçete operasyonu',requestTerm:['操作','Operation','操作关联工作中心'],primaryField:'name',primaryFieldRepeats:true,fields:[
  t('name','Operasyon adı',{required:true}),rel('recipe','Reçete','Recipe',{required:true}),rel('group','Grup','RecipeGroup'),rel('workCenter','İş merkezi','WorkCenter',{required:true}),
  num('sequence','Sıra',{required:true}),rel('component','Kullanılan parça','Product'),num('quantityPerUnit','Birim başına miktar'),t('notes','Notlar',{type:'longText'})]},
 {name:'GoodsReceipt',label:'Mal kabul (irsaliye)',requestTerm:['进货单'],primaryField:'number',fields:[
  t('number','İrsaliye no',{required:true}),t('supplier','Tedarikçi',{required:true}),{name:'receiptDate',label:'Kabul tarihi',type:'date',required:true},t('notes','Notlar',{type:'longText'})]},
 {name:'Lot',label:'Stok partisi (Lot)',requestTerm:['库存批次','Lot','长宽','厚度','密度','残料'],primaryField:'lotNumber',fields:[
  auto('lotNumber','Lot no','LOT'),rel('product','Ürün','Product',{required:true}),rel('variant','Varyant','ProductVariant'),rel('receipt','İrsaliye','GoodsReceipt'),
  num('length','Uzunluk (mm)'),num('width','Genişlik (mm)'),num('thickness','Kalınlık (mm)'),num('density','Yoğunluk (kg/m³)'),num('quantity','Miktar',{required:true}),
  opt('origin','Kaynak',[st('satin_alma','Satın alma','neutral'),st('artik','Kesim artığı','info'),st('uretim','Üretim','positive')],{required:true}),
  {name:'status',label:'Durum',type:'status',required:true,options:[st('kullanilabilir','Kullanılabilir','positive'),st('tukendi','Tükendi','neutral')],
   transitions:[{from:'kullanilabilir',to:'tukendi',label:'Tükendi olarak işaretle',terminalType:'terminated'}]}]},
 {name:'SalesOrder',label:'Sipariş',requestTerm:['订单','订单管理','序列号','已交付订单'],primaryField:'orderNumber',fields:[
  t('orderNumber','Sipariş no',{required:true}),rel('customer','Müşteri','Customer',{required:true}),rel('product','Ürün','Product',{required:true}),rel('variant','Varyant','ProductVariant'),
  t('serialNumber','Seri no'),{name:'serialDuplicate',label:'Seri no tekrarı (uyarı)',type:'boolean',derived:true},num('quantity','Miktar',{required:true}),
  {name:'orderDate',label:'Sipariş tarihi',type:'date',required:true},{name:'deliveryDate',label:'Teslim tarihi',type:'date'},
  {name:'status',label:'Durum',type:'status',required:true,options:[st('acik','Açık','info'),st('uretimde','Üretimde','pending'),st('teslim_edildi','Teslim edildi','positive'),st('kapandi','Kapatıldı','neutral')],
   transitions:[{from:'acik',to:'uretimde',label:'Üretime al'},{from:'uretimde',to:'teslim_edildi',label:'Sevk et',sideEffects:{deliveryDate:'{{ $now }}'}},
    {from:'teslim_edildi',to:'kapandi',label:'Siparişi kapat',allowedRoles:['accountant'],terminalType:'completed'}]},t('notes','Notlar',{type:'longText'})]},
 {name:'WorkOrder',label:'İş emri',requestTerm:['工单','WorkOrder','工单释放','物料可用性报告','子工单'],primaryField:'number',fields:[
  auto('number','İş emri no','WO'),rel('order','Sipariş','SalesOrder'),rel('recipe','Reçete','Recipe',{required:true}),rel('product','Ürün','Product',{required:true}),
  rel('parentWorkOrder','Ana iş emri','WorkOrder'),num('quantity','Miktar',{required:true}),num('completedQuantity','Tamamlanan miktar'),
  {name:'progress',label:'İlerleme (%)',type:'percent',derived:true},
  opt('materialStatus','Malzeme durumu',[st('kontrol_edilmedi','Kontrol edilmedi','neutral'),st('yeterli','Yeterli','positive'),st('eksik','Eksik','negative')]),
  {name:'materialReport',label:'Malzeme kullanılabilirlik raporu',type:'longText',derived:true},
  {name:'status',label:'Durum',type:'status',required:true,options:[st('taslak','Taslak','neutral'),st('kontrol_edildi','Malzeme kontrol edildi','info'),st('serbest','Serbest bırakıldı','info'),st('devam_ediyor','Devam ediyor','pending'),st('tamamlandi','Tamamlandı','positive')],
   transitions:[{from:'taslak',to:'kontrol_edildi',label:'Malzeme kontrolü (rapor al)',allowedRoles:['planner']},{from:'kontrol_edildi',to:'taslak',label:'Taslağa döndür',allowedRoles:['planner']},
    {from:'kontrol_edildi',to:'serbest',label:'Serbest bırak',allowedRoles:['planner']},{from:'serbest',to:'devam_ediyor',label:'Başlat',allowedRoles:['worker','operator','planner'],sideEffects:{startedAt:'{{ $now }}'}},
    {from:'devam_ediyor',to:'tamamlandi',label:'Tamamla',allowedRoles:['worker','operator','planner'],sideEffects:{endedAt:'{{ $now }}'},terminalType:'completed'}]},
  dt('startedAt','Başlangıç'),dt('endedAt','Bitiş'),t('worker','İşçi'),t('notes','Notlar',{type:'longText'})]},
 {name:'WorkOrderOperation',label:'İş emri operasyonu',requestTerm:['车间作业','切割队列','操作开始/结束时间','工作站任务'],primaryField:'name',primaryFieldRepeats:true,fields:[
  t('name','Operasyon',{required:true}),rel('workOrder','İş emri','WorkOrder',{required:true}),rel('workCenter','İş merkezi','WorkCenter',{required:true}),num('sequence','Sıra',{required:true}),
  opt('operationType','Operasyon türü',[st('kesim','Kesim','warning'),st('bukme','Bükme','info'),st('montaj','Montaj','positive'),st('diger','Diğer','neutral')]),
  {name:'isCutting',label:'Kesim kuyruğunda',type:'boolean',derived:true},
  {name:'status',label:'Durum',type:'status',required:true,options:[st('bekliyor','Bekliyor','neutral'),st('devam_ediyor','Devam ediyor','pending'),st('bitti','Bitti','positive')],
   transitions:[{from:'bekliyor',to:'devam_ediyor',label:'Başlat',sideEffects:{startedAt:'{{ $now }}'}},{from:'devam_ediyor',to:'bitti',label:'Bitir',sideEffects:{endedAt:'{{ $now }}'}}]},
  dt('startedAt','Başlangıç'),dt('endedAt','Bitiş'),t('worker','İşçi'),num('completedQuantity','Tamamlanan')]},
 {name:'NestingReport',label:'Yerleşim (nesting) raporu',requestTerm:['嵌套报告','切割计划','板材','零件','工具','预计时间'],primaryField:'number',fields:[
  auto('number','Rapor no','NEST'),rel('workOrder','İş emri','WorkOrder',{required:true}),rel('lot','Sac partisi','Lot',{required:true}),
  num('plannedSheets','Planlanan sac',{required:true}),num('plannedParts','Planlanan parça',{required:true}),t('tool','Takım / araç'),num('estimatedMinutes','Tahmini süre (dk)'),
  num('actualSheets','Kesilen sac'),num('actualParts','Çıkan parça'),num('remnantLength','Artık uzunluk (mm)'),num('remnantWidth','Artık genişlik (mm)'),num('remnantQuantity','Artık adet'),
  {name:'status',label:'Durum',type:'status',required:true,options:[st('planlandi','Planlandı','info'),st('kesildi','Kesildi','positive')],
   transitions:[{from:'planlandi',to:'kesildi',label:'Kesimi kaydet',allowedRoles:['operator','cutting_supervisor','worker'],requireFields:['actualSheets','actualParts']}]},t('notes','Notlar',{type:'longText'})]},
 {name:'UnplannedPart',label:'Plansız parça (tampon)',requestTerm:['计划外零件','冗余切割','缓冲池'],primaryField:'name',primaryFieldRepeats:true,fields:[
  t('name','Parça',{required:true}),rel('product','Ürün','Product'),rel('report','Yerleşim raporu','NestingReport'),num('quantity','Adet',{required:true}),
  {name:'status',label:'Durum',type:'status',required:true,options:[st('tamponda','Tamponda','info'),st('kullanildi','Kullanıldı','positive')],transitions:[{from:'tamponda',to:'kullanildi',label:'Kullanıldı',terminalType:'completed'}]},t('notes','Notlar',{type:'longText'})]},
];
const full={read:true,create:true,update:true,delete:true,transitions:true,actions:true};
const ro={read:true}; const rt={read:true,transitions:true,actions:true}; const rut={read:true,update:true,transitions:true,actions:true};
const all=(grant)=>Object.fromEntries(entities.map(e=>[e.name,{...grant}]));
const roles={defaultRole:'viewer',roles:{
 viewer:{label:'Pano izleyici',entities:all(ro)},
 accountant:{label:'Muhasebe',entities:{...all(ro),SalesOrder:{...full},Customer:{...full}}},
 worker:{label:'Üretim işçisi',entities:{...all(ro),WorkOrder:{...rut},WorkOrderOperation:{...rut},NestingReport:{...rut},UnplannedPart:{...full}}},
 operator:{label:'İstasyon operatörü',entities:{...all(ro),WorkOrderOperation:{...rut},NestingReport:{...rut},UnplannedPart:{...full},Lot:{read:true,create:true,update:true}}},
 cutting_supervisor:{label:'Kesim planlama sorumlusu',entities:{...all(ro),NestingReport:{...full},UnplannedPart:{...full},Lot:{...full},WorkOrderOperation:{...rut}}},
 planner:{label:'Planlamacı',entities:{...all(full)}},
}};
const list=(id,title,entity,columns,filterFields,extra={})=>({id,route:'/'+id,title,type:'EntityList',entity,actions:['create','update','delete'],columns,filterFields,...extra});
const queries=[
 {id:'kesim-kuyrugu',label:'Kesim kuyruğu',source:'WorkOrderOperation',where:"record.isCutting == true",sort:[{field:'sequence',dir:'asc'}]},
 {id:'acik-operasyonlar',label:'Bekleyen ve süren operasyonlar',source:'WorkOrderOperation',where:"record.status != 'bitti'",sort:[{field:'sequence',dir:'asc'}]},
 {id:'teslim-edilenler',label:'Teslim edilen siparişler',source:'SalesOrder',where:"record.status in ['teslim_edildi','kapandi']",sort:[{field:'orderDate',dir:'desc'}]},
 {id:'kullanilabilir-lotlar',label:'Kullanılabilir partiler',source:'Lot',where:"record.status == 'kullanilabilir'"},
];
const views=[
 {id:'dashboard',route:'/dashboard',title:'Üretim panosu',type:'Dashboard',entities:['WorkOrder','WorkOrderOperation','SalesOrder','Lot'],metrics:[
  {id:'wo',label:'İş emirleri',entity:'WorkOrder',aggregate:'count'},{id:'done',label:'Tamamlanan miktar',entity:'WorkOrder',field:'completedQuantity',aggregate:'sum'},
  {id:'ops',label:'Operasyonlar',entity:'WorkOrderOperation',aggregate:'count'},{id:'orders',label:'Siparişler',entity:'SalesOrder',aggregate:'count'}]},
 {id:'atolye-panosu',route:'/atolye-panosu',title:'Atölye panosu (iş emirleri)',type:'KanbanBoard',entity:'WorkOrder',stateField:'status',colorField:'status',actions:['create','update'],columns:['number','product','order','quantity','completedQuantity','progress','materialStatus']},
 {id:'uretim-grafikleri',route:'/uretim-grafikleri',title:'Üretim grafikleri',type:'Chart',entity:'WorkOrder',charts:[
  {id:'wo-durum',title:'İş emirleri · duruma göre',entity:'WorkOrder',xField:'status',yField:'quantity',chartType:'bar',aggregate:'sum'},
  {id:'op-merkez',title:'Operasyonlar · iş merkezine göre',entity:'WorkOrderOperation',xField:'workCenter',yField:'sequence',chartType:'bar',aggregate:'count'}]},
 list('siparisler','Siparişler','SalesOrder',['orderNumber','customer','product','variant','serialNumber','serialDuplicate','quantity','orderDate','deliveryDate','status'],['customer','status','orderDate'],{colorField:'status'}),
 {id:'teslim-edilen-siparisler',route:'/teslim-edilen-siparisler',title:'Teslim edilen siparişler',type:'EntityList',entity:'SalesOrder',readOnly:true,query:'teslim-edilenler',columns:['orderNumber','customer','product','quantity','deliveryDate','status'],filterFields:['customer','status'],colorField:'status'},
 list('is-emirleri','İş emirleri','WorkOrder',['number','order','product','recipe','quantity','completedQuantity','progress','materialStatus','status','parentWorkOrder'],['status','materialStatus','product','recipe'],{colorField:'status'}),
 {id:'operasyonlar',route:'/operasyonlar',title:'Operasyonlar (atölye görevleri)',type:'EntityList',entity:'WorkOrderOperation',actions:['update'],query:'acik-operasyonlar',columns:['name','workOrder','workCenter','sequence','operationType','status','startedAt','endedAt','worker'],filterFields:['workCenter','status','operationType'],colorField:'status'},
 {id:'kesim-kuyrugu',route:'/kesim-kuyrugu',title:'Kesim kuyruğu',type:'EntityList',entity:'WorkOrderOperation',actions:['update'],query:'kesim-kuyrugu',columns:['name','workOrder','workCenter','sequence','status','startedAt','endedAt'],filterFields:['workCenter','status'],colorField:'status'},
 list('yerlesim-raporlari','Yerleşim (nesting) raporları','NestingReport',['number','workOrder','lot','plannedSheets','plannedParts','tool','estimatedMinutes','actualSheets','actualParts','remnantQuantity','status'],['workOrder','status'],{colorField:'status'}),
 list('plansiz-parcalar','Plansız parçalar','UnplannedPart',['name','product','report','quantity','status'],['product','status']),
 list('lotlar','Stok partileri','Lot',['lotNumber','product','variant','length','width','thickness','density','quantity','origin','status','receipt'],['product','origin','status'],{colorField:'status'}),
 list('mal-kabul','Mal kabul','GoodsReceipt',['number','supplier','receiptDate'],['receiptDate']),
 list('urunler','Ürünler','Product',['code','name','kind','unit','stockQuantity'],['kind']),
 list('varyantlar','Ürün varyantları','ProductVariant',['sku','variantCode','product','description','stockQuantity','hasStock'],['product','hasStock']),
 list('receteler','Reçeteler (BOM)','Recipe',['name','outputProduct','isPhantom','customer','phantomTemplate'],['outputProduct','isPhantom','customer']),
 list('recete-gruplari','Reçete grupları','RecipeGroup',['name','recipe','sequence','partKind'],['recipe','partKind']),
 list('recete-operasyonlari','Reçete operasyonları','RecipeOperation',['name','recipe','group','sequence','workCenter','component','quantityPerUnit'],['recipe','workCenter']),
 list('is-merkezleri','İş merkezleri','WorkCenter',['name','code','operationType','isCutting','authorizedUsers'],['operationType','isCutting']),
 list('musteriler','Müşteriler','Customer',['name','contact'],[]),
];
const nav=[['Pano','dashboard'],['Atölye panosu','atolye-panosu','Üretim'],['Grafikler','uretim-grafikleri','Üretim'],['İş emirleri','is-emirleri','Üretim'],['Operasyonlar','operasyonlar','Üretim'],['Kesim kuyruğu','kesim-kuyrugu','Kesim'],['Yerleşim raporları','yerlesim-raporlari','Kesim'],['Plansız parçalar','plansiz-parcalar','Kesim'],
 ['Siparişler','siparisler','Satış'],['Teslim edilenler','teslim-edilen-siparisler','Satış'],['Müşteriler','musteriler','Satış'],
 ['Stok partileri','lotlar','Stok'],['Mal kabul','mal-kabul','Stok'],['Ürünler','urunler','Ürün ağacı'],['Varyantlar','varyantlar','Ürün ağacı'],['Reçeteler','receteler','Ürün ağacı'],['Reçete grupları','recete-gruplari','Ürün ağacı'],['Reçete operasyonları','recete-operasyonlari','Ürün ağacı'],['İş merkezleri','is-merkezleri','Ürün ağacı']]
 .map(([label,view,group])=>group?{label,view,group}:{label,view});
const actions=[{id:'malzeme-kontrolu',label:'Malzeme kontrolü (rapor al)',entity:'WorkOrder',type:'run_workflow',workflowId:'malzeme-kontrolu'}];
const workflows=[{id:'malzeme-kontrolu',label:'Malzeme kullanılabilirlik raporu',enabled:true,trigger:{type:'record_command',entity:'WorkOrder',actionId:'malzeme-kontrolu',label:'Malzeme kontrolü'},
 steps:[{id:'flag',type:'update_record',values:{materialStatus:'kontrol_edilmedi'}}]}];
const pres={Customer:'Customer directory',Product:'Product master with code, kind and rolled-up stock',ProductVariant:'Variants under their product, code unique per product',WorkCenter:'Work centre list with the IsCutting flag',Recipe:'BOM header; groups and operations are read as a tree under it',RecipeGroup:'Ordered groups under a recipe',RecipeOperation:'Ordered operations under a recipe, each at a work centre',GoodsReceipt:'Receipt header that lots point at',Lot:'Sheet/lot ledger with dimensions and quantity',SalesOrder:'Order ledger with status and a serial-duplicate flag',WorkOrder:'Work order with material status, progress and sub work orders',WorkOrderOperation:'Shop-floor task list ordered by sequence; cutting tasks form the queue',NestingReport:'Cutting plan per work order and lot with actuals and remnant',UnplannedPart:'Buffer pool of surplus cut parts'};
const payload={name:'Niro ERP',subtitle:'Çok seviyeli reçete, kesim planlama, atölye takibi ve üretim panosu',audience:'tob',locale:'tr-TR',languages:['tr','en'],currency:'TRY',roles,views,queries,navigation:nav,
 roleLandingViews:{viewer:'dashboard',accountant:'dashboard',worker:'dashboard',operator:'dashboard',cutting_supervisor:'dashboard',planner:'dashboard'},
 entityPresentation:entities.map(e=>({entityName:e.name,preferredPattern:pres[e.name],rationale:'Named in the request as a core object'})),
 evalAccess:{passcode:'EvalOnly!2026',loginPath:'/login',accounts:[{identifier:'eval.role1@example.test',role:'accountant'},{identifier:'eval.role2@example.test',role:'worker'},{identifier:'eval.role3@example.test',role:'operator'},{identifier:'eval.role4@example.test',role:'cutting_supervisor'},{identifier:'eval.role5@example.test',role:'planner'},{identifier:'eval.role6@example.test',role:'viewer'}]},
 entities};
fs.writeFileSync('/home/ubuntu/lhs/jt-runs/niro11/payload.json',JSON.stringify(payload,null,1));
console.log('entities',entities.length,'fields',entities.reduce((n,e)=>n+e.fields.length,0),'views',views.length,'roles',Object.keys(roles.roles).length);
