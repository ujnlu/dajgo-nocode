import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseSalesDescriptor,
  type EnterpriseSalesBaseProps,
  hasValidSalesFacts,
  resolveSalesAppearanceClassName,
  resolveSalesSlotClassName,
} from "../shared/salesModels";

export interface ActivityLogEntry {
  readonly id: string;
  readonly title: string;
  readonly occurredAt: string;
  readonly type: string;
  readonly actorLabel?: string;
  readonly summary?: string;
}
export interface ActivityLogViewActions {
  readonly openActivity: { readonly activityId: string };
}
export type ActivityLogViewVariant = "log" | "compact";
export interface ActivityLogViewProps
  extends EnterpriseSalesBaseProps<
    ActivityLogViewActions,
    ActivityLogViewVariant
  > {
  readonly entries: readonly ActivityLogEntry[];
}

export function ActivityLogView({
  entries,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: ActivityLogViewProps) {
  const canOpen =
    permissions.actions?.openActivity === true &&
    actions?.custom?.openActivity !== undefined;
  const variant = appearance?.variant ?? "log";
  return (
    <BusinessSurface state={state} title={labels.title ?? "Activity log"}>
      <section
        data-view="ActivityLogView"
        data-enterprise-task="activity-history"
        data-layout={variant}
        className={resolveSalesAppearanceClassName(appearance)}
      >
        <ol
          className={resolveSalesSlotClassName(
            appearance,
            "content",
            variant === "compact" ? "grid gap-2" : "divide-y",
          )}
        >
          {entries.map((entry) => (
            <li
              key={entry.id}
              data-activity-id={entry.id}
              className={resolveSalesSlotClassName(
                appearance,
                "item",
                variant === "compact"
                  ? "flex items-center justify-between gap-2"
                  : "grid gap-2 py-3 md:grid-cols-[auto_1fr_auto]",
              )}
            >
              <time
                dateTime={entry.occurredAt}
                className={resolveSalesSlotClassName(appearance, "metadata")}
              >
                {entry.occurredAt}
              </time>
              <div>
                <strong
                  className={resolveSalesSlotClassName(appearance, "heading")}
                >
                  {entry.title}
                </strong>
                {entry.summary ? <p>{entry.summary}</p> : null}
                {entry.actorLabel ? <span>{entry.actorLabel}</span> : null}
              </div>
              <div className="flex items-center gap-2">
                <Badge
                  variant="outline"
                  className={resolveSalesSlotClassName(appearance, "status")}
                >
                  {entry.type}
                </Badge>
                {canOpen &&
                hasValidSalesFacts(
                  entry.id,
                  entry.title,
                  entry.type,
                  entry.occurredAt,
                ) ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-action="open-activity"
                    className={resolveSalesSlotClassName(
                      appearance,
                      "actions",
                    )}
                    onClick={() =>
                      actions?.custom?.openActivity?.({
                        activityId: entry.id,
                      })
                    }
                  >
                    {labels.open ?? "Open"}
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </BusinessSurface>
  );
}

export const activityLogViewDescriptor = defineEnterpriseSalesDescriptor({
  name: "ActivityLogView",
  description: "Immutable supplied activity history with explicit open intent.",
  capabilities: ["activity-history", "chronology", "activity-open"],
  actions: ["openActivity"],
  requiredInputs: ["state", "labels", "permissions", "entries"],
  variants: ["log", "compact"],
  baseComponents: ["Badge", "Button"],
  useWhen: "Operators inspect supplied customer or sales activity history.",
  avoidWhen: "Users need to author a new activity.",
});
