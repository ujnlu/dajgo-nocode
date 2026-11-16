import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Item, ItemContent, ItemGroup } from "@/components/ui/item";
import { businessSlotClassName } from "../shared/businessAppearance";
import type { OperationalComponentDescriptor } from "./descriptor";
import { OperationalActionButtons, OperationalFrame } from "./OperationalFrame";
import { createOperationalQueueModel } from "./OperationalQueueModel";
import { operationalRecipes } from "./operations-recipes";
import type { OperationalActionId, OperationalQueueViewProps } from "./types";

export function OperationalQueueView<TAction extends OperationalActionId>({
  descriptor,
  props,
}: {
  readonly descriptor: OperationalComponentDescriptor<TAction>;
  readonly props: OperationalQueueViewProps<TAction>;
}) {
  const model = createOperationalQueueModel(props.items);
  const variant = props.appearance?.variant ?? "inbox";
  return (
    <OperationalFrame
      descriptor={descriptor}
      state={props.state}
      labels={props.labels}
      appearance={props.appearance}
    >
      <ItemGroup
        data-operational-queue
        data-layout={variant}
        className={businessSlotClassName(
          props.appearance,
          "collection",
          variant === "board"
            ? operationalRecipes.queueBoard
            : operationalRecipes.queueInbox,
        )}
      >
        {model.items.map((item) => (
          <Item key={item.id} data-item-id={item.id}>
            <ItemContent>
            <Card className={businessSlotClassName(props.appearance, "item")}>
              <CardContent className={operationalRecipes.item}>
                <div className={operationalRecipes.heading}>
                  <strong>{item.title}</strong>
                  <Badge
                    variant="outline"
                    className={businessSlotClassName(
                      props.appearance,
                      "status",
                    )}
                  >
                    {item.status}
                  </Badge>
                </div>
                {item.description ? <p>{item.description}</p> : null}
                <div className={operationalRecipes.metadata}>
                  {item.ownerId ? (
                    <span data-owner-id={item.ownerId}>{item.ownerId}</span>
                  ) : null}
                  {item.teamId ? (
                    <span data-team-id={item.teamId}>{item.teamId}</span>
                  ) : null}
                </div>
                <OperationalActionButtons
                  descriptor={descriptor}
                  permissions={props.permissions}
                  actions={props.actions}
                  facts={{
                    itemId: item.id,
                    expectedState: item.status,
                    targetId: item.actionTargetId,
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

