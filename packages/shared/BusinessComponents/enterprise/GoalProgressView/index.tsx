import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseSalesDescriptor,
  type EnterpriseSalesBaseProps,
  formatFiniteSalesNumber,
  hasValidSalesFacts,
  resolveSalesAppearanceClassName,
  resolveSalesSlotClassName,
} from "../shared/salesModels";

export interface SalesGoal {
  readonly id: string;
  readonly label: string;
  readonly status: string;
  readonly suppliedCurrent: number;
  readonly suppliedTarget: number;
  readonly suppliedPercent?: number;
}
export interface GoalProgressViewActions {
  readonly openGoal: { readonly goalId: string };
}
export type GoalProgressViewVariant = "progress" | "compact";
export interface GoalProgressViewProps
  extends EnterpriseSalesBaseProps<
    GoalProgressViewActions,
    GoalProgressViewVariant
  > {
  readonly goals: readonly SalesGoal[];
}

export function GoalProgressView({
  goals,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: GoalProgressViewProps) {
  const canOpen =
    permissions.actions?.openGoal === true &&
    actions?.custom?.openGoal !== undefined;
  const variant = appearance?.variant ?? "progress";
  return (
    <BusinessSurface state={state} title={labels.title ?? "Goal progress"}>
      <section
        data-view="GoalProgressView"
        data-enterprise-task="supplied-goal-progress"
        data-layout={variant}
        className={resolveSalesAppearanceClassName(appearance)}
      >
        <ul
          className={resolveSalesSlotClassName(
            appearance,
            "content",
            "flex flex-col gap-4",
          )}
        >
          {goals.map((goal) => (
            <li
              key={goal.id}
              data-goal-id={goal.id}
              className={resolveSalesSlotClassName(
                appearance,
                "item",
                "grid gap-2",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <strong
                  className={resolveSalesSlotClassName(appearance, "heading")}
                >
                  {goal.label}
                </strong>
                <Badge
                  variant="outline"
                  className={resolveSalesSlotClassName(appearance, "status")}
                >
                  {goal.status}
                </Badge>
              </div>
              <span
                className={resolveSalesSlotClassName(appearance, "metadata")}
              >
                {formatFiniteSalesNumber(goal.suppliedCurrent)} /{" "}
                {formatFiniteSalesNumber(goal.suppliedTarget)}
              </span>
              {goal.suppliedPercent === undefined ||
              !Number.isFinite(goal.suppliedPercent) ||
              variant === "compact" ? null : (
                <Progress
                  value={goal.suppliedPercent}
                  aria-label={`${goal.label}: ${goal.suppliedPercent}%`}
                  data-supplied-percent={goal.suppliedPercent}
                />
              )}
              {canOpen &&
              hasValidSalesFacts(goal.id, goal.label, goal.status) &&
              Number.isFinite(goal.suppliedCurrent) &&
              goal.suppliedCurrent >= 0 &&
              Number.isFinite(goal.suppliedTarget) &&
              goal.suppliedTarget >= 0 &&
              (goal.suppliedPercent === undefined ||
                (Number.isFinite(goal.suppliedPercent) &&
                  goal.suppliedPercent >= 0 &&
                  goal.suppliedPercent <= 100)) ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-action="open-goal"
                  className={resolveSalesSlotClassName(
                    appearance,
                    "actions",
                  )}
                  onClick={() =>
                    actions?.custom?.openGoal?.({ goalId: goal.id })
                  }
                >
                  {labels.open ?? "Open goal"}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </BusinessSurface>
  );
}

export const goalProgressViewDescriptor =
  defineEnterpriseSalesDescriptor({
    name: "GoalProgressView",
    description: "Supplied current, target, and progress facts for sales goals.",
    capabilities: ["goal-progress", "supplied-target", "goal-open"],
    actions: ["openGoal"],
    requiredInputs: ["state", "labels", "permissions", "goals"],
    variants: ["progress", "compact"],
    baseComponents: ["Progress", "Badge", "Button"],
    useWhen: "Precomputed goal progress needs review.",
    avoidWhen: "Percent or target would need authoritative client calculation.",
  });
