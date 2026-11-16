import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Item, ItemContent, ItemGroup } from "@/components/ui/item";
import { ScrollArea } from "@/components/ui/scroll-area";
import type {
  BusinessActions,
  BusinessAppearance,
  BusinessDataState,
  BusinessRecord,
} from "../../contracts";
import { BusinessSurface } from "../../shared";
import { resolveCoreAppearanceClassName } from "./coreAppearance";
import { coreDataStates, defineCoreDescriptor } from "./descriptor";
import { coreRecordValues } from "./models";

export type BatchBVariant = "default" | "compact" | "focused";
export type BatchBSlot = "root" | "summary" | "collection" | "item" | "actions";
export type BatchBAppearance = BusinessAppearance<BatchBVariant, BatchBSlot>;

export type BatchBActions<TActionPayloads extends object> = BusinessActions<
  BusinessRecord,
  BusinessRecord["values"],
  {
    readonly recordId: string;
    readonly values: Partial<BusinessRecord["values"]>;
  },
  TActionPayloads
>;

// A View's contract declares the columns it promises to show, but a card component
// projects a fixed shape (title, value, status, image) and silently drops the rest:
// the browser audit then reports "did not render declared field" on a surface whose
// component could never have rendered it. Carrying the declared columns beside the
// role fields lets the card project what the contract actually promised.
export interface BatchBDeclaredField {
  readonly name: string;
  readonly label?: string;
}

export interface BatchBContentProps {
  readonly records?: readonly BusinessRecord[];
  readonly fields?: {
    readonly declared?: readonly BatchBDeclaredField[];
    readonly title: string;
    readonly value?: string;
    readonly status?: string;
    readonly group?: string;
    readonly description?: string;
    readonly category?: string;
    readonly latitude?: string;
    readonly longitude?: string;
    readonly image?: string;
    readonly subtitle?: string;
  };
  readonly state: BusinessDataState;
  readonly labels: Readonly<Record<string, string | undefined>>;
  readonly appearance?: BatchBAppearance;
  readonly summary?: ReactNode;
}

export interface BatchBRecipe {
  readonly name: string;
  readonly role: string;
  readonly itemRole: string;
  readonly capability: string;
  readonly useWhen: string;
  readonly avoidWhen: string;
  readonly variants: readonly [BatchBVariant, BatchBVariant, BatchBVariant];
  readonly emptyLabel: string;
}

const densityClasses = {
  compact: "gap-3 p-3",
  comfortable: "gap-4 p-4",
  spacious: "gap-6 p-6",
} as const;
const surfaceClasses = {
  flat: "bg-transparent",
  outlined: "border bg-background",
  elevated: "border bg-card",
} as const;
const radiusClasses = {
  none: "rounded-none",
  small: "rounded-sm",
  medium: "rounded-md",
  large: "rounded-xl",
} as const;
const elevationClasses = {
  none: "shadow-none",
  subtle: "shadow-sm",
  overlay: "shadow-xl",
} as const;
const mobileClasses = {
  stack: "max-sm:flex max-sm:flex-col",
  cards: "max-sm:grid max-sm:grid-cols-1",
  "drill-in": "max-sm:block max-sm:[&>[data-record-id]:not(:first-child)]:hidden",
} as const;
const emphasisClasses = {
  content: "text-foreground",
  status: "border-l-4 border-l-primary",
  action: "ring-1 ring-primary/30",
  media: "overflow-hidden",
} as const;
const imageClasses = {
  none: "[&_img]:hidden",
  cover: "[&_img]:h-full [&_img]:w-full [&_img]:object-cover",
  contain: "[&_img]:h-full [&_img]:w-full [&_img]:object-contain",
  background: "relative [&_img]:absolute [&_img]:inset-0 [&_img]:-z-10",
} as const;
const detailClasses = {
  inline: "[&_[data-detail]]:static",
  sheet: "[&_[data-detail]]:fixed [&_[data-detail]]:inset-y-0 [&_[data-detail]]:right-0",
  dialog: "[&_[data-detail]]:fixed [&_[data-detail]]:inset-1/2",
  page: "[&_[data-detail]]:min-h-screen",
} as const;

