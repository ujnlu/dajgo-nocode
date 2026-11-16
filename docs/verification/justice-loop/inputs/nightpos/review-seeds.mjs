// 确定性审校：只改值、不增删记录、不碰契约未声明的键。日本夜间娱乐连锁，金额为整数日元。
import fs from 'node:fs';
const D='/tmp/jt-fable-nightpos/app/generated-app/industry/fixture-review';
const load=e=>{const s=JSON.parse(fs.readFileSync(`${D}/${e}.json`,'utf8'));const declared=new Set((s.fields||[]).map(f=>f.name));if(declared.size)for(const r of s.records)for(const k of Object.keys(r))if(!declared.has(k))delete r[k];s.__declared=declared;return s;};
const save=(e,s)=>{delete s.__declared;fs.writeFileSync(`${D}/${e}.json`,JSON.stringify(s,null,1));};
const pick=(a,i)=>a[i%a.length];
const stamp=(day,h,m=0)=>`${day}T${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:00.000Z`;
const pairOf=(s,i)=>(s.pairing||[])[i]||{};
let s;

const plans=[['标准版',48000,3,30],['专业版',98000,10,120],['旗舰版',198000,50,600]];
s=load('Plan');s.records.forEach((r,i)=>{const p=pick(plans,i);const n=Math.floor(i/3);r.name=n?`${p[0]}（${['','年付','夜间限定','试用'][n]}）`:p[0];r.monthlyFee=p[1]-n*3000;r.storeQuota=p[2];r.staffQuota=p[3];r.features=pick(['开台、点单、结账、楼面设置、商品管理','标准版全部功能，另含多门店汇总、跨店调拨、工资核算','专业版全部功能，另含区域管理、接口对接、专属支持'],i);r.active=n===0;});save('Plan',s);

const merchants=[['夜曲控股','M-1001','夜曲餐饮管理有限公司','03-6421-1180'],['银座璃光','M-1002','璃光娱乐股份有限公司','03-6421-2204'],['大阪午夜企划','M-1003','午夜企划株式会社','06-6312-8840'],['福冈南十字','M-1004','南十字有限公司','092-733-1120'],['名古屋雅凡斯','M-1005','雅凡斯商事株式会社','052-961-3370'],['札幌极光商会','M-1006','极光商会有限公司','011-241-6650']];
const mStatus=['正常服务','正常服务','正常服务','正常服务','暂停服务','终止服务','正常服务','正常服务','待开通','正常服务','正常服务','暂停服务'];
s=load('Merchant');s.records.forEach((r,i)=>{const m=merchants[i%6];const n=Math.floor(i/6);r.name=n?`${m[0]} ${['','第二法人'][n]}`.trim():m[0];r.code=`M-${1001+i}`;r.contractParty=n?`${m[2]}（分公司）`:m[2];r.contact=m[3];r.serviceStart=pick(['2024-04-01','2024-07-15','2025-01-06','2025-03-20','2025-09-01','2026-02-10'],i);r.serviceEnd=pick(['2027-03-31','2027-07-14','2028-01-05','2027-03-19','2027-08-31','2028-02-09'],i);r.status=mStatus[i];r.firstAdmin=pick(['佐藤健一','高桥美咲','田中亮','铃木由纪','伊藤大辅','渡边彩'],i);delete r.statusReason;delete r.activatedAt;if(r.status!=='待开通')r.activatedAt=stamp(r.serviceStart,1);if(r.status==='暂停服务')r.statusReason='账单逾期未付，按合同暂停服务';if(r.status==='终止服务')r.statusReason='合同到期终止，数据处于保全期内';});save('Merchant',s);

const regions=[['首都圈','佐藤健一'],['关西','三浦凉子'],['九州','大西拓也'],['中部','小林诚'],['北海道','工藤千夏'],['直营（无区域）','未指派']];
s=load('Region');s.records.forEach((r,i)=>{const g=regions[i];r.name=g[0];r.manager=g[1];});save('Region',s);

