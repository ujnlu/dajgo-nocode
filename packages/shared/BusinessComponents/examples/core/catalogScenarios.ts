import type { ComponentType } from "react";
import * as batchBScenarios from "./batchBScenarios";
import * as batchCScenarios from "./batchCScenarios";
import * as scenarios from "./scenarios";

export interface CoreCatalogScenario {
  readonly name: string;
  readonly Component: ComponentType;
}

export const coreCatalogScenarios = [
  { name: "EntityList", Component: scenarios.EntityListExample },
  { name: "EntityDetail", Component: scenarios.EntityDetailExample },
  { name: "DetailView", Component: scenarios.DetailViewExample },
  { name: "EntityForm", Component: scenarios.EntityFormExample },
  { name: "KanbanBoard", Component: scenarios.KanbanBoardExample },
  { name: "Timeline", Component: scenarios.TimelineExample },
  { name: "Dashboard", Component: scenarios.DashboardExample },
  { name: "WorkflowView", Component: scenarios.WorkflowViewExample },
  {
    name: "WorkflowConfigView",
    Component: scenarios.WorkflowConfigViewExample,
  },
  { name: "FieldSectionView", Component: scenarios.FieldSectionViewExample },
  { name: "EditableGridView", Component: scenarios.EditableGridViewExample },
  { name: "QueryControlView", Component: scenarios.QueryControlViewExample },
  { name: "RepeaterView", Component: scenarios.RepeaterViewExample },
  { name: "CompositeView", Component: scenarios.CompositeViewExample },
  { name: "TabContainerView", Component: scenarios.TabContainerViewExample },
  { name: "StatsGridView", Component: scenarios.StatsGridViewExample },
  { name: "SplitView", Component: scenarios.SplitViewExample },
  { name: "GalleryView", Component: batchBScenarios.GalleryViewExample },
  { name: "CalendarView", Component: batchBScenarios.CalendarViewExample },
  { name: "ChartView", Component: batchBScenarios.ChartViewExample },
  { name: "GanttView", Component: batchBScenarios.GanttViewExample },
  { name: "PageSection", Component: batchBScenarios.PageSectionExample },
  { name: "LayoutView", Component: batchBScenarios.LayoutViewExample },
  { name: "CartView", Component: batchBScenarios.CartViewExample },
  { name: "BookingView", Component: batchBScenarios.BookingViewExample },
  { name: "CatalogView", Component: batchBScenarios.CatalogViewExample },
  { name: "CommentsView", Component: batchBScenarios.CommentsViewExample },
  { name: "CountdownView", Component: batchBScenarios.CountdownViewExample },
  { name: "FunnelView", Component: batchBScenarios.FunnelViewExample },
  { name: "InventoryView", Component: batchBScenarios.InventoryViewExample },
  { name: "InvoiceView", Component: batchBScenarios.InvoiceViewExample },
  { name: "DataIntakeView", Component: batchBScenarios.DataIntakeViewExample },
  { name: "ComparisonView", Component: batchBScenarios.ComparisonViewExample },
  { name: "ScorecardView", Component: batchBScenarios.ScorecardViewExample },
  {
    name: "DocumentBuilderView",
    Component: batchBScenarios.DocumentBuilderViewExample,
  },
  {
    name: "HeroShowcaseView",
    Component: batchBScenarios.HeroShowcaseViewExample,
  },
  { name: "BentoGridView", Component: batchBScenarios.BentoGridViewExample },
  { name: "ResourceMapView", Component: batchBScenarios.ResourceMapViewExample },
  {
    name: "ResourceScheduleWorkbenchView",
    Component: batchBScenarios.ResourceScheduleWorkbenchViewExample,
  },
  {
    name: "ValueCalculatorView",
    Component: batchBScenarios.ValueCalculatorViewExample,
  },
  {
    name: "ProcessStepsView",
    Component: batchBScenarios.ProcessStepsViewExample,
  },
  { name: "MapView", Component: batchBScenarios.MapViewExample },
  { name: "MatrixView", Component: batchBScenarios.MatrixViewExample },
  { name: "PivotTable", Component: batchBScenarios.PivotTableExample },
  {
    name: "MediaPlayerView",
    Component: batchBScenarios.MediaPlayerViewExample,
  },
  { name: "PricingView", Component: batchBScenarios.PricingViewExample },
  { name: "PrintView", Component: batchBScenarios.PrintViewExample },
  { name: "ProgressView", Component: batchBScenarios.ProgressViewExample },
  { name: "QRCodeView", Component: batchBScenarios.QRCodeViewExample },
  { name: "ReportView", Component: batchBScenarios.ReportViewExample },
  { name: "SurveyView", Component: batchBScenarios.SurveyViewExample },
  { name: "TreeView", Component: batchBScenarios.TreeViewExample },
  {
    name: "ObjectManagerView",
    Component: batchCScenarios.ObjectManagerViewExample,
  },
  {
    name: "RoleManagerView",
    Component: batchCScenarios.RoleManagerViewExample,
  },
  {
    name: "AppStudioView",
    Component: batchCScenarios.AppStudioViewExample,
  },
  {
    name: "SandboxedEmbedView",
    Component: batchCScenarios.SandboxedEmbedViewExample,
  },
  { name: "AgentPanel", Component: batchCScenarios.AgentPanelExample },
  { name: "ChatView", Component: batchCScenarios.ChatViewExample },
  {
    name: "CodeEditorView",
    Component: batchCScenarios.CodeEditorViewExample,
  },
  { name: "ContactView", Component: batchCScenarios.ContactViewExample },
  { name: "EmailView", Component: batchCScenarios.EmailViewExample },
  {
    name: "FileManagerView",
    Component: batchCScenarios.FileManagerViewExample,
  },
  { name: "LogView", Component: batchCScenarios.LogViewExample },
  {
    name: "CommandCenterView",
    Component: batchCScenarios.CommandCenterViewExample,
  },
  { name: "LoginView", Component: batchCScenarios.LoginViewExample },
  {
    name: "NotificationView",
    Component: batchCScenarios.NotificationViewExample,
  },
  {
    name: "PermissionView",
    Component: batchCScenarios.PermissionViewExample,
  },
  { name: "ProfileView", Component: batchCScenarios.ProfileViewExample },
  {
    name: "RichTextView",
    Component: batchCScenarios.RichTextViewExample,
  },
  { name: "SettingsView", Component: batchCScenarios.SettingsViewExample },
  {
    name: "SocialFeedView",
    Component: batchCScenarios.SocialFeedViewExample,
  },
  { name: "WizardView", Component: batchCScenarios.WizardViewExample },
] as const satisfies readonly CoreCatalogScenario[];
