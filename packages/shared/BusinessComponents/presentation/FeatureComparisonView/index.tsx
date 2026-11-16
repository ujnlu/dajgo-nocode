import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
  BusinessPermissions,
} from "../../contracts";
import { businessSlotClassName } from "../../shared/businessAppearance";
import { coreRecords } from "../../core/shared";
import {
  PresentationCollection,
  type PresentationCollectionSlot,
  type PresentationSlots,
} from "../PresentationCollection";
import {
  definePresentationDescriptor,
  presentationDataStates,
  presentationRecipes,
  presentationVariantRecipes,
  resolvePresentationMobileCollectionClassName,
} from "../presentation-recipes";

export interface FeatureComparisonAlternative {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly recommended?: boolean;
}

export interface FeatureComparisonRow {
  readonly id: string;
  readonly label: string;
  readonly values: Readonly<Record<string, string | boolean>>;
}

interface FeatureComparisonActions {
  readonly select: FeatureComparisonAlternative;
}

export type FeatureComparisonViewSlot =
  | PresentationCollectionSlot
  | "comparison"
  | "heading"
  | "feature"
  | "value"
  | "action";
export type FeatureComparisonViewAppearance = BusinessAppearance<
  "table" | "cards",
  FeatureComparisonViewSlot
>;
export interface FeatureComparisonViewProps {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly alternatives: readonly FeatureComparisonAlternative[];
  readonly features: readonly FeatureComparisonRow[];
  readonly permissions: BusinessPermissions<FeatureComparisonActions>;
  readonly selectedId?: string;
  readonly onSelect?: (alternative: FeatureComparisonAlternative) => void;
  readonly appearance?: FeatureComparisonViewAppearance;
  readonly slots?: PresentationSlots;
}

