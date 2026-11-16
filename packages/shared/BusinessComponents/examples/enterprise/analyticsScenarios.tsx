import type { ComponentType } from "react";
import { AnalyticsDashboardView } from "../../enterprise/AnalyticsDashboardView";
import { BulkActionView } from "../../enterprise/BulkActionView";
import { BulkEditView } from "../../enterprise/BulkEditView";
import { CohortView } from "../../enterprise/CohortView";
import { ColumnConfiguratorView } from "../../enterprise/ColumnConfiguratorView";
import { ConflictResolverView } from "../../enterprise/ConflictResolverView";
import { CrossFilterView } from "../../enterprise/CrossFilterView";
import { DashboardFilterView } from "../../enterprise/DashboardFilterView";
import { DataQualityView } from "../../enterprise/DataQualityView";
import { DecisionTableView } from "../../enterprise/DecisionTableView";
import { DrilldownChartView } from "../../enterprise/DrilldownChartView";
import { DuplicateManagerView } from "../../enterprise/DuplicateManagerView";
import { ExportBuilderView } from "../../enterprise/ExportBuilderView";
import { FavoritesView } from "../../enterprise/FavoritesView";
import { FieldMappingView } from "../../enterprise/FieldMappingView";
import { GaugeView } from "../../enterprise/GaugeView";
import { GroupedListView } from "../../enterprise/GroupedListView";
import { HeatmapView } from "../../enterprise/HeatmapView";
import { ImportWizardView } from "../../enterprise/ImportWizardView";
import { LeaderboardView } from "../../enterprise/LeaderboardView";
import { MassUpdateView } from "../../enterprise/MassUpdateView";
import { QuickActionBarView } from "../../enterprise/QuickActionBarView";
import { RecentRecordsView } from "../../enterprise/RecentRecordsView";
import { RecordComparisonView } from "../../enterprise/RecordComparisonView";
import { RecordFollowView } from "../../enterprise/RecordFollowView";
import { RecordHierarchyView } from "../../enterprise/RecordHierarchyView";
import { RecordHighlightsView } from "../../enterprise/RecordHighlightsView";
import { RecordMergeView } from "../../enterprise/RecordMergeView";
import { RelatedListView } from "../../enterprise/RelatedListView";
import { SavedFilterBuilderView } from "../../enterprise/SavedFilterBuilderView";
import { SegmentationView } from "../../enterprise/SegmentationView";
import { SnapshotComparisonView } from "../../enterprise/SnapshotComparisonView";
import { SpreadsheetGridView } from "../../enterprise/SpreadsheetGridView";
import { TargetActualView } from "../../enterprise/TargetActualView";
import { TrendComparisonView } from "../../enterprise/TrendComparisonView";
import { WaterfallView } from "../../enterprise/WaterfallView";

const permissions = { canCreate: false, canUpdate: false, canDelete: false } as const;
const ready = { status: "ready" } as const;
const ignoreIntent = () => undefined;
const base = { state: ready, permissions, appearance: { surface: "outlined" as const } };
const changes = [{ fieldId: "status", before: "open", after: "resolved" }] as const;

export function AnalyticsDashboardViewExample() { return <AnalyticsDashboardView {...base} labels={{ title: "Operations pulse" }} metrics={[{ id: "resolved", label: "Resolved cases", suppliedValue: 42, status: "healthy" }]} />; }
export function DecisionTableViewExample() { return <DecisionTableView {...base} labels={{ title: "Routing decisions" }} decisions={[{ id: "route", inputLabel: "Priority is urgent", outcome: "Tier 2", status: "matched" }]} />; }
export function GaugeViewExample() { return <GaugeView {...base} labels={{ title: "Capacity" }} gauges={[{ id: "utilization", label: "Utilization", suppliedValue: 72, suppliedMinimum: 0, suppliedMaximum: 100, status: "normal" }]} />; }
export function WaterfallViewExample() { return <WaterfallView {...base} labels={{ title: "Net movement" }} steps={[{ id: "opening", label: "Opening", suppliedDelta: 12, suppliedRunningTotal: 12 }]} />; }
export function CohortViewExample() { return <CohortView {...base} labels={{ title: "Retention cohorts" }} cohorts={[{ id: "august", label: "August", suppliedSize: 80, suppliedRetention: 62.5 }]} />; }
export function HeatmapViewExample() { return <HeatmapView {...base} labels={{ title: "Demand heatmap" }} cells={[{ id: "monday-9", rowLabel: "Monday", columnLabel: "09:00", suppliedValue: 18 }]} />; }
export function TrendComparisonViewExample() { return <TrendComparisonView {...base} labels={{ title: "Trend comparison" }} series={[{ id: "actual", label: "Actual", points: [{ id: "august", label: "August", suppliedValue: 30 }] }]} />; }
export function TargetActualViewExample() { return <TargetActualView {...base} labels={{ title: "Targets" }} items={[{ id: "resolution", label: "Resolution", suppliedTarget: 40, suppliedActual: 36, suppliedVariance: -4 }]} />; }
export function LeaderboardViewExample() { return <LeaderboardView {...base} labels={{ title: "Team leaderboard" }} entries={[{ id: "team-a", label: "Team A", suppliedRank: 1, suppliedScore: 98 }]} />; }
export function SegmentationViewExample() { return <SegmentationView {...base} labels={{ title: "Segments" }} segments={[{ id: "enterprise", label: "Enterprise", suppliedCount: 24, suppliedPercent: 60 }]} />; }
export function DrilldownChartViewExample() { return <DrilldownChartView {...base} labels={{ title: "Regional drilldown" }} currentPath={["global"]} nodes={[{ id: "west", label: "West", parentId: "global", suppliedValue: 24 }]} />; }
export function SnapshotComparisonViewExample() { return <SnapshotComparisonView {...base} labels={{ title: "Snapshot changes" }} baseSnapshotId="baseline" comparisonSnapshotId="current" comparisons={[{ id: "status", fieldLabel: "Status", before: "open", after: "resolved" }]} />; }

