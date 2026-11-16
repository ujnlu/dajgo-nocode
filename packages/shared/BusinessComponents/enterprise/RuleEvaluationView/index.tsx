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

export interface ServiceRuleEvaluation {
  readonly id: string;
  readonly ruleLabel: string;
  readonly inputLabel: string;
  readonly result: string;
  readonly status: string;
  readonly explanation?: string;
}
export interface RuleEvaluationViewActions {
  readonly requestReevaluation: {
    readonly evaluationId: string;
    readonly expectedResult: string;
    readonly expectedStatus: string;
  };
}
export type RuleEvaluationViewVariant = "cards" | "audit";
export interface RuleEvaluationViewProps
  extends EnterpriseServiceBaseProps<
    RuleEvaluationViewActions,
    RuleEvaluationViewVariant
  > {
  readonly evaluations: readonly ServiceRuleEvaluation[];
}

export function RuleEvaluationView({
  evaluations,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: RuleEvaluationViewProps) {
  const safeEvaluations = snapshotReadyServiceFacts(
    state,
    evaluations,
    [],
  );
  const canRequest =
    permissions.actions?.requestReevaluation === true &&
    actions?.custom?.requestReevaluation !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Rule evaluations"}>
      <section
        data-view="RuleEvaluationView"
        data-enterprise-task="rule-evaluation"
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
        {safeEvaluations.map((evaluation) => (
          <Card
            key={evaluation.id}
            data-evaluation-id={evaluation.id}
            className={resolveServiceSlotClassName(appearance, "item")}
          >
            <CardContent
              className={resolveServiceSlotClassName(
                appearance,
                "content",
                "grid gap-3",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong
                  className={resolveServiceSlotClassName(
                    appearance,
                    "heading",
                  )}
                >
                  {evaluation.ruleLabel}
                </strong>
                <Badge
                  variant="outline"
                  className={resolveServiceSlotClassName(
                    appearance,
                    "status",
                  )}
                >
                  {evaluation.status}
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
                  <dt>{labels.input ?? "Input"}</dt>
                  <dd>{evaluation.inputLabel}</dd>
                </div>
                <div>
                  <dt>{labels.result ?? "Result"}</dt>
                  <dd>{evaluation.result}</dd>
                </div>
              </dl>
              {evaluation.explanation ? <p>{evaluation.explanation}</p> : null}
              {canRequest ? (
                <Button
                  type="button"
                  data-action="request-reevaluation"
                  className={resolveServiceSlotClassName(
                    appearance,
                    "actions",
                  )}
                  onClick={() =>
                    actions?.custom?.requestReevaluation?.({
                      evaluationId: evaluation.id,
                      expectedResult: evaluation.result,
                      expectedStatus: evaluation.status,
                    })
                  }
                >
                  {labels.retry ?? "Request reevaluation"}
                </Button>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </section>
    </BusinessSurface>
  );
}

export const ruleEvaluationViewDescriptor =
  defineEnterpriseServiceDescriptor<RuleEvaluationViewActions>({
    name: "RuleEvaluationView",
    description:
      "Supplied rule inputs, results, and explanations with a reevaluation intent.",
    capabilities: ["rule-audit", "supplied-result", "reevaluation-intent"],
    actions: ["requestReevaluation"],
    requiredInputs: ["evaluations"],
    variants: ["cards", "audit"],
    baseComponents: ["Card", "Badge", "Button"],
    useWhen: "A host-provided rule result needs review or reevaluation.",
    avoidWhen: "The view would calculate or reinterpret the rule result.",
  });
