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
  defineEnterpriseSalesDescriptor,
  type EnterpriseSalesBaseProps,
  formatFiniteSalesNumber,
  hasValidSalesFacts,
  resolveSalesAppearanceClassName,
  resolveSalesSlotClassName,
} from "../shared/salesModels";

export interface ForecastPoint {
  readonly id: string;
  readonly periodLabel: string;
  readonly suppliedForecast: number;
  readonly suppliedActual?: number;
}
export interface ForecastTrendViewActions {
  readonly selectPeriod: { readonly pointId: string };
}
export type ForecastTrendViewVariant = "trend" | "table";
export interface ForecastTrendViewProps
  extends EnterpriseSalesBaseProps<
    ForecastTrendViewActions,
    ForecastTrendViewVariant
  > {
  readonly points: readonly ForecastPoint[];
  readonly currency?: string;
}

export function ForecastTrendView({
  points,
  currency,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: ForecastTrendViewProps) {
  const canSelect =
    permissions.actions?.selectPeriod === true &&
    actions?.custom?.selectPeriod !== undefined;
  const variant = appearance?.variant ?? "trend";
  const selectButton = (point: ForecastPoint) =>
    canSelect &&
    hasValidSalesFacts(point.id, point.periodLabel) &&
    Number.isFinite(point.suppliedForecast) &&
    point.suppliedForecast >= 0 &&
    (point.suppliedActual === undefined ||
      (Number.isFinite(point.suppliedActual) &&
        point.suppliedActual >= 0)) ? (
      <Button
        type="button"
        size="sm"
        variant="outline"
        data-action="select-period"
        className={resolveSalesSlotClassName(appearance, "actions")}
        onClick={() =>
          actions?.custom?.selectPeriod?.({ pointId: point.id })
        }
      >
        {labels.select ?? "Inspect period"}
      </Button>
    ) : null;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Forecast trend"}>
      <section
        data-view="ForecastTrendView"
        data-enterprise-task="supplied-forecast-trend"
        data-layout={variant}
        className={resolveSalesAppearanceClassName(appearance)}
      >
        {variant === "table" ? (
          <Table
            className={resolveSalesSlotClassName(appearance, "content")}
          >
            <TableCaption className="sr-only">
              {labels.title ?? "Forecast trend"}
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{labels.period ?? "Period"}</TableHead>
                <TableHead scope="col">{labels.forecast ?? "Forecast"}</TableHead>
                <TableHead scope="col">{labels.actual ?? "Actual"}</TableHead>
                <TableHead scope="col">{labels.actions ?? "Actions"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {points.map((point) => (
                <TableRow
                  key={point.id}
                  data-point-id={point.id}
                  className={resolveSalesSlotClassName(appearance, "item")}
                >
                  <TableHead
                    scope="row"
                    className={resolveSalesSlotClassName(
                      appearance,
                      "heading",
                    )}
                  >
                    {point.periodLabel}
                  </TableHead>
                  <TableCell
                    className={resolveSalesSlotClassName(
                      appearance,
                      "metadata",
                    )}
                  >
                    {formatFiniteSalesNumber(point.suppliedForecast)}
                  </TableCell>
                  <TableCell
                    className={resolveSalesSlotClassName(
                      appearance,
                      "status",
                    )}
                  >
                    {point.suppliedActual === undefined
                      ? "—"
                      : formatFiniteSalesNumber(point.suppliedActual)}
                  </TableCell>
                  <TableCell
                    className={resolveSalesSlotClassName(
                      appearance,
                      "actions",
                    )}
                  >
                    {selectButton(point)}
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
              "grid gap-4 md:grid-cols-2 xl:grid-cols-4",
            )}
          >
          {points.map((point) => (
            <Card
              key={point.id}
              data-point-id={point.id}
              className={resolveSalesSlotClassName(appearance, "item")}
            >
              <CardContent className="flex flex-col gap-2">
                <strong
                  className={resolveSalesSlotClassName(appearance, "heading")}
                >
                  {point.periodLabel}
                </strong>
                <output
                  data-supplied-forecast={point.suppliedForecast}
                  className={resolveSalesSlotClassName(
                    appearance,
                    "metadata",
                  )}
                >
                  {labels.forecast ?? "Forecast"}:{" "}
                  {formatFiniteSalesNumber(point.suppliedForecast)}{" "}
                  {currency}
                </output>
                {point.suppliedActual === undefined ? null : (
                  <span
                    data-supplied-actual={point.suppliedActual}
                    className={resolveSalesSlotClassName(appearance, "status")}
                  >
                    {labels.actual ?? "Actual"}:{" "}
                    {formatFiniteSalesNumber(point.suppliedActual)} {currency}
                  </span>
                )}
                {selectButton(point)}
              </CardContent>
            </Card>
          ))}
          </div>
        )}
      </section>
    </BusinessSurface>
  );
}

export const forecastTrendViewDescriptor =
  defineEnterpriseSalesDescriptor({
    name: "ForecastTrendView",
    description: "Supplied forecast and actual points without local aggregation.",
    capabilities: ["forecast-points", "actual-comparison", "period-selection"],
    actions: ["selectPeriod"],
    requiredInputs: ["state", "labels", "permissions", "points"],
    variants: ["trend", "table"],
    baseComponents: ["Card", "Button", "Table"],
    useWhen: "Precomputed forecast points need temporal comparison.",
    avoidWhen: "Forecast values still require client calculation.",
  });
