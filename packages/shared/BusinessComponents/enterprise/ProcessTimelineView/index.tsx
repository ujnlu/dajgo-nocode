import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  type DeclaredChronologyItem,
  defineEnterpriseServiceDescriptor,
  type EnterpriseServiceBaseProps,
  resolveServiceAppearanceClassName,
  resolveServiceSlotClassName,
  resolveServiceVariantClassName,
  sortDeclaredChronology,
} from "../shared/serviceModels";

export interface ProcessTimelineEvent extends DeclaredChronologyItem {
  readonly processId: string;
  readonly title: string;
  readonly status: string;
  readonly description?: string;
}
export interface ProcessTimelineViewActions {
  readonly selectStep: {
    readonly processId: string;
    readonly eventId: string;
    readonly occurredAt: string;
  };
}
export type ProcessTimelineViewVariant = "timeline" | "compact";
export interface ProcessTimelineViewProps
  extends EnterpriseServiceBaseProps<
    ProcessTimelineViewActions,
    ProcessTimelineViewVariant
  > {
  readonly events: readonly ProcessTimelineEvent[];
}

export function ProcessTimelineView({
  events,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: ProcessTimelineViewProps) {
  const chronology =
    state.status === "ready" ? sortDeclaredChronology(events) : [];
  const canSelect =
    permissions.actions?.selectStep === true &&
    actions?.custom?.selectStep !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Process timeline"}>
      <section
        data-view="ProcessTimelineView"
        data-enterprise-task="process-timeline"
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
            "grid gap-3 border-l pl-4",
          )}
        >
          {chronology.map((event) => (
            <li
              key={event.id}
              data-process-event-id={event.id}
              className={resolveServiceSlotClassName(appearance, "item")}
            >
              <div className="flex flex-wrap items-center gap-2">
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
              <time
                dateTime={event.occurredAt}
                className={resolveServiceSlotClassName(appearance, "metadata")}
              >
                {event.occurredAt}
              </time>
              {event.description ? <p>{event.description}</p> : null}
              {canSelect ? (
                <Button
                  type="button"
                  variant="ghost"
                  data-action="select-step"
                  className={resolveServiceSlotClassName(
                    appearance,
                    "actions",
                  )}
                  onClick={() =>
                    actions?.custom?.selectStep?.({
                      processId: event.processId,
                      eventId: event.id,
                      occurredAt: event.occurredAt,
                    })
                  }
                >
                  {labels.select ?? "Select step"}
                </Button>
              ) : null}
            </li>
          ))}
        </ol>
      </section>
    </BusinessSurface>
  );
}

export const processTimelineViewDescriptor =
  defineEnterpriseServiceDescriptor<ProcessTimelineViewActions>({
    name: "ProcessTimelineView",
    description:
      "A validated chronological process history built only from supplied events.",
    capabilities: ["process-history", "chronology", "event-selection"],
    actions: ["selectStep"],
    requiredInputs: ["events"],
    variants: ["timeline", "compact"],
    baseComponents: ["Badge", "Button"],
    useWhen: "A process history has explicit event identities and timestamps.",
    avoidWhen: "Chronology would need to be guessed from array position.",
  });