const stores=[['银座 LOUNGE NOIR','S-101','东京都中央区银座 7-12-3 诺瓦尔大厦 4F','Lounge',10,4,3],['六本木 CLUB AZUL','S-102','东京都港区六本木 5-1-8 蔚蓝塔 B1','Club',10,5,3],['新宿 BAR KOMOREBI','S-103','东京都新宿区歌舞伎町 1-14-2 木漏日大厦 6F','Bar',10,3,3],['心斋桥 SNACK YUKI','S-104','大阪市中央区东心斋桥 2-3-9 雪大厦 2F','Snack',8,3,3],['难波 HOST CLUB REGALIA','S-105','大阪市中央区难波 3-7-1 瑞加利亚大厦 5F','Host Club',10,5,4],['中洲 LOUNGE HAKATA','S-106','福冈市博多区中洲 4-2-11 博多大厦 3F','Lounge',10,4,3],['荣 CLUB LUMIERE','S-107','名古屋市中区锦 3-15-6 璃光大厦 7F','Club',10,5,3],['薄野 BAR AURORA','S-108','札幌市中央区南 5 条西 3-2 极光大厦 4F','Bar',10,3,3],['银座 LOUNGE SAKURA','S-109','东京都中央区银座 6-9-4 樱大厦 5F','Lounge',10,4,3],['赤坂 SNACK MOMO','S-110','东京都港区赤坂 3-11-7 桃大厦 2F','Snack',8,3,3],['天神 CLUB VERITA','S-111','福冈市中央区天神 2-4-8 薇丽塔大厦 6F','Club',10,5,3],['京都 LOUNGE KAEDE','S-112','京都市中京区木屋町通四条上 1-3 枫大厦 3F','Lounge',10,4,3]];
const sStatus=['营业中','营业中','营业中','营业中','营业中','营业中','营业中','临时停业','营业中','筹备中','营业中','已关闭'];
s=load('Store');s.records.forEach((r,i)=>{const t=stores[i];r.name=t[0];r.code=t[1];r.address=t[2];r.businessType=t[3];r.taxRate=t[4];r.serviceRate=t[5];r.cardFeeRate=t[6];r.openTime=pick(['19:00','20:00','18:30','19:30'],i);r.closeTime=pick(['05:00','04:00','03:30','05:30'],i);r.extensionFee=pick([3000,4000,2500,5000],i);r.status=sStatus[i];r.plannedOpenDate=pick(['2024-05-01','2024-08-20','2025-02-14','2025-04-01','2025-10-10','2026-03-01'],i);delete r.closureReason;delete r.openedAt;delete r.closedAt;if(['营业中','临时停业','已关闭'].includes(r.status))r.openedAt=stamp(r.plannedOpenDate,10);if(r.status==='临时停业')r.closureReason='内装翻新施工，9/1 至 9/20 停业';if(r.status==='已关闭'){r.closureReason='租约到期闭店，库存与寄存已移交邻店';r.closedAt=stamp('2026-06-30',15);}r.settingsUpdatedAt=stamp(pick(['2026-08-12','2026-08-26','2026-09-01','2026-07-18'],i),6,30);});save('Store',s);

const bills=['2026-06','2026-07','2026-08'];
s=load('MerchantBill');s.records.forEach((r,i)=>{r.period=pick(bills,i);r.planSnapshot=pick(['标准版','专业版','旗舰版'],i);r.amount=pick([48000,98000,198000,146000],i);r.dueOn=`${r.period}-28`;r.storeBreakdown=pick(['银座 LOUNGE NOIR 48,000 日元','六本木 CLUB AZUL 98,000 日元 / 新宿 BAR KOMOREBI 48,000 日元','心斋桥 SNACK YUKI 48,000 日元 / 难波 HOST CLUB REGALIA 98,000 日元 / 中洲 LOUNGE HAKATA 48,000 日元'],i);r.status=pick(['已支付','已支付','待支付','已支付','待支付','已作废','草稿'],i);delete r.confirmedAt;delete r.paidAt;delete r.voidReason;if(r.status!=='草稿')r.confirmedAt=stamp(`${r.period}-20`,3);if(r.status==='已支付')r.paidAt=stamp(`${r.period}-26`,7,20);if(r.status==='已作废')r.voidReason='重复开具，已作废并重新开具正确账单';});save('MerchantBill',s);

