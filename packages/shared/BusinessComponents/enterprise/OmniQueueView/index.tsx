import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  buildDeclaredQueue,
  type DeclaredQueueLane,
  defineEnterpriseServiceDescriptor,
  type EnterpriseServiceBaseProps,
  resolveServiceAppearanceClassName,
  resolveServiceSlotClassName,
  resolveServiceVariantClassName,
} from "../shared/serviceModels";

export interface OmniQueueItem {
  readonly id: string;
  readonly title: string;
  readonly laneId: string;
  readonly channel: string;
  readonly status: string;
  readonly targetAgentId?: string;
}
export interface OmniQueueViewActions {
  readonly assign: {
    readonly itemId: string;
    readonly targetAgentId: string;
    readonly expectedStatus: string;
  };
}
export type OmniQueueViewVariant = "lanes" | "compact";
export interface OmniQueueViewProps
  extends EnterpriseServiceBaseProps<
    OmniQueueViewActions,
    OmniQueueViewVariant
  > {
  readonly lanes: readonly DeclaredQueueLane[];
  readonly items: readonly OmniQueueItem[];
}

export function OmniQueueView({
  lanes,
  items,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: OmniQueueViewProps) {
  const model = buildDeclaredQueue(lanes, items);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Omni queue"}>
      <section
        data-view="OmniQueueView"
        data-enterprise-task="omni-channel-queue"
        data-layout={appearance?.variant ?? "lanes"}
        className={resolveServiceSlotClassName(
          appearance,
          "root",
          resolveServiceAppearanceClassName(
            appearance,
            resolveServiceVariantClassName(appearance?.variant ?? "lanes"),
          ),
        )}
      >
        <div
          className={resolveServiceSlotClassName(
            appearance,
            "content",
            "grid gap-4 md:grid-cols-2",
          )}
        >
          {model.lanes.map((lane) => (
            <section
              key={lane.id}
              data-lane-id={lane.id}
              className={resolveServiceSlotClassName(appearance, "item")}
            >
              <h3
                className={resolveServiceSlotClassName(appearance, "heading")}
              >
                {lane.label}
              </h3>
              <ul
                className={resolveServiceSlotClassName(
                  appearance,
                  "metadata",
                  "grid gap-3",
                )}
              >
                {lane.items.map((item) => {
                  const targetAgentId = item.targetAgentId;
                  const canAssign =
                    targetAgentId !== undefined &&
                    permissions.actions?.assign === true &&
                    actions?.custom?.assign !== undefined;
                  return (
                    <li key={item.id} data-item-id={item.id}>
                      <Card>
                        <CardContent className="grid gap-2">
                          <strong>{item.title}</strong>
                          <span>{item.channel}</span>
                          <Badge
                            variant="outline"
                            className={resolveServiceSlotClassName(
                              appearance,
                              "status",
                            )}
                          >
                            {item.status}
                          </Badge>
                          {canAssign && targetAgentId ? (
                            <Button
                              type="button"
                              data-action="assign"
                              className={resolveServiceSlotClassName(
                                appearance,
                                "actions",
                              )}
                              onClick={() =>
                                actions?.custom?.assign?.({
                                  itemId: item.id,
                                  targetAgentId,
                                  expectedStatus: item.status,
                                })
                              }
                            >
                              {labels.assign ?? "Assign"}
                            </Button>
                          ) : null}
                        </CardContent>
                      </Card>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
        {model.unmatched.length > 0 ? (
          <aside data-region="unmatched-items">
            {labels.unmatched ?? "Unmatched"}:{" "}
            {model.unmatched.map(({ title }) => title).join(", ")}
          </aside>
        ) : null}
      </section>
    </BusinessSurface>
  );
}

export const omniQueueViewDescriptor =
  defineEnterpriseServiceDescriptor<OmniQueueViewActions>({
  name: "OmniQueueView",
  description:
    "Declared channel lanes with supplied assignment targets and queue status.",
  capabilities: ["omni-channel-queue", "declared-lanes", "assignment-intent"],
  actions: ["assign"],
  requiredInputs: ["lanes", "items"],
  variants: ["lanes", "compact"],
  baseComponents: ["Card", "Badge", "Button"],
  useWhen: "Supplied channel work needs queue grouping and assignment.",
  avoidWhen: "A target agent or queue lane would need to be inferred.",
  });
