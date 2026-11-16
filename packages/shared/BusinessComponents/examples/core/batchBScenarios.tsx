import { type ComponentType, createElement } from "react";
import type { BusinessPermissions } from "../../contracts";
import { BentoGridView } from "../../core/BentoGridView";
import { BookingView } from "../../core/BookingView";
import { CalendarView } from "../../core/CalendarView";
import { CartView } from "../../core/CartView";
import { CatalogView } from "../../core/CatalogView";
import { ChartView } from "../../core/ChartView";
import { CommentsView } from "../../core/CommentsView";
import { ComparisonView } from "../../core/ComparisonView";
import { CountdownView } from "../../core/CountdownView";
import { DataIntakeView } from "../../core/DataIntakeView";
import { DocumentBuilderView } from "../../core/DocumentBuilderView";
import { FunnelView } from "../../core/FunnelView";
import { GalleryView } from "../../core/GalleryView";
import { GanttView } from "../../core/GanttView";
import { HeroShowcaseView } from "../../core/HeroShowcaseView";
import { InventoryView } from "../../core/InventoryView";
import { InvoiceView } from "../../core/InvoiceView";
import { LayoutView } from "../../core/LayoutView";
import { MapView } from "../../core/MapView";
import { MatrixView } from "../../core/MatrixView";
import { MediaPlayerView } from "../../core/MediaPlayerView";
import { PageSection } from "../../core/PageSection";
import { PivotTable } from "../../core/PivotTable";
import { PricingView } from "../../core/PricingView";
import { PrintView } from "../../core/PrintView";
import { ProcessStepsView } from "../../core/ProcessStepsView";
import { ProgressView } from "../../core/ProgressView";
import { QRCodeView } from "../../core/QRCodeView";
import { ReportView } from "../../core/ReportView";
import { ResourceMapView } from "../../core/ResourceMapView";
import { ResourceScheduleWorkbenchView } from "../../core/ResourceScheduleWorkbenchView";
import { ScorecardView } from "../../core/ScorecardView";
import { SurveyView } from "../../core/SurveyView";
import type { BatchBContentProps } from "../../core/shared/batchB";
import { TreeView } from "../../core/TreeView";
import { ValueCalculatorView } from "../../core/ValueCalculatorView";

const records = [
  {
    id: "example-1",
    values: { title: "Primary example", value: 42, status: "ready" },
  },
] as const;
const permissions = {
  canCreate: false,
  canUpdate: false,
  canDelete: false,
} as const;

function scenario(Component: ComponentType<BatchBContentProps>) {
  return function BatchBExample() {
    return createElement(Component, {
      records,
      fields: { title: "title", value: "value", status: "status" },
      state: { status: "ready" },
      labels: { title: Component.name },
    });
  };
}

function actionScenario<TActions extends object>(
  Component: ComponentType<
    BatchBContentProps & {
      readonly permissions: BusinessPermissions<TActions>;
    }
  >,
) {
  return function BatchBActionExample() {
    return createElement(Component, {
      records,
      fields: { title: "title", value: "value", status: "status" },
      permissions,
      state: { status: "ready" },
      labels: { title: Component.name },
    });
  };
}

export const GalleryViewExample = scenario(GalleryView);
export function CalendarViewExample() {
  return (
    <CalendarView
      records={records}
      fields={{ title: "title", value: "value", status: "status" }}
      permissions={permissions}
      state={{ status: "ready" }}
      labels={{ title: "CalendarView" }}
    />
  );
}
export const ChartViewExample = scenario(ChartView);
export const GanttViewExample = scenario(GanttView);
export const PageSectionExample = scenario(PageSection);
export const LayoutViewExample = scenario(LayoutView);
export const CartViewExample = actionScenario(CartView);
export function BookingViewExample() {
  return (
    <BookingView
      records={records}
      fields={{ title: "title", value: "value", status: "status" }}
      permissions={permissions}
      state={{ status: "ready" }}
      labels={{ title: "BookingView" }}
    />
  );
}
export const CatalogViewExample = scenario(CatalogView);
export const CommentsViewExample = scenario(CommentsView);
export const CountdownViewExample = scenario(CountdownView);
export const FunnelViewExample = scenario(FunnelView);
export const InventoryViewExample = actionScenario(InventoryView);
export const InvoiceViewExample = actionScenario(InvoiceView);
export const DataIntakeViewExample = actionScenario(DataIntakeView);
export const ComparisonViewExample = scenario(ComparisonView);
export const ScorecardViewExample = scenario(ScorecardView);
export const DocumentBuilderViewExample = actionScenario(DocumentBuilderView);
export const HeroShowcaseViewExample = scenario(HeroShowcaseView);
export const BentoGridViewExample = scenario(BentoGridView);
export const ResourceMapViewExample = scenario(ResourceMapView);
export const ValueCalculatorViewExample = actionScenario(ValueCalculatorView);
export const ProcessStepsViewExample = scenario(ProcessStepsView);
export const MapViewExample = scenario(MapView);
export const MatrixViewExample = scenario(MatrixView);
export const PivotTableExample = scenario(PivotTable);
export const MediaPlayerViewExample = actionScenario(MediaPlayerView);
export const PricingViewExample = actionScenario(PricingView);
export const PrintViewExample = actionScenario(PrintView);
export const ProgressViewExample = scenario(ProgressView);
export const QRCodeViewExample = actionScenario(QRCodeView);
export const ReportViewExample = actionScenario(ReportView);
export const SurveyViewExample = actionScenario(SurveyView);
export const TreeViewExample = actionScenario(TreeView);

export function ResourceScheduleWorkbenchViewExample() {
  return (
    <ResourceScheduleWorkbenchView
      resources={[{ id: "room-a", label: "Room A", capacity: 1 }]}
      slots={[
        {
          id: "morning",
          label: "Morning",
          startsAt: "09:00",
          endsAt: "10:00",
        },
      ]}
      allocations={[]}
      permissions={permissions}
      state={{ status: "ready" }}
      labels={{ title: "Resource schedule" }}
    />
  );
}
