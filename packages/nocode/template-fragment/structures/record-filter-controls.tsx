import { createContext, useContext, useState, type ReactNode } from "react";
import {
  readableEntityFields,
  usePermissions,
  useRecords,
  useRelationLabels,
} from "@/business";
import type { DomainRecord, ViewContract } from "@/business/types";
import { CONTRACT } from "./contract-i18n";
import { optionCopy } from "./option-copy";
import { filterRecordSet, type RecordFilterValues } from "./record-filtering";
import { isDateField } from "./field-render";
import { FOCUS_RING, SECONDARY_ACTION } from "./design-system";
import { cn } from "@/lib/utils";
import { LoadFailure } from "./load-failure";
import { pick } from "./copy";


// Las columnas que se filtran escribiendo: texto libre, sin conjunto cerrado declarado y
// sin otra entidad detrás. Un `status`, una relación o cualquier campo con `options`
// mantiene el desplegable, que ahí sí es la lectura correcta.
const FREE_TEXT_TYPES = new Set(["text", "longText", "email", "url", "phone"]);
function freeText(field: { type?: string; options?: readonly unknown[] }): boolean {
  if ((field.options ?? []).length > 0) return false;
  return FREE_TEXT_TYPES.has(String(field.type ?? ""));
}

const FILTER_COPY = {
  yes: pick({ in: "Ya", ru: "Да", zh: "是", "zh-TW": "是", pt: "Sim", en: "Yes", pl: 'Tak', fr: "Oui", de: "Ja", it: "Sì", es: "Sí", ja: "はい", ar: "نعم", ko: "예", tr: "Evet" }),
  no: pick({ in: "Tidak", ru: "Нет", zh: "否", "zh-TW": "否", pt: "Não", en: "No", pl: 'Nie', fr: "Non", de: "Nein", it: "No", es: "No", ja: "いいえ", ar: "لا", ko: "아니요", tr: "Hayır" }),
  typeToFilter: pick({ in: "Ketik untuk menyaring", zh: "输入以筛选", "zh-TW": "輸入以篩選", pt: "Digite para filtrar", ru: 'Введите текст для фильтра', en: "Type to filter", pl: 'Wpisz, aby filtrować', fr: "Saisir pour filtrer", de: "Zum Filtern tippen", it: "Digita per filtrare", es: "Escribe para filtrar", ja: "入力して絞り込む", ar: "اكتب للتصفية", ko: "입력해 좁히기", tr: "Filtrelemek için yazın" }),
};

