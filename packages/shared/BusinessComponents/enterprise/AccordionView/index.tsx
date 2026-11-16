import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface AccordionSection {
  readonly id: string;
  readonly label: string;
  readonly content: string;
}
export interface AccordionViewActions {
  readonly toggleSection: {
    readonly sectionId: string;
    readonly expectedExpanded: boolean;
    readonly expanded: boolean;
  };
}
export type AccordionViewVariant = "separated" | "flush";
export interface AccordionViewProps
  extends EnterpriseWorkspaceBaseProps<
    AccordionViewActions,
    AccordionViewVariant
  > {
  readonly sections: readonly AccordionSection[];
  readonly expandedIds: readonly string[];
}
export function AccordionView({
  sections,
  expandedIds,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: AccordionViewProps) {
  const safeSections = snapshotReadyWorkspaceFacts(state, sections, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Sections"}>
      <div
        data-view="AccordionView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "flush" ? "grid divide-y" : "grid gap-3",
        )}
      >
        {safeSections.map((section) => {
          const expanded = expandedIds.includes(section.id);
          return (
            <section
              key={section.id}
              data-section-id={section.id}
              data-item
              className={resolveWorkspaceSlotClassName(
                appearance,
                "item",
                "",
              )}
            >
              <h3>
                <Button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={`workspace-accordion-${section.id}`}
                  className={resolveWorkspaceSlotClassName(
                    appearance,
                    "actions",
                    "",
                  )}
                  disabled={
                    !permissions.actions?.toggleSection ||
                    !actions?.custom?.toggleSection
                  }
                  onClick={() =>
                    actions?.custom?.toggleSection?.({
                      sectionId: section.id,
                      expectedExpanded: expanded,
                      expanded: !expanded,
                    })
                  }
                >
                  {section.label}
                </Button>
              </h3>
              {expanded ? (
                <p
                  id={`workspace-accordion-${section.id}`}
                  className={resolveWorkspaceSlotClassName(
                    appearance,
                    "content",
                    "",
                  )}
                >
                  {section.content}
                </p>
              ) : null}
            </section>
          );
        })}
      </div>
    </BusinessSurface>
  );
}
export type AccordionViewAppearance = AccordionViewProps["appearance"];
export const accordionViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<AccordionViewActions>({
    name: "AccordionView",
    description: "Controlled disclosure of supplied content sections.",
    capabilities: ["controlled-disclosure"],
    actions: ["toggleSection"],
    requiredInputs: ["sections", "expandedIds"],
    variants: ["separated", "flush"],
    baseComponents: ["Button"],
    useWhen: "Dense content needs host-controlled disclosure.",
    avoidWhen: "Hidden content would change business authority.",
  });
