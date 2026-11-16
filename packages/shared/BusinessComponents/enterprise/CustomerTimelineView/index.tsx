import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseSalesDescriptor,
  type EnterpriseSalesBaseProps,
  hasValidSalesFacts,
  resolveSalesAppearanceClassName,
  resolveSalesSlotClassName,
} from "../shared/salesModels";

export interface CustomerTimelineEvent {
  readonly id: string;
  readonly title: string;
  readonly occurredAt: string;
  readonly status: string;
  readonly description?: string;
  readonly actorLabel?: string;
}
export interface CustomerTimelineViewActions {
  readonly openEvent: {
    readonly customerId: string;
    readonly eventId: string;
  };
}
export type CustomerTimelineViewVariant = "stream" | "compact";
export interface CustomerTimelineViewProps
  extends EnterpriseSalesBaseProps<
    CustomerTimelineViewActions,
    CustomerTimelineViewVariant
  > {
  readonly customerId: string;
  readonly events: readonly CustomerTimelineEvent[];
}

export function CustomerTimelineView({
  customerId,
  events,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: CustomerTimelineViewProps) {
  const canOpen =
    permissions.actions?.openEvent === true &&
    actions?.custom?.openEvent !== undefined;
  const variant = appearance?.variant ?? "stream";
  return (
    <BusinessSurface state={state} title={labels.title ?? "Customer timeline"}>
      <section
        data-view="CustomerTimelineView"
        data-enterprise-task="customer-event-history"
        data-customer-id={customerId}
        data-layout={variant}
        className={resolveSalesAppearanceClassName(appearance)}
      >
        <ol
          className={resolveSalesSlotClassName(
            appearance,
            "content",
            variant === "compact"
              ? "divide-y"
              : "flex flex-col gap-3 border-s ps-4",
          )}
        >
          {events.map((event) => (
            <li
              key={event.id}
              data-event-id={event.id}
              className={resolveSalesSlotClassName(appearance, "item")}
            >
              <Card>
                <CardContent className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <strong
                      className={resolveSalesSlotClassName(
                        appearance,
                        "heading",
                      )}
                    >
                      {event.title}
                    </strong>
                    <Badge
                      variant="outline"
                      className={resolveSalesSlotClassName(
                        appearance,
                        "status",
                      )}
                    >
                      {event.status}
                    </Badge>
                  </div>
                  <time
                    dateTime={event.occurredAt}
                    className={resolveSalesSlotClassName(
                      appearance,
                      "metadata",
                    )}
                  >
                    {event.occurredAt}
                  </time>
                  {event.description ? <p>{event.description}</p> : null}
                  {event.actorLabel ? <span>{event.actorLabel}</span> : null}
                  {canOpen &&
                  hasValidSalesFacts(
                    customerId,
                    event.id,
                    event.title,
                    event.status,
                    event.occurredAt,
                  ) ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-action="open-event"
                      className={resolveSalesSlotClassName(
                        appearance,
                        "actions",
                      )}
                      onClick={() =>
                        actions?.custom?.openEvent?.({
                          customerId,
                          eventId: event.id,
                        })
                      }
                    >
                      {labels.open ?? "Open event"}
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          ))}
        </ol>
      </section>
    </BusinessSurface>
  );
}

export const customerTimelineViewDescriptor = defineEnterpriseSalesDescriptor({
  name: "CustomerTimelineView",
  description: "Customer-scoped supplied event history with explicit opening.",
  capabilities: ["customer-history", "event-open"],
  actions: ["openEvent"],
  requiredInputs: ["state", "labels", "permissions", "customerId", "events"],
  variants: ["stream", "compact"],
  baseComponents: ["Card", "Badge", "Button"],
  useWhen: "Operators need the supplied chronology for one customer.",
  avoidWhen: "Events are outside the current customer scope.",
});
