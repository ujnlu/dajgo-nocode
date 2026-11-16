import type { ComponentType } from "react";
import BrandMarqueeViewExample from "./BrandMarqueeView";
import EventScheduleViewExample from "./EventScheduleView";
import FAQAccordionViewExample from "./FAQAccordionView";
import FeatureComparisonViewExample from "./FeatureComparisonView";
import IntegrationGridViewExample from "./IntegrationGridView";
import MetricStoryViewExample from "./MetricStoryView";
import PricingTiersViewExample from "./PricingTiersView";
import TestimonialWallViewExample from "./TestimonialWallView";

export interface PresentationCatalogScenario {
  readonly name: string;
  readonly Component: ComponentType;
}

export const presentationCatalogScenarios = [
  { name: "BrandMarqueeView", Component: BrandMarqueeViewExample },
  { name: "MetricStoryView", Component: MetricStoryViewExample },
  { name: "FeatureComparisonView", Component: FeatureComparisonViewExample },
  { name: "TestimonialWallView", Component: TestimonialWallViewExample },
  { name: "PricingTiersView", Component: PricingTiersViewExample },
  { name: "FAQAccordionView", Component: FAQAccordionViewExample },
  { name: "IntegrationGridView", Component: IntegrationGridViewExample },
  { name: "EventScheduleView", Component: EventScheduleViewExample },
] as const satisfies readonly PresentationCatalogScenario[];
