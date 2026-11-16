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
  defineEnterpriseSalesDescriptor,
  type EnterpriseSalesBaseProps,
  formatFiniteSalesNumber,
  hasValidSalesFacts,
  resolveSalesAppearanceClassName,
  resolveSalesSlotClassName,
} from "../shared/salesModels";

export interface PriceBookEntry {
  readonly id: string;
  readonly productLabel: string;
  readonly price: number;
  readonly currency: string;
  readonly status: string;
  readonly effectiveFrom?: string;
}
export interface PriceBookViewActions {
  readonly selectEntry: {
    readonly entryId: string;
    readonly suppliedPrice: number;
    readonly currency: string;
  };
}
export type PriceBookViewVariant = "table" | "cards";
export interface PriceBookViewProps
  extends EnterpriseSalesBaseProps<
    PriceBookViewActions,
    PriceBookViewVariant
  > {
  readonly entries: readonly PriceBookEntry[];
}

export function PriceBookView({
  entries,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: PriceBookViewProps) {
  const canSelect =
    permissions.actions?.selectEntry === true &&
    actions?.custom?.selectEntry !== undefined;
  const selectButton = (entry: PriceBookEntry) =>
    canSelect &&
    hasValidSalesFacts(
      entry.id,
      entry.productLabel,
      entry.currency,
      entry.status,
    ) &&
    Number.isFinite(entry.price) &&
    entry.price >= 0 ? (
      <Button
        type="button"
        size="sm"
        variant="outline"
        data-action="select-entry"
        className={resolveSalesSlotClassName(appearance, "actions")}
        onClick={() =>
          actions?.custom?.selectEntry?.({
            entryId: entry.id,
            suppliedPrice: entry.price,
            currency: entry.currency,
          })
        }
      >
        {labels.select ?? "Select"}
      </Button>
    ) : null;
  const variant = appearance?.variant ?? "table";
  return (
    <BusinessSurface state={state} title={labels.title ?? "Price book"}>
      <section
        data-view="PriceBookView"
        data-enterprise-task="price-book-entries"
        data-layout={variant}
        className={resolveSalesAppearanceClassName(appearance)}
      >
        {variant === "cards" ? (
          <div
            data-price-layout="cards"
            className={resolveSalesSlotClassName(
              appearance,
              "content",
              "grid gap-4 sm:grid-cols-2 lg:grid-cols-3",
            )}
          >
            {entries.map((entry) => (
              <article
                key={entry.id}
                data-entry-id={entry.id}
                className={resolveSalesSlotClassName(appearance, "item")}
              >
                <Card>
                  <CardContent className="flex flex-col gap-3">
                    <strong
                      className={resolveSalesSlotClassName(
                        appearance,
                        "heading",
                      )}
                    >
                      {entry.productLabel}
                    </strong>
                    <span
                      className={resolveSalesSlotClassName(
                        appearance,
                        "metadata",
                      )}
                    >
                      {formatFiniteSalesNumber(entry.price)} {entry.currency}
                    </span>
                    <div className="flex items-center justify-between gap-2">
                      <span>{entry.effectiveFrom ?? "—"}</span>
                      <Badge
                        variant="outline"
                        className={resolveSalesSlotClassName(
                          appearance,
                          "status",
                        )}
                      >
                        {entry.status}
                      </Badge>
                    </div>
                    {selectButton(entry)}
                  </CardContent>
                </Card>
              </article>
            ))}
          </div>
        ) : (
          <div data-price-layout="table">
            <Table className={resolveSalesSlotClassName(appearance, "content")}>
              <TableCaption className="sr-only">
                {labels.title ?? "Price book"}
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">{labels.product ?? "Product"}</TableHead>
                  <TableHead scope="col">{labels.price ?? "Price"}</TableHead>
                  <TableHead scope="col">{labels.status ?? "Status"}</TableHead>
                  <TableHead scope="col">
                    {labels.effective ?? "Effective"}
                  </TableHead>
                  <TableHead scope="col">{labels.actions ?? "Actions"}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((entry) => (
                  <TableRow
                    key={entry.id}
                    data-entry-id={entry.id}
                    className={resolveSalesSlotClassName(appearance, "item")}
                  >
                    <TableHead
                      scope="row"
                      className={resolveSalesSlotClassName(
                        appearance,
                        "heading",
                      )}
                    >
                      {entry.productLabel}
                    </TableHead>
                    <TableCell
                      className={resolveSalesSlotClassName(
                        appearance,
                        "metadata",
                      )}
                    >
                      {formatFiniteSalesNumber(entry.price)} {entry.currency}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={resolveSalesSlotClassName(
                          appearance,
                          "status",
                        )}
                      >
                        {entry.status}
                      </Badge>
                    </TableCell>
                    <TableCell>{entry.effectiveFrom ?? "—"}</TableCell>
                    <TableCell
                      className={resolveSalesSlotClassName(
                        appearance,
                        "actions",
                      )}
                    >
                      {selectButton(entry)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </BusinessSurface>
  );
}

export const priceBookViewDescriptor = defineEnterpriseSalesDescriptor({
  name: "PriceBookView",
  description: "Effective supplied price entries with explicit selection intent.",
  capabilities: ["price-book", "effective-price", "entry-selection"],
  actions: ["selectEntry"],
  requiredInputs: ["state", "labels", "permissions", "entries"],
  variants: ["table", "cards"],
  baseComponents: ["Table", "Badge", "Button"],
  useWhen: "Users choose among host-supplied price book entries.",
  avoidWhen: "Pricing needs to be calculated or inferred in the client.",
});
