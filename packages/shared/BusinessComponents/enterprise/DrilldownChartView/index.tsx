import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  assertFiniteAggregateSeries,
  defineAnalyticsGovernanceDescriptor,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface SuppliedDrilldownNode {
  readonly id: string;
  readonly label: string;
  readonly parentId?: string;
  readonly suppliedValue: number;
}
export interface DrilldownChartViewActions {
  readonly drillDown: {
    readonly nodeId: string;
    readonly parentId?: string;
    readonly expectedPath: readonly string[];
    readonly suppliedValue: number;
  };
}
export type DrilldownChartViewVariant = "tiles" | "bars";
export interface DrilldownChartViewProps
  extends AnalyticsGovernanceBaseProps<
    DrilldownChartViewActions,
    DrilldownChartViewVariant
  > {
  readonly currentPath: readonly string[];
  readonly nodes: readonly SuppliedDrilldownNode[];
}

export function DrilldownChartView({
  currentPath,
  nodes,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: DrilldownChartViewProps) {
  assertFiniteAggregateSeries(
    nodes.map((node) => ({
      id: node.id,
      label: node.label,
      value: node.suppliedValue,
    })),
  );
  const canDrill =
    permissions.actions?.drillDown === true &&
    actions?.custom?.drillDown !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Drilldown chart"}>
      <section
        data-view="DrilldownChartView"
        data-enterprise-task="identity-drilldown"
        data-layout={appearance?.variant ?? "tiles"}
        className={resolveAnalyticsAppearanceClassName(appearance)}
      >
        <nav aria-label={labels.path ?? "Current path"}>
          <ol className="flex flex-wrap gap-2">
            {currentPath.map((id) => (
              <li key={id}>{id}</li>
            ))}
          </ol>
        </nav>
        <div className="grid gap-3 sm:grid-cols-2">
          {nodes.map((node) => (
            <Card key={node.id}>
              <CardContent className="grid gap-3">
                <strong>{node.label}</strong>
                <data value={node.suppliedValue}>{node.suppliedValue}</data>
                {canDrill ? (
                  <Button
                    type="button"
                    data-action="drill-down"
                    onClick={() =>
                      actions?.custom?.drillDown?.({
                        nodeId: node.id,
                        parentId: node.parentId,
                        expectedPath: [...currentPath],
                        suppliedValue: node.suppliedValue,
                      })
                    }
                  >
                    {labels.open ?? "Drill down"}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </BusinessSurface>
  );
}

export const drilldownChartViewDescriptor =
  defineAnalyticsGovernanceDescriptor({
    name: "DrilldownChartView",
    description:
      "Identity-based drilldown nodes with an explicit expected navigation path.",
    capabilities: ["drilldown", "node-identity", "supplied-value"],
    actions: ["drillDown"],
    variants: ["tiles", "bars"],
    baseComponents: ["Card", "Button"],
    useWhen: "Supplied aggregate nodes have stable parent identities.",
    avoidWhen: "Drill paths or node values would be inferred.",
  });
