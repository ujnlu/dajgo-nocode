import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  type AIEnhancementBaseProps,
  type AISuppliedArtifact,
  aiSlotClassName,
  aiSlotsClassName,
  defineAIEnhancementDescriptor,
  hasCompleteAIActionFacts,
  hasCompleteAIActionList,
  hasCompleteAIActionRecord,
  prepareAIArtifacts,
  resolveAIAppearanceClassName,
} from "../shared/aiModels";

export interface GeneratedDashboardWidget {
  readonly id: string;
  readonly label: string;
  readonly kind: "metric" | "chart" | "list";
  readonly bindingId: string;
}
export interface DashboardArtifact extends AISuppliedArtifact {
  readonly dashboardId: string;
  readonly title: string;
  readonly widgets: readonly GeneratedDashboardWidget[];
}
export interface DashboardGeneratorViewActions {
  readonly applyDashboard: {
    readonly artifactId: string;
    readonly dashboardId: string;
    readonly widgets: readonly GeneratedDashboardWidget[];
    readonly expectedDashboardRevision: string;
    readonly expectedArtifactStatus: DashboardArtifact["status"];
    readonly expectedArtifactRevision: string;
    readonly sourceIds: readonly string[];
  };
}
export interface DashboardGeneratorViewProps
  extends AIEnhancementBaseProps<DashboardGeneratorViewActions> {
  readonly dashboardRevision: string;
  readonly proposals: readonly DashboardArtifact[];
}

export function DashboardGeneratorView({
  dashboardRevision,
  proposals,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: DashboardGeneratorViewProps) {
  const artifacts = prepareAIArtifacts(
    state,
    proposals,
    (artifact) =>
      hasCompleteAIActionFacts(artifact.dashboardId, artifact.title) &&
      hasCompleteAIActionList(
        artifact.widgets,
        (widget) =>
          hasCompleteAIActionRecord(widget, [
            "id",
            "label",
            "kind",
            "bindingId",
          ]) &&
          (widget.kind === "metric" ||
            widget.kind === "chart" ||
            widget.kind === "list"),
      ),
  );
  const apply = actions?.custom?.applyDashboard;
  const canApply =
    hasCompleteAIActionFacts(dashboardRevision) &&
    permissions.actions?.applyDashboard === true && apply !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Dashboard previews"}>
      <section
        data-view="DashboardGeneratorView"
        data-enterprise-task="dashboard-generation-preview"
        data-ai-preview="host-supplied"
        aria-label={labels.title ?? "Dashboard previews"}
        className={resolveAIAppearanceClassName(appearance)}
      >
        <div
          className={aiSlotsClassName(
            appearance,
            ["content", "input"],
            "grid gap-3",
          )}
        >
          {artifacts.map((artifact) => (
          <article
            key={artifact.id}
            className={aiSlotClassName(
              appearance,
              "item",
              "grid gap-3 rounded-md border p-4",
            )}
          >
            <h3>{artifact.title}</h3>
            <ul className="grid gap-2 sm:grid-cols-2">
              {artifact.widgets.map((widget) => (
                <li key={widget.id} className="rounded-md border p-2">
                  {widget.label} · {widget.kind}
                </li>
              ))}
            </ul>
            <div className={aiSlotClassName(appearance, "metadata", "flex")}>
              <Badge variant="outline">{artifact.confidence}</Badge>
            </div>
            <div className={aiSlotClassName(appearance, "actions", "flex")}>
              {canApply && artifact.status === "ready" ? (
                <Button
                  type="button"
                  data-action="applyDashboard"
                  onClick={() =>
                    apply({
                      artifactId: artifact.id,
                      dashboardId: artifact.dashboardId,
                      widgets: artifact.widgets,
                      expectedDashboardRevision: dashboardRevision,
                      expectedArtifactStatus: artifact.status,
                      expectedArtifactRevision: artifact.revision,
                      sourceIds: artifact.provenance.sourceIds,
                    })
                  }
                >
                  {labels.apply ?? "Apply dashboard"}
                </Button>
              ) : null}
            </div>
          </article>
          ))}
        </div>
      </section>
    </BusinessSurface>
  );
}

export const dashboardGeneratorViewDescriptor =
  defineAIEnhancementDescriptor<DashboardGeneratorViewActions>({
    name: "DashboardGeneratorView",
    description: "Supplied dashboard widget previews with explicit application.",
    capabilities: ["dashboard-preview", "widget-bindings", "apply-intent"],
    actions: ["applyDashboard"],
    requiredInputs: ["dashboardRevision", "proposals"],
    baseComponents: ["Badge", "Button"],
    useWhen: "A dashboard proposal needs host review and application.",
    avoidWhen: "The view would invent bindings or persist a dashboard.",
  });
