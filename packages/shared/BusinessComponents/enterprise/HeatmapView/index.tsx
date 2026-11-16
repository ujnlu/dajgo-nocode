import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  assertFiniteAggregateSeries,
  defineAnalyticsGovernanceDescriptor,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface SuppliedHeatmapCell {
  readonly id: string;
  readonly rowLabel: string;
  readonly columnLabel: string;
  readonly suppliedValue: number;
}
export interface HeatmapViewActions {
  readonly selectCell: {
    readonly cellId: string;
    readonly rowLabel: string;
    readonly columnLabel: string;
    readonly suppliedValue: number;
  };
}
export type HeatmapViewVariant = "grid" | "compact";
export interface HeatmapViewProps
  extends AnalyticsGovernanceBaseProps<HeatmapViewActions, HeatmapViewVariant> {
  readonly cells: readonly SuppliedHeatmapCell[];
}

export function HeatmapView({
  cells,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: HeatmapViewProps) {
  assertFiniteAggregateSeries(
    cells.map((cell) => ({
      id: cell.id,
      label: `${cell.rowLabel} ${cell.columnLabel}`,
      value: cell.suppliedValue,
    })),
  );
  const canSelect =
    permissions.actions?.selectCell === true &&
    actions?.custom?.selectCell !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Heatmap"}>
      <section
        data-view="HeatmapView"
        data-enterprise-task="supplied-heatmap"
        data-layout={appearance?.variant ?? "grid"}
        className={resolveAnalyticsAppearanceClassName(appearance)}
      >
        <div role="grid" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {cells.map((cell) => (
            <div
              key={cell.id}
              role="gridcell"
              className="grid gap-1 rounded-md border p-3"
              data-cell-id={cell.id}
              data-supplied-value={cell.suppliedValue}
            >
              <span className="text-xs text-muted-foreground">
                {cell.rowLabel} · {cell.columnLabel}
              </span>
              <strong className="tabular-nums">{cell.suppliedValue}</strong>
              {canSelect ? (
                <Button
                  type="button"
                  variant="ghost"
                  data-action="select-cell"
                  onClick={() =>
                    actions?.custom?.selectCell?.({
                      cellId: cell.id,
                      rowLabel: cell.rowLabel,
                      columnLabel: cell.columnLabel,
                      suppliedValue: cell.suppliedValue,
                    })
                  }
                >
                  {labels.select ?? "Select cell"}
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      </section>
    </BusinessSurface>
  );
}

export const heatmapViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "HeatmapView",
  description:
    "A semantic grid of host-supplied finite cell values and axis labels.",
  capabilities: ["heatmap", "axis-labels", "supplied-cell-value"],
  actions: ["selectCell"],
  variants: ["grid", "compact"],
  baseComponents: ["Button"],
  useWhen: "Precomputed row and column intersections need inspection.",
  avoidWhen: "Cell values require local aggregation.",
});