export function useRecordFilters(
  view: ViewContract,
  entity: string,
  records: readonly DomainRecord[],
) {
  const [filters, setFilters] = useState<RecordFilterValues>({});
  const permissions = usePermissions(entity);
  const fields = readableEntityFields(
    entity,
    permissions.readableFields,
  ).filter((field) => view.filterFields?.includes(field.name));
  const relations = useRelationLabels(fields);
  const normalize = (field: string, value: unknown) =>
    relations.rowOf(field, value)?.id ?? String(value ?? "");
  const set = (field: string, key: "value" | "text" | "from" | "to", value: string) =>
    setFilters((current) => ({
      ...current,
      [field]: { ...current[field], [key]: value },
    }));
  const controls = fields.length ? (
    <div
      data-record-filters={entity}
      className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2 xl:grid-cols-3"
    >
      {fields.map((field) =>
        // Un campo de texto libre se busca escribiendo, no eligiendo. El `<select>` de más
        // abajo se construye con los valores presentes en la página, así que sobre una
        // columna cuyos valores son todos distintos —un código de barras, un nombre de
        // producto— produce un desplegable con una entrada por renglón: peor que una caja
        // y justo lo contrario de buscar. `payload-help` siempre prometió la caja.
        freeText(field) ? (
          <label
            key={field.name}
            className="min-w-0 space-y-1 text-sm font-medium"
          >
            {field.label}
            <input
              type="search"
              inputMode={field.type === "phone" ? "tel" : "text"}
              className={cn("min-h-11 w-full min-w-0 rounded-md border bg-background px-2 text-sm font-normal", FOCUS_RING)}
              placeholder={FILTER_COPY.typeToFilter}
              aria-label={`${field.label} — ${FILTER_COPY.typeToFilter}`}
              value={filters[field.name]?.text ?? ""}
              onChange={(event) => set(field.name, "text", event.target.value)}
            />
          </label>
        ) : isDateField(field.type) ? (
          <fieldset key={field.name} className="min-w-0 space-y-1">
            <legend className="text-sm font-medium">{field.label}</legend>
            <div className="grid grid-cols-2 gap-2">
              {(["from", "to"] as const).map((key) => (
                <label
                  key={key}
                  className="min-w-0 text-xs text-muted-foreground"
                >
                  {key === "from" ? pick({zh: "从",'zh-TW': "從",ja: "開始",ko: "시작",es: "Desde",pt: "De",it: "Da",tr: "Başlangıç",de: "Von",ar: "من",ru: 'С', en: "From", pl: 'Od',fr: "Du"}) : pick({zh: "至",'zh-TW': "至",ja: "終了",ko: "종료",es: "Hasta",pt: "Até",it: "A",tr: "Bitiş",de: "Bis",ar: "إلى",ru: 'По', en: "To", pl: 'Do',fr: "Au"})}
                  <input
                    className={cn("min-h-11 w-full min-w-0 rounded-md border bg-background px-2 text-sm", FOCUS_RING)}
                    type="date"
                    value={filters[field.name]?.[key] ?? ""}
                    onChange={(event) =>
                      set(field.name, key, event.target.value)
                    }
                  />
                </label>
              ))}
            </div>
          </fieldset>
        ) : (
          <label
            key={field.name}
            className="min-w-0 space-y-1 text-sm font-medium"
          >
            {field.label}
            <select
              className={cn("min-h-11 w-full rounded-md border bg-background px-2 text-sm font-normal", FOCUS_RING)}
              value={filters[field.name]?.value ?? ""}
              onChange={(event) => set(field.name, "value", event.target.value)}
            >
              <option value="">{pick({zh: "全部",'zh-TW': "全部",ja: "すべて",ko: "전체",es: "Todos",pt: "Todos",it: "Tutti",tr: "Tümü",de: "Alle",ar: "الكل",ru: 'Все', en: "All", pl: 'Wszystkie',fr: "Tous"})}</option>
              {[
                ...new Map(
                  [
                    ...(field.options ?? []),
                    ...records.map((record) => record[field.name]),
                  ]
                    .filter(
                      (value) =>
                        value !== undefined && value !== null && value !== "",
                    )
                    .map((value) => [normalize(field.name, value), value]),
                ).entries(),
              ].map(([key, value]) => (
                <option key={key} value={key}>
                  {field.type === "relation"
                    ? relations.labelOf(field.name, value)
                    // 布尔列的选项是「是/否」,不是存储值 `true`/`false`:一份中文产品的
                    // 「已日结」筛选此前列出的就是 true / false 两个英文单词。
                    : field.type === "boolean"
                      ? (String(value) === "true" ? FILTER_COPY.yes : FILTER_COPY.no)
                      : String(optionCopy(field, String(value)))}
                </option>
              ))}
            </select>
          </label>
        ),
      )}
      <button
        type="button"
        className={SECONDARY_ACTION}
        onClick={() => setFilters({})}
      >
        {pick({zh: "清除筛选",'zh-TW': "清除篩選",ja: "絞り込みをクリア",ko: "필터 지우기",es: "Borrar filtros",pt: "Limpar filtros",it: "Cancella filtri",tr: "Filtreleri temizle",de: "Filter zurücksetzen",ar: "مسح عوامل التصفية",ru: 'Сбросить фильтры', en: "Clear filters", pl: 'Wyczyść filtry',fr: "Effacer les filtres"})}
      </button>
    </div>
  ) : null;
  const apply = (rows: readonly DomainRecord[]) =>
    fields.length ? filterRecordSet(rows, filters, normalize) : rows;
  return { controls, records: apply(records), apply };
}

const Scope = createContext<{
  entity: string;
  apply: (rows: readonly DomainRecord[]) => readonly DomainRecord[];
  controls: ReactNode;
} | null>(null);
export function RecordFilterScope({
  view,
  children,
}: {
  view: ViewContract;
  children: ReactNode;
}) {
  const entity = view.entities[0] ?? "";
  const query = useRecords(view.filterFields?.length ? entity : "");
  const filters = useRecordFilters(view, entity, query.data ?? []);
  const controls = view.filterFields?.length && query.isError
    ? <LoadFailure compact onRetry={() => { void query.refetch(); }} />
    : filters.controls;
  return (
    <Scope.Provider
      value={{ entity, apply: filters.apply, controls }}
    >
      {children}
    </Scope.Provider>
  );
}
export function useScopedRecordFilters(
  entity: string,
  records: readonly DomainRecord[],
) {
  const scope = useContext(Scope);
  return scope?.entity === entity ? scope.apply(records) : records;
}
export function RecordScopeControls() {
  return useContext(Scope)?.controls ?? null;
}
