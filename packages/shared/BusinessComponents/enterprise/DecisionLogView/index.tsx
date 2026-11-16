import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isNonEmptyWorkspaceString,
  isStrictWorkspaceTimestamp,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface LoggedDecision {
  readonly id: string;
  readonly title: string;
  readonly decidedAt: string;
  readonly status: string;
  readonly nextStatus?: string;
}
export interface DecisionLogViewActions {
  readonly updateDecision: {
    readonly decisionId: string;
    readonly expectedStatus: string;
    readonly nextStatus: string;
  };
}
export type DecisionLogViewVariant = "ledger" | "timeline";
export interface DecisionLogViewProps
  extends EnterpriseWorkspaceBaseProps<
    DecisionLogViewActions,
    DecisionLogViewVariant
  > {
  readonly decisions: readonly LoggedDecision[];
}
export function DecisionLogView({
  decisions,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: DecisionLogViewProps) {
  const safeDecisions = snapshotReadyWorkspaceFacts(state, decisions, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Decision log"}>
      <ol
        data-view="DecisionLogView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "timeline"
            ? "grid border-l"
            : "grid divide-y",
        )}
      >
        {safeDecisions.map((decision) => {
          const nextStatus = decision.nextStatus;
          return (
          <li
            key={decision.id}
            data-decision-id={decision.id}
            data-item
            className={resolveWorkspaceSlotClassName(appearance, "item", "")}
          >
            <strong>{decision.title}</strong>
            <Badge
              variant="outline"
              className={resolveWorkspaceSlotClassName(
                appearance,
                "status",
                "",
              )}
            >
              {decision.status}
            </Badge>
            {isStrictWorkspaceTimestamp(decision.decidedAt) ? (
              <time dateTime={decision.decidedAt}>{decision.decidedAt}</time>
            ) : null}
            {isNonEmptyWorkspaceString(decision.status) &&
            isNonEmptyWorkspaceString(nextStatus) &&
            permissions.actions?.updateDecision &&
            actions?.custom?.updateDecision ? (
              <Button
                type="button"
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "actions",
                  "",
                )}
                onClick={() =>
                  actions.custom?.updateDecision?.({
                    decisionId: decision.id,
                    expectedStatus: decision.status,
                    nextStatus,
                  })
                }
              >
                {labels.update ?? "Update decision"}
              </Button>
            ) : null}
          </li>
          );
        })}
      </ol>
    </BusinessSurface>
  );
}
export type DecisionLogViewAppearance = DecisionLogViewProps["appearance"];
export const decisionLogViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<DecisionLogViewActions>({
    name: "DecisionLogView",
    description: "Auditable supplied decisions with optimistic transitions.",
    capabilities: ["decision-log"],
    actions: ["updateDecision"],
    requiredInputs: ["decisions"],
    variants: ["ledger", "timeline"],
    baseComponents: ["Badge", "Button"],
    useWhen: "Decision facts and next status are supplied.",
    avoidWhen: "A decision should be generated or inferred.",
  });
