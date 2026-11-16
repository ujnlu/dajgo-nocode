import { type KeyboardEvent, useState } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import type {
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
} from "../../contracts";
import { businessSlotClassName } from "../../shared/businessAppearance";
import {
  PresentationCollection,
  type PresentationCollectionSlot,
  type PresentationSlots,
} from "../PresentationCollection";
import {
  definePresentationDescriptor,
  presentationDataStates,
  presentationVariantRecipes,
  resolvePresentationMobileCollectionClassName,
} from "../presentation-recipes";

export interface FAQAccordionItem {
  readonly id: string;
  readonly question: string;
  readonly answer: string;
}

export type FAQAccordionViewSlot =
  | PresentationCollectionSlot
  | "accordion"
  | "item"
  | "question"
  | "answer";
export type FAQAccordionViewAppearance = BusinessAppearance<
  "single" | "split",
  FAQAccordionViewSlot
>;
export interface FAQAccordionViewProps {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly items: readonly FAQAccordionItem[];
  readonly value?: string;
  readonly defaultValue?: string;
  readonly onValueChange?: (value: string) => void;
  readonly appearance?: FAQAccordionViewAppearance;
  readonly slots?: PresentationSlots;
}

export function FAQAccordionView({
  state,
  labels,
  items,
  value,
  defaultValue,
  onValueChange,
  appearance,
  slots,
}: FAQAccordionViewProps) {
  const variant = appearance?.variant ?? "single";
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue ?? "");
  const openValue = value ?? uncontrolledValue;
  const updateValue = (nextValue: string) => {
    if (value === undefined) {
      setUncontrolledValue(nextValue);
    }
    onValueChange?.(nextValue);
  };
  const handleTriggerKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    itemId: string,
  ) => {
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }
    event.preventDefault();
    updateValue(openValue === itemId ? "" : itemId);
  };

  return (
    <PresentationCollection
      name="FAQAccordionView"
      marker="faq-accordion"
      state={state}
      labels={labels}
      appearance={appearance}
      slots={slots}
    >
      <Accordion
        type="single"
        collapsible
        value={openValue}
        onValueChange={updateValue}
        className={businessSlotClassName(
          appearance,
          "accordion",
          [
            presentationVariantRecipes.faq[variant],
            resolvePresentationMobileCollectionClassName(appearance),
          ]
            .filter(Boolean)
            .join(" "),
        )}
      >
        {items.map((item) => (
          <AccordionItem
            key={item.id}
            value={item.id}
            data-faq-id={item.id}
            className={businessSlotClassName(appearance, "item")}
          >
            <AccordionTrigger
              className={businessSlotClassName(appearance, "question")}
              onKeyDown={(event) => handleTriggerKeyDown(event, item.id)}
            >
              {item.question}
            </AccordionTrigger>
            <AccordionContent
              className={businessSlotClassName(appearance, "answer")}
            >
              {item.answer}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </PresentationCollection>
  );
}

export const faqAccordionViewDescriptor = definePresentationDescriptor({
  name: "FAQAccordionView",
  category: "presentation",
  description: "Keyboard-operable question and answer disclosure.",
  capabilities: ["faq", "disclosure", "controlled-value"],
  industryTags: ["cross-industry"],
  useWhen: ["Users need concise answers without expanding page length."],
  avoidWhen: ["Answers require a searchable knowledge base or workflow."],
  variants: ["single", "split"],
  baseComponents: ["Accordion"],
  sharedComponents: ["BusinessSurface"],
  actions: ["value-change"],
  states: presentationDataStates,
  responsive: ["split disclosure becomes a single column"],
  copyRoot: "presentation/FAQAccordionView",
  example: "examples/presentation/FAQAccordionView.tsx",
});
