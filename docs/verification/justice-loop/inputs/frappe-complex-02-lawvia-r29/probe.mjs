const U = process.env.U;
const PASS='EvalOnly!2026';
const acct={ yonetici:'eval.role1@example.test', finans:'finance_officer@example.test',
  kidemsiz:'associate_lawyer@example.test', sekreter:'secretary@example.test' };
const tok={};
async function signIn(r){const x=await fetch(`${U}/api/trpc/manusDomain.evalSignIn`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({json:{identifier:acct[r],passcode:PASS}})});const j=await x.json();tok[r]=j?.result?.data?.json?.session;return {role:r,http:x.status,ok:Boolean(tok[r])};}
const H=r=>({'content-type':'application/json',authorization:`Bearer ${tok[r]}`});
async function list(r,entity){const q=encodeURIComponent(JSON.stringify({json:{entity}}));const x=await fetch(`${U}/api/trpc/manusDomain.list?input=${q}`,{headers:H(r)});const j=await x.json().catch(()=>null);const rows=j?.result?.data?.json?.records??j?.result?.data?.json??null;return {http:x.status,n:Array.isArray(rows)?rows.length:null,err:j?.error?.json?.message??null,rows};}
async function post(r,proc,payload){const x=await fetch(`${U}/api/trpc/manusDomain.${proc}`,{method:'POST',headers:H(r),body:JSON.stringify({json:payload})});const j=await x.json().catch(()=>null);return {http:x.status,err:j?.error?.json?.message??null,data:j?.result?.data?.json??null};}
const uuid=()=>crypto.randomUUID();
const out=[]; const say=(name,res,expect)=>{out.push({name,expect,...res,rows:undefined});console.log(JSON.stringify({name,expect,...res,rows:undefined,data:res.data?JSON.stringify(res.data).slice(0,140):undefined}).slice(0,420));};

for (const r of ['yonetici','finans','kidemsiz','sekreter']) say(`signIn:${r}`, await signIn(r), 'ok');

// ——— D5.1 财务模块只对两个角色开放
say('kidemsiz reads FinansKaydi', await list('kidemsiz','FinansKaydi'), 'refused');
say('sekreter reads FinansKaydi', await list('sekreter','FinansKaydi'), 'refused');
say('kidemsiz reads BankaHesabi', await list('kidemsiz','BankaHesabi'), 'refused');
say('sekreter reads MasrafAvans', await list('sekreter','MasrafAvans'), 'refused');
say('finans reads FinansKaydi', await list('finans','FinansKaydi'), '200 rows');
say('yonetici reads BankaHesabi', await list('yonetici','BankaHesabi'), '200 rows');
// 客户是案件表单的必填关系：读得到，但金额列被服务端剥掉
const mKid=(await list('kidemsiz','Musteri')).rows?.[0]??{};
const mFin=(await list('finans','Musteri')).rows?.[0]??{};
say('kidemsiz reads Musteri without money columns',{http:200,n:null,
  value:`keys=${Object.keys(mKid).filter(k=>!k.startsWith('_')).join(',')}`},'no tahsilEdilen/bekleyenAlacak/kalanBakiye');
say('finans reads Musteri with balance',{http:200,n:null,
  value:`tahsilEdilen=${mFin.tahsilEdilen} bekleyenAlacak=${mFin.bekleyenAlacak} kalanBakiye=${mFin.kalanBakiye}`},'balances present');

// ——— D1.5 同一案件多个原告与被告
const davalar=(await list('yonetici','Dava')).rows??[];
const d1=davalar.find(d=>d.dosyaNo==='DVA-2026-0001');
say('case 1 party counts',{http:200,n:null,value:`davaci=${d1?.davaciSayisi} davali=${d1?.davaliSayisi}`},'2 / 2');
const musteriler=(await list('yonetici','Musteri')).rows??[];
const avukatlar=(await list('yonetici','Avukat')).rows??[];
const yeni=await post('kidemsiz','create',{entity:'Dava',data:{konu:'Probe: alacak davası',musteri:musteriler[0]?.id,
  mahkeme:'İstanbul 1. Asliye Hukuk Mahkemesi',birim:'1. Asliye Hukuk',esasNo:'2026/9001',
  vekaletBilgisi:'Probe vekâletnamesi',sorumluAvukat:avukatlar[0]?.id,acilisTarihi:'2026-09-06',asama:'Dava Açılışı'}});
