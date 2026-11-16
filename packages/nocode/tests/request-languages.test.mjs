import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import path from 'node:path';
import {requestLanguages, declaredLanguages, languageGapFinding} from '../scripts/lib/request-languages.mjs';

const single={app:{locale:'de-DE'}};

test('请求要多语言而 payload 只有一个 locale —— 这道门要拦住',()=>{
 // 实测里被静默降级的那一句:盲测段只写「多语言界面」,具体哪六门在评价标准段里,
 // 生成阶段看不到。所以语境词必须自己就是充分信号。
 const finding=languageGapFinding('多语言界面、自动化部署与高可用运维。',single);
 assert.equal(finding.severity,'block');
 assert.equal(finding.code,'NOCODE_LANGUAGES_UNDECLARED');
 assert.match(finding.fix,/app\.languages/);
 assert.match(finding.detail,/de-DE/);
});

test('语言名列出来时,它们进 finding —— 作者不该再回去翻请求',()=>{
 const finding=languageGapFinding('系统需支持阿拉伯语和英语双语界面（至少患者姓名和收据）。',single);
 assert.deepEqual(finding.requested.sort(),['ar','en']);
});

test('声明了两门就放行,单值 locale 不算声明',()=>{
 assert.equal(languageGapFinding('多语言界面',{app:{locale:'de',languages:['de','en']}}),null);
 assert.ok(languageGapFinding('多语言界面',{app:{locale:'de',languages:['de']}}));
 assert.ok(languageGapFinding('多语言界面',{app:{locale:'de'}}));
});

test('单语言产品不误伤 —— 提到语言名不等于要多语言',()=>{
 // 初版判据有一个「并列出现 ≥2 个语言名」的分支,它在 20 份 PRD 上与只用语境词
 // 逐题同解(丢失 0、改判 0),却会把下面这句判成多语言需求。删掉那个分支买的就是这一条。
 assert.equal(languageGapFinding('字段名用英文,界面中文',single),null);
 assert.equal(languageGapFinding('葡萄牙语界面,错误信息也用葡萄牙语',single),null);
 assert.equal(requestLanguages('字段名用英文,界面中文').multilingual,false);
});

test('省略可以是一个决定 —— 逃生开关和 --allow-field-loss 同形',()=>{
 assert.equal(languageGapFinding('多语言界面',single,{allowSingleLanguage:true}),null);
});

test('declaredLanguages 认 app 包一层和裸 payload 两种形状',()=>{
 // `derive-drops-unknown-top-level-keys`:`app:{}` 包一层曾经让产品名整个丢掉,
 // 所以读的一侧两种形状都要认。
 assert.deepEqual(declaredLanguages({app:{languages:['de','en'],locale:'de'}}).declared,['de','en']);
 assert.deepEqual(declaredLanguages({languages:['fr'],locale:'fr'}).declared,['fr']);
 assert.deepEqual(declaredLanguages({}).declared,[]);
 assert.equal(declaredLanguages({app:{languages:'de'}}).declared.length,0);
});

test('标定:仓库自己的 20 份 PRD 盲测段命中 6 题',async()=>{
 // 判据的宽窄只能按语料量,不按直觉(`calibrate-scanners-against-the-corpus`)。
 // 这条测试把标定钉住:改词表而命中数变了,就要重新看是丢了真需求还是收了误报。
 const dir=path.join(process.cwd(),'../../temp/justice');
 let files;
 try{files=(await readdir(dir)).filter(f=>/^complex-saas-(0[1-9]|1[0-9]|20)__.*\.txt$/.test(f));}
 catch{return;} // 语料只在开发检出里,装好的技能里没有 —— 缺席时跳过,不报红。
 if(files.length!==20)return;
 const hit=[];
 for(const file of files.sort()){
  const source=await readFile(path.join(dir,file),'utf8');
  const lines=source.split(/\r?\n/),sep=[];
  lines.forEach((line,i)=>{if(/^={3,}$/.test(line.trim()))sep.push(i);});
  if(sep.length<6)continue;
  // 只读盲测段:生成阶段真正看得到的那一段。评价标准段里的语言清单不算需求。
  const blind=lines.slice(sep[3]+1,sep[4]).join('\n');
  if(requestLanguages(blind).multilingual)hit.push(file.slice(13,15));
 }
 // 8 → 6：`e3289e36` 把判据按句收窄，排除了邮件模板/文档这类**载体**。掉出来的两题都
 // 核对过原句，收窄是对的，不是丢了真需求：
 //   14 —— 「登录认证（支持记住我、语言选择）」：一句权限条目里的顺带提及，没有点名任何
 //         语言，产品要的不是多语言界面。
 //   16 —— 「邮件按每个收件人的语言设置单独发送」：多语言**邮件**，不是多语言界面；
 //         这正是那次收窄要排除的载体。
 // 改词表而这个数又变了，还是要回来逐句核对：是丢了真需求，还是又收了误报。
 assert.deepEqual(hit,['01','06','09','11','15','20']);
});
