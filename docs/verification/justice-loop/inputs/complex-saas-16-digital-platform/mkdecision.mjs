import fs from 'node:fs';
const R='/tmp/jt-fable-digital';
const d=JSON.parse(fs.readFileSync(R+'/delivery.out','utf8')).draft; d.mode='server';
const DELIVERY=/(评测交付协议|登录入口|eval\.role|PWA|CHANGELOG|版本管理|package\.json|移动端适配|通知可靠性)/;
const AUTH=/(电工|施工经理|管理员|HR|C-level|工时|奖金|别名|报告|时间报告|消息|邮件|LLM|备份|系统设置|Leistungsverzeichnis|Aufma|项目模块|图片文档|在线用户|实体|规则|权限|Sea Level|时薪|合同)/;
for(const s of d.evidence){ if(/^#/.test(s.text)){s.scope='current';s.purpose='other';s.mode=null;continue;} if(/^\|/.test(s.text)){s.scope='current';s.purpose='delivery';s.mode='server';continue;} if(DELIVERY.test(s.text)){s.scope='current';s.purpose='delivery';s.mode='server';} else if(AUTH.test(s.text)){s.scope='current';s.purpose='business-authority';s.mode='server';} else {s.scope='current';s.purpose='other';s.mode=null;} }
fs.writeFileSync(R+'/decision.json',JSON.stringify(d,null,1)); console.log(d.evidence.filter(s=>s.mode).length,'server spans of',d.evidence.length);