const policies=[['全店税率 10%','税率','10','2026-04-01'],['服务费率上限 5%','服务费率','5','2026-04-01'],['刷卡手续费 3%','刷卡费率','3','2026-04-01'],['延长费 30 分钟 3,000 日元','延长费','3000','2026-07-01'],['票据一律电子开具','票据规则','仅电子收据','2026-09-01'],['现金 / 银行卡 / 挂账 三种方式','支付方式','现金 / 银行卡 / 挂账','2026-05-01']];
s=load('MerchantPolicy');s.records.forEach((r,i)=>{const p=pick(policies,i);const n=Math.floor(i/6);r.name=n?`${p[0]}（改定 ${n+1} 版）`:p[0];r.item=p[1];r.value=p[2];r.effectiveFrom=n?'2026-10-01':p[3];r.mandatory=['税率','刷卡费率'].includes(p[1]);r.appliesTo=pick(['全部门店','首都圈 3 家门店','关西 2 家门店'],i);r.status=n?'即将生效':pick(['生效中','生效中','已失效'],i);});save('MerchantPolicy',s);

const staff=[['佐藤健一','090-1234-5501','店长'],['高桥美咲','090-1234-5502','收银员'],['田中亮','090-1234-5503','服务员'],['铃木由纪','090-1234-5504','Cast'],['伊藤大辅','090-1234-5505','店长'],['渡边彩','090-1234-5506','Cast'],['山本翔','090-1234-5507','服务员'],['中村沙织','090-1234-5508','Cast'],['小林诚','090-1234-5509','区域经理'],['加藤直树','090-1234-5510','商户管理'],['吉田麻衣','090-1234-5511','收银员'],['松本凉','090-1234-5512','Cast']];
s=load('Employee');s.records.forEach((r,i)=>{const e=staff[i];r.name=e[0];r.phone=e[1];r.category=e[2];r.hasAccount=i<8||i===9;r.email=i===2?'eval.staff@nightpos.example.test':i===0?'eval.storeadmin@nightpos.example.test':i===9?'eval.merchant@nightpos.example.test':i===8?'eval.region@nightpos.example.test':(r.hasAccount?`user${i+1}@nightpos.example.test`:undefined);if(!r.email)delete r.email;r.accountStatus=r.hasAccount?(i===7?'已停用':'正常'):'无账号';r.status=i===11?'离职':'在职';});save('Employee',s);

s=load('Assignment');s.records.forEach((r,i)=>{r.position=pick(['店长','收银员','服务员','Cast','厨房','保安'],i);r.storeRole=r.position==='店长'?'门店管理员':r.position==='Cast'?'普通员工':'门店员工';r.startDate=pick(['2024-05-01','2024-09-01','2025-02-01','2025-06-15','2025-11-01','2026-03-01'],i);r.status=pick(['在职','在职','在职','在职','在职','在职','在职','在职','暂停','已结束','待生效','在职','在职','已结束','在职','暂停'],i);delete r.endDate;r.startDate=`2024-${String(1+(i%12)).padStart(2,'0')}-${String(1+(i%27)).padStart(2,'0')}`;
 if(r.status==='已结束'){r.endDate=pick(['2026-06-30','2026-08-31','2026-05-15'],i);r.notes='调往其他门店，历史工资与销售仍归原发生门店';}
 else if(r.status==='暂停')r.notes='产假期间暂停本店任职，其他门店任职继续有效';
 else if(r.status==='待生效')r.notes=`自 ${r.startDate} 起生效，届时重新确认门店授权`;
 else r.notes=pick(['主力班次，负责当日收银交接','兼任楼面与包厢服务','跨店任职：另在关西门店有班次','夜班为主，21:00 到岗','负责新员工带教','熟客接待与寄存管理'],i);});save('Assignment',s);

s=load('Floor');s.records.forEach((r,i)=>{r.name=pick(['主楼面','VIP 房','吧台区','露台席','包厢区','二楼休息区'],i);r.sortOrder=1+(i%6);r.published=i!==5;});save('Floor',s);