export function BulkEditViewExample() { return <BulkEditView {...base} labels={{ title: "Bulk edit" }} selection={[{ recordId: "case-1", expectedRevision: "rev-1" }]} changes={changes} />; }
export function RecordHighlightsViewExample() { return <RecordHighlightsView {...base} labels={{ title: "Highlights" }} recordId="case-1" highlights={[{ id: "priority", label: "Priority", value: "Urgent" }]} />; }
export function RelatedListViewExample() { return <RelatedListView {...base} labels={{ title: "Related contacts" }} primaryRecordId="account-1" relationId="contacts" records={[{ id: "contact-1", label: "Sam Lee", status: "active" }]} />; }
export function RecordComparisonViewExample() { return <RecordComparisonView {...base} labels={{ title: "Record comparison" }} fields={[{ id: "status", label: "Status" }]} records={[{ id: "case-1", label: "Case 1", values: { status: "open" } }, { id: "case-2", label: "Case 2", values: { status: "resolved" } }]} />; }
export function RecordHierarchyViewExample() { return <RecordHierarchyView {...base} labels={{ title: "Account hierarchy" }} records={[{ id: "global", label: "Global account" }, { id: "regional", label: "Regional account", parentId: "global" }]} />; }
export function DuplicateManagerViewExample() { return <DuplicateManagerView {...base} labels={{ title: "Duplicate review" }} groups={[{ id: "group-1", canonicalRecordId: "account-1", candidateRecordIds: ["account-2"], expectedRevisions: { "account-1": "rev-1", "account-2": "rev-2" } }]} />; }
export function RecentRecordsViewExample() { return <RecentRecordsView {...base} labels={{ title: "Recent records" }} records={[{ id: "case-1", label: "Installation case", lastOpenedAt: "2026-08-06T08:00:00.000Z" }]} />; }
export function FavoritesViewExample() { return <FavoritesView {...base} labels={{ title: "Favorites" }} records={[{ id: "account-1", label: "Northwind", favorite: true, expectedRevision: "rev-1" }]} />; }
export function RecordFollowViewExample() { return <RecordFollowView {...base} labels={{ title: "Following" }} records={[{ id: "case-1", label: "Installation case", following: true, expectedRevision: "rev-1" }]} />; }
export function QuickActionBarViewExample() { return <QuickActionBarView {...base} labels={{ title: "Quick actions" }} recordId="case-1" expectedRevision="rev-1" availableActions={[{ id: "archive", label: "Archive" }]} />; }
export function RecordMergeViewExample() { return <RecordMergeView {...base} labels={{ title: "Merge records" }} plans={[{ id: "merge-1", sourceRecordId: "account-2", targetRecordId: "account-1", expectedSourceRevision: "rev-2", expectedTargetRevision: "rev-1", changes }]} />; }
export function MassUpdateViewExample() { return <MassUpdateView {...base} labels={{ title: "Mass update" }} selection={[{ recordId: "case-1", expectedRevision: "rev-1" }]} changes={changes} />; }
export function BulkActionViewExample() { return <BulkActionView {...base} labels={{ title: "Bulk actions" }} availableActions={[{ id: "close", label: "Close" }]} records={[{ id: "case-1", status: "open" }]} />; }
export function SpreadsheetGridViewExample() { return <SpreadsheetGridView {...base} labels={{ title: "Record grid" }} columns={[{ id: "status", label: "Status" }]} rows={[{ id: "case-1", expectedRevision: "rev-1", cells: { status: "open" } }]} editCandidates={[{ rowId: "case-1", columnId: "status", before: "open", after: "resolved", expectedRevision: "rev-1" }]} />; }

