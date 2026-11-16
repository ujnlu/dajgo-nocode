import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  formatSalesValue,
  hasValidSalesFacts,
  type LeadFieldMapping,
  resolveSalesAppearanceClassName,
  resolveSalesSlotClassName,
  snapshotLeadMappings,
} from "../shared/salesModels";

export interface ConvertibleLead {
  readonly id: string;
  readonly title: string;
  readonly status: string;
}
export interface LeadConversionViewActions {
  readonly confirmConversion: {
    readonly leadId: string;
    readonly expectedStatus: string;
    readonly mappings: readonly LeadFieldMapping[];
  };
}
export type LeadConversionViewVariant = "mapping" | "review";
export interface LeadConversionViewProps
  extends EnterpriseSalesBaseProps<
    LeadConversionViewActions,
    LeadConversionViewVariant
  > {
  readonly lead: ConvertibleLead;
  readonly mappings: readonly LeadFieldMapping[];
}

export function LeadConversionView({
  lead,
  mappings,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: LeadConversionViewProps) {
  const mappingSnapshot = snapshotLeadMappings(mappings);
  const variant = appearance?.variant ?? "mapping";
  const canConfirm =
    permissions.actions?.confirmConversion === true &&
    actions?.custom?.confirmConversion !== undefined &&
    hasValidSalesFacts(lead.id, lead.title, lead.status) &&
    mappingSnapshot !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Lead conversion"}>
      <section
        data-view="LeadConversionView"
        data-enterprise-task="typed-lead-conversion"
        data-lead-id={lead.id}
        data-layout={variant}
        className={resolveSalesAppearanceClassName(appearance)}
      >
        <header className="flex items-center justify-between gap-3">
          <h3 className={resolveSalesSlotClassName(appearance, "heading")}>
            {lead.title}
          </h3>
          <Badge
            variant="outline"
            className={resolveSalesSlotClassName(appearance, "status")}
          >
            {lead.status}
          </Badge>
        </header>
        {variant === "review" ? (
          <dl
            data-conversion-review
            className={resolveSalesSlotClassName(
              appearance,
              "content",
              "grid gap-3",
            )}
          >
            {mappings.map((mapping) => (
              <div
                key={`${mapping.sourceField}:${mapping.targetField}`}
                data-source-field={mapping.sourceField}
                data-target-field={mapping.targetField}
                className={resolveSalesSlotClassName(appearance, "item")}
              >
                <dt
                  className={resolveSalesSlotClassName(appearance, "heading")}
                >
                  {mapping.sourceField} → {mapping.targetField}
                </dt>
                <dd
                  className={resolveSalesSlotClassName(
                    appearance,
                    "metadata",
                  )}
                >
                  {formatSalesValue(mapping.value)}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <Table className={resolveSalesSlotClassName(appearance, "content")}>
          <TableCaption className="sr-only">
            {labels.title ?? "Lead conversion"}
          </TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">{labels.source ?? "Source field"}</TableHead>
              <TableHead scope="col">{labels.target ?? "Target field"}</TableHead>
              <TableHead scope="col">{labels.value ?? "Supplied value"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {mappings.map((mapping) => (
              <TableRow
                key={`${mapping.sourceField}:${mapping.targetField}`}
                data-source-field={mapping.sourceField}
                data-target-field={mapping.targetField}
                className={resolveSalesSlotClassName(appearance, "item")}
              >
                <TableHead
                  scope="row"
                  className={resolveSalesSlotClassName(appearance, "heading")}
                >
                  {mapping.sourceField}
                </TableHead>
                <TableCell>{mapping.targetField}</TableCell>
                <TableCell
                  className={resolveSalesSlotClassName(
                    appearance,
                    "metadata",
                  )}
                >
                  {formatSalesValue(mapping.value)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          </Table>
        )}
        {canConfirm ? (
          <Button
            type="button"
            data-action="confirm-conversion"
            className={resolveSalesSlotClassName(appearance, "actions")}
            onClick={() =>
              actions?.custom?.confirmConversion?.({
                leadId: lead.id,
                expectedStatus: lead.status,
                mappings: mappingSnapshot ?? [],
              })
            }
          >
            {labels.confirm ?? "Confirm conversion"}
          </Button>
        ) : null}
      </section>
    </BusinessSurface>
  );
}

export const leadConversionViewDescriptor = defineEnterpriseSalesDescriptor({
  name: "LeadConversionView",
  description: "Review supplied typed field mappings before lead conversion.",
  capabilities: ["lead-conversion", "field-mapping", "conversion-confirmation"],
  actions: ["confirmConversion"],
  requiredInputs: ["state", "labels", "permissions", "lead", "mappings"],
  variants: ["mapping", "review"],
  baseComponents: ["Table", "Badge", "Button"],
  useWhen: "A qualified lead has explicit conversion mappings and authority.",
  avoidWhen: "Target fields or conversion status would need to be inferred.",
});