const tables=[['A-1','卡座',6],['A-2','卡座',6],['B-1','吧台',4],['B-2','吧台',4],['VIP-1','包厢',10],['VIP-2','包厢',8],['C-1','散台',4],['C-2','散台',4],['A-3','卡座',6],['B-3','吧台',2],['VIP-3','包厢',12],['C-3','散台',4]];
const tStatus=['占用','占用','空闲','空闲','占用','空闲','空闲','空闲','空闲','空闲','不可用','空闲'];
s=load('DiningTable');s.records.forEach((r,i)=>{const t=tables[i];r.name=t[0];r.tableType=t[1];r.capacity=t[2];r.status=tStatus[i];r.notes=r.status==='不可用'?'沙发换面中，9/10 前不可使用':r.status==='占用'?pick(['熟客常坐，靠窗视野好','包厢已开台，含卡拉 OK','中央位置，适合团体'],i):pick(['靠近吧台，便于点单','安静角落，适合商务','新布局中新增的座位','靠近入口，翻台快','带独立音响','视野开阔'],i);});save('DiningTable',s);

const products=[['唐培里侬香槟 白','酒水',120000,true,true],['酩悦香槟','酒水',48000,true,true],['山崎 12 年 整瓶','酒水',68000,true,true],['黑雾岛烧酒 整瓶','酒水',18000,true,true],['单杯餐酒','酒水',1500,true,false],['乌龙茶','软饮',800,true,false],['水果拼盘','小食',6000,true,false],['芝士拼盘','小食',4500,true,false],['指名费','指名',5000,false,false],['场内指名','指名',3000,false,false],['延长 30 分钟','延长',3000,false,false],['卡拉 OK 套餐','服务',2000,false,false]];
s=load('Product');s.records.forEach((r,i)=>{const p=products[i];r.name=p[0];r.category=p[1];r.price=p[2];r.trackStock=p[3];r.keepable=p[4];r.status=i===3?'停用':'在售';r.priceEffectiveFrom=pick(['2026-04-01','2026-07-01','2026-09-01'],i);});save('Product',s);

s=load('Referrer');s.records.forEach((r,i)=>{r.name=pick(['介绍人 田村','夜导银座','出租车协同组合','酒店礼宾部','社媒达人 莲','老店常客介绍'],i);r.contact=`080-2200-${String(3301+i*7).padStart(4,'0')}`;r.commissionRate=pick([10,8,5,12,15,6],i);r.status=i===5?'停用':'有效';});save('Referrer',s);

const customers=[['伊东诚','090-8811-2201'],['大野隆','090-8811-2202'],['佐佐木学','090-8811-2203'],['西村拓海','090-8811-2204'],['桥本凉介','090-8811-2205'],['藤田康弘','090-8811-2206'],['青木秀树','090-8811-2207'],['石川亮太','090-8811-2208'],['上田直人','090-8811-2209'],['远藤巧','090-8811-2210'],['冈田纯','090-8811-2211'],['川村慎一','090-8811-2212']];
s=load('Customer');s.records.forEach((r,i)=>{const c=customers[i];r.name=c[0];r.phone=c[1];r.visits=pick([12,3,28,1,7,45,2,16,9,4,21,6],i);r.totalSpend=r.visits*pick([38000,52000,24000,61000],i);r.points=Math.floor(r.totalSpend/1000);r.lastVisitOn=pick(['2026-09-05','2026-08-28','2026-09-01','2026-07-14','2026-08-19','2026-09-04'],i);delete r.notes;if(i%3===0)r.notes=pick(['寄存多瓶，偏好烧酒','多为纪念日到店','企业接待，收据开公司抬头'],i);});save('Customer',s);

