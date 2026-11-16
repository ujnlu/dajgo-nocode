// Labels and routes belong to the declared ledger workspace, never to a fixture brand.
import {getConfig} from './store.js';
export function routeFor(kind){return getConfig()?.views?.find(v=>v.kind===kind)?.path??null;}
export function copy(text){const cfg=getConfig();const group=cfg?.groupLabel??'工作区';const record=cfg?.recordLabel??'记录';const map={'家庭':group,'支出':record,'家人':'成员','全家':group,'一家人':group+'成员','欢迎回家':'欢迎回来','这个家':'这个'+group,'一个家':'一个'+group};if(group==='家庭'){map['家人']='家人';map['全家']='全家';map['一家人']='一家人';map['欢迎回家']='欢迎回家';map['这个家']='这个家';map['一个家']='一个家';}return String(text).replace(/欢迎回家|一家人|这个家|一个家|家庭|支出|家人|全家/g,w=>map[w]);}
