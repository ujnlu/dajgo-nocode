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

export interface AvailableStateTransition {
  readonly id: string;
  readonly label: string;
  readonly fromState: string;
  readonly targetState: string;
}
export interface StatefulServiceRecord {
  readonly id: string;
  readonly title: string;
  readonly state: string;
  readonly transitions: readonly AvailableStateTransition[];
}
export interface StateTransitionViewActions {
  readonly transition: {
    readonly recordId: string;
    readonly transitionId: string;
    readonly fromState: string;
    readonly targetState: string;
    readonly expectedState: string;
  };
}
export type StateTransitionViewVariant = "cards" | "compact";
export interface StateTransitionViewProps
  extends EnterpriseServiceBaseProps<
    StateTransitionViewActions,
    StateTransitionViewVariant
  > {
  readonly records: readonly StatefulServiceRecord[];
}

export function StateTransitionView({
  records,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: StateTransitionViewProps) {
  const safeRecords = snapshotReadyServiceFacts(state, records, []);
  const canTransition =
    permissions.actions?.transition === true &&
    actions?.custom?.transition !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "State transitions"}>
      <section
        data-view="StateTransitionView"
        data-enterprise-task="state-transition"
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
        {safeRecords.map((record) => (
          <Card
            key={record.id}
            data-record-id={record.id}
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
                  {record.title}
                </strong>
                <Badge
                  className={resolveServiceSlotClassName(appearance, "status")}
                >
                  {record.state}
                </Badge>
              </div>
              <div
                className={resolveServiceSlotClassName(
                  appearance,
                  "metadata",
                  "flex flex-wrap gap-2",
                )}
              >
                {record.transitions
                  .filter((transition) => transition.fromState === record.state)
                  .map((transition) =>
                    canTransition ? (
                      <Button
                        key={transition.id}
                        type="button"
                        variant="outline"
                        data-action="transition"
                        className={resolveServiceSlotClassName(
                          appearance,
                          "actions",
                        )}
                        onClick={() =>
                          actions?.custom?.transition?.({
                            recordId: record.id,
                            transitionId: transition.id,
                            fromState: transition.fromState,
                            targetState: transition.targetState,
                            expectedState: record.state,
                          })
                        }
                      >
                        {transition.label}: {transition.fromState} →{" "}
                        {transition.targetState}
                      </Button>
                    ) : (
                      <span key={transition.id}>
                        {transition.label}: {transition.fromState} →{" "}
                        {transition.targetState}
                      </span>
                    ),
                  )}
              </div>
            </CardContent>
          </Card>
        ))}
      </section>
    </BusinessSurface>
  );
}

export const stateTransitionViewDescriptor =
  defineEnterpriseServiceDescriptor<StateTransitionViewActions>({
    name: "StateTransitionView",
    description:
      "Available record transitions with explicit source, target, and expected state.",
    capabilities: ["state-machine", "available-transitions", "expected-state"],
    actions: ["transition"],
    requiredInputs: ["records"],
    variants: ["cards", "compact"],
    baseComponents: ["Card", "Badge", "Button"],
    useWhen: "Records expose host-authorized transitions from supplied state.",
    avoidWhen: "Transition availability or target state would be inferred.",
  });