// OrderLine 先定值，再据此让 Order 的金额自洽
const lineDefs=[['唐培里侬香槟 白',120000,1],['酩悦香槟',48000,1],['山崎 12 年 整瓶',68000,1],['单杯餐酒',1500,4],['乌龙茶',800,6],['水果拼盘',6000,2],['芝士拼盘',4500,1],['指名费',5000,2],['场内指名',3000,1],['延长 30 分钟',3000,2],['卡拉 OK 套餐',2000,1],['酩悦香槟',48000,2]];
const lStatus=['已提交','已提交','已提交','已提交','已提交','已更正','已提交','已提交','已作废','已提交','已提交','已提交'];
const lineTotalByOrder=new Map();
s=load('OrderLine');s.records.forEach((r,i)=>{const d=lineDefs[i];r.productName=d[0];r.unitPrice=d[1];r.qty=d[2];r.batch=1+(i%3);r.sharePercent=pick([100,100,60,100,50,100],i);r.status=lStatus[i];r.submittedAt=stamp(pick(['2026-09-05','2026-09-04','2026-09-03','2026-09-06'],i),13+(i%6),10*(i%6));delete r.correctedQty;delete r.correctionReason;if(r.status==='已更正'){r.correctedQty=Math.max(1,d[2]-1);r.correctionReason='客人要求取消 1 件';}if(r.status==='已作废')r.correctionReason='点单有误作废（原明细保留）';
 const orderCode=pairOf(s,i).order;const counted=r.status==='已作废'?0:(r.status==='已更正'?r.correctedQty:r.qty)*r.unitPrice;
 if(orderCode)lineTotalByOrder.set(orderCode,(lineTotalByOrder.get(orderCode)||0)+counted);});save('OrderLine',s);

const oStatus=['已结账','已结账','已结账','已结账','已结账','已结账','营业中','营业中','营业中','已取消','已合并','已结账'];
s=load('Order');s.records.forEach((r,i)=>{r.status=oStatus[i];const st=r.status;
 const taxRate=10,serviceRate=pick([4,5,3],i),cardRate=3;
 r.taxRate=taxRate;r.serviceRate=serviceRate;r.cardFeeRate=cardRate;
 r.guests=pick([2,4,3,6,2,8,2,4,3,2,5,4],i);
 r.openedAt=stamp(pick(['2026-09-05','2026-09-04','2026-09-03','2026-09-06'],i),12+(i%7),15*(i%4));
 const ref=pairOf(s,i).referrer;
 if(ref){r.referrerName=pick(['介绍人 田村','夜导银座','出租车协同组合','酒店礼宾部','社媒达人 莲'],i);r.referrerRate=pick([10,8,5,12,15],i);}else{delete r.referrerName;delete r.referrerRate;}
 const subtotal=lineTotalByOrder.get(r.code)||pick([48000,68000,24000,120000],i);
 r.discount=pick([0,0,3000,0,5000,0],i);r.surcharge=pick([0,2000,0,0,0,1000],i);
 delete r.tax;delete r.serviceFee;delete r.cardFee;delete r.total;delete r.cashPaid;delete r.cardPaid;delete r.creditPaid;delete r.changeGiven;delete r.commission;delete r.cancelReason;delete r.closedAt;
 if(st==='已结账'){
  const base=Math.max(0,subtotal-r.discount)+r.surcharge;
  const tax=Math.floor(base*taxRate/100);const service=Math.floor(base*serviceRate/100);
  const byCard=i%2===0;const preCard=base+tax+service;
  const cardFee=byCard?Math.floor(preCard*cardRate/100):0;
  const total=preCard+cardFee;
  r.tax=tax;r.serviceFee=service;r.cardFee=cardFee;r.total=total;
  if(byCard){r.cardPaid=total;r.cashPaid=0;r.creditPaid=0;r.changeGiven=0;}
  else{const cash=Math.ceil(total/1000)*1000;r.cashPaid=cash;r.cardPaid=0;r.creditPaid=0;r.changeGiven=cash-total;}
  r.commission=r.referrerRate?Math.floor(base*r.referrerRate/100):0;
  r.closedAt=stamp(r.openedAt.slice(0,10),22,30);
 } else if(st==='已取消'){r.cancelReason='客人取消，库存已按原商品恢复';r.closedAt=stamp(r.openedAt.slice(0,10),20,10);}
 else if(st==='已合并'){r.closedAt=stamp(r.openedAt.slice(0,10),21,0);}
});save('Order',s);

