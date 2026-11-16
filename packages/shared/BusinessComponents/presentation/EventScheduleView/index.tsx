import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type {
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
  BusinessPermissions,
} from "../../contracts";
import { businessSlotClassName } from "../../shared/businessAppearance";
import {
  PresentationCollection,
  type PresentationCollectionSlot,
  type PresentationSlots,
} from "../PresentationCollection";
import {
  definePresentationDescriptor,
  presentationDataStates,
  presentationRecipes,
  presentationVariantRecipes,
  resolvePresentationMobileCollectionClassName,
} from "../presentation-recipes";

export interface EventScheduleItem {
  readonly id: string;
  readonly title: string;
  readonly start: string;
  readonly end?: string;
  readonly status: string;
  readonly description?: string;
}

interface EventScheduleActions {
  readonly select: EventScheduleItem;
}

export type EventScheduleViewSlot =
  | PresentationCollectionSlot
  | "schedule"
  | "event"
  | "time"
  | "status"
  | "description"
  | "action";
export type EventScheduleViewAppearance = BusinessAppearance<
  "agenda" | "cards",
  EventScheduleViewSlot
>;
export interface EventScheduleViewProps {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly items: readonly EventScheduleItem[];
  readonly permissions: BusinessPermissions<EventScheduleActions>;
  readonly selectedId?: string;
  readonly onSelect?: (item: EventScheduleItem) => void;
  readonly appearance?: EventScheduleViewAppearance;
  readonly slots?: PresentationSlots;
}

function eventTimestamp(item: EventScheduleItem): number {
  const timestamp = Date.parse(item.start);
  return Number.isNaN(timestamp) ? Number.POSITIVE_INFINITY : timestamp;
}

export function EventScheduleView({
  state,
  labels,
  items,
  permissions,
  selectedId,
  onSelect,
  appearance,
  slots,
}: EventScheduleViewProps) {
  const canSelect =
    permissions.actions?.select === true && onSelect !== undefined;
  const variant = appearance?.variant ?? "agenda";
  const orderedItems = [...items].sort(
    (left, right) =>
      eventTimestamp(left) - eventTimestamp(right) ||
      left.id.localeCompare(right.id),
  );

  return (
    <PresentationCollection
      name="EventScheduleView"
      marker="event-schedule"
      state={state}
      labels={labels}
      appearance={appearance}
      slots={slots}
    >
      <ol
        className={businessSlotClassName(
          appearance,
          "schedule",
          [
            presentationVariantRecipes.event[variant],
            resolvePresentationMobileCollectionClassName(appearance),
          ]
            .filter(Boolean)
            .join(" "),
        )}
      >
        {orderedItems.map((item) => (
          <li key={item.id} data-event-id={item.id}>
            <Card
              data-selected={selectedId === item.id || undefined}
              className={businessSlotClassName(appearance, "event")}
            >
              <CardContent className={presentationRecipes.scheduleItem}>
                <div className={businessSlotClassName(appearance, "time")}>
                  <time dateTime={item.start}>{item.start}</time>
                  {item.end ? <time dateTime={item.end}>{item.end}</time> : null}
                </div>
                <div className={presentationRecipes.cardContent}>
                  <strong>{item.title}</strong>
                  {item.description ? (
                    <p
                      className={businessSlotClassName(
                        appearance,
                        "description",
                      )}
                    >
                      {item.description}
                    </p>
                  ) : null}
                  <Badge
                    variant="outline"
                    className={businessSlotClassName(appearance, "status")}
                  >
                    {item.status}
                  </Badge>
                </div>
                {canSelect && onSelect ? (
                  <Button
                    type="button"
                    variant="outline"
                    data-action="select"
                    aria-pressed={selectedId === item.id}
                    className={businessSlotClassName(appearance, "action")}
                    onClick={() => onSelect(item)}
                  >
                    {labels.select ?? "Select"}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          </li>
        ))}
      </ol>
    </PresentationCollection>
  );
}

export const eventScheduleViewDescriptor = definePresentationDescriptor({
  name: "EventScheduleView",
  category: "presentation",
  description: "Chronologically ordered agenda entries with status and selection.",
  capabilities: ["agenda", "temporal-ordering", "event-selection"],
  industryTags: ["cross-industry"],
  useWhen: ["A finite agenda should be read in chronological order."],
  avoidWhen: ["Users need calendar navigation or resource scheduling."],
  variants: ["agenda", "cards"],
  baseComponents: ["Card", "Badge", "Button"],
  sharedComponents: ["BusinessSurface"],
  actions: ["select"],
  states: presentationDataStates,
  responsive: ["agenda rows stack time, content, and action"],
  copyRoot: "presentation/EventScheduleView",
  example: "examples/presentation/EventScheduleView.tsx",
});
