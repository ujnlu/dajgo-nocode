import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
// 读**本地化后的**契约,不读声明的那一份:切换语言靠 `manus.language` 换整套标签,
// `translateContract` 连 `locale` 一起换;从 `@/contract` 读到的永远是产品声明的那一门,
// 于是一个切到阿拉伯语的界面里这一处仍是英文(实测:「Change my password」「+1 more」)。
import { CONTRACT } from './localized-contract';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import type { EntityContract, EntityPermissions, FieldContract, StateMachineContract } from './types';

const translations: Record<string, readonly string[]> = {
  en: ['Required information', 'Complete the required fields to continue.', 'Continue', 'Cancel', 'This operation requires information you cannot edit here.', 'Operation cancelled'],
  zh: ['补充必填信息', '请填写必填字段后继续。', '继续', '取消', '此操作需要当前无法编辑的信息。', '操作已取消'],
  tr: ['Gerekli bilgiler', 'Devam etmek için gerekli alanları doldurun.', 'Devam et', 'İptal', 'Bu işlem burada düzenleyemediğiniz bilgiler gerektiriyor.', 'İşlem iptal edildi'],
  ar: ['المعلومات المطلوبة', 'أكمل الحقول المطلوبة للمتابعة.', 'متابعة', 'إلغاء', 'تتطلب العملية معلومات لا يمكنك تعديلها هنا.', 'أُلغيت العملية'],
  de: ['Erforderliche Angaben', 'Füllen Sie die Pflichtfelder aus.', 'Weiter', 'Abbrechen', 'Erforderliche Angaben können hier nicht bearbeitet werden.', 'Aktion abgebrochen'],
  es: ['Información requerida', 'Completa los campos obligatorios.', 'Continuar', 'Cancelar', 'La operación requiere información que no puedes editar aquí.', 'Operación cancelada'],
  fr: ['Informations requises', 'Complétez les champs obligatoires.', 'Continuer', 'Annuler', 'Des informations requises ne sont pas modifiables ici.', 'Opération annulée'],
  it: ['Informazioni richieste', 'Compila i campi obbligatori.', 'Continua', 'Annulla', 'L’operazione richiede informazioni non modificabili qui.', 'Operazione annullata'],
  pt: ['Informações obrigatórias', 'Preencha os campos obrigatórios.', 'Continuar', 'Cancelar', 'A operação exige informações que não podem ser editadas aqui.', 'Operação cancelada'],
  ja: ['必須情報', '必須項目を入力してください。', '続行', 'キャンセル', 'この操作にはここで編集できない情報が必要です。', '操作をキャンセルしました'],
  ko: ['필수 정보', '필수 항목을 입력하세요.', '계속', '취소', '여기서 편집할 수 없는 정보가 필요합니다.', '작업이 취소되었습니다'],
  ru: ['Обязательные сведения', 'Заполните обязательные поля.', 'Продолжить', 'Отмена', 'Необходимые сведения нельзя изменить здесь.', 'Операция отменена'],
};
const text = translations[String(CONTRACT.locale ?? 'en').split(/[-_]/u)[0].toLowerCase()] ?? translations.en;
export function transitionInputCancelled() { return Object.assign(new Error(text[5]), { name: 'AbortError' }); }
export function missingTransitionValue(value: unknown) {
  return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
}
type Policy = { readonly entities: readonly EntityContract[]; readonly stateMachines: readonly StateMachineContract[] };
export function requiredTransitionInputs(contract: Policy, entity: string, record: Readonly<Record<string, unknown>>, to: string,
  data: Readonly<Record<string, unknown>>, permissions: EntityPermissions): FieldContract[] {
  // Same first matching machine AND origin edge as resolveTransitionStateMachine.
  const machine = contract.stateMachines.find(machine => machine.entity === entity && String(record[machine.field] ?? '') !== to
    && machine.transitions.some(edge => edge.to === to && (edge.from.includes('*') || edge.from.includes(String(record[machine.field] ?? '')))));
  const edge = machine?.transitions.find(edge => edge.to === to && (edge.from.includes('*') || edge.from.includes(String(record[machine.field] ?? ''))));
  const fields = contract.entities.find(item => item.name === entity)?.fields ?? [];
  const result: FieldContract[] = [];
  for (const name of new Set(edge?.requireFields ?? [])) {
    const field = fields.find(field => field.name === name);
    const readable = permissions.canRead && (permissions.readableFields === true || permissions.readableFields.includes(name))
      && !permissions.secretFields?.includes(name);
    // Never treat a masked DTO or supplied private value as authoritative.
    if (!readable) throw new Error(text[4]);
    const supplied = Object.prototype.hasOwnProperty.call(data, name);
    const writable = field && !field.derived && !permissions.boundRelationFields?.includes(name)
      && (permissions.updatableFields === true || permissions.updatableFields.includes(name));
    if (supplied && !writable) throw new Error(text[4]);
    const value = supplied ? data[name] : record[name];
    if (!missingTransitionValue(value)) continue;
    if (!field || !writable) throw new Error(text[4]);
    // Relation/file pickers require their own authorized data sources; never accept raw IDs or credentials.
    if (!['text', 'longText', 'email', 'url', 'phone', 'number', 'integer', 'currency', 'percent', 'boolean', 'date', 'datetime', 'select', 'status', 'multiSelect'].includes(field.type)) throw new Error(text[4]);
    result.push({ ...field, required: true, options: permissions.writableOptions?.[name] ?? field.options });
  }
  return result;
}
type Request = { fields: readonly FieldContract[]; resolve: (data: Record<string, unknown>) => void; reject: (error: Error) => void;
  generation: number; accountKey: string; detach: () => void };
