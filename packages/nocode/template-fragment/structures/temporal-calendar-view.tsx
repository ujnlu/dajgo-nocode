import './temporal-calendar.css';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActionButton, ReadGate, ViewRoot, entityContract, fieldContract, readableEntityFields, recordCan, usePermissions, useRecords, useCreateRecord, useUpdateRecord, useRemoveRecord, useRelationOptions, useRelationStates } from '@/business';
import type { DomainRecord, ViewContract } from '@/business/types';
import { occurrences, dayKey, addDays } from '@shared/recurrence';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { RecordFormDialog } from './record-form-dialog';
import { RecordDetailDialog } from './record-detail-dialog';
import { RecordAgenda } from './record-agenda';
import { CompletionToggle } from './schedule-controls';
import { requestConfirm } from './confirm';
import { reportFailure, saveEditWithUndo, reportCreated } from './command-outcome';
import { LoadFailure } from './load-failure';
import { cn } from '@/lib/utils';
import { useRelationResolver } from './field-render';
import { imageFieldOf, RecordThumb } from './record-image';
import { formatFieldValue } from '@/components/structures';
import { pick } from './copy';
import { CONTRACT } from './contract-i18n';
import { TITLE_PAGE, PRIMARY_ACTION, SECONDARY_ACTION, FOCUS_RING, QUIET_ACTION, QUIET_DESTRUCTIVE } from './design-system';
import { viewAllows } from './action-utils';
import { WEEKDAY_LABELS } from './month-scope';
import { declaredPolarity, statusAppearance } from './status-tone';

type CalendarMode='week'|'month'|'year';

// 能当「量」的列:货币、数、时长、百分比。与 `record-fields.tsx` 的 `MONEY_TYPES` ∪
// `NUMERIC_TYPES` ∪ percent 同一份名单 —— 那边决定怎么印,这边决定要不要印。
const QUANTITY_TYPES=['currency','money','price','amount','number','integer','decimal','rating','duration','percent'];
// 周 / 月 / 年三种范围的文案。默认月:既有判据(role=grid 的月网格、议程标记、空态)都按月写;
// 周和年是同一批记录换一个窗口 —— 课程表、排班表、巡检计划逐条问的就是「按周、月、年查看」。
const MODE_COPY={
 group:pick({zh:'查看范围',ru:'Диапазон',en:'View range','zh-TW':'檢視範圍',ja:'表示範囲',ko:'보기 범위',es:'Rango de vista',pt:'Intervalo',it:'Intervallo',tr:'Görünüm aralığı',de:'Zeitraum',fr:'Période',ar:'نطاق العرض',pl:'Zakres widoku'}),
 week:pick({zh:'周',ru:'Неделя',en:'Week','zh-TW':'週',ja:'週',ko:'주',es:'Semana',pt:'Semana',it:'Settimana',tr:'Hafta',de:'Woche',fr:'Semaine',ar:'أسبوع',pl:'Tydzień'}),
 month:pick({zh:'月',ru:'Месяц',en:'Month','zh-TW':'月',ja:'月',ko:'월',es:'Mes',pt:'Mês',it:'Mese',tr:'Ay',de:'Monat',fr:'Mois',ar:'شهر',pl:'Miesiąc'}),
 year:pick({zh:'年',ru:'Год',en:'Year','zh-TW':'年',ja:'年',ko:'년',es:'Año',pt:'Ano',it:'Anno',tr:'Yıl',de:'Jahr',fr:'Année',ar:'سنة',pl:'Rok'}),
 prevWeek:pick({zh:'上一周',ru:'Предыдущая неделя',en:'Previous week','zh-TW':'上一週',ja:'前の週',ko:'이전 주',es:'Semana anterior',pt:'Semana anterior',it:'Settimana precedente',tr:'Önceki hafta',de:'Vorherige Woche',fr:'Semaine précédente',ar:'الأسبوع السابق',pl:'Poprzedni tydzień'}),
 nextWeek:pick({zh:'下一周',ru:'Следующая неделя',en:'Next week','zh-TW':'下一週',ja:'次の週',ko:'다음 주',es:'Semana siguiente',pt:'Próxima semana',it:'Settimana successiva',tr:'Sonraki hafta',de:'Nächste Woche',fr:'Semaine suivante',ar:'الأسبوع التالي',pl:'Następny tydzień'}),
 prevYear:pick({zh:'上一年',ru:'Предыдущий год',en:'Previous year','zh-TW':'上一年',ja:'前の年',ko:'이전 해',es:'Año anterior',pt:'Ano anterior',it:'Anno precedente',tr:'Önceki yıl',de:'Vorheriges Jahr',fr:'Année précédente',ar:'السنة السابقة',pl:'Poprzedni rok'}),
 nextYear:pick({zh:'下一年',ru:'Следующий год',en:'Next year','zh-TW':'下一年',ja:'次の年',ko:'다음 해',es:'Año siguiente',pt:'Próximo ano',it:'Anno successivo',tr:'Sonraki yıl',de:'Nächstes Jahr',fr:'Année suivante',ar:'السنة التالية',pl:'Następny rok'}),
};

