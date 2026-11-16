import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseServiceDescriptor,
  type EnterpriseServiceBaseProps,
  resolveServiceAppearanceClassName,
  resolveServiceSlotClassName,
  resolveServiceVariantClassName,
  snapshotReadyServiceFacts,
} from "../shared/serviceModels";

export interface ServiceEscalation {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly reason: string;
  readonly targetId: string;
  readonly targetLabel: string;
}
export interface EscalationPanelViewActions {
  readonly escalate: {
    readonly escalationId: string;
    readonly reason: string;
    readonly targetId: string;
    readonly expectedStatus: string;
  };
}
export type EscalationPanelViewVariant = "cards" | "compact";
export interface EscalationPanelViewProps
  extends EnterpriseServiceBaseProps<
    EscalationPanelViewActions,
    EscalationPanelViewVariant
  > {
  readonly escalations: readonly ServiceEscalation[];
}

export function EscalationPanelView({
  escalations,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: EscalationPanelViewProps) {
  const safeEscalations = snapshotReadyServiceFacts(state, escalations, []);
  const canEscalate =
    permissions.actions?.escalate === true &&
    actions?.custom?.escalate !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Escalations"}>
      <section
        data-view="EscalationPanelView"
        data-enterprise-task="service-escalation"
        data-layout={appearance?.variant ?? "cards"}
        className={resolveServiceSlotClassName(
          appearance,
          "root",
          resolveServiceAppearanceClassName(
            appearance,
            resolveServiceVariantClassName(appearance?.variant ?? "cards"),
          ),
        )}
      >
        <ul
          className={resolveServiceSlotClassName(
            appearance,
            "content",
            "grid gap-3",
          )}
        >
          {safeEscalations.map((escalation) => (
            <li
              key={escalation.id}
              data-escalation-id={escalation.id}
              className={resolveServiceSlotClassName(appearance, "item")}
            >
              <Card>
                <CardContent className="grid gap-3">
                  <div
                    className={resolveServiceSlotClassName(
                      appearance,
                      "heading",
                      "flex flex-wrap items-center justify-between gap-2",
                    )}
                  >
                    <strong>{escalation.title}</strong>
                    <Badge
                      variant="outline"
                      className={resolveServiceSlotClassName(
                        appearance,
                        "status",
                      )}
                    >
                      {escalation.status}
                    </Badge>
                  </div>
                  <dl
                    className={resolveServiceSlotClassName(
                      appearance,
                      "metadata",
                      "grid gap-2",
                    )}
                  >
                    <div>
                      <dt>{labels.reason ?? "Reason"}</dt>
                      <dd>{escalation.reason}</dd>
                    </div>
                    <div>
                      <dt>{labels.target ?? "Target"}</dt>
                      <dd>{escalation.targetLabel}</dd>
                    </div>
                  </dl>
                  {canEscalate ? (
                    <Button
                      type="button"
                      data-action="escalate"
                      className={resolveServiceSlotClassName(
                        appearance,
                        "actions",
                      )}
                      onClick={() =>
                        actions?.custom?.escalate?.({
                          escalationId: escalation.id,
                          reason: escalation.reason,
                          targetId: escalation.targetId,
                          expectedStatus: escalation.status,
                        })
                      }
                    >
                      {labels.escalate ?? "Escalate"}
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      </section>
    </BusinessSurface>
  );
}

export const escalationPanelViewDescriptor =
  defineEnterpriseServiceDescriptor<EscalationPanelViewActions>({
    name: "EscalationPanelView",
    description:
      "Service escalation facts with explicit reason, target, and expected state.",
    capabilities: ["service-escalation", "reason-display", "target-intent"],
    actions: ["escalate"],
    requiredInputs: ["escalations"],
    variants: ["cards", "compact"],
    baseComponents: ["Card", "Badge", "Button"],
    useWhen: "A supplied service issue needs a host-authorized escalation.",
    avoidWhen: "Reason, target, status, or escalation authority is missing.",
  });
