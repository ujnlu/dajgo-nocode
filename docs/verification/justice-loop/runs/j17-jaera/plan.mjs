import fs from 'node:fs';
const p=process.argv[2]||'/tmp/j17/app/generated-app/industry/fixture-plan.json';
const plan=JSON.parse(fs.readFileSync(p,'utf8'));
const E=n=>{let e=plan.entities.find(x=>x.entity===n);if(!e){e={entity:n};plan.entities.push(e);}return e;};
const goods=["photo-1441986300917-64674bd600d8","photo-1560472354-b33ff0c44a43","photo-1472851294608-062f824d29cc","photo-1523275335684-37898b6baf30","photo-1505740420928-5e560c06d30e","photo-1512820790803-83ca734da794","photo-1526170375885-4d8ecf77b99f"];
const faces=["photo-1507003211169-0a1dd7228f2d","photo-1494790108377-be9c29b29330","photo-1519085360753-af0119f7cbe7","photo-1438761681033-6461ffad8d80","photo-1500648767791-00dcc994a43e","photo-1544005313-94ddf0286df2"];
const url=id=>`https://images.unsplash.com/${id}?auto=format&fit=crop&w=800&q=60`;
Object.assign(E('Category'),{identityField:'name',stateField:null,expectedStates:[],mode:'initial-data',records:[
 ['Roupas','roupas','衣服、外套、裙装等服装'],['Calcados','calcados','运动鞋、皮鞋、靴子'],['Acessorios','acessorios','包、手表、首饰、帽子'],['Casa','casa','家具、灯具、厨房与装饰'],['Eletronicos','eletronicos','手机、耳机、相机、小家电'],['Livros','livros','图书、漫画、教材']].map(([name,slug,description])=>({name,slug,description}))});
