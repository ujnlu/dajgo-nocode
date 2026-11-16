import type { ComponentType } from "react";
import { ActivityComposerViewExample } from "./ActivityComposerView";
import { ActivityLogViewExample } from "./ActivityLogView";
import { AttachmentGalleryViewExample } from "./AttachmentGalleryView";
import { CommissionTrackerViewExample } from "./CommissionTrackerView";
import { ConversionFunnelViewExample } from "./ConversionFunnelView";
import { CustomerHealthViewExample } from "./CustomerHealthView";
import { CustomerTimelineViewExample } from "./CustomerTimelineView";
import { ForecastTrendViewExample } from "./ForecastTrendView";
import { GoalProgressViewExample } from "./GoalProgressView";
import { LeadConversionViewExample } from "./LeadConversionView";
import { NextBestActionViewExample } from "./NextBestActionView";
import { PriceBookViewExample } from "./PriceBookView";
import { QuoteDocumentViewExample } from "./QuoteDocumentView";
import { SalesFunnelViewExample } from "./SalesFunnelView";

export interface EnterpriseSalesScenario {
  readonly name: string;
  readonly Component: ComponentType;
}

export const enterpriseSalesScenarios = [
  { name: "SalesFunnelView", Component: SalesFunnelViewExample },
  { name: "CustomerTimelineView", Component: CustomerTimelineViewExample },
  { name: "QuoteDocumentView", Component: QuoteDocumentViewExample },
  { name: "LeadConversionView", Component: LeadConversionViewExample },
  { name: "PriceBookView", Component: PriceBookViewExample },
  { name: "CommissionTrackerView", Component: CommissionTrackerViewExample },
  { name: "CustomerHealthView", Component: CustomerHealthViewExample },
  { name: "ConversionFunnelView", Component: ConversionFunnelViewExample },
  { name: "ActivityLogView", Component: ActivityLogViewExample },
  { name: "ActivityComposerView", Component: ActivityComposerViewExample },
  { name: "NextBestActionView", Component: NextBestActionViewExample },
  { name: "AttachmentGalleryView", Component: AttachmentGalleryViewExample },
  { name: "ForecastTrendView", Component: ForecastTrendViewExample },
  { name: "GoalProgressView", Component: GoalProgressViewExample },
] as const satisfies readonly EnterpriseSalesScenario[];
