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

export interface ApprovalChainStep {
  readonly id: string;
  readonly label: string;
  readonly status: string;
  readonly actorLabel: string;
}
export interface ServiceApprovalChain {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly currentStepId?: string;
  readonly steps: readonly ApprovalChainStep[];
}
export interface ApprovalChainViewActions {
  readonly advance: {
    readonly chainId: string;
    readonly stepId: string;
    readonly decision: "approve";
    readonly expectedChainStatus: string;
    readonly expectedStepStatus: string;
    readonly expectedPredecessorStepId?: string;
    readonly expectedPredecessorStatus?: string;
  };
}
export type ApprovalChainViewVariant = "timeline" | "compact";
export interface ApprovalChainViewProps
  extends EnterpriseServiceBaseProps<
    ApprovalChainViewActions,
    ApprovalChainViewVariant
  > {
  readonly chains: readonly ServiceApprovalChain[];
}

export function ApprovalChainView({
  chains,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: ApprovalChainViewProps) {
  const safeChains = snapshotReadyServiceFacts(state, chains, []);
  const canAdvance =
    permissions.actions?.advance === true &&
    actions?.custom?.advance !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Approval chains"}>
      <section
        data-view="ApprovalChainView"
        data-enterprise-task="approval-chain"
        data-layout={appearance?.variant ?? "timeline"}
        className={resolveServiceSlotClassName(
          appearance,
          "root",
          resolveServiceAppearanceClassName(
            appearance,
            resolveServiceVariantClassName(appearance?.variant ?? "timeline"),
          ),
        )}
      >
        {safeChains.map((chain) => {
          const firstIncompleteStep = chain.steps.find(
            (candidate) => candidate.status !== "complete",
          );
          const actionableStepId =
            chain.currentStepId ?? firstIncompleteStep?.id;
          const hasConsistentCurrentStep =
            chain.currentStepId === undefined ||
            chain.currentStepId === firstIncompleteStep?.id;
          const firstIncompleteIndex = chain.steps.findIndex(
            (candidate) => candidate.status !== "complete",
          );
          const hasCompletedSuccessor =
            firstIncompleteIndex >= 0 &&
            chain.steps
              .slice(firstIncompleteIndex + 1)
              .some((candidate) => candidate.status === "complete");
          return (
          <Card
            key={chain.id}
            data-chain-id={chain.id}
            className={resolveServiceSlotClassName(appearance, "item")}
          >
            <CardContent
              className={resolveServiceSlotClassName(
                appearance,
                "content",
                "grid gap-3",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <strong
                  className={resolveServiceSlotClassName(
                    appearance,
                    "heading",
                  )}
                >
                  {chain.title}
                </strong>
                <Badge
                  variant="outline"
                  className={resolveServiceSlotClassName(
                    appearance,
                    "status",
                  )}
                >
                  {chain.status}
                </Badge>
              </div>
              <ol className="grid gap-2">
                {chain.steps.map((step, stepIndex) => {
                  const predecessor =
                    stepIndex > 0 ? chain.steps[stepIndex - 1] : undefined;
                  const predecessorsComplete = chain.steps
                    .slice(0, stepIndex)
                    .every((candidate) => candidate.status === "complete");
                  return (
                  <li
                    key={step.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-l pl-3"
                    data-step-status={step.status}
                  >
                    <span>
                      <strong>{step.label}</strong>
                      <span
                        className={resolveServiceSlotClassName(
                          appearance,
                          "metadata",
                          "block text-sm text-muted-foreground",
                        )}
                      >
                        {step.actorLabel}
                      </span>
                    </span>
                    <Badge variant="secondary">{step.status}</Badge>
                    {canAdvance &&
                    hasConsistentCurrentStep &&
                    !hasCompletedSuccessor &&
                    predecessorsComplete &&
                    step.status === "pending" &&
                    step.id === actionableStepId ? (
                      <Button
                        type="button"
                        data-action="advance"
                        className={resolveServiceSlotClassName(
                          appearance,
                          "actions",
                        )}
                        onClick={() =>
                          actions?.custom?.advance?.({
                            chainId: chain.id,
                            stepId: step.id,
                            decision: "approve",
                            expectedChainStatus: chain.status,
                            expectedStepStatus: step.status,
                            expectedPredecessorStepId: predecessor?.id,
                            expectedPredecessorStatus: predecessor?.status,
                          })
                        }
                      >
                        {labels.advance ?? "Advance"}
                      </Button>
                    ) : null}
                  </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>
          );
        })}
      </section>
    </BusinessSurface>
  );
}

export const approvalChainViewDescriptor =
  defineEnterpriseServiceDescriptor<ApprovalChainViewActions>({
  name: "ApprovalChainView",
  description:
    "Ordered approval chains that preserve the expected chain and step state.",
  capabilities: ["approval-chain", "ordered-steps", "expected-state"],
  actions: ["advance"],
  requiredInputs: ["chains"],
  variants: ["timeline", "compact"],
  baseComponents: ["Card", "Badge", "Button"],
  useWhen: "A supplied approval sequence needs visible actors and progression.",
  avoidWhen: "Step order, actor, or expected state is not supplied.",
  });