type Collector = { collect: (fields: readonly FieldContract[], signal: AbortSignal) => Promise<Record<string, unknown>>; getSessionGeneration: () => number };
const Context = createContext<Collector | null>(null);
export function TransitionInputProvider({ children, accountKey, getSessionGeneration }: {
  children: ReactNode; accountKey: string; getSessionGeneration: () => number;
}) {
  const pending = useRef<Request | null>(null);
  const identity = useRef(accountKey); identity.current = accountKey;
  const [fields, setFields] = useState<readonly FieldContract[]>([]);
  const [values, setValues] = useState<Record<string, unknown>>({});
  function clear() { pending.current?.detach(); pending.current = null; setFields([]); setValues({}); }
  function cancel() { const request = pending.current; clear(); request?.reject(transitionInputCancelled()); }
  useEffect(() => { cancel(); return cancel; }, [accountKey]);
  const collector: Collector = { getSessionGeneration, collect: (requested, signal) => {
    if (signal.aborted || pending.current) return Promise.reject(transitionInputCancelled());
    return new Promise((resolve, reject) => {
      const abort = () => { if (pending.current === request) cancel(); };
      const request: Request = { fields: requested, resolve, reject, generation: getSessionGeneration(), accountKey: identity.current,
        detach: () => signal.removeEventListener('abort', abort) };
      pending.current = request; setValues({}); setFields(requested); signal.addEventListener('abort', abort, { once: true });
    });
  } };
  const change = (name: string, value: unknown) => setValues(previous => ({ ...previous, [name]: value }));
  return <Context.Provider value={collector}>{children}<Dialog open={fields.length > 0} onOpenChange={open => { if (!open) cancel(); }}>
    <DialogContent><DialogHeader><DialogTitle>{text[0]}</DialogTitle><DialogDescription>{text[1]}</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={event => {
        event.preventDefault(); const request = pending.current;
        if (!request) return;
        if (request.generation !== getSessionGeneration() || request.accountKey !== identity.current) { cancel(); return; }
        if (request.fields.some(field => missingTransitionValue(values[field.name]))) return;
        const data = Object.fromEntries(request.fields.map(field => [field.name, values[field.name]])); clear(); request.resolve(data);
      }}>
        {fields.map(field => <div key={field.name} className="space-y-2"><Label htmlFor={`transition-input-${field.name}`}>{field.label}</Label>
          {field.type === 'longText' ? <Textarea id={`transition-input-${field.name}`} name={field.name} required value={String(values[field.name] ?? '')} onChange={event => change(field.name, event.target.value)} />
            : field.type === 'boolean' || field.options ? <select id={`transition-input-${field.name}`} name={field.name} required multiple={field.type === 'multiSelect'} className="w-full rounded-md border p-2" value={field.type === 'multiSelect' ? (values[field.name] as string[] ?? []) : String(values[field.name] ?? '')}
              onChange={event => change(field.name, field.type === 'boolean' ? event.target.value === '' ? undefined : event.target.value === 'true' : field.type === 'multiSelect' ? Array.from(event.target.selectedOptions, option => option.value) : event.target.value)}>
              {field.type !== 'multiSelect' && <option value="" disabled>—</option>}
              {(field.type === 'boolean' ? ['true', 'false'] : field.options ?? []).map(option => <option key={option} value={option}>{field.optionLabels?.[option] ?? option}</option>)}
            </select> : <Input id={`transition-input-${field.name}`} name={field.name} required min={field.min} max={field.max}
              type={['number','integer','currency','percent'].includes(field.type) ? 'number' : field.type === 'datetime' ? 'datetime-local' : ['email','url','date'].includes(field.type) ? field.type : 'text'}
              step={field.type === 'integer' ? 1 : 'any'} value={String(values[field.name] ?? '')} onChange={event => change(field.name, ['number','integer','currency','percent'].includes(field.type) ? event.target.value === '' ? undefined : Number(event.target.value) : event.target.value)} />}
        </div>)}
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={cancel}>{text[3]}</Button><Button type="submit">{text[2]}</Button></div>
      </form>
    </DialogContent></Dialog></Context.Provider>;
}
export function useTransitionInput() {
  const collector = useContext(Context);
  const active = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const [isPending, setPending] = useState(false);
  const generation = collector?.getSessionGeneration();
  useEffect(() => { mounted.current = true; setPending(false); return () => { mounted.current = false; active.current?.abort(); }; }, [generation]);
  const assertCurrent = () => {
    if (!collector || !mounted.current || generation !== collector.getSessionGeneration()) throw transitionInputCancelled();
  };
  return { isPending, assertCurrent, collect: async (fields: readonly FieldContract[]) => {
    if (!collector) throw new Error(text[4]);
    if (!mounted.current || generation !== collector.getSessionGeneration() || active.current) throw transitionInputCancelled();
    const controller = new AbortController(); active.current = controller; setPending(true);
    try {
      const data = await collector.collect(fields, controller.signal);
      if (controller.signal.aborted || !mounted.current || generation !== collector.getSessionGeneration()) throw transitionInputCancelled();
      return data;
    } finally { if (active.current === controller) { active.current = null; if (mounted.current) setPending(false); } }
  } };
}
