// 三道「请求要了、这个渲染器给不出」的门:对外 REST、支付网关,与它们共同的纪律 ——
// 不许用一个看起来接上了的东西冒充。i18n / 漏斗 / 自动金额三道在各自的文件里。
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import path from 'node:path';
import {externalApiSentences, externalApiFinding, EXTERNAL_API_CODE} from '../scripts/lib/external-api.mjs';
import {namedGateways, paymentGatewayFinding, PAYMENT_GATEWAY_CODE} from '../scripts/lib/payment-gateway.mjs';

async function blindSegments(){
 const dir=path.join(process.cwd(),'../../temp/justice');
 let files;
 try{files=(await readdir(dir)).filter(f=>/^complex-saas-(0[1-9]|1[0-9]|20)__.*\.txt$/.test(f));}
 catch{return null;}
 if(files.length!==20)return null;
 const out=[];
 for(const file of files.sort()){
  const lines=(await readFile(path.join(dir,file),'utf8')).split(/\r?\n/),sep=[];
  lines.forEach((line,i)=>{if(/^={3,}$/.test(line.trim()))sep.push(i);});
  if(sep.length<6)continue;
  out.push([file.slice(13,15),lines.slice(sep[3]+1,sep[4]).join('\n')]);
 }
 return out;
}

test('对外 REST:未声明的路径返回 200 加 HTML,没有任何现有的门看得见',()=>{
 const f=externalApiFinding('后端：.NET REST API与SOAP服务',{});
 assert.equal(f.code,EXTERNAL_API_CODE);
 assert.match(f.why,/200/);
 assert.match(f.fix,/不要用一个返回 HTML 的路径充数/);
 assert.equal(externalApiFinding('API 支持（POST /api/users 等）',{}).severity,'block');
});

test('拉丁词必须带词边界 —— 初版在这里多命中了一倍',()=>{
 // `WeeklyCa[reSt]ep` 与 `Fi[rest]ore` 曾经命中 /REST/i,把 4/20 变成假的。
 // 与语料里「Excel 被 price 里的 ce 判成已覆盖」是同一个坑。
 assert.deepEqual(externalApiSentences('WeeklyCareStep（每周护理步骤）'),[]);
 assert.deepEqual(externalApiSentences('基于MQTT（实时）和Firestore（持久化）'),[]);
 assert.equal(externalApiSentences('提供 REST 接口').length,1);
});

test('支付网关:只拦支付,通知类第三方不碰',()=>{
 const f=paymentGatewayFinding('支持 Stripe 与 PayPal 支付',{});
 assert.equal(f.code,PAYMENT_GATEWAY_CODE);
 assert.deepEqual(f.namedGateways.sort(),['paypal','stripe']);
 // 凭据不许做成数据列 —— 这句必须在 fix 里,否则作者的第一反应就是加一列 apiKey。
 assert.match(f.fix,/不要把凭据做成一个可编辑的数据列/);
 // 通知类现有 adapter 已覆盖(smtp/sms/webhook/in_app/mock + outbox),拦它们会误伤。
 for(const notify of ['通过 WhatsApp 通知客户','SendGrid 发送邮件','Telegram 机器人推送','FCM 推送通知'])
  assert.equal(paymentGatewayFinding(notify,{}),null,notify);
});

test('声明了就放行,两道门都会在能力被建出来的那天自动退场',()=>{
 assert.equal(externalApiFinding('REST API',{app:{restRoutes:[{path:'/api/x'}]}}),null);
 assert.equal(paymentGatewayFinding('Stripe',{app:{integrations:[{kind:'payment',name:'stripe'}]}}),null);
 assert.equal(externalApiFinding('REST API',{},{allowTrpcOnlyApi:true}),null);
 assert.equal(paymentGatewayFinding('Stripe',{},{allowUnwiredPayment:true}),null);
});

test('标定:REST 命中 2/20,支付网关命中 2/20',async()=>{
 const segments=await blindSegments();
 if(!segments)return;
 const rest=segments.filter(([,text])=>externalApiSentences(text).length).map(([id])=>id);
 const pay=segments.filter(([,text])=>namedGateways(text).gateways.length).map(([id])=>id);
 assert.deepEqual(rest,['09','19']);   // .NET REST API+Swagger / POST /api/users
 assert.deepEqual(pay,['07','09']);    // Stripe+PayPal / PayPal+Stripe+Klarna
});