export function ImportWizardViewExample() { return <ImportWizardView {...base} labels={{ title: "Import accounts" }} plans={[{ id: "import-1", fileName: "accounts.csv", status: "validated", mappings: [{ sourceField: "Account", targetField: "accountName" }] }]} />; }
export function ExportBuilderViewExample() { return <ExportBuilderView {...base} labels={{ title: "Export accounts" }} configurations={[{ id: "export-1", format: "csv", status: "draft", columnIds: ["accountName"], filterSnapshot: { status: "active" } }]} />; }
export function DataQualityViewExample() { return <DataQualityView {...base} labels={{ title: "Data quality" }} issues={[{ id: "issue-1", recordId: "contact-1", fieldId: "email", currentValue: "a@", suggestedValue: "a@example.com", status: "open", expectedRevision: "rev-1" }]} />; }
export function FieldMappingViewExample() { return <FieldMappingView {...base} labels={{ title: "Field mappings" }} mappings={[{ id: "mapping-1", sourceField: "Account", currentTargetField: "name", proposedTargetField: "accountName", expectedRevision: "rev-1" }]} />; }
export function ConflictResolverViewExample() { return <ConflictResolverView {...base} labels={{ title: "Conflicts" }} conflicts={[{ id: "conflict-1", recordId: "case-1", fieldId: "status", baseValue: "open", localValue: "pending", remoteValue: "closed", selectedValue: "pending", expectedRevision: "rev-1" }]} />; }
export function SavedFilterBuilderViewExample() { return <SavedFilterBuilderView {...base} labels={{ title: "Saved filters" }} filters={[{ id: "active", name: "Active", clauses: [{ fieldId: "status", value: "active" }], status: "draft", expectedRevision: "rev-1" }]} />; }
export function ColumnConfiguratorViewExample() { return <ColumnConfiguratorView {...base} labels={{ title: "Columns" }} configurations={[{ id: "columns-1", availableColumns: [{ id: "name", label: "Name" }], visibleColumnIds: ["name"], expectedRevision: "rev-1" }]} />; }
export function CrossFilterViewExample() { return <CrossFilterView {...base} labels={{ title: "Cross filter" }} filters={[{ id: "regions", dimensions: [{ dimensionId: "region", selectedValues: ["west"] }], expectedRevision: "rev-1" }]} />; }
export function DashboardFilterViewExample() { return <DashboardFilterView {...base} labels={{ title: "Dashboard filter" }} filters={[{ id: "filter-1", dashboardId: "operations", filterSnapshot: { status: "active" }, expectedRevision: "rev-1" }]} />; }
export function GroupedListViewExample() { return <GroupedListView {...base} labels={{ title: "Cases by status" }} groups={[{ id: "active", label: "Active" }]} records={[{ id: "case-1", label: "Installation case", groupId: "active" }]} />; }

export const enterpriseAnalyticsScenarios: readonly {
  readonly name: string;
  readonly Component: ComponentType;
}[] = [
  AnalyticsDashboardViewExample, DecisionTableViewExample, GaugeViewExample, WaterfallViewExample,
  CohortViewExample, HeatmapViewExample, TrendComparisonViewExample, TargetActualViewExample,
  LeaderboardViewExample, SegmentationViewExample, DrilldownChartViewExample, SnapshotComparisonViewExample,
  BulkEditViewExample, RecordHighlightsViewExample, RelatedListViewExample, RecordComparisonViewExample,
  RecordHierarchyViewExample, DuplicateManagerViewExample, RecentRecordsViewExample, FavoritesViewExample,
  RecordFollowViewExample, QuickActionBarViewExample, RecordMergeViewExample, MassUpdateViewExample,
  BulkActionViewExample, SpreadsheetGridViewExample, ImportWizardViewExample, ExportBuilderViewExample,
  DataQualityViewExample, FieldMappingViewExample, ConflictResolverViewExample, SavedFilterBuilderViewExample,
  ColumnConfiguratorViewExample, CrossFilterViewExample, DashboardFilterViewExample, GroupedListViewExample,
].map((Component) => ({ name: Component.name.replace(/Example$/u, ""), Component }));

void ignoreIntent;
