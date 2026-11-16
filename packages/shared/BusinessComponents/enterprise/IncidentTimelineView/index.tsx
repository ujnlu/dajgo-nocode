import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseServiceDescriptor,
  type EnterpriseServiceBaseProps,
  resolveServiceAppearanceClassName,
  resolveServiceSlotClassName,
  resolveServiceVariantClassName,
  sortDeclaredChronology,
} from "../shared/serviceModels";

export interface IncidentEvent {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly occurredAt: string;
  readonly description?: string;
}
export interface IncidentTimelineViewActions {
  readonly selectEvent: {
    readonly eventId: string;
    readonly occurredAt: string;
  };
}
export type IncidentTimelineViewVariant = "timeline" | "compact";
export interface IncidentTimelineViewProps
  extends EnterpriseServiceBaseProps<
    IncidentTimelineViewActions,
    IncidentTimelineViewVariant
  > {
  readonly events: readonly IncidentEvent[];
}

export function IncidentTimelineView({
  events,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: IncidentTimelineViewProps) {
  const ordered =
    state.status === "ready" ? sortDeclaredChronology(events) : [];
  const canSelect =
    permissions.actions?.selectEvent === true &&
    actions?.custom?.selectEvent !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Incident timeline"}>
      <section
        data-view="IncidentTimelineView"
        data-enterprise-task="incident-chronology"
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
        <ol
          className={resolveServiceSlotClassName(
            appearance,
            "content",
            "grid gap-4",
          )}
        >
          {ordered.map((event) => (
            <li
              key={event.id}
              data-event-id={event.id}
              className={resolveServiceSlotClassName(
                appearance,
                "item",
                "grid gap-2 border-l pl-4",
              )}
            >
              <time
                dateTime={event.occurredAt}
                className={resolveServiceSlotClassName(appearance, "metadata")}
              >
                {event.occurredAt}
              </time>
              <div className="flex items-center justify-between gap-2">
                <strong
                  className={resolveServiceSlotClassName(
                    appearance,
                    "heading",
                  )}
                >
                  {event.title}
                </strong>
                <Badge
                  variant="outline"
                  className={resolveServiceSlotClassName(
                    appearance,
                    "status",
                  )}
                >
                  {event.status}
                </Badge>
              </div>
              {event.description ? <p>{event.description}</p> : null}
              {canSelect ? (
                <Button
                  type="button"
                  variant="outline"
                  data-action="select-event"
                  className={resolveServiceSlotClassName(
                    appearance,
                    "actions",
                  )}
                  onClick={() =>
                    actions?.custom?.selectEvent?.({
                      eventId: event.id,
                      occurredAt: event.occurredAt,
                    })
                  }
                >
                  {labels.open ?? "Open event"}
                </Button>
              ) : null}
            </li>
          ))}
        </ol>
      </section>
    </BusinessSurface>
  );
}

export const incidentTimelineViewDescriptor =
  defineEnterpriseServiceDescriptor<IncidentTimelineViewActions>({
    name: "IncidentTimelineView",
    description: "Chronologically ordered supplied incident events.",
    capabilities: ["incident-chronology", "event-status", "event-selection"],
    actions: ["selectEvent"],
    requiredInputs: ["events"],
    variants: ["timeline", "compact"],
    baseComponents: ["Badge", "Button"],
    useWhen: "Supplied incident events need temporal review.",
    avoidWhen: "Event timestamps are absent or invalid.",
  });
