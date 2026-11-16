import { useState } from 'react';
import { readableEntityFields, usePermissions, useRelationOptions, useRelationStates } from '@/business';
import { EntityForm, type FormField } from '@/components/structures';
import { CONTRACT } from './contract-i18n';
import { createFormFieldsFor } from './form-sections';
import { SECONDARY_ACTION, SURFACE, PANEL_PAD, TITLE_SECTION } from './design-system';
import { pick } from './copy';
import { cn } from '@/lib/utils';

type ChildSpec = { readonly entity: string; readonly via: string; readonly min?: number };
export type AggregateDraft = Record<string, Record<string, unknown>[]>;
export function AggregateFields({ specs, value, onChange }: {
  specs: readonly ChildSpec[]; value: AggregateDraft; onChange: (value: AggregateDraft) => void;
}) {
  return <div className="col-span-full space-y-6" data-aggregate-fields="true">
    {specs.map(spec => <ChildGroup key={spec.entity} spec={spec} rows={value[spec.entity] ?? []}
      onChange={rows => onChange({ ...value, [spec.entity]: rows })} />)}
  </div>;
}

function ChildGroup({ spec, rows, onChange }: {
  spec: ChildSpec; rows: Record<string, unknown>[]; onChange: (rows: Record<string, unknown>[]) => void;
}) {
  const permissions = usePermissions(spec.entity);
  const target = CONTRACT.entities.find(entity => entity.name === spec.entity);
  const fields = readableEntityFields(spec.entity, permissions.readableFields).filter(field => field.name !== spec.via);
  const formFields = createFormFieldsFor(fields, target?.stateField ?? undefined, target?.primaryField ?? undefined);
  const options = useRelationOptions(fields);
  const states = useRelationStates(fields);
  const [keys, setKeys] = useState<string[]>([]);
  const add = pick({ tr: 'Satır ekle', ru: 'Добавить строку', en: 'Add line', pl: 'Dodaj wiersz', zh: '添加一行', 'zh-TW': "新增一列", ja: "行を追加", ko: "행 추가", es: "Añadir fila", pt: "Adicionar linha", it: "Aggiungi riga", de: "Zeile hinzufügen", fr: "Ajouter une ligne", ar: "إضافة صف" });
  const remove = pick({ tr: 'Satırı kaldır', ru: 'Удалить строку', en: 'Remove line', pl: 'Usuń wiersz', zh: '删除此行', 'zh-TW': "移除此列", ja: "行を削除", ko: "행 삭제", es: "Eliminar fila", pt: "Remover linha", it: "Rimuovi riga", de: "Zeile entfernen", fr: "Supprimer la ligne", ar: "إزالة الصف" });
  return <section className={cn(SURFACE, PANEL_PAD, 'space-y-4')} data-aggregate-entity={spec.entity}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className={TITLE_SECTION}>{target?.label ?? spec.entity}</h2>
      <button type="button" className={SECONDARY_ACTION} disabled={!permissions.canCreate || rows.length >= 100}
        onClick={() => { setKeys(previous => [...previous, crypto.randomUUID()]); onChange([...rows, {}]); }}>{add}</button>
    </div>
    {rows.length === 0 && <p className="text-sm text-muted-foreground">{pick({tr:'En az bir satır ekleyin.',ru: 'Добавьте хотя бы одну строку.', en:'Add at least one line.', pl: 'Dodaj co najmniej jeden wiersz.',zh:'请至少添加一行。', 'zh-TW': "請至少新增一列。", ja: "少なくとも1行追加してください。", ko: "행을 하나 이상 추가하세요.", es: "Añade al menos una fila.", pt: "Adicione pelo menos uma linha.", it: "Aggiungi almeno una riga.", de: "Fügen Sie mindestens eine Zeile hinzu.", fr: "Ajoutez au moins une ligne.", ar: "أضف صفًا واحدًا على الأقل." })}</p>}
    {rows.map((row, index) => <div key={keys[index] ?? index} className="space-y-3 rounded-lg border p-4" data-aggregate-line={index}>
      <div className="flex items-center justify-between gap-3"><span className="text-sm font-medium">{target?.label} · {index+1}</span>
        <button type="button" className={SECONDARY_ACTION} aria-label={`${remove} ${index+1}`} onClick={() => {
          setKeys(previous => previous.filter((_,at) => at!==index)); onChange(rows.filter((_,at) => at!==index));
        }}>{remove}</button></div>
      <EntityForm embedded idPrefix={`${spec.entity}-${index}-`} mode="create" fields={formFields as readonly FormField[]}
        values={row} relationOptions={options} relationStates={states}
        onChange={(name, value) => onChange(rows.map((existing,at) => at===index ? { ...existing, [name]:value } : existing))}
        className="grid gap-4 sm:grid-cols-2" />
    </div>)}
  </section>;
}
