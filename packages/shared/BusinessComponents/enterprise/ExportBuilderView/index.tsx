import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import { type AnalyticsGovernanceBaseProps, cloneJsonSnapshot, defineAnalyticsGovernanceDescriptor, hasCompleteAnalyticsAuthority, type JsonValue, resolveAnalyticsAppearanceClassName } from "../shared/analyticsModels";

export interface ExportConfiguration {
  readonly id: string; readonly format: string; readonly status: string;
  readonly columnIds: readonly string[]; readonly filterSnapshot: JsonValue;
}
export interface ExportBuilderViewActions {
  readonly requestExport: {
    readonly exportId: string; readonly format: string; readonly columnIds: readonly string[];
    readonly filterSnapshot: JsonValue; readonly expectedStatus: string;
  };
}
export type ExportBuilderViewVariant = "export-card" | "configuration-list";
export interface ExportBuilderViewProps extends AnalyticsGovernanceBaseProps<ExportBuilderViewActions, ExportBuilderViewVariant> {
  readonly configurations: readonly ExportConfiguration[];
}
export function ExportBuilderView({ configurations, state, labels, permissions, actions, appearance }: ExportBuilderViewProps) {
  const safeConfigurations = cloneJsonSnapshot(configurations);
  const canRequest = hasCompleteAnalyticsAuthority(
    safeConfigurations.map(({ id }) => id),
    safeConfigurations.map(({ format }) => format),
    safeConfigurations.map(({ status }) => status),
    safeConfigurations.map(({ columnIds }) => columnIds),
  ) && permissions.actions?.requestExport === true && actions?.custom?.requestExport !== undefined;
  return <BusinessSurface state={state} title={labels.title ?? "Export builder"}>
    <section data-view="ExportBuilderView" className={resolveAnalyticsAppearanceClassName(appearance)}>
      {safeConfigurations.map((config) => <Card key={config.id}><CardContent className="grid gap-2">
        <strong>{config.format.toUpperCase()} · {config.status}</strong>
        <p>{config.columnIds.join(", ")}</p>
        <pre className="overflow-auto text-xs">{JSON.stringify(config.filterSnapshot)}</pre>
        {canRequest ? <Button data-action="request-export" onClick={() => actions?.custom?.requestExport?.({
          exportId: config.id, format: config.format, columnIds: [...config.columnIds],
          filterSnapshot: cloneJsonSnapshot(config.filterSnapshot), expectedStatus: config.status,
        })}>{labels.submit ?? "Request export"}</Button> : null}
      </CardContent></Card>)}
    </section>
  </BusinessSurface>;
}
export const exportBuilderViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "ExportBuilderView", description: "Emits a supplied export configuration with a detached filter snapshot.",
  capabilities: ["export-plan", "column-selection", "filter-snapshot"], actions: ["requestExport"],
  variants: ["export-card", "configuration-list"], baseComponents: ["Card", "Button"],
  useWhen: "Export columns and filters are already authoritative.", avoidWhen: "The client would fetch or assemble export data.",
});