export function FeatureComparisonView({
  state,
  labels,
  alternatives,
  features: suppliedFeatures,
  permissions,
  selectedId,
  onSelect,
  appearance,
  slots,
}: FeatureComparisonViewProps) {
  const features = coreRecords(suppliedFeatures);
  const canSelect =
    permissions.actions?.select === true && onSelect !== undefined;
  const variant = appearance?.variant ?? "table";

  return (
    <PresentationCollection
      name="FeatureComparisonView"
      marker="feature-comparison"
      state={state}
      labels={labels}
      appearance={appearance}
      slots={slots}
    >
      {variant === "cards" ? (
        <div
          className={businessSlotClassName(
            appearance,
            "comparison",
            [
              presentationVariantRecipes.comparison.cards,
              resolvePresentationMobileCollectionClassName(appearance),
            ]
              .filter(Boolean)
              .join(" "),
          )}
        >
          {alternatives.map((alternative) => (
            <Card
              key={alternative.id}
              data-alternative-id={alternative.id}
              data-alternative-card={alternative.id}
            >
              <CardHeader>
                <CardTitle>{alternative.name}</CardTitle>
                {alternative.description ? (
                  <p>{alternative.description}</p>
                ) : null}
                {alternative.recommended ? (
                  <Badge>{labels.recommended ?? "Recommended"}</Badge>
                ) : null}
              </CardHeader>
              <CardContent className={presentationRecipes.cardContent}>
                <dl className={presentationRecipes.featureList}>
                  {features.map((feature) => (
                    <div key={feature.id} data-feature-id={feature.id}>
                      <dt>{feature.label}</dt>
                      <dd>
                        {typeof feature.values[alternative.id] === "boolean"
                          ? feature.values[alternative.id]
                            ? labels.included ?? "Included"
                            : labels.notIncluded ?? "Not included"
                          : feature.values[alternative.id]}
                      </dd>
                    </div>
                  ))}
                </dl>
                {canSelect && onSelect ? (
                  <Button
                    type="button"
                    variant="outline"
                    data-action="select"
                    aria-pressed={selectedId === alternative.id}
                    className={businessSlotClassName(appearance, "action")}
                    onClick={() => onSelect(alternative)}
                  >
                    {labels.select ?? "Select"}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <>
        <div
          data-comparison-table
          className={businessSlotClassName(
            appearance,
            "comparison",
            [
              presentationVariantRecipes.comparison.table,
              appearance?.mobilePresentation ? "max-sm:hidden" : undefined,
            ]
              .filter(Boolean)
              .join(" "),
          )}
        >
          <Table className={presentationRecipes.comparisonTable}>
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className={presentationRecipes.comparisonCell}>
                {labels.feature ?? "Feature"}
              </TableHead>
              {alternatives.map((alternative) => (
                <TableHead
                  key={alternative.id}
                  scope="col"
                  data-alternative-id={alternative.id}
                  className={businessSlotClassName(
                    appearance,
                    "heading",
                    presentationRecipes.comparisonCell,
                  )}
                >
                  <div className={presentationRecipes.cardContent}>
                    <strong>{alternative.name}</strong>
                    {alternative.description ? (
                      <span>{alternative.description}</span>
                    ) : null}
                    {alternative.recommended ? (
                      <Badge>{labels.recommended ?? "Recommended"}</Badge>
                    ) : null}
                    {canSelect && onSelect ? (
                      <Button
                        type="button"
                        variant="outline"
                        data-action="select"
                        aria-pressed={selectedId === alternative.id}
                        className={businessSlotClassName(appearance, "action")}
                        onClick={() => onSelect(alternative)}
                      >
                        {labels.select ?? "Select"}
                      </Button>
                    ) : null}
                  </div>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {features.map((feature) => (
              <TableRow key={feature.id} data-feature-id={feature.id}>
                <TableHead
                  scope="row"
                  className={businessSlotClassName(
                    appearance,
                    "feature",
                    presentationRecipes.comparisonCell,
                  )}
                >
                  {feature.label}
                </TableHead>
                {alternatives.map((alternative) => (
                  <TableCell
                    key={alternative.id}
                    className={businessSlotClassName(
                      appearance,
                      "value",
                      presentationRecipes.comparisonCell,
                    )}
                  >
                    {typeof feature.values[alternative.id] === "boolean"
                      ? feature.values[alternative.id]
                        ? labels.included ?? "Included"
                        : labels.notIncluded ?? "Not included"
                      : feature.values[alternative.id]}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
          </Table>
        </div>
        {appearance?.mobilePresentation ? (
          <div
            data-comparison-mobile
            className={businessSlotClassName(
              appearance,
              "comparison",
              [
                "sm:hidden",
                resolvePresentationMobileCollectionClassName(appearance),
              ].join(" "),
            )}
          >
            {alternatives.map((alternative) => (
              <Card
                key={alternative.id}
                data-alternative-mobile={alternative.id}
                data-alternative-id={alternative.id}
              >
                <CardHeader>
                  <CardTitle>{alternative.name}</CardTitle>
                  {alternative.description ? (
                    <p>{alternative.description}</p>
                  ) : null}
                  {alternative.recommended ? (
                    <Badge>{labels.recommended ?? "Recommended"}</Badge>
                  ) : null}
                </CardHeader>
                <CardContent className={presentationRecipes.cardContent}>
                  <dl className={presentationRecipes.featureList}>
                    {features.map((feature) => (
                      <div key={feature.id} data-feature-id={feature.id}>
                        <dt>{feature.label}</dt>
                        <dd>
                          {typeof feature.values[alternative.id] === "boolean"
                            ? feature.values[alternative.id]
                              ? labels.included ?? "Included"
                              : labels.notIncluded ?? "Not included"
                            : feature.values[alternative.id]}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {canSelect && onSelect ? (
                    <Button
                      type="button"
                      variant="outline"
                      data-action="select"
                      aria-pressed={selectedId === alternative.id}
                      className={businessSlotClassName(appearance, "action")}
                      onClick={() => onSelect(alternative)}
                    >
                      {labels.select ?? "Select"}
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
        ) : null}
        </>
      )}
    </PresentationCollection>
  );
}

export const featureComparisonViewDescriptor = definePresentationDescriptor({
  name: "FeatureComparisonView",
  category: "presentation",
  description: "Comparable alternatives arranged against explicit feature rows.",
  capabilities: ["feature-matrix", "alternative-selection", "recommendation"],
  industryTags: ["cross-industry"],
  useWhen: ["Users must compare named alternatives on the same criteria."],
  avoidWhen: ["Items do not share comparable features."],
  variants: ["table", "cards"],
  baseComponents: ["Card", "Badge", "Button", "Table"],
  sharedComponents: ["BusinessSurface"],
  actions: ["select"],
  states: presentationDataStates,
  responsive: ["comparison becomes horizontally scrollable"],
  copyRoot: "presentation/FeatureComparisonView",
  example: "examples/presentation/FeatureComparisonView.tsx",
});
