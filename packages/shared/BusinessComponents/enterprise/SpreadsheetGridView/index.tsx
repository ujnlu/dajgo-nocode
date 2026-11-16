import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  cloneJsonSnapshot,
  defineAnalyticsGovernanceDescriptor,
  type JsonValue,
  hasCompleteAnalyticsAuthority,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface SpreadsheetColumn { readonly id: string; readonly label: string }
export interface SpreadsheetRow {
  readonly id: string;
  readonly expectedRevision: string;
  readonly cells: Readonly<Record<string, JsonValue>>;
}
export interface SpreadsheetCellChange {
  readonly rowId: string;
  readonly columnId: string;
  readonly before: JsonValue;
  readonly after: JsonValue;
  readonly expectedRevision: string;
}
export interface SpreadsheetGridViewActions {
  readonly applyCellChange: SpreadsheetCellChange;
}
export type SpreadsheetGridViewVariant = "data-grid" | "dense-sheet";
export interface SpreadsheetGridViewProps
  extends AnalyticsGovernanceBaseProps<SpreadsheetGridViewActions, SpreadsheetGridViewVariant> {
  readonly columns: readonly SpreadsheetColumn[];
  readonly rows: readonly SpreadsheetRow[];
  readonly editCandidates: readonly SpreadsheetCellChange[];
}

export function SpreadsheetGridView({
  columns, rows, editCandidates, state, labels, permissions, actions, appearance,
}: SpreadsheetGridViewProps) {
  const safeRows = cloneJsonSnapshot(rows);
  const safeCandidates = cloneJsonSnapshot(editCandidates);
  const canApply = hasCompleteAnalyticsAuthority(
    columns.map(({ id }) => id),
    safeRows.map(({ id }) => id),
    safeRows.map(({ expectedRevision }) => expectedRevision),
    safeCandidates.map(({ rowId }) => rowId),
    safeCandidates.map(({ columnId }) => columnId),
    safeCandidates.map(({ expectedRevision }) => expectedRevision),
  ) &&
    safeCandidates.every((candidate) => {
      const row = safeRows.find(({ id }) => id === candidate.rowId);
      return row?.expectedRevision === candidate.expectedRevision &&
        columns.some(({ id }) => id === candidate.columnId) &&
        JSON.stringify(candidate.before) !== JSON.stringify(candidate.after);
    }) &&
    permissions.actions?.applyCellChange === true &&
    actions?.custom?.applyCellChange !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Spreadsheet grid"}>
      <section data-view="SpreadsheetGridView" className={resolveAnalyticsAppearanceClassName(appearance)}>
        <div className="overflow-x-auto"><Table className="w-full">
          <TableHeader><TableRow><TableHead scope="col">Record</TableHead>{columns.map((column) => <TableHead scope="col" key={column.id}>{column.label}</TableHead>)}<TableHead scope="col">Changes</TableHead></TableRow></TableHeader>
          <TableBody>{safeRows.map((row) => <TableRow key={row.id} data-row-id={row.id}>
            <TableHead scope="row">{row.id}</TableHead>{columns.map((column) => <TableCell key={column.id}>{JSON.stringify(row.cells[column.id])}</TableCell>)}
            <TableCell>{canApply ? safeCandidates.filter(({ rowId }) => rowId === row.id).map((change) =>
              <Button key={change.columnId} variant="outline" data-action="apply-cell-change"
                onClick={() => actions?.custom?.applyCellChange?.(cloneJsonSnapshot(change))}>
                Apply {change.columnId}
              </Button>) : null}</TableCell>
          </TableRow>)}</TableBody>
        </Table></div>
      </section>
    </BusinessSurface>
  );
}

export const spreadsheetGridViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "SpreadsheetGridView",
  description: "Displays JSON-safe cells and emits explicit single-cell change intents.",
  capabilities: ["spreadsheet-grid", "explicit-cell-change", "expected-revision"],
  actions: ["applyCellChange"],
  variants: ["data-grid", "dense-sheet"],
  baseComponents: ["Button", "Table"],
  useWhen: "Rows and candidate cell edits are supplied by the host.",
  avoidWhen: "The grid would become the source of record truth.",
});
