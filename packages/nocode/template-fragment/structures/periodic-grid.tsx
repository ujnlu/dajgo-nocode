import { periodStateEditable } from '@/business/declared-state';
import {useState} from 'react';
import {useRecords,useWriteRecordBatch,useCreateRecord,useUpdateRecord,usePermissions,fieldContract,ViewRoot,readableEntityFields,useRelationOptions,useRelationStates} from '@/business';
import type {DomainRecord,ViewContract} from '@/business/types';
import {RecordFormDialog} from './record-form-dialog';
import {LoadFailure} from './load-failure';
import {CONTRACT} from './contract-i18n';
import {pick} from './copy';
import {PRIMARY_ACTION,SECONDARY_ACTION,PAGE_PAD,TITLE_PAGE} from './design-system';

const copy={addRow:pick({zh: "添加",'zh-TW': "新增",ja: "追加",ko: "추가",es: "Añadir",pt: "Adicionar",it: "Aggiungi",tr: "Ekle",de: "Hinzufügen",ar: "إضافة",ru: 'Добавить', en: "Add", pl: 'Dodaj',fr: "Ajouter"}),createPrevious:pick({zh: "创建上一周期",'zh-TW': "建立上一週期",ja: "前の期間を作成",ko: "이전 기간 만들기",es: "Crear el período anterior",pt: "Criar período anterior",it: "Crea periodo precedente",tr: "Önceki dönemi oluştur",de: "Vorherigen Zeitraum erstellen",ar: "إنشاء الفترة السابقة",ru: 'Создать предыдущий период', en: "Create previous period", pl: 'Utwórz poprzedni okres',fr: "Créer la période précédente"}),createNext:pick({zh: "创建下一周期",'zh-TW': "建立下一週期",ja: "次の期間を作成",ko: "다음 기간 만들기",es: "Crear el período siguiente",pt: "Criar próximo período",it: "Crea periodo successivo",tr: "Sonraki dönemi oluştur",de: "Nächsten Zeitraum erstellen",ar: "إنشاء الفترة التالية",ru: 'Создать следующий период', en: "Create next period", pl: 'Utwórz następny okres',fr: "Créer la période suivante"}),missing:pick({zh: "缺少相邻周期。请先创建，避免跳过日期。",'zh-TW': "缺少相鄰週期。請先建立，避免跳過日期。",ja: "隣接する期間がありません。日付を飛ばさずに続けるには、期間を作成してください。",ko: "인접한 기간이 없습니다. 날짜를 건너뛰지 않도록 기간을 만드세요.",es: "Falta un período adyacente. Créalo para continuar sin saltarte fechas.",pt: "Falta um período adjacente. Crie-o para continuar sem pular datas.",it: "Manca un periodo adiacente. Crealo per continuare senza saltare date.",tr: "Bitişik bir dönem eksik. Tarih atlamadan devam etmek için oluşturun.",de: "Ein angrenzender Zeitraum fehlt. Erstellen Sie ihn, um keine Daten zu überspringen.",ar: "توجد فترة مجاورة مفقودة. أنشئها للمتابعة دون تخطي تواريخ.",ru: 'Соседний период отсутствует. Создайте его, чтобы не пропускать даты.', en: "An adjacent period is missing. Create it to continue without skipping dates.", pl: 'Brakuje sąsiedniego okresu. Utwórz go, aby kontynuować bez pomijania dat.',fr: "Une période voisine manque. Créez-la pour continuer sans sauter de dates."}),choose:pick({zh: "选择周期",'zh-TW': "選擇週期",ja: "期間を選択",ko: "기간 선택",es: "Seleccionar un período",pt: "Selecionar um período",it: "Seleziona un periodo",tr: "Dönem seçin",de: "Zeitraum auswählen",ar: "اختر فترة",ru: 'Выберите период', en: "Select a period", pl: 'Wybierz okres',fr: "Choisir une période"}),save:pick({zh: "保存更改",'zh-TW': "儲存變更",ja: "変更を保存",ko: "변경 사항 저장",es: "Guardar cambios",pt: "Salvar alterações",it: "Salva modifiche",tr: "Değişiklikleri kaydet",de: "Änderungen speichern",ar: "حفظ التغييرات",ru: 'Сохранить изменения', en: "Save changes", pl: 'Zapisz zmiany',fr: "Enregistrer les modifications"}),apply:pick({zh: "应用到所选日期",'zh-TW': "套用至所選日期",ja: "選択した日付に適用",ko: "선택한 날짜에 적용",es: "Aplicar a los días seleccionados",pt: "Aplicar aos dias selecionados",it: "Applica ai giorni selezionati",tr: "Seçili günlere uygula",de: "Auf ausgewählte Tage anwenden",ar: "تطبيق على الأيام المحددة",ru: 'Применить к выбранным дням', en: "Apply to selected days", pl: 'Zastosuj do wybranych dni',fr: "Appliquer aux jours sélectionnés"}),loading:pick({zh: "正在加载…",'zh-TW': "正在載入…",ja: "読み込み中…",ko: "불러오는 중…",es: "Cargando…",pt: "Carregando…",it: "Caricamento…",tr: "Yükleniyor…",de: "Wird geladen…",ar: "جارٍ التحميل…",ru: 'Загрузка…', en: "Loading…", pl: 'Ładowanie…',fr: "Chargement…"}),empty:pick({zh: "向此周期添加行，即可填写每日数值。",'zh-TW': "在此週期新增列，即可填寫每日數值。",ja: "この期間に行を追加して、日ごとの値を入力してください。",ko: "이 기간에 행을 추가하여 일별 값을 입력하세요.",es: "Añade filas a este período para introducir los valores diarios.",pt: "Adicione linhas a este período para inserir os valores diários.",it: "Aggiungi righe a questo periodo per inserire i valori giornalieri.",tr: "Günlük değerleri girmek için bu döneme satır ekleyin.",de: "Fügen Sie diesem Zeitraum Zeilen hinzu, um Tageswerte einzugeben.",ar: "أضف صفوفًا إلى هذه الفترة لإدخال القيم اليومية.",ru: 'Добавьте строки в этот период, чтобы вносить дневные значения.', en: "Add rows to this period to enter daily values.", pl: 'Dodaj wiersze do tego okresu, aby wpisać wartości dzienne.',fr: "Ajoutez des lignes à cette période pour saisir les valeurs quotidiennes."}),saved:pick({zh: "已保存",'zh-TW': "已儲存",ja: "保存しました",ko: "저장됨",es: "Guardado",pt: "Salvo",it: "Salvato",tr: "Kaydedildi",de: "Gespeichert",ar: "تم الحفظ",ru: 'Сохранено', en: "Saved", pl: 'Zapisano',fr: "Enregistré"}),previous:pick({zh: "上一周期",'zh-TW': "上一週期",ja: "前の期間",ko: "이전 기간",es: "Período anterior",pt: "Período anterior",it: "Periodo precedente",tr: "Önceki dönem",de: "Vorheriger Zeitraum",ar: "الفترة السابقة",ru: 'Предыдущий период', en: "Previous period", pl: 'Poprzedni okres',fr: "Période précédente"}),next:pick({zh: "下一周期",'zh-TW': "下一週期",ja: "次の期間",ko: "다음 기간",es: "Período siguiente",pt: "Próximo período",it: "Periodo successivo",tr: "Sonraki dönem",de: "Nächster Zeitraum",ar: "الفترة التالية",ru: 'Следующий период', en: "Next period", pl: 'Następny okres',fr: "Période suivante"}),locked:pick({zh: "此周期为只读。",'zh-TW': "此週期為唯讀。",ja: "この期間は読み取り専用です。",ko: "이 기간은 읽기 전용입니다.",es: "Este período es de solo lectura.",pt: "Este período é somente leitura.",it: "Questo periodo è di sola lettura.",tr: "Bu dönem salt okunurdur.",de: "Dieser Zeitraum ist schreibgeschützt.",ar: "هذه الفترة للقراءة فقط.",ru: 'Этот период доступен только для чтения.', en: "This period is read-only.", pl: 'Ten okres jest tylko do odczytu.',fr: "Cette période est en lecture seule."}),dirty:pick({zh: "切换周期前，请先保存当前更改。",'zh-TW': "切換週期前，請先儲存目前的變更。",ja: "期間を切り替える前に、現在の変更を保存してください。",ko: "기간을 변경하기 전에 현재 변경 사항을 저장하세요.",es: "Guarda los cambios actuales antes de cambiar de período.",pt: "Salve as alterações atuais antes de mudar de período.",it: "Salva le modifiche attuali prima di cambiare periodo.",tr: "Dönem değiştirmeden önce mevcut değişiklikleri kaydedin.",de: "Speichern Sie die aktuellen Änderungen, bevor Sie den Zeitraum wechseln.",ar: "احفظ التغييرات الحالية قبل تبديل الفترات.",ru: 'Сохраните текущие изменения перед переключением периода.', en: "Save the current changes before switching periods.", pl: 'Zapisz bieżące zmiany przed przełączeniem okresu.',fr: "Enregistrez les modifications avant de changer de période."})};
export function periodDates(start:unknown,end:unknown):string[]{
 const a=Date.parse(String(start)),b=Date.parse(String(end));if(!Number.isFinite(a)||!Number.isFinite(b)||b<a)return [];
 const count=Math.floor((b-a)/86400000)+1;if(count>31)return [];
 return Array.from({length:count},(_,i)=>new Date(a+i*86400000).toISOString().slice(0,10));
}
type PeriodConfig = Pick<NonNullable<ViewContract['periodicGrid']>, 'contextStartField' | 'contextEndField' | 'contextGroupField'>;
export function adjacentPeriod(periods: readonly DomainRecord[], current: DomainRecord | undefined, delta: number, config: PeriodConfig): DomainRecord | undefined {
 if (!current) return undefined;
 const boundary = Date.parse(String(current[delta > 0 ? config.contextEndField : config.contextStartField]));
 if (!Number.isFinite(boundary)) return undefined;
 const target = new Date(boundary + (delta > 0 ? 1 : -1) * 86400000).toISOString().slice(0,10);
 return periods.find(period => (!config.contextGroupField || period[config.contextGroupField] === current[config.contextGroupField])
   && String(period[delta > 0 ? config.contextStartField : config.contextEndField]) === target);
}
export function adjacentRange(current: DomainRecord, delta: number, config: PeriodConfig) {
 const dates = periodDates(current[config.contextStartField], current[config.contextEndField]);
 if (!dates.length) throw new Error('Invalid period');
 const start = Date.parse(dates[0]) + (delta > 0 ? 1 : -1) * dates.length * 86400000;
 return {[config.contextStartField]: new Date(start).toISOString().slice(0,10), [config.contextEndField]: new Date(start + (dates.length - 1) * 86400000).toISOString().slice(0,10)};
}
export function referenceMatches(record:DomainRecord|undefined,value:unknown,entity:string):boolean{
 const primary=CONTRACT.entities.find(e=>e.name===entity)?.primaryField;
 return !!record&&(record.id===value||!!primary&&record[primary]===value);
}
export function relatedCreateAllowed(parent:DomainRecord|undefined,key:string,fallback:boolean):boolean {
 if(!parent||!fallback)return false;
 if(parent._createRelated===undefined)return fallback;
 return !!parent._createRelated&&typeof parent._createRelated==='object'&&(parent._createRelated as Record<string,unknown>)[key]===true;
}
export function cellWriteAllowed(record:DomainRecord|undefined,parent:DomainRecord,key:string,canCreate:boolean):boolean {
 return record ? record._canUpdate===true : relatedCreateAllowed(parent,key,canCreate);
}
export function PeriodicGrid({view}:{view:ViewContract}){
 const config=view.periodicGrid!;const entity=view.entities[0];
 const entries=useRecords(entity),rowQuery=useRecords(config.rowEntity),periodQuery=useRecords(config.contextEntity);
 const permissions=usePermissions(entity),batchWrite=useWriteRecordBatch();
 const rowPermissions=usePermissions(config.rowEntity),rowCreate=useCreateRecord(config.rowEntity);
 const allRowFields=readableEntityFields(config.rowEntity,rowPermissions.readableFields).filter(field=>field.name!==config.rowContextField);
 const rowOptions=useRelationOptions(allRowFields),rowStates=useRelationStates(allRowFields,config.rowEntity);
 const [rowOpen,setRowOpen]=useState(false),[rowValues,setRowValues]=useState<Record<string,unknown>>({});
 const contextPermissions=usePermissions(config.contextEntity),createPeriod=useCreateRecord(config.contextEntity);
 const [periodId,setPeriodId]=useState('');const [drafts,setDrafts]=useState<Record<string,Record<string,string>>>({});
 const [daysSelected,setDaysSelected]=useState<string[]>([]),[rowsSelected,setRowsSelected]=useState<string[]>([]),[bulk,setBulk]=useState<Record<string,string>>({});
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 const periods=[...(periodQuery.data??[])].sort((a,b)=>String(a[config.contextStartField]).localeCompare(String(b[config.contextStartField])));
 const current=periods.find(p=>p.id===periodId)??periods[0];
 const periodPrimary=CONTRACT.entities.find(e=>e.name===config.contextEntity)?.primaryField??'id';
 const rowPrimary=CONTRACT.entities.find(e=>e.name===config.rowEntity)?.primaryField??'id';
 const periodRows=(rowQuery.data??[]).filter(row=>referenceMatches(current,row[config.rowContextField],config.contextEntity));
 const dates=periodDates(current?.[config.contextStartField],current?.[config.contextEndField]);
 const periodEditable=periodStateEditable(CONTRACT.entities,CONTRACT.stateMachines,config.contextEntity,current,config.editableStates);
 const canAddRow=periodEditable&&relatedCreateAllowed(current,`${config.rowEntity}.${config.rowContextField}`,rowPermissions.canCreate);
 const createFields=(current?._createRelatedFields as Record<string,string[]>|undefined)?.[`${config.rowEntity}.${config.rowContextField}`];
 const rowFields=createFields?allRowFields.filter(field=>createFields.includes(field.name)):allRowFields;
 const existing=(row:DomainRecord,date:string)=>(entries.data??[]).find(entry=>referenceMatches(row,entry[config.rowField],config.rowEntity)&&entry[config.dateField]===date);
 const canEditCell=(row:DomainRecord,date:string)=>periodEditable&&cellWriteAllowed(existing(row,date),row,`${entity}.${config.rowField}`,permissions.canCreate);
 const editable=canAddRow||periodRows.some(row=>dates.some(date=>canEditCell(row,date)));
 const key=(row:DomainRecord,date:string)=>`${row.id}|${date}`;
 const cell=(row:DomainRecord,date:string,field:string)=>drafts[key(row,date)]?.[field]??String(existing(row,date)?.[field]??'');
 function edit(row:DomainRecord,date:string,field:string,value:string){if(!canEditCell(row,date))return;setDrafts(old=>({...old,[key(row,date)]:{...old[key(row,date)],[field]:value}}));setMessage('');}
 function selectPeriod(id:string){if(Object.keys(drafts).length){setError(copy.dirty);return;}setPeriodId(id);setDaysSelected([]);setRowsSelected([]);setError('');setMessage('');}
 const previous=adjacentPeriod(periods,current,-1,config),next=adjacentPeriod(periods,current,1,config);
 const canCreatePeriod=contextPermissions.canCreate&&Array.isArray(config.contextCopyFields);
 async function adjacent(delta:number){
  if(Object.keys(drafts).length){setError(copy.dirty);return;}
  const target=delta<0?previous:next;if(target){selectPeriod(target.id);return;}
  if(!current||!canCreatePeriod)return;
  setBusy(true);setError('');
  try{
   const range=adjacentRange(current,delta,config);
   const values=Object.fromEntries((config.contextCopyFields??[]).map(field=>[field,current[field]]));
   const reference=`${String(config.contextGroupField?current[config.contextGroupField]:CONTRACT.entities.find(e=>e.name===config.contextEntity)?.label??config.contextEntity)} · ${range[config.contextStartField]}`;
   const created=await createPeriod.create({...values,...range,[periodPrimary]:reference});
   selectPeriod(created.id);
  }catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }
 function batch(){const next={...drafts};for(const row of periodRows.filter(r=>rowsSelected.includes(r.id)))for(const date of daysSelected){if(!canEditCell(row,date)){setError(copy.locked);return;}const changes=Object.fromEntries(config.valueFields.filter(f=>bulk[f]!==undefined&&bulk[f]!=='').map(f=>[f,bulk[f]]));next[key(row,date)]={...next[key(row,date)],...changes};}setDrafts(next);setMessage('');}
 async function save(){setBusy(true);setError('');setMessage('');
  try{const operations=[];for(const [cellKey,values]of Object.entries(drafts)){
   const [rowId,date]=cellKey.split('|');const row=periodRows.find(r=>r.id===rowId);if(!row||!canEditCell(row,date))throw new Error(copy.locked);
   const changes:Record<string,unknown>={};for(const [field,value]of Object.entries(values)){const number=Number(value);if(value.trim()===''||!Number.isFinite(number))throw new Error(`${fieldContract(entity,field)?.label??field}: valeur numérique requise`);changes[field]=number;}
   const record=existing(row,date);operations.push(record?{entity,id:record.id,expectedVersion:record.version,data:changes}:{entity,data:{[config.identityField]:`${row[rowPrimary]} · ${date}`,[config.rowField]:row.id,[config.dateField]:date,...changes}});
  }await batchWrite.write(operations);setDrafts({});setMessage(`${copy.saved} · ${operations.length}`);
  }catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }
 const isLoading=entries.isLoading||rowQuery.isLoading||periodQuery.isLoading;
 const failedQueries=[entries,rowQuery,periodQuery].filter(query=>query.isError);
 return <ViewRoot viewId={view.id} className={PAGE_PAD}><div className="space-y-5"><h1 className={TITLE_PAGE}>{view.title}</h1>
 {failedQueries.length?<LoadFailure onRetry={()=>{for(const query of failedQueries)void query.refetch();}} />:isLoading?<p role="status">{copy.loading}</p>:<>
 <div className="flex flex-wrap items-center gap-3"><button className={SECONDARY_ACTION} onClick={()=>void adjacent(-1)} disabled={busy||!current||(!previous&&!canCreatePeriod)}>← {previous?copy.previous:copy.createPrevious}</button><label className="flex min-w-0 flex-1 flex-col gap-1">{copy.choose}<select className="min-h-11 rounded-md border bg-background px-3" value={current?.id??''} onChange={e=>selectPeriod(e.target.value)} disabled={busy}>{periods.map(p=><option key={p.id} value={p.id}>{String(p[periodPrimary]).includes(String(p[config.contextStartField]))?String(p[periodPrimary]):`${String(p[periodPrimary])} · ${String(p[config.contextStartField])}`}</option>)}</select></label><button className={SECONDARY_ACTION} onClick={()=>void adjacent(1)} disabled={busy||!current||(!next&&!canCreatePeriod)}>{next?copy.next:copy.createNext} →</button></div>
 {current&&(!previous||!next)&&<p className="text-sm text-muted-foreground">{copy.missing}</p>}
 {!editable&&<p>{copy.locked}</p>}
 {error&&<p role="alert" className="text-destructive">{error}</p>}{message&&<p role="status">{message}</p>}
 {canAddRow&&<>
 <button className={SECONDARY_ACTION} type="button" onClick={()=>{setRowValues({[config.rowContextField]:current?.id});setRowOpen(true);}}>{copy.addRow} · {CONTRACT.entities.find(e=>e.name===config.rowEntity)?.label}</button>
 <RecordFormDialog entity={config.rowEntity} mode="create" open={rowOpen} onOpenChange={setRowOpen}
 fields={rowFields} relationOptions={rowOptions} relationStates={rowStates}
 values={rowValues} onChange={(name,value)=>setRowValues(old=>({...old,[name]:value}))} pending={rowCreate.isPending}
 onSubmit={async()=>{await rowCreate.create({...rowValues,[config.rowContextField]:current?.id});setRowOpen(false);setRowValues({});}} />
 </>}
 {!periodRows.length?<p className="rounded-xl border p-8">{copy.empty}</p>:<>
 {editable&&<div className="flex flex-wrap items-end gap-3 rounded-xl border p-4">{config.valueFields.map(field=><label className="flex flex-col gap-1" key={field}>{fieldContract(entity,field)?.label??field}<input type="number" step="any" className="min-h-11 w-28 rounded-md border bg-background px-3" value={bulk[field]??''} onChange={e=>setBulk({...bulk,[field]:e.target.value})}/></label>)}<button className={SECONDARY_ACTION} onClick={batch} disabled={busy||!rowsSelected.length||!daysSelected.length||!Object.values(bulk).some(value=>value!=='')}>{copy.apply}</button></div>}
 <div className="overflow-x-auto rounded-xl border"><table className="w-full border-collapse text-sm"><thead><tr><th className="min-w-44 p-3 text-start">{CONTRACT.entities.find(e=>e.name===config.rowEntity)?.label}</th>{dates.map(date=><th className="min-w-36 border-s p-3" key={date}><label className="flex items-center justify-center gap-2">{editable&&<input type="checkbox" aria-label={date} checked={daysSelected.includes(date)} onChange={e=>setDaysSelected(old=>e.target.checked?[...old,date]:old.filter(d=>d!==date))}/>}<span>{new Date(date+'T00:00:00Z').toLocaleDateString(CONTRACT.locale??undefined,{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'})}</span></label></th>)}</tr></thead><tbody>{periodRows.map(row=><tr className="border-t" key={row.id} data-record-id={row.id}><th className="p-3 text-start"><label className="flex items-center gap-2">{dates.some(date=>canEditCell(row,date))&&<input type="checkbox" aria-label={String(row[rowPrimary])} checked={rowsSelected.includes(row.id)} onChange={e=>setRowsSelected(old=>e.target.checked?[...old,row.id]:old.filter(id=>id!==row.id))}/>}<span>{String(row[rowPrimary])}</span></label></th>{dates.map(date=><td className="border-s p-2" key={date}>{config.valueFields.map(field=><label className="mb-2 flex flex-col gap-1" key={field}><span className="text-xs text-muted-foreground">{fieldContract(entity,field)?.label??field}</span><input aria-label={`${String(row[rowPrimary])} ${date} ${fieldContract(entity,field)?.label??field}`} type="number" step="any" className="min-h-11 w-full min-w-20 rounded-md border bg-background px-2" disabled={!canEditCell(row,date)||busy} value={cell(row,date,field)} onChange={e=>edit(row,date,field,e.target.value)}/></label>)}</td>)}</tr>)}</tbody></table></div>
 {editable&&<button className={PRIMARY_ACTION} onClick={()=>void save()} disabled={busy||!Object.keys(drafts).length}>{busy?copy.loading:copy.save}</button>}
 </>}
 </>}
 </div></ViewRoot>;
}
