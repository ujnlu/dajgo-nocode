import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  isValidQuoteLine,
  resolveSalesAppearanceClassName,
  resolveSalesSlotClassName,
  type SalesQuoteLine,
} from "../shared/salesModels";

export interface QuoteDocument {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly currency: string;
  readonly lines: readonly SalesQuoteLine[];
  readonly suppliedTotal?: number;
}
export interface QuoteDocumentViewActions {
  readonly updateLine: {
    readonly quoteId: string;
    readonly lineId: string;
    readonly expectedQuantity: number;
    readonly expectedUnitPrice: number;
    readonly changes: {
      readonly quantity: number;
      readonly unitPrice: number;
    };
  };
  readonly configure: { readonly quoteId: string };
  readonly exportQuote: {
    readonly quoteId: string;
    readonly format: "pdf" | "csv";
  };
}

interface QuoteLineEditorProps {
  readonly quoteId: string;
  readonly line: SalesQuoteLine;
  readonly labels: QuoteDocumentViewProps["labels"];
  readonly canUpdate: boolean;
  readonly appearance?: QuoteDocumentViewProps["appearance"];
  readonly onUpdate?: (
    payload: QuoteDocumentViewActions["updateLine"],
  ) => void;
}

function QuoteLineEditor({
  quoteId,
  line,
  labels,
  canUpdate,
  appearance,
  onUpdate,
}: QuoteLineEditorProps) {
  const [quantity, setQuantity] = useState(
    Number.isFinite(line.quantity) ? String(line.quantity) : "",
  );
  const [unitPrice, setUnitPrice] = useState(
    Number.isFinite(line.unitPrice) ? String(line.unitPrice) : "",
  );
  const nextQuantity = quantity.trim() === "" ? Number.NaN : Number(quantity);
  const nextUnitPrice =
    unitPrice.trim() === "" ? Number.NaN : Number(unitPrice);
  const changed =
    nextQuantity !== line.quantity || nextUnitPrice !== line.unitPrice;
  const valid =
    Number.isFinite(nextQuantity) &&
    nextQuantity >= 0 &&
    Number.isFinite(nextUnitPrice) &&
    nextUnitPrice >= 0;
  return (
    <>
      <TableCell>
        <Input
          name={`line-${line.id}-quantity`}
          type="number"
          min={0}
          value={quantity}
          aria-label={`${line.label} ${labels.quantity ?? "Quantity"}`}
          readOnly={!canUpdate}
          onChange={(event) => setQuantity(event.currentTarget.value)}
        />
      </TableCell>
      <TableCell>
        <Input
          name={`line-${line.id}-unit-price`}
          type="number"
          min={0}
          value={unitPrice}
          aria-label={`${line.label} ${labels.unitPrice ?? "Unit price"}`}
          readOnly={!canUpdate}
          onChange={(event) => setUnitPrice(event.currentTarget.value)}
        />
      </TableCell>
      <TableCell
        className={resolveSalesSlotClassName(appearance, "metadata")}
      >
        {line.amount === undefined
          ? "—"
          : formatFiniteSalesNumber(line.amount)}
      </TableCell>
      <TableCell>
        {canUpdate &&
        hasValidSalesFacts(quoteId, line.id, line.label) &&
        isValidQuoteLine(line) ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-action="update-line"
            className={resolveSalesSlotClassName(appearance, "actions")}
            disabled={!changed || !valid}
            onClick={() =>
              onUpdate?.({
                quoteId,
                lineId: line.id,
                expectedQuantity: line.quantity,
                expectedUnitPrice: line.unitPrice,
                changes: {
                  quantity: nextQuantity,
                  unitPrice: nextUnitPrice,
                },
              })
            }
          >
            {labels.updateLine ?? "Update line"}
          </Button>
        ) : null}
      </TableCell>
    </>
  );
}
export type QuoteDocumentViewVariant = "document" | "compact";
export interface QuoteDocumentViewProps
  extends EnterpriseSalesBaseProps<
    QuoteDocumentViewActions,
    QuoteDocumentViewVariant
  > {
  readonly quote: QuoteDocument;
}

