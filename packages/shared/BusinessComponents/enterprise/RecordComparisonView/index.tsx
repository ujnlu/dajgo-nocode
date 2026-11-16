import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BusinessSurface } from "../../shared";
import { coreRecords } from "../../core/shared";
import {
  type AnalyticsGovernanceBaseProps,
  cloneJsonSnapshot,
  defineAnalyticsGovernanceDescriptor,
  type JsonValue,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface ComparisonField { readonly id: string; readonly label: string }
export interface ComparisonRecord {
  readonly id: string;
  readonly label: string;
  readonly values: Readonly<Record<string, JsonValue>>;
}
export interface RecordComparisonViewActions {
  readonly selectRecord: {
    readonly recordId: string;
    readonly comparisonRecordIds: readonly string[];
  };
}
export type RecordComparisonViewVariant = "comparison-table" | "record-columns";
export interface RecordComparisonViewProps
  extends AnalyticsGovernanceBaseProps<RecordComparisonViewActions, RecordComparisonViewVariant> {
  readonly fields: readonly ComparisonField[];
  readonly records: readonly ComparisonRecord[];
}

export function RecordComparisonView({
  fields, records, state, labels, permissions, actions, appearance,
}: RecordComparisonViewProps) {
  const safeRecords = cloneJsonSnapshot(coreRecords(records));
  const canSelect = permissions.actions?.selectRecord === true &&
    actions?.custom?.selectRecord !== undefined;
  const ids = safeRecords.map(({ id }) => id);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Record comparison"}>
      <section data-view="RecordComparisonView" className={resolveAnalyticsAppearanceClassName(appearance)}>
        <div className="overflow-x-auto">
          <Table className="w-full text-left">
            <TableHeader><TableRow><TableHead scope="col">Field</TableHead>{safeRecords.map((record) => (
              <TableHead scope="col" key={record.id}>
                {canSelect ? <Button variant="ghost" data-action="select-record" onClick={() =>
                  actions?.custom?.selectRecord?.({ recordId: record.id, comparisonRecordIds: [...ids] })
                }>{record.label}</Button> : record.label}
              </TableHead>
            ))}</TableRow></TableHeader>
            <TableBody>{fields.map((field) => <TableRow key={field.id}><TableHead scope="row">{field.label}</TableHead>
              {safeRecords.map((record) => <TableCell key={record.id}>{JSON.stringify(record.values[field.id])}</TableCell>)}
            </TableRow>)}</TableBody>
          </Table>
        </div>
      </section>
    </BusinessSurface>
  );
}

export const recordComparisonViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "RecordComparisonView",
  description: "Compares JSON-safe supplied record values without reconciling them.",
  capabilities: ["record-comparison", "json-safe-values", "record-identity"],
  actions: ["selectRecord"],
  variants: ["comparison-table", "record-columns"],
  baseComponents: ["Button", "Table"],
  useWhen: "Operators compare declared fields across known records.",
  avoidWhen: "Records require client-side matching or normalization.",
});
