import fs from 'node:fs';
const R='/tmp/jt-fable-advtech';
const d=JSON.parse(fs.readFileSync(R+'/delivery.out','utf8')).draft; d.mode='server';
const DELIVERY=/(评测交付协议|登录入口|eval\.role|APK|Android|启动画面|打包|advtechchat|adminadvtech|两个主要前端)/;
const AUTH=/(用户管理|工单|呼叫代理|线索|订阅|支付|邮件|培训模块|监控|RBAC|角色|核心实体|accounts|workspaces|tickets|leads|call_transcriptions|Gestor|Harvey|多渠道|聊天|管理员|客户（|内部角色|安全防护|Rate limiting|速率限制)/;
for(const s of d.evidence){ if(/^#/.test(s.text)){s.scope='current';s.purpose='other';s.mode=null;continue;} if(/^\|/.test(s.text)){s.scope='current';s.purpose='delivery';s.mode='server';continue;} if(DELIVERY.test(s.text)){s.scope='current';s.purpose='delivery';s.mode='server';} else if(AUTH.test(s.text)){s.scope='current';s.purpose='business-authority';s.mode='server';} else {s.scope='current';s.purpose='other';s.mode=null;} }
fs.writeFileSync(R+'/decision.json',JSON.stringify(d,null,1)); console.log(d.evidence.filter(s=>s.mode).length,'server spans of',d.evidence.length);