const users=[['Comprador Teste','comprador@test.com','user','圣保罗','喜欢淘复古衣物与旧书的买家。','2026-03-12'],['Vendedor Teste','vendedor@test.com','user','里约热内卢','清理衣柜与书架，偶尔出让电子产品。','2026-02-08'],['Ana Beatriz','ana@example.test','user','库里提巴','二手家具与家居爱好者。','2026-04-20'],['Lucas Pereira','lucas@example.test','user','贝洛奥里藏特','运动鞋收藏者，常出让九成新球鞋。','2026-05-03'],['Marina Costa','marina@example.test','user','坎皮纳斯','把不再穿的配饰交到下一个人手里。','2026-06-15'],['Ja Era 管理员','admin@jaera.test','admin','圣保罗','平台管理员账号。','2026-01-01']];
Object.assign(E('User'),{identityField:'name',stateField:null,expectedStates:[],mode:'initial-data',records:users.map(([name,email,role,city,bio,joinedOn],i)=>({name,email,role,city,bio,joinedOn,avatar:url(faces[i%faces.length])}))});
const products=[
 ["Levi's 501 复古牛仔裤 W32",'九成新，腰围 32，穿过几次，无破损。','Roupas','使用痕迹轻微','Vendedor Teste',89,'2026-08-20','在售'],
 ['Nike Air Max 90 白灰 42 码','鞋盒齐全，鞋底磨损轻微。','Calcados','使用痕迹轻微','Lucas Pereira',260,'2026-08-22','在售'],
 ['Casio 电子表 F-91W','经典款，电池新换。','Acessorios','几乎全新','Marina Costa',45,'2026-08-25','在售'],
 ['宜家 POÄNG 扶手椅 桦木','自提，坐垫灰色，无污渍。','Casa','使用痕迹明显','Ana Beatriz',180,'2026-08-18','在售'],
 ['Sony WH-1000XM4 降噪耳机','附原装盒与线材，续航正常。','Eletronicos','使用痕迹轻微','Vendedor Teste',650,'2026-08-28','在售'],
 ['《百年孤独》葡语版 平装','书页干净，无笔记。','Livros','几乎全新','Comprador Teste',25,'2026-08-30','在售'],
 ['Zara 羊毛大衣 M 码 灰色','冬季穿过一季，已干洗。','Roupas','使用痕迹轻微','Marina Costa',120,'2026-09-01','在售'],
 ['Kindle Paperwhite 第 10 代','8GB，带保护套，电池健康。','Eletronicos','使用痕迹轻微','Ana Beatriz',280,'2026-09-02','在售'],
 ['Adidas Samba OG 40 码','黑白配色，仅试穿。','Calcados','全新','Lucas Pereira',330,'2026-09-03','在售'],
 ['宜家 LACK 边桌 白色','轻微划痕，功能完好。','Casa','使用痕迹明显','Vendedor Teste',35,'2026-08-10','已售出'],
 ['Fjällräven Kånken 背包 蓝色','肩带略有磨损。','Acessorios','使用痕迹轻微','Comprador Teste',150,'2026-08-05','已下架'],
];
Object.assign(E('Product'),{identityField:'title',stateField:'status',expectedStates:['在售','已售出','已下架'],mode:'initial-data',records:products.map(([title,description,category,condition,seller,price,listedOn,status],i)=>({title,description,price,category,condition,seller,photo:url(goods[i%goods.length]),listedOn,status,...(status==='已售出'?{soldOn:'2026-08-15T14:00:00.000Z'}:{})}))});
const images=[];products.forEach((pr,i)=>{for(let k=0;k<(i<6?2:1);k++)images.push({caption:`${pr[0]} 图 ${k+1}`,product:pr[0],image:url(goods[(i+k+1)%goods.length]),sortOrder:k+1});});
Object.assign(E('ProductImage'),{identityField:'caption',stateField:null,expectedStates:[],mode:'initial-data',records:images});
const favs=[['Comprador Teste','Nike Air Max 90 白灰 42 码','2026-08-23'],['Comprador Teste','Sony WH-1000XM4 降噪耳机','2026-08-29'],['Comprador Teste','宜家 POÄNG 扶手椅 桦木','2026-08-19'],['Ana Beatriz','Zara 羊毛大衣 M 码 灰色','2026-09-01'],['Lucas Pereira','Casio 电子表 F-91W','2026-08-26'],['Marina Costa','Kindle Paperwhite 第 10 代','2026-09-02']];
// 收藏（用户/收藏）是 toC 治理里的严格私有实体，本地 provider 不播种它：计划里如实写成空态，买家现场收藏。
Object.assign(E('Favorite'),{identityField:'title',stateField:'status',expectedStates:['已收藏','已取消'],mode:'empty-state',records:[]});
const offers=[['Comprador Teste','Nike Air Max 90 白灰 42 码','Lucas Pereira',230,'2026-08-24','待处理','230 可以吗？周末可以自提。'],['Comprador Teste','Sony WH-1000XM4 降噪耳机','Vendedor Teste',600,'2026-08-29','待处理','附件齐全的话 600 成交。'],['Ana Beatriz',"Levi's 501 复古牛仔裤 W32",'Vendedor Teste',80,'2026-08-21','已接受','80 走闪送。'],['Lucas Pereira','Casio 电子表 F-91W','Marina Costa',35,'2026-08-26','已拒绝','35 出吗？'],['Marina Costa','Kindle Paperwhite 第 10 代','Ana Beatriz',250,'2026-09-02','待处理','250 明天取。'],['Comprador Teste','宜家 LACK 边桌 白色','Vendedor Teste',30,'2026-08-12','已接受','30 自提。'],['Ana Beatriz','Adidas Samba OG 40 码','Lucas Pereira',300,'2026-09-04','已撤回','看错尺码了，撤回。'],['Lucas Pereira','Zara 羊毛大衣 M 码 灰色','Marina Costa',100,'2026-09-03','待处理','100 可以吗？']];
Object.assign(E('Offer'),{identityField:'title',stateField:'status',expectedStates:['待处理','已接受','已拒绝','已撤回'],mode:'initial-data',records:offers.map(([buyer,product,seller,amount,offeredOn,status,message])=>({title:`${buyer} 对 ${product} 报价 R$${amount}`,product,buyer,seller,amount,message,offeredOn,status,...(status==='已接受'||status==='已拒绝'?{decidedAt:`${offeredOn}T18:00:00.000Z`}:{})}))});
plan.pendingEntityNames=[];
fs.writeFileSync(p,JSON.stringify(plan,null,2));
console.log('plan written',plan.entities.map(e=>e.entity+':'+e.records.length).join(' '));
