import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  defineAnalyticsGovernanceDescriptor,
  hasCompleteAnalyticsAuthority,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface DeclaredQuickAction { readonly id: string; readonly label: string }
export interface QuickActionBarViewActions {
  readonly invokeAction: {
    readonly recordId: string;
    readonly actionId: string;
    readonly expectedRevision: string;
  };
}
export type QuickActionBarViewVariant = "action-bar" | "button-cluster";
export interface QuickActionBarViewProps
  extends AnalyticsGovernanceBaseProps<QuickActionBarViewActions, QuickActionBarViewVariant> {
  readonly recordId: string;
  readonly expectedRevision: string;
  readonly availableActions: readonly DeclaredQuickAction[];
}

export function QuickActionBarView({
  recordId, expectedRevision, availableActions, state, labels, permissions, actions, appearance,
}: QuickActionBarViewProps) {
  const canInvoke = hasCompleteAnalyticsAuthority(
    recordId,
    expectedRevision,
    availableActions.map(({ id }) => id),
  ) && permissions.actions?.invokeAction === true &&
    actions?.custom?.invokeAction !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Quick actions"}>
      <nav data-view="QuickActionBarView" aria-label={labels.title ?? "Quick actions"}
        className={resolveAnalyticsAppearanceClassName(appearance, "flex flex-wrap gap-2")}>
        {canInvoke ? availableActions.map((action) => <Button key={action.id}
          variant="outline" data-action="invoke-action" onClick={() =>
            actions?.custom?.invokeAction?.({ recordId, actionId: action.id, expectedRevision })
          }>{action.label}</Button>) : null}
      </nav>
    </BusinessSurface>
  );
}

export const quickActionBarViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "QuickActionBarView",
  description: "Shows only host-declared record actions and preserves revision authority.",
  capabilities: ["quick-actions", "declared-authority", "expected-revision"],
  actions: ["invokeAction"],
  variants: ["action-bar", "button-cluster"],
  baseComponents: ["Button"],
  useWhen: "The host supplies the actions authorized for a record.",
  avoidWhen: "Action availability would be inferred from presentation state.",
});
