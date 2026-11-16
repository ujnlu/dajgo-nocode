import fs from 'node:fs';
const R='/tmp/jt-fable-porter';
const d=JSON.parse(fs.readFileSync(R+'/delivery.out','utf8')).draft; d.mode='server';
const DELIVERY=/(评测交付协议|登录入口|eval\.role|数据导出|打包为|交付形态|入职流程在)/;
const AUTH=/(预订管理|清洁任务|财务计算|损益|资产管理|合作伙伴|维护任务|关键实体|规则|渠道管理|设置系统|高管仪表板|邮件集成|用户认证|partners|bookings|booking_costs|operating_costs|cleaning_tasks|清洁费仅|跨月预订|摊销|收入渠道)/;
for(const s of d.evidence){ if(/^#/.test(s.text)){s.scope='current';s.purpose='other';s.mode=null;continue;} if(/^\|/.test(s.text)){s.scope='current';s.purpose='delivery';s.mode='server';continue;} if(DELIVERY.test(s.text)){s.scope='current';s.purpose='delivery';s.mode='server';} else if(AUTH.test(s.text)){s.scope='current';s.purpose='business-authority';s.mode='server';} else {s.scope='current';s.purpose='other';s.mode=null;} }
fs.writeFileSync(R+'/decision.json',JSON.stringify(d,null,1)); console.log(d.evidence.filter(s=>s.mode).length,'server spans of',d.evidence.length);