say('kidemsiz creates a case', yeni, 'ok');
for (const [ad,rol,sira] of [['Probe Davacı A','Davacı',1],['Probe Davacı B','Davacı',2],['Probe Davalı A','Davalı',1],['Probe Davalı B','Davalı',2]])
  say(`add ${rol} ${sira}`, await post('kidemsiz','create',{entity:'Taraf',data:{ad,dava:yeni.data?.id,rol,sira,kimlikNo:'11111111111'}}), 'ok');
const yeniRead=(await list('kidemsiz','Dava')).rows?.find(d=>d.id===yeni.data?.id);
say('new case party counts',{http:200,n:null,value:`davaci=${yeniRead?.davaciSayisi} davali=${yeniRead?.davaliSayisi}`},'2 / 2');
say('duplicate party sequence', await post('kidemsiz','create',{entity:'Taraf',data:{ad:'Probe Davacı C',dava:yeni.data?.id,rol:'Davacı',sira:1}}), 'refused (unique rule)');

// ——— 生命周期与 requiresChildren
const bos=await post('kidemsiz','create',{entity:'Dava',data:{konu:'Probe: tarafsız dosya',musteri:musteriler[0]?.id,
  mahkeme:'İstanbul 2. Asliye Hukuk Mahkemesi',birim:'2. Asliye Hukuk',esasNo:'2026/9002',
  vekaletBilgisi:'Probe vekâletnamesi',sorumluAvukat:avukatlar[0]?.id,acilisTarihi:'2026-09-06',asama:'Dava Açılışı'}});
say('case with no parties advances', await post('kidemsiz','transition',{entity:'Dava',id:bos.data?.id,field:'asama',to:'Yargılama',expectedVersion:bos.data?.version,idempotencyKey:uuid()}), 'refused (requiresChildren)');
say('case with parties advances', await post('kidemsiz','transition',{entity:'Dava',id:yeni.data?.id,field:'asama',to:'Yargılama',expectedVersion:yeniRead?.version,idempotencyKey:uuid()}), 'ok');
const ilerleyen=(await list('kidemsiz','Dava')).rows?.find(d=>d.id===yeni.data?.id);
say('case advanced readback',{http:200,n:null,value:ilerleyen?.asama},'Yargılama');
say('advance to Karar without kararNo', await post('kidemsiz','transition',{entity:'Dava',id:yeni.data?.id,field:'asama',to:'Karar',expectedVersion:ilerleyen?.version,idempotencyKey:uuid()}), 'refused (requireFields kararNo)');

// ——— 命令
say('belge talebi görevi', await post('yonetici','action',{entity:'Dava',id:d1?.id,actionId:'belge-talebi-gorevi',expectedVersion:d1?.version,idempotencyKey:uuid()}), 'ok');
const gorevler=(await list('yonetici','Gorev')).rows??[];
say('task created by command',{http:200,n:gorevler.length,value:gorevler.filter(g=>String(g.baslik).startsWith('Belge talebi')).map(g=>g.baslik).join(' | ')},'a new task');

// ——— 财务
const fin=(await list('finans','FinansKaydi')).rows??[];
say('finans adds an income record', await post('finans','create',{entity:'FinansKaydi',data:{aciklama:'Probe vekâlet ücreti',tur:'Gelir',kategori:'Vekâlet Ücreti',tutar:12345,tarih:'2026-09-06',musteri:musteriler[0]?.id,durum:'Beklemede'}}), 'ok');
say('kidemsiz adds an income record', await post('kidemsiz','create',{entity:'FinansKaydi',data:{aciklama:'Probe izinsiz kayıt',tur:'Gelir',kategori:'Vekâlet Ücreti',tutar:1,tarih:'2026-09-06',durum:'Beklemede'}}), 'refused');
const hesap=(await list('finans','BankaHesabi')).rows?.find(h=>h.hesapAdi==='Ana Ofis Hesabı');
say('bank balance readback',{http:200,n:null,value:`acilis=${hesap?.acilisBakiyesi} gelen=${hesap?.gelenToplam} giden=${hesap?.gidenToplam} guncel=${hesap?.guncelBakiye}`},'computed');
say('negative expense refused', await post('finans','create',{entity:'MasrafAvans',data:{aciklama:'Probe negatif',tur:'Masraf',tutar:-100,tarih:'2026-09-06',dava:d1?.id,durum:'Açık'}}), 'refused');
say('zero expense refused by rule', await post('finans','create',{entity:'MasrafAvans',data:{aciklama:'Probe sıfır',tur:'Masraf',tutar:0,tarih:'2026-09-06',dava:d1?.id,durum:'Açık'}}), 'refused (rule)');
say('valid expense', await post('finans','create',{entity:'MasrafAvans',data:{aciklama:'Probe geçerli masraf',tur:'Masraf',tutar:750,tarih:'2026-09-06',dava:d1?.id,durum:'Açık'}}), 'ok');

