import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { businessSlotClassName } from "../shared/businessAppearance";
import type { OperationalComponentDescriptor } from "./descriptor";
import { OperationalActionButtons, OperationalFrame } from "./OperationalFrame";
import { createOperationalGraphModel } from "./OperationalGraphModel";
import { operationalRecipes } from "./operations-recipes";
import type { OperationalActionId, OperationalGraphViewProps } from "./types";

export function OperationalGraphView<TAction extends OperationalActionId>({
  descriptor,
  props,
}: {
  readonly descriptor: OperationalComponentDescriptor<TAction>;
  readonly props: OperationalGraphViewProps<TAction>;
}) {
  const model = createOperationalGraphModel(props.nodes, props.edges);
  const variant = props.appearance?.variant ?? "network";
  return (
    <OperationalFrame
      descriptor={descriptor}
      state={props.state}
      labels={props.labels}
      appearance={props.appearance}
    >
      <div data-operational-graph data-layout={variant}>
        <div
          role="list"
          aria-label={props.labels.nodes ?? "Nodes"}
          className={businessSlotClassName(
            props.appearance,
            "collection",
            variant === "hierarchy"
              ? operationalRecipes.graphHierarchy
              : operationalRecipes.graphNetwork,
          )}
        >
          {model.nodes.map((node) => (
            <Card key={node.id} role="listitem" data-node-id={node.id}>
              <CardContent className={operationalRecipes.item}>
                <div className={operationalRecipes.heading}>
                  <strong>{node.label}</strong>
                  <Badge variant="outline">{node.status}</Badge>
                </div>
                {node.description ? <p>{node.description}</p> : null}
                <OperationalActionButtons
                  descriptor={descriptor}
                  permissions={props.permissions}
                  actions={props.actions}
                  facts={{
                    itemId: node.id,
                    expectedState: node.status,
                  }}
                  appearance={props.appearance}
                />
              </CardContent>
            </Card>
          ))}
        </div>
        <ul aria-label={props.labels.relationships ?? "Relationships"}>
          {model.edges.map((edge) => (
            <li
              key={edge.id}
              data-edge-id={edge.id}
              data-source-id={edge.sourceId}
              data-target-id={edge.targetId}
            >
              {edge.label ?? `${edge.sourceId} → ${edge.targetId}`}
            </li>
          ))}
        </ul>
      </div>
    </OperationalFrame>
  );
}

