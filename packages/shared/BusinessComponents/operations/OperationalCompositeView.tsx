import { Badge } from "@/components/ui/badge";
import type { OperationalComponentDescriptor } from "./descriptor";
import { OperationalActionButtons, OperationalFrame } from "./OperationalFrame";
import { operationalRecipes } from "./operations-recipes";
import type { OperationalActionId, OperationalCompositeViewProps } from "./types";

export function OperationalCompositeView<TAction extends OperationalActionId>({
  descriptor,
  props,
}: {
  readonly descriptor: OperationalComponentDescriptor<TAction>;
  readonly props: OperationalCompositeViewProps<TAction>;
}) {
  const variant = props.appearance?.variant ?? "summary";
  return (
    <OperationalFrame
      descriptor={descriptor}
      state={props.state}
      labels={props.labels}
      appearance={props.appearance}
    >
      <article
        data-operational-composite
        data-record-id={props.record.id}
        data-layout={variant}
        className={
          variant === "workspace"
            ? operationalRecipes.compositeWorkspace
            : operationalRecipes.compositeSummary
        }
      >
        <div className={operationalRecipes.item}>
          <div className={operationalRecipes.heading}>
            <strong>{props.record.title}</strong>
            <Badge variant="outline">{props.record.status}</Badge>
          </div>
          {props.record.description ? <p>{props.record.description}</p> : null}
          <div className={operationalRecipes.metadata}>
            {props.record.ownerId ? (
              <span data-owner-id={props.record.ownerId}>
                {props.record.ownerId}
              </span>
            ) : null}
            {props.record.teamId ? (
              <span data-team-id={props.record.teamId}>
                {props.record.teamId}
              </span>
            ) : null}
          </div>
        </div>
        <dl>
          {props.record.fields.map((field) => (
            <div key={field.id} data-field-id={field.id}>
              <dt>{field.label}</dt>
              <dd>{String(field.value)}</dd>
            </div>
          ))}
        </dl>
        <OperationalActionButtons
          descriptor={descriptor}
          permissions={props.permissions}
          actions={props.actions}
          facts={{
            itemId: props.record.id,
            expectedState: props.record.status,
            changes: props.record.proposedFields,
          }}
          appearance={props.appearance}
        />
      </article>
    </OperationalFrame>
  );
}
