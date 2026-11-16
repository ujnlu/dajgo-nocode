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

export interface ServiceApprovalRequest {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly decisionReason?: string;
}
export interface ApprovalPanelViewActions {
  readonly approve: {
    readonly requestId: string;
    readonly expectedStatus: string;
    readonly reason?: string;
  };
  readonly reject: {
    readonly requestId: string;
    readonly expectedStatus: string;
    readonly reason?: string;
  };
}
export type ApprovalPanelViewVariant = "cards" | "compact";
export interface ApprovalPanelViewProps
  extends EnterpriseServiceBaseProps<
    ApprovalPanelViewActions,
    ApprovalPanelViewVariant
  > {
  readonly requests: readonly ServiceApprovalRequest[];
}

export function ApprovalPanelView({
  requests,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: ApprovalPanelViewProps) {
  const safeRequests = snapshotReadyServiceFacts(state, requests, []);
  const canApprove =
    permissions.actions?.approve === true &&
    actions?.custom?.approve !== undefined;
  const canReject =
    permissions.actions?.reject === true &&
    actions?.custom?.reject !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Approvals"}>
      <section
        data-view="ApprovalPanelView"
        data-enterprise-task="approval-decisions"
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
          {safeRequests.map((request) => {
            const payload = {
              requestId: request.id,
              expectedStatus: request.status,
              reason: request.decisionReason,
            };
            return (
              <li
                key={request.id}
                data-request-id={request.id}
                className={resolveServiceSlotClassName(appearance, "item")}
              >
                <Card>
                  <CardContent className="grid gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <strong
                        className={resolveServiceSlotClassName(
                          appearance,
                          "heading",
                        )}
                      >
                        {request.title}
                      </strong>
                      <Badge
                        variant="outline"
                        className={resolveServiceSlotClassName(
                          appearance,
                          "status",
                        )}
                      >
                        {request.status}
                      </Badge>
                    </div>
                    {request.decisionReason ? (
                      <p
                        className={resolveServiceSlotClassName(
                          appearance,
                          "metadata",
                        )}
                      >
                        {request.decisionReason}
                      </p>
                    ) : null}
                    <div
                      className={resolveServiceSlotClassName(
                        appearance,
                        "actions",
                        "flex flex-wrap gap-2",
                      )}
                    >
                      {canApprove ? (
                        <Button
                          type="button"
                          data-action="approve"
                          onClick={() => actions?.custom?.approve?.(payload)}
                        >
                          {labels.approve ?? "Approve"}
                        </Button>
                      ) : null}
                      {canReject ? (
                        <Button
                          type="button"
                          variant="outline"
                          data-action="reject"
                          onClick={() => actions?.custom?.reject?.(payload)}
                        >
                          {labels.reject ?? "Reject"}
                        </Button>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      </section>
    </BusinessSurface>
  );
}

export const approvalPanelViewDescriptor =
  defineEnterpriseServiceDescriptor<ApprovalPanelViewActions>({
  name: "ApprovalPanelView",
  description:
    "Approval requests with separate host-authorized approve and reject intents.",
  capabilities: ["approval-review", "expected-state", "decision-reason"],
  actions: ["approve", "reject"],
  requiredInputs: ["requests"],
  variants: ["cards", "compact"],
  baseComponents: ["Card", "Badge", "Button"],
  useWhen: "Supplied approval requests require an explicit host decision.",
  avoidWhen: "The request status or decision authority is unavailable.",
  });