export function resolveBatchBAppearanceClassName<
  TVariant extends string,
  TSlot extends string,
>(
  appearance: BusinessAppearance<TVariant, TSlot> | undefined,
): string {
  return resolveCoreAppearanceClassName(appearance, [
    "min-w-0",
    appearance?.density === undefined
      ? densityClasses.comfortable
      : densityClasses[appearance.density],
    appearance?.surface === undefined
      ? surfaceClasses.flat
      : surfaceClasses[appearance.surface],
    appearance?.radius === undefined
      ? radiusClasses.medium
      : radiusClasses[appearance.radius],
    appearance?.elevation === undefined
      ? elevationClasses.none
      : elevationClasses[appearance.elevation],
    appearance?.emphasis === undefined
      ? undefined
      : emphasisClasses[appearance.emphasis],
    appearance?.imageTreatment === undefined
      ? undefined
      : imageClasses[appearance.imageTreatment],
    appearance?.detailPresentation === undefined
      ? undefined
      : detailClasses[appearance.detailPresentation],
    appearance?.mobilePresentation === undefined
      ? mobileClasses.stack
      : mobileClasses[appearance.mobilePresentation],
  ].join(" "));
}

function collectionClassName(appearance: BatchBAppearance | undefined): string {
  const variant = appearance?.variant ?? "default";
  const structural =
    variant === "focused"
      ? "grid min-w-0 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]"
      : variant === "compact"
        ? "grid min-w-0 gap-2"
        : "grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3";
  return [
    structural,
    appearance?.mobilePresentation === undefined
      ? mobileClasses.stack
      : mobileClasses[appearance.mobilePresentation],
    appearance?.classNames?.collection,
  ]
    .filter(Boolean)
    .join(" ");
}

export interface BatchBFrameProps {
  readonly recipe: BatchBRecipe;
  readonly state: BusinessDataState;
  readonly labels: Readonly<Record<string, string | undefined>>;
  readonly appearance?: BatchBAppearance;
  readonly summary?: ReactNode;
  readonly items: readonly ReactNode[];
}

export function BatchBFrame({
  recipe,
  state,
  labels,
  appearance,
  summary,
  items,
}: BatchBFrameProps) {
  const variant = appearance?.variant ?? "default";
  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? recipe.name}
      description={labels.description}
      appearance={{
        variant: "workspace",
        classNames: { root: resolveBatchBAppearanceClassName(appearance) },
      }}
    >
      <section
        data-view={recipe.name}
        data-semantic-role={recipe.role}
        data-variant={variant}
        aria-label={labels.collection ?? recipe.emptyLabel}
      >
        {summary === undefined ? null : (
          <header
            data-region="summary"
            className={appearance?.classNames?.summary ?? "mb-4 min-w-0"}
          >
            {summary}
          </header>
        )}
        {variant === "focused" ? (
          <div
            data-region="collection"
            className={collectionClassName(appearance)}
          >
            <article data-region="primary">{items.at(0)}</article>
            <aside data-region="context">{items.slice(1)}</aside>
          </div>
        ) : (
          <ScrollArea data-region="collection" className="max-h-[70vh]">
            <ItemGroup className={collectionClassName(appearance)}>
              {items.map((item, index) => (
                <Item key={index} role="listitem" size={variant === "compact" ? "sm" : "default"}>
                  <ItemContent>{item}</ItemContent>
                </Item>
              ))}
            </ItemGroup>
          </ScrollArea>
        )}
      </section>
    </BusinessSurface>
  );
}

export function batchBTitle(
  record: BusinessRecord,
  fields: BatchBContentProps["fields"],
): string {
  const value = coreRecordValues(record)[fields?.title ?? "title"];
  return value === null || value === undefined ? "" : String(value);
}

export function batchBValue(
  record: BusinessRecord,
  fields: BatchBContentProps["fields"],
) {
  return coreRecordValues(record)[fields?.value ?? fields?.title ?? "title"] ?? null;
}

export interface BatchBCardProps {
  readonly record: BusinessRecord;
  readonly fields: BatchBContentProps["fields"];
  readonly itemRole: string;
  readonly appearance?: BatchBAppearance;
  readonly children: ReactNode;
  readonly actions?: ReactNode;
}

