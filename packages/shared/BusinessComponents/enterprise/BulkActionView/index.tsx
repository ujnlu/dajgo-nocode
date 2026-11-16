import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  defineAnalyticsGovernanceDescriptor,
  hasCompleteAnalyticsAuthority,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface BulkActionRecord { readonly id: string; readonly status: string }
export interface DeclaredBulkAction { readonly id: string; readonly label: string }
export interface BulkActionViewActions {
  readonly executeBulkAction: {
    readonly actionId: string;
    readonly recordIds: readonly string[];
    readonly expectedStatuses: Readonly<Record<string, string>>;
  };
}
export type BulkActionViewVariant = "action-console" | "selection-toolbar";
export interface BulkActionViewProps
  extends AnalyticsGovernanceBaseProps<BulkActionViewActions, BulkActionViewVariant> {
  readonly availableActions: readonly DeclaredBulkAction[];
  readonly records: readonly BulkActionRecord[];
}

export function BulkActionView({
  availableActions, records, state, labels, permissions, actions, appearance,
}: BulkActionViewProps) {
  const canExecute = hasCompleteAnalyticsAuthority(
    availableActions.map(({ id }) => id),
    records.map(({ id }) => id),
    records.map(({ status }) => status),
  ) &&
    permissions.actions?.executeBulkAction === true &&
    actions?.custom?.executeBulkAction !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Bulk actions"}>
      <section data-view="BulkActionView"
        className={resolveAnalyticsAppearanceClassName(appearance, "grid gap-4 border-t-4 border-primary")}>
        <div className="flex flex-wrap gap-2">{records.map((record) =>
          <Badge key={record.id} variant="outline">{record.id}: {record.status}</Badge>)}</div>
        {canExecute ? <div className="flex flex-wrap gap-2">{availableActions.map((action) =>
          <Button key={action.id} data-action="execute-bulk-action" onClick={() =>
            actions?.custom?.executeBulkAction?.({
              actionId: action.id,
              recordIds: records.map(({ id }) => id),
              expectedStatuses: Object.fromEntries(records.map(({ id, status }) => [id, status])),
            })
          }>{action.label}</Button>)}</div> : null}
      </section>
    </BusinessSurface>
  );
}

export const bulkActionViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "BulkActionView",
  description: "Invokes declared bulk actions with every selected record status.",
  capabilities: ["bulk-actions", "expected-statuses", "selection-identity"],
  actions: ["executeBulkAction"],
  variants: ["action-console", "selection-toolbar"],
  baseComponents: ["Badge", "Button"],
  useWhen: "The host supplies actions and current status facts for a selection.",
  avoidWhen: "Action authority or status would be inferred in the browser.",
});