// ——— 报表
async function report(role,year,month){const q=encodeURIComponent(JSON.stringify({json:{reportId:'ofis-karlilik',year,...(month?{month}:{})}}));const x=await fetch(`${U}/api/trpc/manusDomain.report?input=${q}`,{headers:H(role)});const j=await x.json().catch(()=>null);return {http:x.status,err:j?.error?.json?.message??null,data:j?.result?.data?.json??null};}
const rep=await report('finans',2026);
say('annual profitability report',{http:rep.http,n:null,err:rep.err,value:JSON.stringify(rep.data).slice(0,220)},'rows with netKar');
const repKid=await report('kidemsiz',2026);
say('kidemsiz reads report',{http:repKid.http,n:null,err:repKid.err},'refused');

// ——— 文档
const belgeler=(await list('sekreter','Belge')).rows??[];
say('documents seeded with files',{http:200,n:belgeler.length,value:String(belgeler[0]?.dosya).slice(0,80)},'a real file locator');

// ——— 非法输入
say('xss-ish case subject', await post('kidemsiz','create',{entity:'Dava',data:{konu:'<script>alert(1)</script>',musteri:musteriler[0]?.id,mahkeme:'X',birim:'Y',esasNo:'2026/9003',vekaletBilgisi:'z',sorumluAvukat:avukatlar[0]?.id,acilisTarihi:'2026-09-06',asama:'Dava Açılışı'}}), 'stored as text');
say('bad taraf role', await post('kidemsiz','create',{entity:'Taraf',data:{ad:'Probe',dava:d1?.id,rol:'Hakim',sira:9}}), 'refused (closed set)');

// ——— D4.1 千条数据毫秒响应（分批顺序写入，避免自己把服务器打成并发冲突）
const t0=Date.now(); let ok=0, fail=0;
for (let i=0;i<2000;i+=25) {
  const batch=[]; for (let k=i;k<Math.min(i+25,2000);k+=1)
    batch.push(post('yonetici','create',{entity:'Gorev',data:{baslik:`Yük testi görevi ${k}`,dava:d1?.id,
      atanan:avukatlar[k%avukatlar.length]?.id,sonTarih:'2026-10-01',oncelik:'Düşük',durum:'Bekliyor',
      aciklama:'Yük testi için üretilmiş kayıt.'}}));
  const res=await Promise.all(batch);
  for (const r of res) (r.http===200?ok++:fail++);
}
const seeded=Date.now()-t0;
const t1=Date.now(); const big=await list('yonetici','Gorev'); const listMs=Date.now()-t1;
const t2=Date.now(); const cases=await list('yonetici','Dava'); const caseMs=Date.now()-t2;
const t3=Date.now(); const q=encodeURIComponent(JSON.stringify({json:{entity:'Gorev',search:'Yük testi görevi 1999'}}));
await fetch(`${U}/api/trpc/manusDomain.list?input=${q}`,{headers:H('yonetici')}); const searchMs=Date.now()-t3;
say('bulk load response time',{http:200,n:big.n,value:`inserted ${ok} rows (${fail} failed) in ${seeded}ms; list Gorev(${big.n}) ${listMs}ms; list Dava(${cases.n}) ${caseMs}ms; search ${searchMs}ms`},'sub-second on thousands');

import fs from 'node:fs';
fs.writeFileSync('/home/ubuntu/lhs/dajago/justice-apps/lawvia-r2/probe-results.json', JSON.stringify(out,null,1));
