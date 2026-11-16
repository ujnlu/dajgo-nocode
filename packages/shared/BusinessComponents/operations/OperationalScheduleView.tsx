import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { businessSlotClassName } from "../shared/businessAppearance";
import type { OperationalComponentDescriptor } from "./descriptor";
import { OperationalActionButtons, OperationalFrame } from "./OperationalFrame";
import { createOperationalScheduleModel } from "./OperationalScheduleModel";
import { operationalRecipes } from "./operations-recipes";
import type { OperationalActionId, OperationalScheduleViewProps } from "./types";

export function OperationalScheduleView<TAction extends OperationalActionId>({
  descriptor,
  props,
}: {
  readonly descriptor: OperationalComponentDescriptor<TAction>;
  readonly props: OperationalScheduleViewProps<TAction>;
}) {
  const model = createOperationalScheduleModel(props.entries);
  const variant = props.appearance?.variant ?? "timeline";
  const renderActions = (entry: (typeof model.entries)[number]) => (
    <OperationalActionButtons
      descriptor={descriptor}
      permissions={props.permissions}
      actions={props.actions}
      facts={{
        itemId: entry.id,
        expectedState: entry.status,
        expectedStart: entry.start,
        start: entry.proposedStart,
        end: entry.proposedEnd,
        resourceId: entry.resourceId,
        targetResourceId: entry.proposedResourceId,
      }}
      appearance={props.appearance}
    />
  );
  const slotKeys = Array.from(
    new Set(model.entries.map((entry) => `${entry.start}\u0000${entry.end}`)),
  );
  const resources = Array.from(
    model.entries.reduce((result, entry) => {
      const id = entry.resourceId ?? "__unassigned__";
      if (!result.has(id)) {
        result.set(
          id,
          entry.resourceLabel ?? entry.resourceId ?? props.labels.unassigned ?? "Unassigned",
        );
      }
      return result;
    }, new Map<string, string>()),
  );
  return (
    <OperationalFrame
      descriptor={descriptor}
      state={props.state}
      labels={props.labels}
      appearance={props.appearance}
    >
      <div data-operational-schedule data-layout={variant}>
        {variant === "timeline" ? (
          <ol
            data-schedule-timeline
            className={businessSlotClassName(
              props.appearance,
              "collection",
              operationalRecipes.scheduleTimeline,
            )}
          >
            {model.entries.map((entry) => (
              <li key={entry.id} data-entry-id={entry.id}>
                <article className={operationalRecipes.item}>
                  <div className={operationalRecipes.heading}>
                    <strong>{entry.title}</strong>
                    <Badge variant="outline">{entry.status}</Badge>
                  </div>
                  <span data-resource-id={entry.resourceId}>
                    {entry.resourceLabel ??
                      entry.resourceId ??
                      props.labels.unassigned ??
                      "Unassigned"}
                  </span>
                  <div>
                    <time dateTime={entry.start}>{entry.start}</time>
                    {" – "}
                    <time dateTime={entry.end}>{entry.end}</time>
                  </div>
                  {renderActions(entry)}
                </article>
              </li>
            ))}
          </ol>
        ) : (
          <div className="overflow-x-auto" data-schedule-matrix>
            <Table className={operationalRecipes.scheduleMatrix}>
              <TableHeader>
                <TableRow>
                  <TableHead>{props.labels.resources ?? "Resources"}</TableHead>
                  {slotKeys.map((slotKey) => {
                    const [start = "", end = ""] = slotKey.split("\u0000");
                    return (
                      <TableHead key={slotKey}>
                        <time dateTime={start}>{start}</time>
                        {" – "}
                        <time dateTime={end}>{end}</time>
                      </TableHead>
                    );
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {resources.map(([resourceId, resourceLabel]) => (
                  <TableRow key={resourceId} data-resource-id={resourceId}>
                    <TableHead>{resourceLabel}</TableHead>
                    {slotKeys.map((slotKey) => (
                      <TableCell key={slotKey} data-slot-key={slotKey}>
                        {model.entries
                          .filter(
                            (entry) =>
                              (entry.resourceId ?? "__unassigned__") ===
                                resourceId &&
                              `${entry.start}\u0000${entry.end}` === slotKey,
                          )
                          .map((entry) => (
                            <article key={entry.id} data-entry-id={entry.id}>
                              <strong>{entry.title}</strong>
                              <Badge variant="outline">{entry.status}</Badge>
                              {renderActions(entry)}
                            </article>
                          ))}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </OperationalFrame>
  );
}

