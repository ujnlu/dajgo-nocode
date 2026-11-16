import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Item, ItemContent, ItemGroup } from "@/components/ui/item";
import { businessSlotClassName } from "../shared/businessAppearance";
import type { OperationalComponentDescriptor } from "./descriptor";
import { OperationalActionButtons, OperationalFrame } from "./OperationalFrame";
import { createOperationalTimelineModel } from "./OperationalTimelineModel";
import { operationalRecipes } from "./operations-recipes";
import type { OperationalActionId, OperationalTimelineViewProps } from "./types";

export function OperationalTimelineView<TAction extends OperationalActionId>({
  descriptor,
  props,
}: {
  readonly descriptor: OperationalComponentDescriptor<TAction>;
  readonly props: OperationalTimelineViewProps<TAction>;
}) {
  const model = createOperationalTimelineModel(props.events);
  const variant = props.appearance?.variant ?? "stream";
  return (
    <OperationalFrame
      descriptor={descriptor}
      state={props.state}
      labels={props.labels}
      appearance={props.appearance}
    >
      <ItemGroup
        data-operational-timeline
        data-layout={variant}
        className={businessSlotClassName(
          props.appearance,
          "collection",
          variant === "compact"
            ? operationalRecipes.timelineCompact
            : operationalRecipes.timelineStream,
        )}
      >
        {model.events.map((event) => (
          <Item key={event.id} data-event-id={event.id}>
            <ItemContent>
            <Card>
              <CardContent className={operationalRecipes.item}>
                <div className={operationalRecipes.heading}>
                  <strong>{event.title}</strong>
                  <Badge variant="outline">{event.status}</Badge>
                </div>
                <time dateTime={event.occurredAt}>{event.occurredAt}</time>
                {event.description ? <p>{event.description}</p> : null}
                <OperationalActionButtons
                  descriptor={descriptor}
                  permissions={props.permissions}
                  actions={props.actions}
                  facts={{
                    itemId: event.id,
                    expectedState: event.status,
                  }}
                  appearance={props.appearance}
                />
              </CardContent>
            </Card>
            </ItemContent>
          </Item>
        ))}
      </ItemGroup>
    </OperationalFrame>
  );
}