// The card already renders the title, the value and the status, so repeating them as
// facts would only duplicate the surface. Everything else the View declared is a fact
// the record carries and the card does not show.
export function batchBDeclaredFacts(
  record: BusinessRecord,
  fields: BatchBContentProps["fields"],
) {
  const projected = new Set(
    [
      fields?.title,
      fields?.value,
      fields?.status,
      fields?.subtitle,
      fields?.description,
      fields?.image,
      fields?.category,
      fields?.group,
      fields?.latitude,
      fields?.longitude,
    ].filter((name): name is string => typeof name === "string" && name.length > 0),
  );
  const seen = new Set<string>();
  return (fields?.declared ?? [])
    .filter((field) => {
      if (!field?.name || projected.has(field.name) || seen.has(field.name)) return false;
      seen.add(field.name);
      return true;
    })
    .map((field) => {
      const value = coreRecordValues(record)[field.name];
      return {
        name: field.name,
        label: field.label ?? field.name,
        // A declared column with no value on this record still has to read as the
        // column it is: an omitted row looks the same as a column nobody projected.
        value: value === null || value === undefined || value === "" ? "—" : String(value),
      };
    });
}

export function BatchBCard({
  record,
  fields,
  itemRole,
  appearance,
  children,
  actions,
}: BatchBCardProps) {
  const status =
    fields?.status === undefined ? undefined : coreRecordValues(record)[fields.status];
  const declaredFacts = batchBDeclaredFacts(record, fields);
  // Printing every declared column as a label/value row is the record-table reading of
  // a card, and it was the only one: a memorial for a grieving family listed Nome,
  // Nascimento, Falecimento, Jazigo and Situação as five rows because its View declared
  // five columns. It stays the default -- an operator scanning records wants exactly
  // that -- but it is now a decision the surface can make. `none` hands the facts to
  // the composition passed as children; browser QA still requires each declared field
  // to be visible and bound, so it moves them rather than dropping them.
  const factsPresentation = appearance?.factsPresentation ?? "list";
  return (
    <Card
      data-record-id={record.id}
      data-item-role={itemRole}
      className={appearance?.classNames?.item}
    >
      <CardHeader>
        <CardTitle>{batchBTitle(record, fields)}</CardTitle>
        {status === undefined ? null : (
          <Badge variant="secondary">{String(status)}</Badge>
        )}
      </CardHeader>
      <CardContent>
        {children}
        {declaredFacts.length === 0 || factsPresentation === "none" ? null : (
          <dl
            data-region="declared-fields"
            data-facts-presentation={factsPresentation}
            className={
              factsPresentation === "inline"
                ? "mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm"
                : "mt-3 grid gap-x-4 gap-y-1 text-sm"
            }
          >
            {declaredFacts.map((fact) => (
              <div key={fact.name} className="flex gap-2">
                <dt data-field-name={fact.name} className="opacity-60">
                  {fact.label}
                </dt>
                <dd data-field-value={fact.value}>{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {actions === undefined ? null : (
          <div
            data-region="actions"
            className={appearance?.classNames?.actions}
          >
            {actions}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function defineBatchBDescriptor(
  recipe: BatchBRecipe,
  actions: readonly string[] = [],
  baseComponents: readonly string[] = [
    "Card",
    "Button",
    "Badge",
    "Item",
    "ScrollArea",
  ],
) {
  return defineCoreDescriptor({
    name: recipe.name,
    category: "core",
    description: `${recipe.name} provides a bounded ${recipe.role} composition.`,
    capabilities: [recipe.capability, recipe.role],
    industryTags: ["cross-industry"],
    useWhen: [recipe.useWhen],
    avoidWhen: [recipe.avoidWhen],
    variants: recipe.variants,
    baseComponents: [...new Set([...baseComponents, "Item", "ScrollArea"])],
    sharedComponents: ["BusinessSurface"],
    actions,
    states: coreDataStates,
    responsive: ["semantic regions collapse without changing record meaning"],
    copyRoot: `core/${recipe.name}`,
    example: `examples/core/${recipe.name}.tsx`,
  });
}
