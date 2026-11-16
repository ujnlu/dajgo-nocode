import { CompositeView } from "../../core/CompositeView";
import { Dashboard } from "../../core/Dashboard";
import { DetailView } from "../../core/DetailView";
import { EditableGridView } from "../../core/EditableGridView";
import { EntityDetail } from "../../core/EntityDetail";
import { EntityForm } from "../../core/EntityForm";
import { EntityList } from "../../core/EntityList";
import { FieldSectionView } from "../../core/FieldSectionView";
import { KanbanBoard } from "../../core/KanbanBoard";
import { QueryControlView } from "../../core/QueryControlView";
import { RepeaterView } from "../../core/RepeaterView";
import { SplitView } from "../../core/SplitView";
import { StatsGridView } from "../../core/StatsGridView";
import { TabContainerView } from "../../core/TabContainerView";
import { Timeline } from "../../core/Timeline";
import { WorkflowConfigView } from "../../core/WorkflowConfigView";
import { WorkflowView } from "../../core/WorkflowView";

const records = [
  {
    id: "example-1",
    values: {
      title: "Example record",
      status: "open",
      owner: "Example owner",
      occurredAt: "2026-08-05",
    },
  },
] as const;
const fields = { title: "title", status: "status", owner: "owner" } as const;
const permissions = {
  canCreate: true,
  canUpdate: true,
  canDelete: true,
} as const;
const state = { status: "ready" } as const;

export function EntityListExample() {
  return (
    <EntityList
      records={records}
      fields={fields}
      permissions={permissions}
      state={state}
      labels={{ title: "Records", collection: "Records" }}
    />
  );
}

export function EntityDetailExample() {
  return (
    <EntityDetail
      records={records}
      fields={fields}
      fieldDefinitions={[
        { key: "status", label: "Status" },
        { key: "owner", label: "Owner" },
      ]}
      permissions={permissions}
      state={state}
      labels={{ title: "Record" }}
    />
  );
}

export function DetailViewExample() {
  return (
    <DetailView
      records={records}
      fields={fields}
      summaryFields={[{ key: "owner", label: "Owner" }]}
      aside={<p>Supporting context</p>}
      permissions={permissions}
      state={state}
      labels={{ title: "Profile" }}
    />
  );
}

export function EntityFormExample() {
  return (
    <EntityForm
      mode="create"
      fields={[{ key: "title", label: "Title" }]}
      values={{ title: "Example record" }}
      permissions={permissions}
      actions={{ onCreate: () => undefined }}
      state={state}
      labels={{ title: "Create", submit: "Create" }}
    />
  );
}

export function KanbanBoardExample() {
  return (
    <KanbanBoard
      records={records}
      fields={fields}
      columns={[
        { id: "open", label: "Open" },
        { id: "closed", label: "Closed" },
      ]}
      transitions={[
        { id: "close", from: "open", to: "closed", label: "Close" },
      ]}
      permissions={{ ...permissions, actions: { transition: true } }}
      actions={{ custom: { transition: () => undefined } }}
      state={state}
      labels={{ title: "Board" }}
    />
  );
}

export function TimelineExample() {
  return (
    <Timeline
      records={records}
      fields={fields}
      dateField="occurredAt"
      permissions={permissions}
      state={state}
      labels={{ title: "Activity" }}
    />
  );
}

export function DashboardExample() {
  return (
    <Dashboard
      records={records}
      fields={{ title: "title" }}
      metrics={[{ id: "total", label: "Total", value: 1 }]}
      permissions={permissions}
      state={state}
      labels={{ title: "Overview" }}
    />
  );
}

export function WorkflowViewExample() {
  return (
    <WorkflowView
      records={records}
      fields={fields}
      steps={[
        { id: "open", label: "Open" },
        { id: "closed", label: "Closed" },
      ]}
      transitions={[
        { id: "complete", from: "open", to: "closed", label: "Complete" },
      ]}
      permissions={{ ...permissions, actions: { transition: true } }}
      actions={{ custom: { transition: () => undefined } }}
      state={state}
      labels={{ title: "Workflow" }}
    />
  );
}

export function WorkflowConfigViewExample() {
  return (
    <WorkflowConfigView
      transitions={[
        { id: "close", from: "open", to: "closed", label: "Close" },
      ]}
      permissions={{ ...permissions, actions: { configure: false } }}
      state={state}
      labels={{ title: "Workflow configuration" }}
    />
  );
}

export function FieldSectionViewExample() {
  return (
    <FieldSectionView
      records={records}
      fields={{ title: "title" }}
      sectionFields={[{ key: "owner", label: "Owner", required: true }]}
      permissions={permissions}
      state={state}
      labels={{ title: "Assignment" }}
    />
  );
}

export function EditableGridViewExample() {
  return (
    <EditableGridView
      records={records}
      fields={{ title: "title" }}
      columns={[{ key: "title", label: "Title" }]}
      permissions={permissions}
      actions={{ onUpdate: () => undefined }}
      state={state}
      labels={{ title: "Editable records" }}
    />
  );
}

export function QueryControlViewExample() {
  return (
    <QueryControlView
      controls={[{ id: "search", label: "Search", value: "" }]}
      permissions={{ ...permissions, actions: { apply: true } }}
      actions={{ custom: { apply: () => undefined } }}
      state={state}
      labels={{ title: "Filters" }}
    />
  );
}

export function RepeaterViewExample() {
  return (
    <RepeaterView
      records={records}
      fields={fields}
      permissions={permissions}
      state={state}
      labels={{ title: "Cards", collection: "Cards" }}
      renderItem={(record) => <strong>{String(record.values.title)}</strong>}
    />
  );
}

export function CompositeViewExample() {
  return (
    <CompositeView
      regions={[
        { id: "summary", label: "Summary", content: <p>Summary content</p> },
      ]}
      activeRegion="summary"
      state={state}
      labels={{ title: "Workspace" }}
    />
  );
}

export function TabContainerViewExample() {
  return (
    <TabContainerView
      tabs={[
        { id: "overview", label: "Overview", content: <p>Overview content</p> },
      ]}
      value="overview"
      state={state}
      labels={{ title: "Sections" }}
    />
  );
}

export function StatsGridViewExample() {
  return (
    <StatsGridView
      metrics={[{ id: "total", label: "Total", value: 1 }]}
      state={state}
      labels={{ title: "Metrics" }}
    />
  );
}

export function SplitViewExample() {
  return (
    <SplitView
      primary={{ label: "Primary", content: <p>Primary content</p> }}
      secondary={{ label: "Secondary", content: <p>Secondary content</p> }}
      activePane="primary"
      state={state}
      labels={{ title: "Split workspace" }}
    />
  );
}
