import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  cloneJsonSnapshot,
  defineAnalyticsGovernanceDescriptor,
  type JsonValue,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface SnapshotDifference {
  readonly id: string;
  readonly fieldLabel: string;
  readonly before: JsonValue;
  readonly after: JsonValue;
}
export interface SnapshotComparisonViewActions {
  readonly openDifference: {
    readonly comparisonId: string;
    readonly baseSnapshotId: string;
    readonly comparisonSnapshotId: string;
  };
}
export type SnapshotComparisonViewVariant = "table" | "split";
export interface SnapshotComparisonViewProps
  extends AnalyticsGovernanceBaseProps<
    SnapshotComparisonViewActions,
    SnapshotComparisonViewVariant
  > {
  readonly baseSnapshotId: string;
  readonly comparisonSnapshotId: string;
  readonly comparisons: readonly SnapshotDifference[];
}

function formatSnapshotValue(value: JsonValue): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

export function SnapshotComparisonView({
  baseSnapshotId,
  comparisonSnapshotId,
  comparisons,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: SnapshotComparisonViewProps) {
  const safeComparisons = cloneJsonSnapshot(comparisons);
  const canOpen =
    permissions.actions?.openDifference === true &&
    actions?.custom?.openDifference !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Snapshot comparison"}>
      <section
        data-view="SnapshotComparisonView"
        data-enterprise-task="json-safe-snapshot-comparison"
        data-layout={appearance?.variant ?? "table"}
        className={resolveAnalyticsAppearanceClassName(appearance)}
      >
        <p className="text-sm text-muted-foreground">
          {baseSnapshotId} → {comparisonSnapshotId}
        </p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{labels.field ?? "Field"}</TableHead>
              <TableHead>{labels.before ?? "Before"}</TableHead>
              <TableHead>{labels.after ?? "After"}</TableHead>
              <TableHead>{labels.actions ?? "Actions"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {safeComparisons.map((comparison) => (
              <TableRow key={comparison.id}>
                <TableCell>{comparison.fieldLabel}</TableCell>
                <TableCell>{formatSnapshotValue(comparison.before)}</TableCell>
                <TableCell>{formatSnapshotValue(comparison.after)}</TableCell>
                <TableCell>
                  {canOpen ? (
                    <Button
                      type="button"
                      variant="ghost"
                      data-action="open-difference"
                      onClick={() =>
                        actions?.custom?.openDifference?.({
                          comparisonId: comparison.id,
                          baseSnapshotId,
                          comparisonSnapshotId,
                        })
                      }
                    >
                      {labels.open ?? "Open difference"}
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </BusinessSurface>
  );
}

export const snapshotComparisonViewDescriptor =
  defineAnalyticsGovernanceDescriptor({
    name: "SnapshotComparisonView",
    description:
      "JSON-safe before and after snapshot facts with explicit snapshot identities.",
    capabilities: ["snapshot-comparison", "json-safe-values", "field-difference"],
    actions: ["openDifference"],
    variants: ["table", "split"],
    baseComponents: ["Table", "Button"],
    useWhen: "Two immutable host snapshots expose explicit differences.",
    avoidWhen: "The view would reconstruct or mutate snapshot data.",
  });
