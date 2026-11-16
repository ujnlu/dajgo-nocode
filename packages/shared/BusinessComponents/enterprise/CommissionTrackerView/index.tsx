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
  buildCommissionCalculationIntent,
  type CommissionInputs,
  defineEnterpriseSalesDescriptor,
  type EnterpriseSalesBaseProps,
  formatFiniteSalesNumber,
  hasValidSalesFacts,
  resolveSalesAppearanceClassName,
  resolveSalesSlotClassName,
} from "../shared/salesModels";

export interface CommissionEntry {
  readonly id: string;
  readonly label: string;
  readonly status: string;
  readonly inputs: CommissionInputs;
  readonly suppliedResult?: number;
}
export interface CommissionTrackerViewActions {
  readonly requestCalculation: {
    readonly commissionId: string;
    readonly expectedStatus: string;
    readonly inputs: CommissionInputs;
  };
}
export type CommissionTrackerViewVariant = "cards" | "ledger";
export interface CommissionTrackerViewProps
  extends EnterpriseSalesBaseProps<
    CommissionTrackerViewActions,
    CommissionTrackerViewVariant
  > {
  readonly entries: readonly CommissionEntry[];
}

export function CommissionTrackerView({
  entries,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: CommissionTrackerViewProps) {
  const canRequest =
    permissions.actions?.requestCalculation === true &&
    actions?.custom?.requestCalculation !== undefined;
  const requestButton = (entry: CommissionEntry) => {
    const intent = buildCommissionCalculationIntent(
      entry.id,
      entry.status,
      entry.inputs,
    );
    return canRequest &&
      hasValidSalesFacts(entry.label, entry.status) &&
      intent !== undefined ? (
      <Button
        type="button"
        variant="outline"
        data-action="request-calculation"
        className={resolveSalesSlotClassName(appearance, "actions")}
        onClick={() => actions?.custom?.requestCalculation?.(intent)}
      >
        {labels.calculate ?? "Request calculation"}
      </Button>
    ) : null;
  };
  const variant = appearance?.variant ?? "cards";
  return (
    <BusinessSurface state={state} title={labels.title ?? "Commission tracker"}>
      <section
        data-view="CommissionTrackerView"
        data-enterprise-task="commission-input-review"
        data-layout={variant}
        className={resolveSalesAppearanceClassName(appearance)}
      >
        {variant === "ledger" ? (
          <Table
            data-commission-ledger
            className={resolveSalesSlotClassName(appearance, "content")}
          >
            <TableCaption className="sr-only">
              {labels.title ?? "Commission tracker"}
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{labels.item ?? "Commission"}</TableHead>
                <TableHead scope="col">{labels.baseAmount ?? "Base amount"}</TableHead>
                <TableHead scope="col">{labels.rate ?? "Rate"}</TableHead>
                <TableHead scope="col">
                  {labels.suppliedResult ?? "Supplied result"}
                </TableHead>
                <TableHead scope="col">{labels.actions ?? "Actions"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => (
                <TableRow
                  key={entry.id}
                  data-commission-id={entry.id}
                  className={resolveSalesSlotClassName(appearance, "item")}
                >
                  <TableHead
                    scope="row"
                    className={resolveSalesSlotClassName(
                      appearance,
                      "heading",
                    )}
                  >
                    {entry.label}
                  </TableHead>
                  <TableCell>{formatFiniteSalesNumber(entry.inputs.baseAmount)}</TableCell>
                  <TableCell>{formatFiniteSalesNumber(entry.inputs.rate)}</TableCell>
                  <TableCell
                    className={resolveSalesSlotClassName(
                      appearance,
                      "status",
                    )}
                  >
                    {entry.suppliedResult === undefined
                      ? "—"
                      : formatFiniteSalesNumber(entry.suppliedResult)}
                  </TableCell>
                  <TableCell
                    className={resolveSalesSlotClassName(
                      appearance,
                      "actions",
                    )}
                  >
                    {requestButton(entry)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <div
            className={resolveSalesSlotClassName(
              appearance,
              "content",
              "grid gap-4 md:grid-cols-2",
            )}
          >
          {entries.map((entry) => (
            <Card
              key={entry.id}
              data-commission-id={entry.id}
              className={resolveSalesSlotClassName(appearance, "item")}
            >
              <CardContent className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <strong
                    className={resolveSalesSlotClassName(
                      appearance,
                      "heading",
                    )}
                  >
                    {entry.label}
                  </strong>
                  <Badge
                    variant="outline"
                    className={resolveSalesSlotClassName(appearance, "status")}
                  >
                    {entry.status}
                  </Badge>
                </div>
                <dl
                  className={resolveSalesSlotClassName(
                    appearance,
                    "metadata",
                  )}
                >
                  <dt>{labels.baseAmount ?? "Base amount"}</dt>
                  <dd>{formatFiniteSalesNumber(entry.inputs.baseAmount)}</dd>
                  <dt>{labels.rate ?? "Rate"}</dt>
                  <dd>{formatFiniteSalesNumber(entry.inputs.rate)}</dd>
                  <dt>{labels.adjustments ?? "Adjustments"}</dt>
                  <dd>
                    {entry.inputs.adjustments === undefined
                      ? "—"
                      : formatFiniteSalesNumber(entry.inputs.adjustments)}
                  </dd>
                  <dt>{labels.suppliedResult ?? "Supplied result"}</dt>
                  <dd>
                    {entry.suppliedResult === undefined
                      ? "—"
                      : formatFiniteSalesNumber(entry.suppliedResult)}
                  </dd>
                </dl>
                {requestButton(entry)}
              </CardContent>
            </Card>
          ))}
          </div>
        )}
      </section>
    </BusinessSurface>
  );
}

export const commissionTrackerViewDescriptor =
  defineEnterpriseSalesDescriptor({
    name: "CommissionTrackerView",
    description:
      "Commission inputs and supplied results without client-side authority.",
    capabilities: ["commission-inputs", "supplied-result", "calculation-intent"],
    actions: ["requestCalculation"],
    requiredInputs: ["state", "labels", "permissions", "entries"],
    variants: ["cards", "ledger"],
    baseComponents: ["Card", "Badge", "Button", "Table"],
    useWhen: "Commission facts need review or server calculation request.",
    avoidWhen: "The browser would become the authoritative calculator.",
  });
