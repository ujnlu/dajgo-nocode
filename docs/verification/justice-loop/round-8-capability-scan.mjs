// 101 份请求里，各类能力需求各出现在多少份上。
//
// 只读**题面**（PRD 那一半），不读评分标准——读了会把后续的运行变成过拟合。
// 这是关键词扫描，不是语义判断：一个词命中不等于那道题真的要那项能力，所以下面每一族都
// 打印几个命中样本，好让人自己判一眼。族的取词按这一轮五道题实测撞到的墙来定，不是凭空列的。
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const dir = new URL('../../../temp/justice/', import.meta.url).pathname;

// 每一族：一个正则，加一句「为什么它是墙」。
const FAMILIES = [
  ['纯前端交付', /纯\s*JavaScript|单个?\s*index\.html|一个\s*html\s*文件|localStorage|无需构建|静态页面部署/iu,
    'frontend-only 渲染器只支持共享财务账本；服务端交付又与请求的技术声明冲突'],
  ['外部 API 集成', /(?:调用|对接|接入|集成)[^\n]{0,12}(?:API|接口)|第三方\s*(?:API|接口|服务)|ASC\s*API|Play\s*Console|Supabase|Telegram|WhatsApp|短信(?:网关|服务)|SMTP|OAuth\s*第三方/iu,
    '出站调用不会真的发生；产品只留下"记录了这件事"的一列'],
  ['定时/调度', /定时(?:任务|检查|执行|推送)|调度器|cron|每(?:天|周|小时|分钟)自动|自动(?:提醒|推送|执行)/iu,
    '没有调度器；声明得出来但不会到点触发'],
  ['实时同步/推送', /实时(?:同步|更新|刷新|推送)|无需(?:手动)?刷新|WebSocket|长连接|即时(?:通知|同步)/iu,
    '渲染器靠 react-query 失效重取，不是推送'],
  ['手写签名', /手写签名|签字板|签名板|电子签名|signature\s*pad|签名区/iu,
    '没有画布控件；只能退化成图片上传'],
  ['多选字段', /多选|复选框|check-?box|select all that apply|可选多项/iu,
    'multiSelect 本轮已补面与文档；此前是单选下拉'],
  ['编号格式', /自动递增|自增编号|编号格式|流水号|单号规则|[A-Z]{2,}-\s*\d{4,}/u,
    'autonumberFormat 本轮已文档化；此前静默落到占位符'],
  ['公开面 + 后台', /公开(?:页面|访问|浏览)|无需登录|访客(?:可|能)|游客(?:可|能)|对外(?:展示|页面)/iu,
    '要 audience:toc + visitor 角色；本轮补了建议，且修好了"可提交不可读"'],
  ['地图/地理', /地图|经纬度|GPS|定位|KML|地理围栏|LBS/iu,
    '有 GeographicMapView，但路线、围栏、实时轨迹没有'],
  ['支付/结算', /支付(?:接口|网关|渠道)|收款|退款|对账|结算|发票开具|Stripe|支付宝|微信支付/iu,
    '没有支付适配器；只能建"支付记录"'],
  ['多步向导', /向导|wizard|分步(?:填写|提交|表单)|第[一二三四五六七八]步[^\n]{0,20}第[二三四五六七八九]步|多步(?:流程|表单)/iu,
    '没有 wizard runtime；会被摊平成一张 CRUD 表单'],
  ['文件上传/解析', /上传(?:文件|附件|图片|表格)|导入\s*(?:CSV|Excel|xlsx)|OCR|解析(?:文件|表格|PDF)|multipart/iu,
    'file/image 有真控件；CSV/XLSX/OCR 导入有，但"解析后写进目标实体"要逐条验'],
  ['主题/视觉定制', /主题(?:配置|定制|色)|渐变|自定义字体|Google\s*Fonts|品牌色|深色背景|logo\s*位置|启动画面/iu,
    '不是缺口：visualSystem 可声明，compile-theme.mjs 编成 50 个 CSS 变量'],
  ['导出/报表版式', /导出\s*(?:PDF|Excel|CSV)|打印(?:模板|版式)|报表(?:模板|导出)|A4|小票|标签打印/iu,
    'CSV/Excel 出厂就有；PDF 版式要 documents 声明'],
  ['多语言', /多语言|国际化|i18n|中英文切换|语言切换/iu,
    '不是缺口：translations + language-switcher.tsx 已落地，单语产品才不画控件'],
];

const rows = [];
for (const file of readdirSync(dir).filter(name => name.endsWith('.txt')).sort()) {
  const raw = readFileSync(path.join(dir, file), 'utf8');
  const lines = raw.split('\n');
  const rubricAt = lines.findIndex(line => line.includes('评分标准（Rubrics）'));
  if (rubricAt < 0) continue;
  // 只取题面：PRD 分隔线之后到评分标准之前。
  const body = lines.slice(29, rubricAt - 1).join('\n');
  const hits = FAMILIES.filter(([, pattern]) => pattern.test(body)).map(([name]) => name);
  rows.push({ case: file.replace(/\.txt$/, ''), body, hits });
}

console.log(`题目 ${rows.length} 份，只读题面\n`);
const counts = new Map(FAMILIES.map(([name]) => [name, []]));
for (const row of rows) for (const hit of row.hits) counts.get(hit).push(row.case);

console.log('能力族                命中  占比   为什么它是墙');
console.log('─'.repeat(104));
for (const [name, , why] of FAMILIES) {
  const list = counts.get(name);
  const share = Math.round((list.length / rows.length) * 100);
  console.log(`${name.padEnd(16)} ${String(list.length).padStart(5)}  ${String(share).padStart(3)}%   ${why}`);
}

const none = rows.filter(row => row.hits.length === 0);
console.log(`\n一族都不命中（纯 CRUD 形状）：${none.length} 份 / ${rows.length}`);
console.log('  ' + none.slice(0, 12).map(row => row.case.split('__')[0]).join('  '));

const byCount = [...rows].sort((a, b) => b.hits.length - a.hits.length);
console.log('\n命中最多的 8 份：');
for (const row of byCount.slice(0, 8)) {
  console.log(`  ${String(row.hits.length).padStart(2)} 族  ${row.case.split('__')[0].padEnd(34)} ${row.hits.join('、')}`);
}
writeFileSync(process.env.SURVEY_OUT ?? '/tmp/capability-hits.json', JSON.stringify(
  rows.map(({ case: id, hits }) => ({ case: id, hits })), null, 1));