const mv=[['入库',24],['销售',-2],['销售',-1],['寄存',-1],['归还',1],['取消恢复',2],['更正恢复',1],['调整',-1],['调拨出',-6],['调拨入',6],['报损',-1],['入库',12]];
s=load('StockMovement');s.records.forEach((r,i)=>{const m=mv[i];r.kind=m[0];r.qty=m[1];r.occurredAt=stamp(pick(['2026-09-01','2026-09-03','2026-09-05','2026-09-06'],i),pick([10,14,18,23],i),0);r.reference=pick(['进货单 INV-20260901','OD-20260906-0001','BK-202609-0001','TR-202609-0001','盘点 2026-09'],i);r.notes=m[0]==='报损'?'整瓶破损，责任人已确认':m[0]==='调整'?'盘点差异调整':m[0]==='入库'?'按进货单验收入库，数量已核对':m[0]==='销售'?'结账时按点单明细扣减':m[0]==='寄存'?'转为顾客寄存，已从可售库存扣除':m[0]==='归还'?'寄存归还入库，可继续销售':m[0]==='取消恢复'?'订单取消，按原商品事实恢复':m[0]==='更正恢复'?'明细更正后恢复对应数量':m[0]==='调拨出'?'跨店调拨转出，进入在途':'跨店调拨验收入库';});save('StockMovement',s);

const kStatus=['寄存中','寄存中','寄存中','寄存中','寄存中','寄存中','已领取','已领取','已归还','已到期','已取消','寄存中','寄存中','已领取','寄存中','已到期','寄存中','已领取','寄存中','已归还'];
s=load('BottleKeep');s.records.forEach((r,i)=>{r.qty=1+(i%3);r.storedOn=`2026-0${6+(i%4)}-${String(1+(i*3)%27).padStart(2,'0')}`;const d=new Date(r.storedOn+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+3);r.expiresOn=d.toISOString().slice(0,10);r.status=kStatus[i];delete r.closedAt;delete r.notes;if(['已领取','已归还','已取消'].includes(r.status))r.closedAt=stamp(pick(['2026-08-20','2026-09-02','2026-09-04'],i),21,30);
 r.notes=r.status==='已到期'?'已过期，正在确认是否延长':r.status==='已取消'?'客人取消寄存，已退回库存':r.status==='已领取'?'到店领取，已当场开瓶':r.status==='已归还'?'顾客要求退回，已重新入库':pick(['生日纪念留存','企业接待用，指定包厢','常客长期寄存','活动赠送的整瓶','结账时新建寄存','换瓶后剩余部分'],i);});save('BottleKeep',s);

const trStatus=['已完成','已完成','在途','在途','待审批','待审批','差异处理','已完成','已取消','已完成','在途','待审批'];
s=load('Transfer');s.records.forEach((r,i)=>{r.status=trStatus[i];r.qty=pick([6,12,3,2,24,6],i);r.reason=pick(['周末活动追加库存','闭店门店库存移交','缺货补充','促销活动用','盘点差异纠正','新店开业初始库存'],i);delete r.receivedQty;delete r.approver;delete r.shippedAt;delete r.receivedAt;delete r.notes;
 if(['在途','已完成','差异处理'].includes(r.status)){r.approver=pick(['佐藤健一','加藤直树','小林诚'],i);r.shippedAt=stamp(pick(['2026-08-28','2026-09-01','2026-09-03'],i),11,0);}
 if(r.status==='已完成'){r.receivedQty=r.qty;r.receivedAt=stamp(pick(['2026-08-29','2026-09-02','2026-09-04'],i),16,30);}
 if(r.status==='差异处理'){r.receivedQty=r.qty-1;r.notes='在途破损 1 瓶，按转出门店责任处理中';}
 if(r.status==='已取消')r.notes='转入门店停业故取消，转出库存已退回';});save('Transfer',s);

s=load('Shift');s.records.forEach((r,i)=>{r.workDate=pick(['2026-09-06','2026-09-07','2026-09-08','2026-09-09','2026-09-10','2026-09-11'],i);r.plannedStart=pick(['19:00','20:00','18:30','21:00'],i);r.plannedEnd=pick(['02:00','03:00','01:30','04:00'],i);r.position=pick(['店长','收银员','服务员','Cast','厨房','保安'],i);r.status=pick(['已发布','已发布','已发布','已发布','草稿','已取消'],i);delete r.notes;if(r.status==='已取消')r.notes='身体不适取消，已安排替班';if(r.status==='草稿')r.notes='正在核对与其他门店的时间重叠';});save('Shift',s);

