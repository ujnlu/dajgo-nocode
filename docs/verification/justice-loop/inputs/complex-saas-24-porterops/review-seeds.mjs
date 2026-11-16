// 确定性审校：只改值、不增删记录、不碰契约未声明的键。让数据像一家在伊比利亚运营短租物业的公司。
import fs from 'node:fs';
const D='/tmp/jt-fable-porter/app/generated-app/industry/fixture-review';
const load=e=>{const s=JSON.parse(fs.readFileSync(`${D}/${e}.json`,'utf8'));const declared=new Set((s.fields||[]).map(f=>f.name));if(declared.size)for(const r of s.records)for(const k of Object.keys(r))if(!declared.has(k))delete r[k];s.__declared=declared;return s;};
const save=(e,s)=>{delete s.__declared;fs.writeFileSync(`${D}/${e}.json`,JSON.stringify(s,null,1));};
const pick=(a,i)=>a[i%a.length];
const iso=d=>d.toISOString().slice(0,10);
const addDays=(s,n)=>{const d=new Date(s+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return iso(d);};
const diffDays=(a,b)=>Math.round((new Date(b+'T00:00:00Z')-new Date(a+'T00:00:00Z'))/86400000);
const stamp=(day,h)=>`${day}T${String(h).padStart(2,'0')}:00:00.000Z`;
const props=[
 ['里斯本 阿尔法玛老城公寓','Rua de São Miguel 12, Alfama','里斯本',2,4,285000,240],
 ['里斯本 河景顶层公寓','Av. 24 de Julho 88, 6º','里斯本',3,6,460000,300],
 ['波尔图 里贝拉河畔小屋','Rua da Reboleira 5','波尔图',1,2,180000,180],
 ['波尔图 波希米亚阁楼','Rua Miguel Bombarda 210','波尔图',2,4,230000,240],
 ['巴塞罗那 哥特区工作室','Carrer de Petritxol 7','巴塞罗那',1,2,210000,240],
 ['巴塞罗那 扩展区家庭公寓','Carrer de Mallorca 312','巴塞罗那',3,6,520000,360],
 ['马德里 马拉萨尼亚 loft','Calle del Pez 19','马德里',1,3,240000,240],
 ['马德里 萨拉曼卡区公寓','Calle de Velázquez 55','马德里',2,4,410000,300],
 ['塞维利亚 圣克鲁斯庭院屋','Calle Ximénez de Enciso 3','塞维利亚',2,5,265000,240],
 ['瓦伦西亚 海滨公寓','Passeig de Neptú 21','瓦伦西亚',2,4,275000,240],
 ['卡斯凯什 海景别墅','Rua Frederico Arouca 40','卡斯凯什',4,8,780000,360],
 ['辛特拉 山间小屋','Rua Gil Vicente 8','辛特拉',3,6,390000,300]];
const guests=['陈伟','Maria Silva','John Carter','Sophie Martin','李娜','Lucas Müller','Emma Rossi','王芳','Daniel Kim','Olivia Brown','张磊','Ana Pereira'];
const partnerDefs=[['晨光清洁服务','ops@morninglight-clean.pt','+351 912 300 118','flat_fee_per_turnover',95],['洁美家政 Lisboa','hello@jiemei-lisboa.pt','+351 936 118 220','per_bedroom',38],['Porto Sparkle','team@portosparkle.pt','+351 918 402 331','hourly',22],['Barcelona Limpieza Pro','servicio@bcnlimpieza.es','+34 611 230 118','flat_fee_per_turnover',110],['Madrid Hogar Fresco','contacto@hogarfresco.es','+34 622 118 402','per_bedroom',42],['Iberia Turnover Co.','bookings@iberiaturnover.com','+34 633 402 118','hourly',25]];
let s;
s=load('Property');s.records.forEach((r,i)=>{const p=props[i];r.name=p[0];r.address=p[1];r.city=p[2];r.bedrooms=p[3];r.maxGuests=p[4];r.purchasePrice=p[5];r.amortizationMonths=p[6];r.status=i===10?'装修中':i===11?'已下架':'在营';if(s.__declared.has('deposit')){r.deposit=Math.round(p[5]*0.002);r.rentFreeDays=[0,0,14,0,7,0,0,30,0,0,0,0][i];r.rentDueDay=[1,5,1,10,1,15,1,5,1,10,1,1][i];}if(s.__declared.has('otaLink'))r.otaLink=`https://www.airbnb.com/rooms/${5120001+i*37}`;if(s.__declared.has('notes'))r.notes=['电梯房，配洗衣机','含地下车位','历史建筑，无电梯','屋顶露台','近地铁 L3','带私人泳池','','','','','2026 年 10 月完成翻新','业主收回自住'][i]||undefined;if(!r.notes)delete r.notes;});save('Property',s);
// Booking i ↔ Property i
const bookings=[];
s=load('Booking');s.records.forEach((r,i)=>{const p=props[i];let ci,nights;r.status=i<6?'已退房':i<8?'已入住':i<11?'已确认':'已取消';const st=r.status;
 if(st==='已退房'){ci=['2026-06-12','2026-06-28','2026-07-05','2026-07-19','2026-08-02','2026-08-14','2026-08-21','2026-08-27','2026-07-26','2026-06-20','2026-08-09','2026-07-11'][i];nights=[4,7,3,5,6,4,3,5,7,4,5,3][i];}
 else if(st==='已入住'){ci=['2026-09-03','2026-09-04','2026-09-02','2026-09-05'][i%4];nights=[5,4,6,3][i%4];}
 else if(st==='已取消'){ci=['2026-09-20','2026-10-03','2026-08-30'][i%3];nights=[3,4,2][i%3];}
 else {ci=['2026-09-09','2026-09-12','2026-09-15','2026-09-19','2026-09-23','2026-09-27','2026-10-02','2026-10-08','2026-10-11','2026-10-16','2026-10-20','2026-10-25'][i];nights=[4,3,7,5,2,6,4,3,5,4,7,3][i];}
 r.checkIn=ci;r.checkOut=addDays(ci,nights);r.nights=diffDays(r.checkIn,r.checkOut);r.guestName=pick(guests,i);r.channel=pick(['Airbnb','Booking.com','VRBO','Direct Booking'],i);r.guests=Math.min(p[4],[2,4,2,3,2,5,1,3,4,2,6,4][i]);
 const rate=[145,210,98,120,115,240,105,185,130,140,420,190][i];r.grossAmount=rate*r.nights;r.netPayout=Math.round(r.grossAmount*(r.channel==='Direct Booking'?0.97:0.85));
 r.source=r.channel==='Direct Booking'?'手动添加':'收件箱解析';
 if(st==='已入住'||st==='已退房')r.checkedInAt=stamp(r.checkIn,14);else delete r.checkedInAt;
 if(st==='已退房')r.checkedOutAt=stamp(r.checkOut,9);else delete r.checkedOutAt;
 if(s.__declared.has('notes')){r.notes=st==='已取消'?'客人行程变更，平台已退款':['提前入住 12:00','需要婴儿床','晚到，自助入住','',''][i%5]||undefined;if(!r.notes)delete r.notes;}
 bookings[i]={checkOut:r.checkOut,status:st};});save('Booking',s);
s=load('CleaningPartner');s.records.forEach((r,i)=>{const d=partnerDefs[i];r.name=d[0];r.contactEmail=d[1];r.phone=d[2];r.pricingModel=d[3];delete r.flatFee;delete r.perBedroomRate;delete r.hourlyRate;if(d[3]==='flat_fee_per_turnover')r.flatFee=d[4];else if(d[3]==='per_bedroom')r.perBedroomRate=d[4];else r.hourlyRate=d[4];r.contractedAt=['2025-03-01','2025-06-15','2025-09-01','2026-01-10','2026-02-20','2026-05-05'][i];r.status=i===5?'已停用':'合作中';});save('CleaningPartner',s);
// CleaningTask i ↔ Booking i, Property i, Partner i%6
s=load('CleaningTask');s.records.forEach((r,i)=>{const d=partnerDefs[i%6];const p=props[i];const b=bookings[i];r.status=b.status==='已退房'?(i<4?'已完成':'已确认'):b.status==='已入住'?'已分配':b.status==='已确认'?'待分配':'已取消';const st=r.status;r.scheduledDate=b.checkOut;r.assignee='清洁伙伴';r.hours=[3,4,2,3,2,5,2,4,3,3,6,4][i];
 r.amount=d[3]==='flat_fee_per_turnover'?d[4]:d[3]==='per_bedroom'?d[4]*p[3]:d[4]*r.hours;
 delete r.assignedAt;delete r.confirmedAt;delete r.completedAt;
 if(['已分配','已确认','已完成'].includes(st))r.assignedAt=stamp(addDays(b.checkOut,-3),9);
 if(['已确认','已完成'].includes(st))r.confirmedAt=stamp(addDays(b.checkOut,-2),15);
 if(st==='已完成')r.completedAt=stamp(b.checkOut,13);
 if(s.__declared.has('notes')){r.notes=st==='已取消'?'预订取消，无需清洁':['更换全部床品','补充洗漱用品','深度清洁厨房','',''][i%5]||undefined;if(!r.notes)delete r.notes;}});save('CleaningTask',s);
const costDefs=[['租金',0,true,'Lisboa Imóveis'],['互联网',45,true,'MEO Empresas'],['保险',62,true,'Fidelidade'],['消耗品',38,false,'Amazon Business'],['水电',96,true,'EDP Comercial'],['摊销',0,true,'—'],['其他',120,false,'Câmara Municipal（旅游税）'],['租金',0,true,'Porto Rentals'],['互联网',40,true,'Vodafone'],['保险',75,true,'Mapfre'],['消耗品',52,false,'Makro'],['摊销',0,true,'—']];
s=load('OperatingCost');s.records.forEach((r,i)=>{const c=costDefs[i];const p=props[i];r.category=c[0];r.amount=c[0]==='租金'?Math.round(p[5]*0.004):c[0]==='摊销'?Math.round(p[5]/p[6]):c[1];r.recurring=c[2];r.vendor=c[3]==='—'?'内部核算':c[3];delete r.receipt;r.costDate=['2026-08-01','2026-08-03','2026-08-05','2026-08-12','2026-08-15','2026-08-31','2026-07-20','2026-07-01','2026-07-03','2026-07-05','2026-07-18','2026-07-31'][i];if(s.__declared.has('notes')){r.notes=c[0]==='摊销'?`购置成本 ${p[5]} / ${p[6]} 个月`:c[2]?'按月固定':'';if(!r.notes)delete r.notes;}});save('OperatingCost',s);
const mtitles=['更换空调滤网','修理浴室漏水龙头','更换智能门锁电池','检查烟雾报警器','粉刷主卧墙面','疏通厨房下水道','更换热水器','修理洗碗机','更换客房床垫','检修 Wi-Fi 路由器','清洗外窗与露台','修补阳台栏杆'];
s=load('MaintenanceTask');s.records.forEach((r,i)=>{const st=r.status;r.title=mtitles[i];r.priority=pick(['普通','紧急','低','普通'],i);r.cost=[60,180,25,40,450,120,900,260,520,80,150,340][i];r.scheduledDate=st==='已完成'?['2026-08-05','2026-08-12','2026-08-19','2026-08-26','2026-07-15','2026-07-29','2026-08-02','2026-08-09','2026-08-16','2026-08-23','2026-08-30','2026-07-22'][i]:st==='进行中'?['2026-09-04','2026-09-05','2026-09-06'][i%3]:['2026-09-10','2026-09-14','2026-09-18','2026-09-22','2026-09-26','2026-10-01'][i%6];if(st==='已完成')r.completedAt=stamp(r.scheduledDate,16);else delete r.completedAt;if(s.__declared.has('notes')){r.notes=['客人反馈','季度例行','','业主要求'][i%4]||undefined;if(!r.notes)delete r.notes;}});save('MaintenanceTask',s);
s=load('Channel');s.records.forEach((r,i)=>{const p=props[i];r.platform=pick(['Airbnb','Booking.com','VRBO','Direct Booking'],i);r.label=`${r.platform} · ${p[0]}`;r.status=i===4?'同步失败':i===5?'未连接':'已连接';r.icalUrl=r.platform==='Direct Booking'?`https://porterops.io/ical/${1001+i}.ics`:r.platform==='Airbnb'?`https://www.airbnb.com/calendar/ical/${5120001+i*37}.ics?s=${(0x9a3f+i*77).toString(16)}`:r.platform==='Booking.com'?`https://admin.booking.com/hotel/hoteladmin/ical.html?t=${(0x4b2c+i*91).toString(16)}`:`https://www.vrbo.com/icalendar/${(0x7d11+i*53).toString(16)}.ics`;if(r.status==='已连接')r.lastSyncedAt=stamp('2026-09-06',6-i);else if(r.status==='同步失败')r.lastSyncedAt=stamp('2026-09-04',22);else delete r.lastSyncedAt;if(s.__declared.has('notes')){r.notes=r.status==='同步失败'?'iCal 链接返回 403，需在平台重新生成':r.status==='未连接'?'等待业主提供链接':'';if(!r.notes)delete r.notes;}});save('Channel',s);
const docs=[['租赁合同 2026','合同'],['房屋保险单','保险单'],['短租许可证 AL','许可证'],['入住验收单 8 月','验收单'],['电器保修卡','其他'],['物业管理协议','合同'],['消防检查报告','许可证'],['家具清单','其他'],['清洁伙伴服务合同','合同'],['责任保险单','保险单'],['翻新验收单','验收单'],['旅游局登记证','许可证']];
s=load('PropertyDocument');s.records.forEach((r,i)=>{const d=docs[i];r.title=`${d[0]} · ${props[i][0].split(' ')[1]}`;r.docType=d[1];r.uploadedAt=['2026-01-15','2026-02-03','2026-02-20','2026-08-28','2026-03-11','2026-03-25','2026-04-08','2026-04-22','2026-05-06','2026-05-19','2026-06-02','2026-06-16'][i];delete r.file;if(s.__declared.has('notes')){r.notes=['','每年续签','有效期至 2027-02','含照片附件'][i%4]||undefined;if(!r.notes)delete r.notes;}});save('PropertyDocument',s);
const team=[['林嘉怡','jiayi.lin@porterops.io','manager','2025-01-06','已加入',true],['Rui Costa','rui.costa@porterops.io','operator','2025-02-10','已加入',true],['周若楠','ruonan.zhou@porterops.io','operator','2026-03-02','已加入',true],['Marta Ferreira','marta@morninglight-clean.pt','cleaner','2026-04-15','已加入',false],['黄启明','qiming.huang@porterops.io','investor','2026-05-20','已加入',true],['Carlos Ruiz','carlos.ruiz@porterops.io','investor','2026-09-01','已邀请',false]];
s=load('TeamMember');s.records.forEach((r,i)=>{const t=team[i];r.name=t[0];r.email=t[1];r.memberRole=t[2];r.invitedAt=t[3];r.status=t[4];r.onboardingDone=t[5];});save('TeamMember',s);
const orgs=['PorterOps 伊比利亚运营公司','PorterOps Lisboa Lda.','PorterOps Porto Lda.','PorterOps Barcelona S.L.','PorterOps Madrid S.L.','PorterOps Sevilla S.L.','PorterOps Valencia S.L.','PorterOps Cascais Lda.','PorterOps Sintra Lda.','PorterOps 投资合伙','PorterOps 清洁分包中心'];
s=load('OrganizationSetting');s.records.forEach((r,i)=>{r.orgName=orgs[i];r.taxId=`${['PT','PT','PT','ES','ES','ES','ES','PT','PT','PT','PT'][i]}${509000100+i*1237}`;r.currency=['USD','EUR','EUR','EUR','EUR','EUR','EUR','EUR','EUR','USD','EUR'][i];r.timezone=i>=3&&i<=6?'Europe/Madrid':'Europe/Lisbon';r.fiscalStart=['2025-01','2025-03','2025-06','2025-09','2026-01','2026-02','2026-03','2026-04','2026-05','2025-01','2026-06'][i];r.defaultCleaningFee=[95,95,80,110,105,90,90,140,120,95,95][i];if(s.__declared.has('notes')){r.notes=i===0?'集团总账，损益按 USD 汇总':'';if(!r.notes)delete r.notes;}});save('OrganizationSetting',s);
console.log('reviewed shards');
