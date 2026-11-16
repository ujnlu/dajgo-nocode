import fs from 'node:fs';
const R='/tmp/jt-fable-mpu';
const d=JSON.parse(fs.readFileSync(R+'/delivery.out','utf8')).draft; d.mode='server';
const DELIVERY=/(评测交付协议|登录入口|eval\.role|重启稳定|幂等种子|回归测试|单任务|架构不可变|德语优先)/;
const AUTH=/(核心实体|核心流程|Lead|Auftrag|Customer|Document|敏感度|RBAC|ReBAC|租户|客户门户|审计|权限|工作流|自动化|模块|AI|KI|管理员|角色|支付|Payment|Consent|同意|风险|分支|Location|CRM|ERP|文档)/;
for(const s of d.evidence){ if(/^#/.test(s.text)){s.scope='current';s.purpose='other';s.mode=null;continue;} if(/^\|/.test(s.text)){s.scope='current';s.purpose='delivery';s.mode='server';continue;} if(DELIVERY.test(s.text)){s.scope='current';s.purpose='delivery';s.mode='server';} else if(AUTH.test(s.text)){s.scope='current';s.purpose='business-authority';s.mode='server';} else {s.scope='current';s.purpose='other';s.mode=null;} }
fs.writeFileSync(R+'/decision.json',JSON.stringify(d,null,1)); console.log(d.evidence.filter(s=>s.mode).length,'server spans of',d.evidence.length);