/** A declared repeating schedule and its related activity share one date view. */
export function TemporalCalendarView({view}:{view:ViewContract}) {
 const spec=view.schedule!;
 const entity=view.entities[0]??'';
 const permission=usePermissions(entity);
 const fields=readableEntityFields(entity,permission.readableFields);
 const photoField=imageFieldOf(entity,permission.readableFields);
 const primary=entityContract(entity)?.primaryField??'name';
 const {data=[],isPending,isError,refetch}=useRecords(entity);
 const activitySpec=spec.transactions;
 const activityQuery=useRecords(activitySpec?.entity??'');
 const activity=activityQuery.data??[];
 const activityFailed=Boolean(activitySpec)&&activityQuery.isError;
 const resolver=useRelationResolver();
 // 格子里除了记录自己的名字,再带上它指向的那条记录 —— 一场预约的顾客、一个待办所属的案件。
 //
 // 实测一份律所日程:待办格子只印「出庭参加第一次庭审」,评审逐条问的是「关联其案件名称」,
 // 而案件在关系列里,格子从没读过它。只取第一个关系列:一行 12px 里塞不下第二个,而第一个
 // 关系几乎总是「这条记录是关于谁/哪件事」。同一段文字也进日详情抽屉,两处一个口径。
 const relationField=fields.find(field=>String(field.type??'').toLowerCase()==='relation'&&field.name!==spec.dateField);
 const relationLabel=(row:DomainRecord):string=>{
   if(!relationField)return '';
   const value=row[relationField.name];
   if(value===null||value===undefined||value==='')return '';
   const label=resolver(relationField,value);
   return label===null||label===undefined?'':String(label);
 };
 // `categoryField` 指向一个状态列时,格子前面画那个状态的色点:案件在哪个阶段、待办是否已完成,
 // 不点开也看得见。色由 `statusAppearance` 按声明的极性给,和表格里的 chip 同一套。
 const toneField=spec.categoryField?fields.find(field=>field.name===spec.categoryField&&Array.isArray(field.options)):undefined;
 // 色点之外把状态词也印出来:「案件日程」逐条问的是「包含案件名称和当前阶段」,一个色点说了
 // 「有个状态」,没说是哪个。用契约里的 optionLabel 拼法,和列表里的 chip 同一个词。
 const toneLabel=(row:DomainRecord):string=>{
   if(!toneField)return '';
   const state=row[toneField.name];
   if(state===null||state===undefined||state==='')return '';
   const label=resolver(toneField,state);
   return label===null||label===undefined?'':String(label);
 };
 const toneStyle=(row:DomainRecord)=>{
   if(!toneField)return undefined;
   const state=row[toneField.name];
   if(state===null||state===undefined||state==='')return undefined;
   return statusAppearance(toneField.options,String(state),undefined,declaredPolarity(entity,toneField.name));
 };
 // 日历开在**有记录的那个月**，不是固定开在本月。
 //
 // 种子里的销售、预约、工单本来就发生在过去 —— 那是对的，一笔已完成的销售不该被挪到未来。
 // 而这一行把初始月钉死成 `new Date()`，于是一个记录都在上个月的产品，日历打开就是空的：
 // 实测（销售管理系统，12 条销售全在 2026-08，当天 2026-09-05）日历显示 2026-09、
 // 0 条记录，点一次 `←` 就出现 12 条。`judge --url` 因此在四个视口各报一条
 // `emptyState/major`「surface renders no records and no empty state」。
 //
 // `null` 表示「读者还没翻过月」：这时显示离今天最近的那条记录所在的月（优先最近的过去，
 // 没有过去的就取最近的将来）。读者一旦点了 `←`/`→`，`month` 有值，就完全按他说的走。
 // 用 `null` 而不是惰性初值，是因为记录是异步到的：首帧 `data` 是空的，惰性初值只会算一次。
 const [monthChosen,setMonthChosen]=useState<string|null>(null);
 const [mode,setMode]=useState<CalendarMode>('month');
 // 周范围锚在读者最近翻到的那一周;没翻过就锚在这个月里离今天最近的一天。
 const [weekChosen,setWeekChosen]=useState<string|null>(null);
 const month=useMemo(()=>{
   if(monthChosen)return monthChosen;
   const today=new Date().toISOString().slice(0,10);
   let best:string|null=null,bestGap=Infinity,bestPast=false;
   for(const row of data){
     const raw=row[spec.dateField];
     const date=typeof raw==='string'?raw.slice(0,10):'';
     if(!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;
     const past=date<=today;
     const gap=Math.abs(Date.parse(date)-Date.parse(today));
     // 过去优先：一本已经发生过的台账，读者要看的是最近发生的那些。
     if(best===null||(past&&!bestPast)||(past===bestPast&&gap<bestGap)){best=date;bestGap=gap;bestPast=past;}
   }
   return (best??today).slice(0,7);
 },[monthChosen,data,spec.dateField]);
 const [selected,setSelected]=useState<string|null>(null);
 // 点开这一天时,那个格子在屏幕上的位置。
 //
 // 「确认弹窗要出现在所选时段附近,不要逼人滚到页面别处去确认」是一条通用的日历交互:选的是
 // 这一格,要确认的也是这一格,而一个居中模态把两者拉开了半屏。实测一份交付:点中的格子中心
 // 与弹窗中心相距 467px,而那一格本身只有 14px 高 —— 人要先找一遍自己刚点的是哪一天。
 //
 // 只在宽屏上锚定。手机上一个贴着格子的浮层比居中的表单更糟:它会被键盘顶掉、被边缘裁掉,
 // 而 390px 宽的屏幕上「居中」和「附近」本来就是同一个位置。`compact` 已经在track这件事。
 const [anchor,setAnchor]=useState<{top:number;left:number}|null>(null);
 const [viewing,setViewing]=useState<DomainRecord|null>(null);
 const [editing,setEditing]=useState<DomainRecord|null>(null);
 const [createOpen,setCreateOpen]=useState(false);
 const [values,setValues]=useState<Record<string,unknown>>({});
 const gridRef=useRef<HTMLDivElement>(null);
 const [availableHeight,setAvailableHeight]=useState(0);
 const [compact,setCompact]=useState(()=>window.matchMedia('(max-width: 767px)').matches);
 const {create,isPending:creating}=useCreateRecord(entity);
 const {update,isPending:updating}=useUpdateRecord(entity);
 const {remove}=useRemoveRecord(entity);
 const relationOptions=useRelationOptions(fields),relationStates=useRelationStates(fields);
 const monthFirst=month+'-01';
 const monthLast=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
 const todayKey=new Date().toISOString().slice(0,10);
 // Неделя начинается с понедельника, как у двух других месячных сеток этого же продукта.
 //
 // `month-scope.tsx` объявляет `WEEKDAY_LABELS` «Monday-first, matching `weekStartsOn`'s own
 // default», и по нему рисуют и адаптерный `CalendarView`, и `MonthGridBand` на дашборде.
 // Здесь же индекс брался прямо из `getUTCDay()` (0 — воскресенье), а шапка дней собиралась
 // из `Intl.DateTimeFormat` с якорем на 2026-08-02, то есть тоже с воскресенья. Один и тот же
 // продукт показывал две разные недели, и настоящий календарь показывал ту, которая не
 // соответствует ни одной из 12 локалей этого рендерера, кроме англо-американской.
 // Измерено на доставленном ru-RU планировщике: шапка недели читалась «вс пн вт ср чт пт сб»,
 // тогда как ТЗ требует «понедельник — воскресенье», а соседний месячный виджет на дашборде
 // в том же продукте уже начинался с «Пн».
 const weekdayIndex=(day:string)=>(new Date(day+'T00:00:00Z').getUTCDay()+6)%7;
 const weekStartOf=(day:string)=>addDays(day,-weekdayIndex(day));
 const weekAnchor=weekChosen??(selected&&selected.startsWith(month)?selected:todayKey.startsWith(month)?todayKey:todayKey<monthFirst?monthFirst:monthLast);
 const year=month.slice(0,4);
 const first=mode==='week'?weekStartOf(weekAnchor):mode==='year'?`${year}-01-01`:monthFirst;
 const last=mode==='week'?addDays(first,6):mode==='year'?`${year}-12-31`:monthLast;
 const rangeLabel=mode==='week'?`${first} – ${last}`:mode==='year'?year:month;
 const offset=mode==='month'?weekdayIndex(first):0;
 const count=mode==='month'?Number(last.slice(-2)):mode==='week'?7:0;
 const weeks=mode==='month'?Math.ceil((offset+count)/7):mode==='week'?1:0;
 const days=Array.from({length:weeks*7},(_,i)=>addDays(first,i-offset));
 const events=useMemo(()=>{
   const result=new Map<string,DomainRecord[]>();
   for(const record of data)for(const date of occurrences(record,spec,first,last))result.set(date,[...(result.get(date)??[]),record]);
   return result;
 },[data,spec,first,last]);
 const dailyActivity=(date:string)=>activitySpec?activity.filter(row=>dayKey(row[activitySpec.dateField])===date):[];
 const isExpense=(row:DomainRecord)=>!activitySpec?.kindField||String(row[activitySpec.kindField])===activitySpec.expenseValue;
 // 这个日历有没有钱这一维,是 `schedule` 自己说的,不是这个组件假定的。
 //
 // 这一整块曾经是无条件的:标题写「计划账单」,每个格子的记录后面跟一个 `money(undefined)`
 // ——也就是 ¥0.00 ——抽屉里再印一遍「交易 (0)」「按类别比较:预期 / 实际」「合计预期 / 实际:
 // ¥0.00 / ¥0.00」。这个组件是从一个家庭记账的 pack 长出来的,而 `CalendarView` 是**所有**
 // 产品的日历:一份纹身预约日程、一张排班表、一个课程表、一条巡检计划,打开来都是一页家庭
 // 账本,每一行后面吊着一个 ¥0.00。实测一次交付:纹身师点开自己 9 月 11 日的预约,看到的是
 // 「查看计划账单、实际交易与分类对比 · APP-0001 · ¥0.00 · 交易 (0)」,而这个产品的契约里
 // 一个货币列都没有。静态门全绿 —— 金额是 `Number(undefined??0)`,永远算得出来,只是它
 // 断言的那件事(这天花了 0 元)在这个产品里根本不成立。
 //
 // 所以钱只在 `amountField` 真的被声明时出现,交易只在 `transactions` 真的被声明时出现;
 // 两个都没有的时候,这就是一张「这一天有哪些记录」的日程表,该说的话也换成这个实体自己的
 // 名字。声明了的产品逐字符不变。
 // `amountField` 只在它指的那一列**真的数得出来**时才是「这一天的量」。
 //
 // 实测一份 NightPOS 排班表:`schedule.amountField` 指到 `startAt`(`datetime`)上。
 // `money()` 无条件 `Number(amount??0)`,ISO 串转数字是 NaN,`formatFieldValue(NaN,
 // {type:'datetime'})` 走到「解析不出日期就原样印」那一支,于是每一条记录后面吊着一个
 // 字面的 `NaN` —— 桌面视口 12 条记录 12 个 NaN,`judge --url` 判 blocker,而 typecheck、
 // build、契约门、`smoke` 全绿:声明是合法的,类型是对的,只是这一列不是一个量。
 // 同一个声明还把抬头改成「添加计划账单」、把空态改成「尚无计划账单」—— 一张排班表上
 // 每一句都在说账单。
 //
 // 所以数不出来的列不进这一档:格子回到「这一天有哪些记录」,求和与分类对比整块不出现。
 // 想让格子里显示时间的产品,要的不是这个键。
 const amountName=typeof spec.amountField==='string'&&spec.amountField.length>0?String(spec.amountField):'';
 const amountDeclaration=amountName?fieldContract(entity,amountName):null;
 const amountType=String(amountDeclaration?.type??'').toLowerCase();
 const hasMoney=Boolean(amountName)&&(!amountDeclaration||QUANTITY_TYPES.includes(amountType));
 const hasActivity=Boolean(activitySpec);
 const recordNoun=entityContract(entity)?.label??view.title;
 // `amountField` 是「这一天的量」,不一定是钱:一张收获日历的量是箱数,一张排班表的量是工时。
 // 原来这里无条件按货币印,于是 18 箱番茄印成「R$ 18,00」—— 列声明了 `number`,静态门看不见。
 // 按那一列自己声明的类型印;没有声明(或声明就是货币)时才落回货币。
 // `hasMoney` 为假时这一列的声明整个不参与:`money()` 这时只剩交易金额一个调用方,
 // 那是货币。少了这半个条件,一张声明了 `transactions` 的排班表会把交易总额按
 // `datetime` 印,NaN 从格子里挪到了合计行上。
 const amountIsMoney=!hasMoney||!amountDeclaration||['currency','money'].includes(amountType);
 const money=(amount:unknown)=>amountIsMoney?formatFieldValue(Number(amount??0),{type:'currency',currency:CONTRACT.currency}):formatFieldValue(Number(amount??0),amountDeclaration as never);
 const compactMoney=(amount:number)=>new Intl.NumberFormat(CONTRACT.locale??'en-US',{style:'currency',currency:CONTRACT.currency??'USD',currencyDisplay:'narrowSymbol',notation:'compact',maximumFractionDigits:1}).format(amount);
 const actual=(date:string)=>dailyActivity(date).filter(isExpense).reduce((sum,row)=>sum+Number(row[activitySpec!.amountField]??0),0);
 // 这个月画在格子里的那些记录,按日期排一遍 —— 议程和格子必须是同一批、同一个顺序。
 // 范围内的记录按日期排一遍 —— 议程和格子必须是同一批、同一个顺序。月模式下就是这个月,
 // 周模式是这七天,年模式是全年;三种范围都从同一张 `events` 表取。
 const monthRecords=useMemo(()=>{
   const seen=new Set<string>(), rows:DomainRecord[]=[];
   for(const date of [...events.keys()].filter(date=>date>=first&&date<=last).sort()){
     for(const row of events.get(date)??[]){ if(seen.has(row.id))continue; seen.add(row.id); rows.push(row); }
   }
   return rows;
 },[events,first,last]);
 // 年模式:每个月一格,数一数、列前三条;点进去就是那个月。
 const yearByMonth=useMemo(()=>{
   const byMonth=new Map<string,DomainRecord[]>();
   if(mode!=='year')return byMonth;
   for(const date of [...events.keys()].filter(date=>date>=first&&date<=last).sort()){
     const key=date.slice(0,7);const rows=byMonth.get(key)??[];
     for(const row of events.get(date)??[]){ if(!rows.some(item=>item.id===row.id))rows.push(row); }
     byMonth.set(key,rows);
   }
   return byMonth;
 },[events,first,last,mode]);
 const selectedEvents=selected?events.get(selected)??[]:[];
 const selectedActivity=selected?dailyActivity(selected):[];
 const categories=new Map<string,{expected:number;actual:number}>();
 const addCategory=(record:DomainRecord,which:'expected'|'actual',owner:string,field:string|undefined,amount:number)=>{
   const declaration=field?fieldContract(owner,field):null;
   const label=declaration?String(resolver(declaration,record[field!])??pick({zh:'未分类',ru: 'Без категории', en:'Uncategorized', pl: 'Bez kategorii', 'zh-TW': "未分類", ja: "未分類", ko: "미분류", es: "Sin categoría", pt: "Sem categoria", it: "Senza categoria", tr: "Kategorisiz", de: "Nicht kategorisiert", fr: "Sans catégorie", ar: "غير مصنّف" })):pick({zh:'未分类',ru: 'Без категории', en:'Uncategorized', pl: 'Bez kategorii', 'zh-TW': "未分類", ja: "未分類", ko: "미분류", es: "Sin categoría", pt: "Sem categoria", it: "Senza categoria", tr: "Kategorisiz", de: "Nicht kategorisiert", fr: "Sans catégorie", ar: "غير مصنّف" });
   const sums=categories.get(label)??{expected:0,actual:0};sums[which]+=amount;categories.set(label,sums);
 };
 if(hasMoney)selectedEvents.forEach(row=>addCategory(row,'expected',entity,spec.categoryField,Number(row[amountName]??0)));
 selectedActivity.filter(isExpense).forEach(row=>addCategory(row,'actual',activitySpec!.entity,activitySpec!.categoryField,Number(row[activitySpec!.amountField]??0)));
 function move(delta:number){
   if(mode==='week'){const next=addDays(first,delta*7);setWeekChosen(next);setMonthChosen(next.slice(0,7));return;}
   const d=new Date(monthFirst+'T00:00:00Z');
   if(mode==='year')d.setUTCFullYear(d.getUTCFullYear()+delta);else d.setUTCMonth(d.getUTCMonth()+delta);
   setMonthChosen(d.toISOString().slice(0,7));
 }
 // 钳进视口里。`translate-x-[-50%]` 让 left 是弹窗的中心,所以两边各留半个宽度;贴着底边时
 // 往上挪,不让它把自己顶出屏幕 —— 一个滚不到的确认框和没有确认框是一回事。
 const anchored=(()=>{
   if(compact||!anchor||typeof window==='undefined')return null;
   const width=Math.min(448,window.innerWidth-32),height=Math.min(420,window.innerHeight-32);
   return {
     top:Math.max(16,Math.min(anchor.top+8,window.innerHeight-height-16)),
     left:Math.max(width/2+16,Math.min(anchor.left,window.innerWidth-width/2-16)),
   };
 })();
 const weekdayLabels=WEEKDAY_LABELS;
 const rowSizes=Array.from({length:weeks},(_,week)=>Math.max(...days.slice(week*7,week*7+7).map(date=>{
   const count=events.get(date)?.length??0;
   const visible=spec.expandDays?.includes(Number(date.slice(-2)))?count:Math.min(count,spec.maxItemsPerDay??6);
   const entriesHeight=compact?(count>0?16:0):visible*14+(count>visible?16:0);
   return Math.max(44,32+entriesHeight+(dailyActivity(date).length>0?28:0));
 })));
 useLayoutEffect(()=>{
   const grid=gridRef.current;
   if(!grid)return;
   const measure=()=>{
     const padding=grid.parentElement?parseFloat(getComputedStyle(grid.parentElement).paddingBottom)||0:0;
     setAvailableHeight(Math.max(0,document.documentElement.clientHeight-grid.getBoundingClientRect().top-window.scrollY-padding));
     // 网格被 `CALENDAR_GRID_SHELL`(`hidden @3xl:block`,按**容器**宽度)藏起来时也算 compact:
     // 议程那一份才是读者看得见的记录,`markIds` 得落在它身上。只按视口 767px 判,1024px 的
     // 视口里容器只有 752px,网格 0×0、议程没有标记,浏览器 QA 在三个视口上各报一条 major。
     setCompact(window.matchMedia('(max-width: 767px)').matches || grid.getBoundingClientRect().width === 0);
   };
   measure();
   window.addEventListener('resize',measure);
   const observer=new ResizeObserver(measure);
   if(grid.parentElement)observer.observe(grid.parentElement);
   return()=>{window.removeEventListener('resize',measure);observer.disconnect();};
 },[isPending,isError,activityFailed,month,view.title,data.length,mode,first]);
 if(isError||activityFailed)return <ReadGate entity={entity}><ViewRoot viewId={view.id} data-view="CalendarView" className="p-3 sm:p-5 space-y-3">
  <h1 className={TITLE_PAGE}>{view.title}</h1>
  <LoadFailure onRetry={()=>{if(isError)void refetch();if(activityFailed)void activityQuery.refetch();}} />
 </ViewRoot></ReadGate>;
 return <ReadGate entity={entity}><ViewRoot viewId={view.id} data-view="CalendarView" className="p-3 sm:p-5 space-y-3">

  <div className="flex flex-wrap items-center justify-between gap-2"><h1 className={TITLE_PAGE}>{view.title}</h1>
   <div className="flex flex-wrap items-center gap-4"><button className={SECONDARY_ACTION} onClick={()=>move(-1)} aria-label={mode==='week'?MODE_COPY.prevWeek:mode==='year'?MODE_COPY.prevYear:pick({zh:'上个月',ru: 'Предыдущий месяц', en:'Previous month', 'zh-TW': "上個月", ja: "前の月", ko: "이전 달", es: "Mes anterior", pt: "Mês anterior", it: "Mese precedente", tr: "Önceki ay", de: "Vorheriger Monat", fr: "Mois précédent", ar: "الشهر السابق", pl: 'Poprzedni miesiąc' })}>←</button><h2 className="font-semibold tabular-nums" data-calendar-range={rangeLabel}>{rangeLabel}</h2><button className={SECONDARY_ACTION} onClick={()=>move(1)} aria-label={mode==='week'?MODE_COPY.nextWeek:mode==='year'?MODE_COPY.nextYear:pick({zh:'下个月',ru: 'Следующий месяц', en:'Next month', 'zh-TW': "下個月", ja: "次の月", ko: "다음 달", es: "Mes siguiente", pt: "Próximo mês", it: "Mese successivo", tr: "Sonraki ay", de: "Nächster Monat", fr: "Mois suivant", ar: "الشهر التالي", pl: 'Następny miesiąc' })}>→</button><div role="group" aria-label={MODE_COPY.group} className="flex items-center gap-1" data-calendar-modes>{(['week','month','year'] as const).map(candidate=><button key={candidate} type="button" data-calendar-mode={candidate} aria-pressed={mode===candidate} className={cn(SECONDARY_ACTION,mode===candidate&&'bg-accent font-semibold')} onClick={()=>setMode(candidate)}>{MODE_COPY[candidate]}</button>)}</div></div>
   {permission.canCreate&&viewAllows(view,'create')&&<ActionButton action="create" className={PRIMARY_ACTION} onAction={()=>{setValues({[spec.dateField]:selected??first});setCreateOpen(true);}}>{hasMoney?pick({zh:'添加计划账单',ru: 'Добавить запланированное', en:'Add scheduled item', 'zh-TW': "新增計畫帳單", ja: "予定項目を追加", ko: "예정 항목 추가", es: "Añadir elemento programado", pt: "Adicionar item agendado", it: "Aggiungi voce programmata", tr: "Planlanmış öğe ekle", de: "Geplanten Eintrag hinzufügen", fr: "Ajouter un élément planifié", ar: "إضافة بند مجدول" }):pick({zh:`新增${recordNoun}`,ru: `Добавить: ${recordNoun}`, en:`Add ${recordNoun}`, 'zh-TW': `新增${recordNoun}`, ja: `${recordNoun}を追加`, ko: `${recordNoun} 추가`, es: `Añadir ${recordNoun}`, pt: `Adicionar ${recordNoun}`, it: `Aggiungi ${recordNoun}`, tr: `${recordNoun} ekle`, de: `${recordNoun} hinzufügen`, fr: `Ajouter ${recordNoun}`, ar: `إضافة ${recordNoun}` })}</ActionButton>}
  </div>
  {mode!=='year'&&<div className="grid grid-cols-7 text-center text-xs text-muted-foreground">{weekdayLabels.map(x=><span key={x}>{x}</span>)}</div>}
  {!isPending&&!isError&&monthRecords.length===0&&<p data-empty-state>{hasMoney?pick({zh:'尚无计划账单，点击添加计划账单开始安排。',ru: 'Запланированного пока нет. Добавьте первое.', en:'No scheduled items. Add one to begin.', 'zh-TW': "尚無計畫帳單，點擊新增計畫帳單開始安排。", ja: "予定項目はありません。項目を追加して始めましょう。", ko: "예정 항목이 없습니다. 항목을 추가하여 시작하세요.", es: "No hay elementos programados. Añade uno para empezar.", pt: "Não há itens agendados. Adicione um para começar.", it: "Nessuna voce programmata. Aggiungine una per iniziare.", tr: "Planlanmış öğe yok. Başlamak için bir öğe ekleyin.", de: "Keine geplanten Einträge. Fügen Sie einen Eintrag hinzu, um zu beginnen.", fr: "Aucun élément planifié. Ajoutez-en un pour commencer.", ar: "لا توجد بنود مجدولة. أضف بندًا للبدء." }):pick({zh:`这个月还没有${recordNoun}，新增一条开始安排。`,ru: `В этом месяце нет записей (${recordNoun}). Добавьте первую.`, en:`No ${recordNoun} this month. Add one to begin.`, 'zh-TW': `這個月還沒有${recordNoun}，新增一筆開始安排。`, ja: `今月の${recordNoun}はありません。追加して始めましょう。`, ko: `이번 달 ${recordNoun}이(가) 없습니다. 추가하여 시작하세요.`, es: `No hay ${recordNoun} este mes. Añade uno para empezar.`, pt: `Não há ${recordNoun} neste mês. Adicione um para começar.`, it: `Nessun ${recordNoun} questo mese. Aggiungine uno per iniziare.`, tr: `Bu ay ${recordNoun} yok. Başlamak için bir tane ekleyin.`, de: `Diesen Monat keine ${recordNoun}. Fügen Sie einen hinzu, um zu beginnen.`, fr: `Aucun ${recordNoun} ce mois-ci. Ajoutez-en un pour commencer.`, ar: `لا يوجد ${recordNoun} هذا الشهر. أضف واحدًا للبدء.` })}</p>}
  {mode!=='year'&&<div ref={gridRef} role="grid" aria-label={view.title} aria-busy={isPending} className="temporal-grid" style={{height:Math.max(availableHeight,rowSizes.reduce((sum,height)=>sum+height,0)+weeks+1),gridTemplateRows:rowSizes.map(height=>`minmax(${height}px, ${height}fr)`).join(' ')}}>
   {days.map(date=>{
    const entries=events.get(date)??[];const activityCount=dailyActivity(date).length;const enlarged=spec.expandDays?.includes(Number(date.slice(-2)));
return <button type="button" role="gridcell" key={date} data-date={date} data-has-events={Boolean(entries.length)} data-expanded={enlarged||undefined} data-today={date===todayKey||undefined} aria-current={date===todayKey?'date':undefined} className={cn('temporal-day focus-visible:ring-inset', FOCUS_RING)} onClick={event=>{const rect=(event?.currentTarget as HTMLElement|undefined)?.getBoundingClientRect?.();setAnchor(rect?{top:rect.bottom,left:rect.left+rect.width/2}:null);setSelected(date);}} aria-label={`${date}, ${entries.length} ${hasMoney?pick({zh:'账单',ru: 'запланировано', en:'scheduled', pl: 'zaplanowane', 'zh-TW': "帳單", ja: "予定項目", ko: "예정 항목", es: "elementos programados", pt: "itens agendados", it: "voci programmate", tr: "planlanmış öğe", de: "geplante Einträge", fr: "éléments planifiés", ar: "بنود مجدولة" }):recordNoun}, ${activityCount} ${pick({zh:'交易',ru: 'операций', en:'transactions', pl: 'transakcje', 'zh-TW': "交易", ja: "取引", ko: "거래", es: "transacciones", pt: "transações", it: "transazioni", tr: "işlem", de: "Transaktionen", fr: "opérations", ar: "معاملات" })}`} style={{opacity:date.startsWith(month)?1:.4}}>
      <span className="temporal-day-number font-semibold">{Number(date.slice(-2))}</span>
      <span className="md:hidden text-xs">{entries.length>0?`${entries.length}${pick({zh:'笔',ru: ' шт.', en:' items', pl: ' pozycji', 'zh-TW': "筆", ja: "件", ko: "건", es: " elementos", pt: " itens", it: " voci", tr: " öğe", de: " Einträge", fr: " éléments", ar: " بنود" })}`:''}</span>
      {entries.slice(0,enlarged?entries.length:spec.maxItemsPerDay??6).map(row=><span key={row.id} className="temporal-entry" data-calendar-record={row.id} data-record-id={row.id}>{toneStyle(row)&&<span aria-hidden="true" className="temporal-entry-dot" style={toneStyle(row)}/>}<span className="temporal-entry-name">{String(row[primary])}{relationLabel(row)?` · ${relationLabel(row)}`:''}{toneLabel(row)?` · ${toneLabel(row)}`:''}</span>{hasMoney&&<span className="tabular-nums">{money(row[spec.amountField??''])}</span>}</span>)}
      {!enlarged&&entries.length>(spec.maxItemsPerDay??6)&&<span className="text-xs">+{entries.length-(spec.maxItemsPerDay??6)}</span>}
      {(activityCount>0)&&<span className="temporal-total">{activityCount}{pick({zh:'笔交易',ru: ' оп.', en:' tx', pl: ' trans.', 'zh-TW': "筆交易", ja: "件の取引", ko: "건의 거래", es: " transacciones", pt: " transações", it: " transazioni", tr: " işlem", de: " Transaktionen", fr: " opérations", ar: " معاملات" })}<br/><span className="hidden md:inline">{money(actual(date))}</span><span className="md:hidden" aria-label={money(actual(date))}>{compactMoney(actual(date))}</span></span>}
    </button>;
   })}
  </div>}
  {mode==='year'&&<div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" data-calendar-year={year}>
   {Array.from({length:12},(_,index)=>{
    const key=`${year}-${String(index+1).padStart(2,'0')}`;const rows=yearByMonth.get(key)??[];
    return <button type="button" key={key} data-calendar-month={key} data-has-events={Boolean(rows.length)} onClick={()=>{setMonthChosen(key);setMode('month');}} className={cn('min-h-11 rounded-md border p-3 text-start',rows.length?'bg-background':'bg-muted/40',FOCUS_RING)}>
     <span className="font-semibold tabular-nums">{key}</span>
     <span className="block text-xs text-muted-foreground">{rows.length} {recordNoun}</span>
     {rows.slice(0,3).map(row=><span key={row.id} className="block truncate text-xs" data-record-id={row.id}>{String(row[primary])}</span>)}
    </button>;
   })}
  </div>}
  {/* 月份议程,任何宽度都画。两件事各解决一半:
      
      手机上格子只剩一个「N 笔」——`temporal-calendar.css` 在 767px 以下把 `.temporal-entry`
      整个 `display:none`,45px 宽的格子确实放不下名字。于是这一屏没有任何一条可见记录,
      浏览器判据记成「surface renders no records and no empty state」,两张日历 × 两个手机
      视口共四条 major。`markIds` 因此只在这个宽度打开:格子上的 id 已经藏起来了,这里得补上。

      桌面上格子看得见记录,却**没有一个记录级的控件**:编辑和删除都躲在点开某一天之后的
      抽屉里。契约给了 `update`、页面画着 10 条记录、而这一屏上找不到任何 update 入口,
      判据先报 `control-absent`;把格子标成 `select-record` 之后它按下去,等来的是抽屉不是
      表单,于是改报 `update-form-absent`,顺带把抽屉里重复的 id 数成 10→12。
      根因不是标记选错,是这一屏真的没有那个控件 —— 议程把它补上,而且是读的人也用得上的那种。 */}
  {monthRecords.length>0&&<RecordAgenda
    records={monthRecords} entity={entity} view={view} fields={fields}
    primaryField={fields.find(field=>field.name===primary)} primary={primary}
    exclude={[spec.dateField]} markIds={compact}
    heading={pick({zh:`${rangeLabel} 的${recordNoun}`,ru: `${recordNoun} за ${rangeLabel}`, en:`${recordNoun} in ${rangeLabel}`, pl: `${recordNoun} w ${rangeLabel}`, 'zh-TW': `${rangeLabel} 的${recordNoun}`, ja: `${rangeLabel} の${recordNoun}`, ko: `${rangeLabel}의 ${recordNoun}`, es: `${recordNoun} de ${rangeLabel}`, pt: `${recordNoun} de ${rangeLabel}`, it: `${recordNoun} di ${rangeLabel}`, tr: `${rangeLabel} ${recordNoun}`, de: `${recordNoun} im ${rangeLabel}`, fr: `${recordNoun} de ${rangeLabel}`, ar: `${recordNoun} في ${rangeLabel}` })}
    onOpen={row=>setViewing(row)}
    onEdit={permission.canUpdate?row=>{setEditing(row);setValues(row);}:null}
    /* 删除。三个同族的面(`BoardView`、`TimelineView`、适配器里的 `CalendarView`)先后补上了
       这个动词,只有这一个面把它写死成 `null` —— 而这个面才是声明了 `schedule` 的 `CalendarView`
       真正挂上来的那一个。于是一份契约给了 admin `delete`、这一页画着 16 条记录、页面上却没有
       任何删除入口:唯一的那个躲在「点开某一天」之后的抽屉里,而抽屉不在这一屏上。
       实测(ru-RU 周计划,`nocode smoke`):`delete/planner/admin` 报
       `control-absent`「the contract grants admin delete on Event and planner draws it, but no
       such control is on the page, which is showing 16 record(s)」;接上这一行之后同一条转绿。
       门与 `create` 那个按钮逐字一致(`permission.canDelete&&viewAllows(view,'delete')`),
       逐行的 `recordCan(row,'delete')` 与确认弹窗由 `RecordAgenda` 自己承担,和列表页同一份。 */
    onRemove={permission.canDelete&&viewAllows(view,'delete')?row=>{reportFailure(()=>remove(row));}:null}
  />}
  <Dialog open={selected!==null} onOpenChange={open=>{if(!open){setSelected(null);setAnchor(null);}}}><DialogContent
    className={cn('max-h-[90dvh] overflow-auto sm:max-w-3xl', anchored&&'translate-x-[-50%] translate-y-0 sm:max-w-md')}
    style={anchored?{top:anchored.top,left:anchored.left}:undefined}><DialogHeader><DialogTitle>{selected} {pick({zh:'日详情',ru: 'Подробности дня', en:'Day details', pl: 'Szczegóły dnia', 'zh-TW': "當日詳情", ja: "当日の詳細", ko: "일별 상세", es: "Detalles del día", pt: "Detalhes do dia", it: "Dettagli del giorno", tr: "Gün ayrıntıları", de: "Tagesdetails", fr: "Détails du jour", ar: "تفاصيل اليوم" })}</DialogTitle><DialogDescription>{hasMoney?pick({zh:'查看计划账单、实际交易与分类对比。',ru: 'Запланированное, фактические операции и сравнение по категориям.', en:'Scheduled items, actual activity and category comparison.', pl: 'Zaplanowane pozycje, rzeczywista aktywność i porównanie kategorii.', 'zh-TW': "查看計畫帳單、實際交易與分類比較。", ja: "予定項目、実際の取引、カテゴリ別の比較を確認します。", ko: "예정 항목, 실제 거래 및 분류별 비교를 확인하세요.", es: "Consulta los elementos programados, la actividad real y la comparación por categoría.", pt: "Confira os itens agendados, a atividade real e a comparação por categoria.", it: "Visualizza le voci programmate, le attività effettive e il confronto per categoria.", tr: "Planlanmış öğeleri, gerçekleşen işlemleri ve kategori karşılaştırmasını görüntüleyin.", de: "Geplante Einträge, tatsächliche Vorgänge und den Vergleich nach Kategorie anzeigen.", fr: "Consultez les éléments planifiés, l’activité réelle et la comparaison par catégorie.", ar: "اعرض البنود المجدولة والنشاط الفعلي والمقارنة حسب الفئة." }):pick({zh:`这一天的${recordNoun}。`,ru: `Записи (${recordNoun}) за этот день.`, en:`The ${recordNoun} on this day.`, pl: `${recordNoun} tego dnia.`, 'zh-TW': `這一天的${recordNoun}。`, ja: `この日の${recordNoun}。`, ko: `이 날짜의 ${recordNoun}.`, es: `Los ${recordNoun} de este día.`, pt: `Os ${recordNoun} deste dia.`, it: `I ${recordNoun} di questo giorno.`, tr: `Bu güne ait ${recordNoun}.`, de: `Die ${recordNoun} an diesem Tag.`, fr: `Les ${recordNoun} de ce jour.`, ar: `${recordNoun} في هذا اليوم.` })}</DialogDescription></DialogHeader>
    <div className="space-y-3"><h3 className="font-semibold">{hasMoney?pick({zh:'计划账单',ru: 'Запланированное', en:'Scheduled items', pl: 'Zaplanowane pozycje', 'zh-TW': "計畫帳單", ja: "予定項目", ko: "예정 항목", es: "Elementos programados", pt: "Itens agendados", it: "Voci programmate", tr: "Planlanmış öğeler", de: "Geplante Einträge", fr: "Éléments planifiés", ar: "البنود المجدولة" }):recordNoun}</h3>{selectedEvents.length===0&&<p>{hasMoney?pick({zh:'当日没有计划账单',ru: 'Запланированного нет', en:'No scheduled items', pl: 'Brak zaplanowanych pozycji', 'zh-TW': "當日沒有計畫帳單", ja: "この日の予定項目はありません", ko: "이 날짜에 예정된 항목이 없습니다", es: "No hay elementos programados para este día", pt: "Não há itens agendados para este dia", it: "Nessuna voce programmata per questo giorno", tr: "Bu gün için planlanmış öğe yok", de: "Keine geplanten Einträge für diesen Tag", fr: "Aucun élément planifié pour ce jour", ar: "لا توجد بنود مجدولة لهذا اليوم" }):pick({zh:`当日没有${recordNoun}`,ru: `В этот день нет записей (${recordNoun})`, en:`No ${recordNoun} on this day`, pl: `Brak ${recordNoun} tego dnia`, 'zh-TW': `當日沒有${recordNoun}`, ja: `この日の${recordNoun}はありません`, ko: `이 날짜에 ${recordNoun}이(가) 없습니다`, es: `No hay ${recordNoun} este día`, pt: `Não há ${recordNoun} neste dia`, it: `Nessun ${recordNoun} in questo giorno`, tr: `Bu gün ${recordNoun} yok`, de: `Keine ${recordNoun} an diesem Tag`, fr: `Aucun ${recordNoun} ce jour`, ar: `لا يوجد ${recordNoun} في هذا اليوم` })}</p>}
     {selectedEvents.map(row=><article key={row.id} data-record-id={row.id} className="border rounded-md p-3 flex flex-wrap items-center gap-2">
       {/* 这天的记录带图就先给图:一张 48px 的方形缩略图,和列表页同一个组件。一份餐食记录的
           日详情曾只有文字,而请求写的是「左侧正方形缩略图,右侧餐厅名」——图在实体上,面没画。 */}
       {photoField&&row[photoField]?<RecordThumb value={row[photoField]} className="size-12 shrink-0 rounded-md object-cover" enlargeable={false} label={String(row[primary])}/>:null}
       {spec.completion&&<CompletionToggle entity={entity} record={row} completion={spec.completion}/>}
       <button className={cn('min-h-11 flex-1 rounded-md text-start', FOCUS_RING)} data-record-detail-target={row.id} onClick={()=>setViewing(row)}>{String(row[primary])}{relationLabel(row)?` · ${relationLabel(row)}`:''}{hasMoney?` · ${money(row[spec.amountField??''])}`:''}</button>
       {permission.canUpdate&&recordCan(row,'update')&&<ActionButton action="update" className={QUIET_ACTION} onAction={()=>{setEditing(row);setValues(row);}}>{pick({zh:'编辑',ru: 'Изменить', en:'Edit', pl: 'Edytuj', 'zh-TW': "編輯", ja: "編集", ko: "편집", es: "Editar", pt: "Editar", it: "Modifica", tr: "Düzenle", de: "Bearbeiten", fr: "Modifier", ar: "تعديل" })}</ActionButton>}
       {permission.canDelete&&recordCan(row,'delete')&&<ActionButton action="delete" className={QUIET_DESTRUCTIVE} onAction={async()=>{if(await requestConfirm(pick({zh:`删除 ${String(row[primary])}？`,ru: `Удалить ${String(row[primary])}?`, en:`Delete ${String(row[primary])}?`, pl: `Usunąć ${String(row[primary])}?`, 'zh-TW': `刪除 ${String(row[primary])}？`, ja: `${String(row[primary])}を削除しますか？`, ko: `${String(row[primary])}을(를) 삭제하시겠습니까?`, es: `¿Eliminar ${String(row[primary])}?`, pt: `Excluir ${String(row[primary])}?`, it: `Eliminare ${String(row[primary])}?`, tr: `${String(row[primary])} silinsin mi?`, de: `${String(row[primary])} löschen?`, fr: `Supprimer ${String(row[primary])} ?`, ar: `هل تريد حذف ${String(row[primary])}؟` }), 'delete'))await reportFailure(() => remove(row));}}>{pick({zh:'删除',ru: 'Удалить', en:'Delete', pl: 'Usuń', 'zh-TW': "刪除", ja: "削除", ko: "삭제", es: "Eliminar", pt: "Excluir", it: "Elimina", tr: "Sil", de: "Löschen", fr: "Supprimer", ar: "حذف" })}</ActionButton>}
     </article>)}
     {hasActivity&&<h3 className="font-semibold">{pick({zh:'交易',ru: 'Операции', en:'Transactions', pl: 'Transakcje', 'zh-TW': "交易", ja: "取引", ko: "거래", es: "Transacciones", pt: "Transações", it: "Transazioni", tr: "İşlemler", de: "Transaktionen", fr: "Opérations", ar: "المعاملات" })} ({selectedActivity.length})</h3>}{hasActivity&&selectedActivity.map(row=><p key={row.id}>{String(row[entityContract(activitySpec!.entity)?.primaryField??'name'])} · {String(row[activitySpec!.kindField??''])} · {money(row[activitySpec!.amountField])}</p>)}
     {hasMoney&&<h3 className="font-semibold">{pick({zh:'按类别比较：预期 / 实际',ru: 'По категориям: план / факт', en:'By category: expected / actual', pl: 'Według kategorii: plan / wykonanie', 'zh-TW': "按類別比較：預期 / 實際", ja: "カテゴリ別：予定額 / 実績額", ko: "분류별 비교: 예상 / 실제", es: "Por categoría: previsto / real", pt: "Por categoria: previsto / realizado", it: "Per categoria: previsto / effettivo", tr: "Kategoriye göre: beklenen / gerçekleşen", de: "Nach Kategorie: erwartet / tatsächlich", fr: "Par catégorie : prévu / réel", ar: "حسب الفئة: المتوقع / الفعلي" })}</h3>}{hasMoney&&[...categories].map(([name,amount])=><p key={name} data-category-comparison={name}>{name}: {money(amount.expected)} / {money(amount.actual)}</p>)}
     {hasMoney&&<p className="font-semibold">{pick({zh:'合计预期 / 实际',ru: 'Итого план / факт', en:'Total expected / actual', pl: 'Razem plan / wykonanie', 'zh-TW': "合計預期 / 實際", ja: "合計：予定額 / 実績額", ko: "합계: 예상 / 실제", es: "Total previsto / real", pt: "Total previsto / realizado", it: "Totale previsto / effettivo", tr: "Toplam beklenen / gerçekleşen", de: "Gesamt: erwartet / tatsächlich", fr: "Total prévu / réel", ar: "الإجمالي المتوقع / الفعلي" })}: {money(selectedEvents.reduce((sum,row)=>sum+Number(row[spec.amountField??'']??0),0))} / {money(selected?actual(selected):0)}</p>}
    </div>
  </DialogContent></Dialog>
  <RecordFormDialog entity={entity} mode="create" open={createOpen} onOpenChange={setCreateOpen} fields={fields} relationOptions={relationOptions} relationStates={relationStates} values={values} onChange={(name,value)=>setValues(prev=>({...prev,[name]:value}))} onSubmit={async()=>{await create(values);reportCreated();setCreateOpen(false);}} pending={creating}/>
  <RecordFormDialog entity={entity} mode="update" open={editing!==null} onOpenChange={open=>{if(!open)setEditing(null);}} fields={fields} relationOptions={relationOptions} relationStates={relationStates} values={values} onChange={(name,value)=>setValues(prev=>({...prev,[name]:value}))} onSubmit={async()=>{if(editing)await saveEditWithUndo(editing,values,update);setEditing(null);}} pending={updating}/>
  <RecordDetailDialog entity={entity} record={viewing} onClose={()=>setViewing(null)}/>
 </ViewRoot></ReadGate>;
}
