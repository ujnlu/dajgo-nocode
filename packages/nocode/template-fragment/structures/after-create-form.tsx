import { useState } from 'react';
import { pick } from './copy';
import { readableEntityFields, usePermissions, useRecord, useRelationOptions, useRelationStates, useUpdateRecord } from '@/business';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { RecordFormDialog } from './record-form-dialog';
import { RecordDetailDialog } from './record-detail-dialog';
import { CONTRACT } from './contract-i18n';
import { saveEditWithUndo } from './command-outcome';

export function AfterCreateForm({entity,id,onClose}:{entity:string;id:string;onClose:()=>void}) {
  const permissions=usePermissions(entity);
  const query=useRecord(entity,id);
  const fields=readableEntityFields(entity,permissions.readableFields);
  const options=useRelationOptions(fields), states=useRelationStates(fields);
  const {update,isPending}=useUpdateRecord(entity);
  const [changes,setChanges]=useState<Record<string,unknown>>({});
  const title=CONTRACT.entities.find(item=>item.name===entity)?.label??entity;
  if (!query.data) return <Dialog open onOpenChange={open=>{if(!open)onClose();}}><DialogContent><DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader><p role={query.isError?'alert':'status'}>{query.isError?query.error?.message:pick({ in: 'Memuat…', zh: '加载中…', 'zh-TW': '載入中…', pt: 'Carregando…', ru: 'Загрузка…', en: 'Loading…', pl: 'Ładowanie…', fr: 'Chargement…', de: 'Wird geladen…', it: 'Caricamento…', es: 'Cargando…', ja: '読み込み中…', ar: 'جارٍ التحميل…', ko: '불러오는 중…', tr: 'Yükleniyor…' })}</p><Button onClick={onClose}>{pick({ in: 'Tutup', zh: '关闭', 'zh-TW': '關閉', pt: 'Fechar', ru: 'Закрыть', en: 'Close', pl: 'Zamknij', fr: 'Fermer', de: 'Schließen', it: 'Chiudi', es: 'Cerrar', ja: '閉じる', ar: 'إغلاق', ko: '닫기', tr: 'Kapat' })}</Button></DialogContent></Dialog>;
  if (!permissions.canUpdate) return <RecordDetailDialog entity={entity} record={query.data} title={title} onClose={onClose}/>;
  return <RecordFormDialog entity={entity} mode="update" open onOpenChange={open=>{if(!open)onClose();}}
    fields={fields} relationOptions={options} relationStates={states} values={{...query.data,...changes}}
    onChange={(field,value)=>setChanges(previous=>({...previous,[field]:value}))} pending={isPending}
    onSubmit={async()=>{await saveEditWithUndo(query.data!,changes,update);onClose();}} subject={title}/>;
}
