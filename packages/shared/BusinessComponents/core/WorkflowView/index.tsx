import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  BusinessAppearance,
  BusinessComponentProps,
  BusinessFieldMap,
  BusinessRecord,
} from "../../contracts";
import { BusinessSurface } from "../../shared";
import {
  coreDataStates,
  coreRecipes,
  coreRecords,
  defineCoreDescriptor,
  formatCoreValue,
  resolveCoreAppearanceClassName,
} from "../shared";

export interface WorkflowFields extends BusinessFieldMap {
  readonly status: string;
}
export interface WorkflowStep {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
}
export interface WorkflowTransition {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label: string;
}
export interface WorkflowTransitionPayload {
  readonly transitionId: string;
  readonly recordId: string;
  readonly from: string;
  readonly to: string;
}
export interface WorkflowActionPayloads {
  readonly transition: WorkflowTransitionPayload;
}
export type WorkflowViewSlot = "root" | "steps" | "step" | "current" | "actions";
export type WorkflowViewAppearance = BusinessAppearance<
  "stepper" | "compact" | "vertical",
  WorkflowViewSlot
>;
export interface WorkflowViewProps
  extends BusinessComponentProps<
    BusinessRecord,
    WorkflowFields,
    "stepper" | "compact" | "vertical",
    WorkflowViewSlot,
    WorkflowActionPayloads
  > {
  readonly steps: readonly WorkflowStep[];
  readonly transitions: readonly WorkflowTransition[];
  readonly appearance?: WorkflowViewAppearance;
}

export function WorkflowView({
  records: suppliedRecords,
  fields,
  actions,
  permissions,
  state,
  labels,
  steps,
  transitions,
  appearance,
}: WorkflowViewProps) {
  const records = coreRecords(suppliedRecords);
  const record = records[0];
  const current = record
    ? formatCoreValue(record.values[fields.status])
    : "";
  const available = transitions.filter(
    (transition) => transition.from === current,
  );
  const variant = appearance?.variant ?? "stepper";
  const stepsClassName =
    variant === "compact"
      ? coreRecipes.compactStack
      : variant === "vertical"
        ? `${coreRecipes.stack} border-s`
        : `${coreRecipes.stack} sm:grid sm:grid-cols-[repeat(auto-fit,minmax(8rem,1fr))]`;

  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? "Workflow"}
      description={
        state.status === "ready" && record
          ? formatCoreValue(record.values[fields.title])
          : labels.description
      }
      appearance={{
        variant: "panel",
        classNames: { root: resolveCoreAppearanceClassName(appearance) },
      }}
    >
      <ol
        data-view="WorkflowView"
        data-variant={variant}
        data-layout={variant}
        className={appearance?.classNames?.steps ?? stepsClassName}
      >
        {steps.map((step) => (
          <li
            key={step.id}
            data-step-id={step.id}
            data-current={step.id === current || undefined}
            className={appearance?.classNames?.step ?? coreRecipes.row}
          >
            <span>
              <strong>{step.label}</strong>
              {step.description ? <small>{step.description}</small> : null}
            </span>
            {step.id === current ? <Badge>{labels.current ?? "Current"}</Badge> : null}
          </li>
        ))}
      </ol>
      {record && available.length > 0 ? (
        <div className={appearance?.classNames?.actions ?? coreRecipes.actions}>
          {available.map((transition) =>
            permissions.actions?.transition &&
            actions?.custom?.transition ? (
              <Button
                key={transition.id}
                type="button"
                data-action="transition"
                onClick={() =>
                  actions.custom?.transition?.({
                    transitionId: transition.id,
                    recordId: record.id,
                    from: transition.from,
                    to: transition.to,
                  })
                }
              >
                {transition.label}
              </Button>
            ) : null,
          )}
        </div>
      ) : null}
    </BusinessSurface>
  );
}

export const workflowViewDescriptor = defineCoreDescriptor({
  name: "WorkflowView",
  category: "core",
  description: "Single-record workflow stepper with validated transition callbacks.",
  capabilities: ["workflow-status", "workflow-transition", "progress-context"],
  industryTags: ["cross-industry"],
  useWhen: ["A user must understand and advance one record through a workflow."],
  avoidWhen: ["Users need to compare many records across lanes."],
  variants: ["stepper", "compact", "vertical"],
  baseComponents: ["Badge", "Button", "Card"],
  sharedComponents: ["BusinessSurface"],
  actions: ["transition"],
  states: coreDataStates,
  responsive: ["stepper changes to vertical stack"],
  copyRoot: "core/WorkflowView",
  example: "examples/core/WorkflowView.tsx",
});
