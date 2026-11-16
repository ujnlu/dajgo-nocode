import fs from 'node:fs';
const p=process.argv[2]||'/tmp/j18/app/generated-app/industry/fixture-plan.json';
const plan=JSON.parse(fs.readFileSync(p,'utf8'));
const E=n=>{let e=plan.entities.find(x=>x.entity===n);if(!e){e={entity:n};plan.entities.push(e);}return e;};
const url=id=>`https://images.unsplash.com/${id}?auto=format&fit=crop&w=800&q=60`;
const goods=["photo-1441986300917-64674bd600d8","photo-1560472354-b33ff0c44a43","photo-1472851294608-062f824d29cc","photo-1523275335684-37898b6baf30","photo-1505740420928-5e560c06d30e","photo-1512820790803-83ca734da794","photo-1526170375885-4d8ecf77b99f","photo-1519389950473-47ba0277781c","photo-1556761175-4b46a572b786","photo-1529139574466-a303027c1d8b","photo-1497366754035-f200968a6e72","photo-1494790108377-be9c29b29330"];
const cats=[['毛绒玩具','peluches','鸭子','Peluches tiernos para abrazar todo el día'],['礼品','regalos','兔子','Regalos con estilo para cualquier ocasión'],['个人收纳','organizacion','猫头鹰','Organiza tu espacio con ternura'],['装饰','decoracion','母鸭','Decora tu rincón favorito'],['桌面配件','escritorio','小熊','Accesorios lindos para tu escritorio']];
Object.assign(E('Category'),{identityField:'name',stateField:null,expectedStates:[],mode:'initial-data',records:cats.map(([name,slug,mascotName,tagline],i)=>({name,slug,mascotName,mascot:url(goods[(i+7)%goods.length]),tagline,sortOrder:i+1}))});
const ml=q=>`https://listado.mercadolibre.com.mx/${q}`;
const products=[
 ['鸭子毛绒玩偶 35cm','毛绒玩具',329,'pato-peluche-35cm','柔软可抱，适合儿童与办公桌陪伴。','鸭子 毛绒 玩偶',true],
 ['兔子长耳抱枕','毛绒玩具',289,'conejo-peluche-almohada','长耳兔抱枕，浅粉配色。','兔子 抱枕',false],
 ['猫头鹰小夜灯玩偶','毛绒玩具',399,'buho-peluche-luz','会发光的猫头鹰玩偶，暖光。','猫头鹰 夜灯',false],
 ['手写贺卡礼盒套装','礼品',159,'set-tarjetas-regalo','十张贺卡与信封，粉白系。','贺卡 礼盒',false],
 ['香薰蜡烛三件套','礼品',249,'velas-aromaticas-set','玫瑰、香草与棉花香。','蜡烛 香薰',true],
 ['陶瓷兔子马克杯','礼品',199,'taza-conejo-ceramica','手绘兔子图案，350ml。','马克杯 兔子',false],
 ['桌面收纳盒 三格','个人收纳',219,'organizador-escritorio-3','分格收纳文具与小物。','收纳盒',false],
 ['化妆品收纳架 亚克力','个人收纳',279,'organizador-maquillaje-acrilico','透明亚克力，四层。','化妆品 收纳',false],
 ['首饰收纳树','个人收纳',189,'arbol-joyero','挂耳环与项链的小树。','首饰 收纳',false],
 ['粉色云朵壁灯','装饰',349,'lampara-nube-rosa','云朵造型壁灯，暖光。','壁灯 云朵',false],
 ['干花相框 A5','装饰',179,'marco-flores-secas','压花相框，粉白。','相框 干花',false],
 ['母鸭与小鸭摆件','装饰',229,'figura-pata-patitos','陶瓷母鸭带三只小鸭。','摆件 母鸭',false],
 ['鸭子造型笔筒','桌面配件',129,'portalapices-pato','萌趣鸭子笔筒。','笔筒 鸭子',false],
 ['小熊鼠标垫 加厚','桌面配件',149,'mousepad-oso','加厚护腕鼠标垫。','鼠标垫 小熊',false],
 ['桌面便签架 粉色','桌面配件',99,'portanotas-rosa','带便签纸与笔槽。','便签 桌面',false],
];
Object.assign(E('Product'),{identityField:'name',stateField:'status',expectedStates:['上架','下架'],mode:'initial-data',records:products.map(([name,category,price,q,description,tags,featured],i)=>({name,category,image:url(goods[i%goods.length]),affiliateUrl:ml(q),price,description,featured,tags,status:i===14?'下架':'上架'}))});
Object.assign(E('SocialLink'),{identityField:'platform',stateField:null,expectedStates:[],mode:'initial-data',records:[
 {platform:'Instagram',url:'https://www.instagram.com/bazarlabandada',handle:'@bazarlabandada'},
 {platform:'TikTok',url:'https://www.tiktok.com/@bazarlabandada',handle:'@bazarlabandada'},
 {platform:'YouTube',url:'https://www.youtube.com/@bazarlabandada',handle:'Bazar la Bandada'}]});
plan.pendingEntityNames=[];
fs.writeFileSync(p,JSON.stringify(plan,null,2));
console.log('plan written',plan.entities.map(e=>e.entity+':'+e.records.length).join(' '));