const aStatus=['已关闭','已关闭','已关闭','已关闭','已关闭','已关闭','活动中','活动中','跨日未关闭','已关闭','已关闭','活动中'];
s=load('Attendance');s.records.forEach((r,i)=>{r.status=aStatus[i];const day=pick(['2026-09-03','2026-09-04','2026-09-05','2026-09-06'],i);r.clockIn=stamp(day,10+(i%4));delete r.clockOut;delete r.notes;if(r.status==='已关闭')r.clockOut=stamp(day,19+(i%3));if(r.status==='跨日未关闭')r.notes='漏打下班卡，经店长确认按 05:00 关闭';});save('Attendance',s);

s=load('Payroll');s.records.forEach((r,i)=>{r.period=pick(['2026-07','2026-08'],i);r.hoursWorked=pick([132,148,96,160,120,88],i);r.baseWage=r.hoursWorked*pick([1300,1500,1200,1800],i);r.salesCommission=pick([48000,96000,0,132000,24000,60000],i);r.nominationBonus=pick([15000,30000,0,45000,5000,20000],i);r.drinkBack=pick([12000,24000,0,36000,6000,18000],i);r.status=r.period==='2026-07'?'已确认':pick(['已确认','待确认'],i);delete r.confirmedAt;if(r.status==='已确认')r.confirmedAt=stamp(`${r.period}-28`,9,0);});save('Payroll',s);

s=load('Notification');s.records.forEach((r,i)=>{const n=[['寄存即将到期','寄存到期','伊东诚 的 1 瓶寄存将于 9/15 到期'],['调拨 TR-202609-0003 待验收','调拨待处理','已向大学城店发出 3 瓶，请及时验收'],['排班时间重叠','排班冲突','田中亮：9/8 在两家门店的班次重叠'],['账单 BL-202608-0002 即将到期','套餐额度/账单到期','支付期限为 8/28'],['门店进入临时停业','商户/门店状态','薄野 BAR AURORA：9/1 至 9/20'],['门店授权已变更','授权变更','高桥美咲：新增为 银座 LOUNGE SAKURA 的门店管理员'],['统一政策将于 10/1 生效','政策生效','税率与刷卡手续费不允许门店覆盖'],['存在漏打下班卡','结账/支付异常','9/5 的班次尚未关闭']][i];r.title=n[0];r.kind=n[1];r.body=n[2];r.recipient=pick(['佐藤健一','加藤直树','小林诚','高橋 美咲'],i);r.sentAt=stamp(pick(['2026-09-04','2026-09-05','2026-09-06'],i),8+(i%6),0);r.status=i<4?'未读':'已读';});save('Notification',s);

s=load('PlatformAudit');s.records.forEach((r,i)=>{const a=[['商户启停','夜曲控股','按合同恢复服务'],['门店启停','银座 LOUNGE SAKURA','开业检查通过，开始营业'],['授权变更','高桥美咲 / 银座 LOUNGE SAKURA','新增为门店管理员'],['经营设置变更','六本木 CLUB AZUL','服务费率 4% 调整为 5%'],['订单取消','OD-20260906-0009','客人取消，库存已恢复'],['明细更正','LN-20260905-0006','数量 2 改为 1，已记录原因'],['结账','OD-20260905-0001','银行卡支付 1 笔，手续费 3%'],['库存调整','山崎 12 年 整瓶','盘点差异 -1'],['调拨','TR-202609-0007','验收差异 1 瓶，转出门店担责'],['工资确认','2026-07 工资','已确认 12 人'],['账单确认','BL-202608-0002','转入待支付'],['敏感信息导出','工资明细 CSV','已额外授权，用途：报送税务顾问'],['平台进入门店','六本木 CLUB AZUL','故障排查 30 分钟，已记录原因']][i];r.action=a[0];r.target=a[1];r.reason=a[2];r.summary=`${a[0]}：${a[1]}`;r.actor=pick(['平台运营 岩田','加藤直树','佐藤健一','小林诚'],i);r.occurredAt=stamp(pick(['2026-09-01','2026-09-03','2026-09-05','2026-09-06'],i),pick([9,13,17,21],i),i*3);r.result=i===12?'成功':pick(['成功','成功','成功','拒绝'],i);});save('PlatformAudit',s);
console.log('reviewed shards');
