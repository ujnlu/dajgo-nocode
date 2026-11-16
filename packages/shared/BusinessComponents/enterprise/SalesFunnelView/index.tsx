import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { BusinessSurface } from "../../shared";
import {
  type AllowedSalesTransition,
  defineEnterpriseSalesDescriptor,
  type EnterpriseSalesBaseProps,
  groupRecordsByDeclaredStage,
  hasValidSalesFacts,
  resolveSalesAppearanceClassName,
  resolveSalesSlotClassName,
  type SalesStage,
  type StagedSalesRecord,
} from "../shared/salesModels";

export interface SalesFunnelViewActions {
  readonly moveStage: {
    readonly transitionId: string;
    readonly recordId: string;
    readonly fromStageId: string;
    readonly targetStageId: string;
    readonly expectedStageId: string;
  };
}
export type SalesFunnelViewVariant = "board" | "compact" | "progress-rail";
export interface SalesFunnelViewProps
  extends EnterpriseSalesBaseProps<
    SalesFunnelViewActions,
    SalesFunnelViewVariant
  > {
  readonly stages: readonly SalesStage[];
  readonly records: readonly StagedSalesRecord[];
  readonly allowedTransitions: readonly AllowedSalesTransition[];
}

export function SalesFunnelView({
  stages,
  records,
  allowedTransitions,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: SalesFunnelViewProps) {
  const model = groupRecordsByDeclaredStage(stages, records);
  const variant = appearance?.variant ?? "board";
  const canMove =
    permissions.actions?.moveStage === true &&
    actions?.custom?.moveStage !== undefined;
  const moveButtons = (record: StagedSalesRecord) =>
    canMove
      ? allowedTransitions
          .filter(
            (transition) =>
              hasValidSalesFacts(
                record.id,
                record.stageId,
                transition.id,
                transition.recordId,
                transition.fromStageId,
                transition.targetStageId,
              ) &&
              transition.id.trim().length > 0 &&
              transition.label.trim().length > 0 &&
              transition.recordId === record.id &&
              transition.fromStageId === record.stageId &&
              transition.targetStageId !== record.stageId &&
              stages.some(({ id }) => id === transition.targetStageId),
          )
          .map((transition) => (
            <Button
              key={transition.id}
              type="button"
              size="sm"
              variant="outline"
              data-action="move-stage"
              data-record-id={record.id}
              data-target-stage-id={transition.targetStageId}
              onClick={() =>
                actions?.custom?.moveStage?.({
                  transitionId: transition.id,
                  recordId: transition.recordId,
                  fromStageId: transition.fromStageId,
                  targetStageId: transition.targetStageId,
                  expectedStageId: record.stageId,
                })
              }
            >
              {transition.label}
            </Button>
          ))
      : null;

  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? "Sales funnel"}
      description={labels.description}
    >
      <section
        data-view="SalesFunnelView"
        data-enterprise-task="stage-progression"
        data-layout={variant}
        className={resolveSalesAppearanceClassName(appearance)}
      >
        {variant === "compact" ? (
          <Table className={resolveSalesSlotClassName(appearance, "content")}>
            <TableCaption className="sr-only">
              {labels.title ?? "Sales funnel"}
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{labels.record ?? "Record"}</TableHead>
                <TableHead scope="col">{labels.stage ?? "Stage"}</TableHead>
                <TableHead scope="col">{labels.actions ?? "Actions"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.map((record) => (
                <TableRow
                  key={record.id}
                  data-record-id={record.id}
                  className={resolveSalesSlotClassName(appearance, "item")}
                >
                  <TableHead
                    scope="row"
                    className={resolveSalesSlotClassName(
                      appearance,
                      "heading",
                    )}
                  >
                    {record.title}
                  </TableHead>
                  <TableCell
                    className={resolveSalesSlotClassName(
                      appearance,
                      "metadata",
                    )}
                  >
                    {record.stageId}
                  </TableCell>
                  <TableCell
                    className={resolveSalesSlotClassName(
                      appearance,
                      "actions",
                    )}
                  >
                    {moveButtons(record)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <div
            className={
              resolveSalesSlotClassName(
                appearance,
                "content",
                variant === "progress-rail"
                  ? "flex flex-col gap-3"
                  : "grid gap-4 md:grid-cols-2 xl:grid-cols-4",
              )
            }
          >
            {model.groups.map((group) => (
              <section key={group.id} data-stage-id={group.id}>
                <h3
                  className={resolveSalesSlotClassName(appearance, "heading")}
                >
                  {group.label}{" "}
                  <Badge
                    variant="outline"
                    className={resolveSalesSlotClassName(
                      appearance,
                      "status",
                      resolveSalesSlotClassName(appearance, "metadata"),
                    )}
                  >
                    {group.records.length}
                  </Badge>
                </h3>
                <div className="flex flex-col gap-3">
                  {group.records.map((record) => (
                    <Card
                      key={record.id}
                      data-record-id={record.id}
                      className={resolveSalesSlotClassName(appearance, "item")}
                    >
                      <CardContent className="flex flex-col gap-3">
                        <strong
                          className={resolveSalesSlotClassName(
                            appearance,
                            "heading",
                          )}
                        >
                          {record.title}
                        </strong>
                        <div
                          className={resolveSalesSlotClassName(
                            appearance,
                            "actions",
                          )}
                        >
                          {moveButtons(record)}
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
        {model.unmatched.length > 0 ? (
          <aside data-region="unmatched-records">
            {labels.unmatched ?? "Unmatched records"}:{" "}
            {model.unmatched.map(({ title }) => title).join(", ")}
          </aside>
        ) : null}
      </section>
    </BusinessSurface>
  );
}

export const salesFunnelViewDescriptor = defineEnterpriseSalesDescriptor({
  name: "SalesFunnelView",
  description: "Declared sales stages with authority-gated record movement.",
  capabilities: ["sales-stage-board", "record-stage-move"],
  actions: ["moveStage"],
  requiredInputs: [
    "state",
    "labels",
    "permissions",
    "stages",
    "records",
    "allowedTransitions",
  ],
  variants: ["board", "compact", "progress-rail"],
  baseComponents: ["Card", "Badge", "Button", "Table"],
  useWhen: "Supplied opportunities must move through declared sales stages.",
  avoidWhen: "Stages or transition authority are not supplied by the host.",
});