export function QuoteDocumentView({
  quote,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: QuoteDocumentViewProps) {
  const allowed = <TAction extends keyof QuoteDocumentViewActions>(
    action: TAction,
  ) =>
    hasValidSalesFacts(quote.id, quote.title, quote.status, quote.currency) &&
    permissions.actions?.[action] === true &&
    actions?.custom?.[action] !== undefined;
  const variant = appearance?.variant ?? "document";
  return (
    <BusinessSurface state={state} title={labels.title ?? quote.title}>
      <article
        data-view="QuoteDocumentView"
        data-enterprise-task="quote-document"
        data-quote-id={quote.id}
        data-layout={variant}
        className={resolveSalesAppearanceClassName(
          appearance,
          variant === "compact"
            ? "flex flex-col gap-2 text-sm"
            : "flex flex-col gap-4",
        )}
      >
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3
              className={resolveSalesSlotClassName(appearance, "heading")}
            >
              {quote.title}
            </h3>
            <span
              className={resolveSalesSlotClassName(appearance, "metadata")}
            >
              {quote.currency}
            </span>
          </div>
          <Badge
            variant="outline"
            className={resolveSalesSlotClassName(appearance, "status")}
          >
            {quote.status}
          </Badge>
        </header>
        <Table className={resolveSalesSlotClassName(appearance, "content")}>
          <TableCaption className="sr-only">
            {labels.title ?? quote.title}
          </TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">{labels.line ?? "Line"}</TableHead>
              <TableHead scope="col">{labels.quantity ?? "Quantity"}</TableHead>
              <TableHead scope="col">
                {labels.unitPrice ?? "Unit price"}
              </TableHead>
              <TableHead scope="col">
                {labels.amount ?? "Supplied amount"}
              </TableHead>
              <TableHead scope="col">{labels.actions ?? "Actions"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {quote.lines.map((line) => (
              <TableRow
                key={line.id}
                data-line-id={line.id}
                className={resolveSalesSlotClassName(appearance, "item")}
              >
                <TableHead
                  scope="row"
                  className={resolveSalesSlotClassName(appearance, "heading")}
                >
                  {line.label}
                </TableHead>
                <QuoteLineEditor
                  quoteId={quote.id}
                  line={line}
                  labels={labels}
                  canUpdate={allowed("updateLine")}
                  onUpdate={actions?.custom?.updateLine}
                  appearance={appearance}
                />
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {quote.suppliedTotal === undefined ||
        !Number.isFinite(quote.suppliedTotal) ? null : (
          <output
            data-supplied-total={quote.suppliedTotal}
            className={resolveSalesSlotClassName(appearance, "metadata")}
          >
            {labels.total ?? "Total"}: {quote.suppliedTotal} {quote.currency}
          </output>
        )}
        <footer
          className={resolveSalesSlotClassName(
            appearance,
            "actions",
            "flex flex-wrap gap-2",
          )}
        >
          {allowed("configure") ? (
            <Button
              type="button"
              variant="outline"
              data-action="configure-quote"
              className={resolveSalesSlotClassName(appearance, "actions")}
              onClick={() => actions?.custom?.configure?.({ quoteId: quote.id })}
            >
              {labels.configure ?? "Configure"}
            </Button>
          ) : null}
          {allowed("exportQuote") ? (
            (["pdf", "csv"] as const).map((format) => (
              <Button
                key={format}
                type="button"
                variant="outline"
                data-action="export-quote"
                data-format={format}
                className={resolveSalesSlotClassName(appearance, "actions")}
                onClick={() =>
                  actions?.custom?.exportQuote?.({
                    quoteId: quote.id,
                    format,
                  })
                }
              >
                {labels.export ?? "Export"} {format.toUpperCase()}
              </Button>
            ))
          ) : null}
        </footer>
      </article>
    </BusinessSurface>
  );
}

export const quoteDocumentViewDescriptor = defineEnterpriseSalesDescriptor({
  name: "QuoteDocumentView",
  description: "Supplied quote lines, totals, configuration, and export intents.",
  capabilities: ["quote-lines", "line-update", "quote-configure", "quote-export"],
  actions: ["updateLine", "configure", "exportQuote"],
  requiredInputs: ["state", "labels", "permissions", "quote"],
  variants: ["document", "compact"],
  baseComponents: ["Table", "Badge", "Button"],
  useWhen: "A supplied quote requires review or an explicit host action.",
  avoidWhen: "The client would need to calculate authoritative quote totals.",
});
