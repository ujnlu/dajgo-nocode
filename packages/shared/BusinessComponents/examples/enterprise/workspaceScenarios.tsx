import { AccordionView } from "../../enterprise/AccordionView";
import { AnnouncementView } from "../../enterprise/AnnouncementView";
import { AppLauncherView } from "../../enterprise/AppLauncherView";
import { BookingGridView } from "../../enterprise/BookingGridView";
import { BreadcrumbView } from "../../enterprise/BreadcrumbView";
import { CommandPaletteView } from "../../enterprise/CommandPaletteView";
import { ContextSidebarView } from "../../enterprise/ContextSidebarView";
import { DecisionLogView } from "../../enterprise/DecisionLogView";
import { DynamicTabsView } from "../../enterprise/DynamicTabsView";
import { GlobalSearchView } from "../../enterprise/GlobalSearchView";
import { HandoffView } from "../../enterprise/HandoffView";
import { MeetingNotesView } from "../../enterprise/MeetingNotesView";
import { MentionsView } from "../../enterprise/MentionsView";
import { MilestoneTrackerView } from "../../enterprise/MilestoneTrackerView";
import { MobileActionSheetView } from "../../enterprise/MobileActionSheetView";
import { NotificationCenterView } from "../../enterprise/NotificationCenterView";
import { PersonalHomeView } from "../../enterprise/PersonalHomeView";
import { PresenceView } from "../../enterprise/PresenceView";
import { QuickActionsView } from "../../enterprise/QuickActionsView";
import { ResourceAllocationView } from "../../enterprise/ResourceAllocationView";
import { RoleNavigationView } from "../../enterprise/RoleNavigationView";
import { RoutePlannerView } from "../../enterprise/RoutePlannerView";
import { SharedNotesView } from "../../enterprise/SharedNotesView";
import { ShiftPlannerView } from "../../enterprise/ShiftPlannerView";
import { StickyActionBarView } from "../../enterprise/StickyActionBarView";
import { TeamMembersView } from "../../enterprise/TeamMembersView";
import { UtilityBarView } from "../../enterprise/UtilityBarView";
import { WatchersView } from "../../enterprise/WatchersView";
import { WorkloadView } from "../../enterprise/WorkloadView";
import { WorkspaceTabsView } from "../../enterprise/WorkspaceTabsView";

const ready = { status: "ready" } as const;
const denied = { canCreate: false, canUpdate: false, canDelete: false } as const;
const at = "2026-08-06T09:00:00Z";
const end = "2026-08-06T10:00:00Z";

export const AppLauncherViewExample = () => (
  <AppLauncherView apps={[{ id: "crm", label: "CRM" }]} state={ready} labels={{}} permissions={denied} />
);
export const WorkspaceTabsViewExample = () => (
  <WorkspaceTabsView tabs={[{ id: "work", label: "Work" }]} activeTabId="work" state={ready} labels={{}} permissions={denied} />
);
export const UtilityBarViewExample = () => (
  <UtilityBarView utilities={[{ id: "help", label: "Help" }]} state={ready} labels={{}} permissions={denied} />
);
export const GlobalSearchViewExample = () => (
  <GlobalSearchView query="record" results={[{ id: "r1", label: "Record", kind: "record" }]} state={ready} labels={{}} permissions={denied} />
);
export const CommandPaletteViewExample = () => (
  <CommandPaletteView commands={[{ id: "create", label: "Create" }]} state={ready} labels={{}} permissions={denied} />
);
export const BreadcrumbViewExample = () => (
  <BreadcrumbView items={[{ id: "root", label: "Root" }]} currentId="root" state={ready} labels={{}} permissions={denied} />
);
export const ContextSidebarViewExample = () => (
  <ContextSidebarView contexts={[{ id: "overview", label: "Overview" }]} selectedId="overview" state={ready} labels={{}} permissions={denied} />
);
export const DynamicTabsViewExample = () => (
  <DynamicTabsView tabs={[{ id: "one", label: "One", content: "First panel", closable: true, revision: 1 }]} activeTabId="one" state={ready} labels={{}} permissions={denied} />
);
export const AccordionViewExample = () => (
  <AccordionView sections={[{ id: "details", label: "Details", content: "Facts" }]} expandedIds={["details"]} state={ready} labels={{}} permissions={denied} />
);
export const StickyActionBarViewExample = () => (
  <StickyActionBarView items={[{ id: "save", label: "Save" }]} state={ready} labels={{}} permissions={denied} />
);
export const PersonalHomeViewExample = () => (
  <PersonalHomeView cards={[{ id: "tasks", title: "Tasks", summary: "Open work" }]} state={ready} labels={{}} permissions={denied} />
);
export const RoleNavigationViewExample = () => (
  <RoleNavigationView items={[{ id: "queue", label: "Queue", allowedRoles: ["agent"] }]} currentRole="agent" state={ready} labels={{}} permissions={denied} />
);
export const MilestoneTrackerViewExample = () => (
  <MilestoneTrackerView milestones={[{ id: "m1", title: "Launch", dueAt: at, status: "planned" }]} state={ready} labels={{}} permissions={denied} />
);
export const WorkloadViewExample = () => (
  <WorkloadView members={[{ id: "a", label: "Agent", capacity: 8, assigned: 4 }]} state={ready} labels={{}} permissions={denied} />
);
export const ResourceAllocationViewExample = () => (
  <ResourceAllocationView allocations={[{ id: "a1", resourceLabel: "Team", projectLabel: "Launch", units: 2 }]} state={ready} labels={{}} permissions={denied} />
);
export const ShiftPlannerViewExample = () => (
  <ShiftPlannerView shifts={[{ id: "s1", label: "Morning", start: at, end }]} state={ready} labels={{}} permissions={denied} />
);
export const BookingGridViewExample = () => (
  <BookingGridView slots={[{ id: "slot", resourceId: "room", resourceLabel: "Room", start: at, end, available: true, revision: 1 }]} state={ready} labels={{}} permissions={denied} />
);
export const RoutePlannerViewExample = () => (
  <RoutePlannerView stops={[{ id: "stop", label: "Office", address: "Main Street", sequence: 1 }]} state={ready} labels={{}} permissions={denied} />
);
export const QuickActionsViewExample = () => (
  <QuickActionsView items={[{ id: "new", label: "New" }]} state={ready} labels={{}} permissions={denied} />
);
export const MobileActionSheetViewExample = () => (
  <MobileActionSheetView items={[{ id: "share", label: "Share" }]} state={ready} labels={{}} permissions={denied} />
);
export const NotificationCenterViewExample = () => (
  <NotificationCenterView notifications={[{ id: "n1", title: "Assigned", occurredAt: at, read: false }]} state={ready} labels={{}} permissions={denied} />
);
export const MentionsViewExample = () => (
  <MentionsView mentions={[{ id: "mention", authorLabel: "Ari", excerpt: "Please review", sourceId: "record" }]} state={ready} labels={{}} permissions={denied} />
);
export const TeamMembersViewExample = () => (
  <TeamMembersView members={[{ id: "ari", name: "Ari", role: "Owner" }]} state={ready} labels={{}} permissions={denied} />
);
export const SharedNotesViewExample = () => (
  <SharedNotesView notes={[{ id: "note", title: "Plan", content: "Draft", revision: 1 }]} drafts={{}} state={ready} labels={{}} permissions={denied} />
);
export const HandoffViewExample = () => (
  <HandoffView handoffs={[{ id: "h1", title: "Follow up", fromLabel: "Ari", toLabel: "Bo", status: "pending" }]} state={ready} labels={{}} permissions={denied} />
);
export const WatchersViewExample = () => (
  <WatchersView watchers={[{ id: "w1", name: "Ari", recordId: "record", revision: 1 }]} state={ready} labels={{}} permissions={denied} />
);
export const AnnouncementViewExample = () => (
  <AnnouncementView announcements={[{ id: "a1", title: "Update", body: "Workspace update", publishedAt: at, revision: 1, acknowledged: false }]} state={ready} labels={{}} permissions={denied} />
);
export const DecisionLogViewExample = () => (
  <DecisionLogView decisions={[{ id: "d1", title: "Approve", decidedAt: at, status: "accepted" }]} state={ready} labels={{}} permissions={denied} />
);
export const MeetingNotesViewExample = () => (
  <MeetingNotesView meetings={[{ id: "meeting", title: "Planning", occurredAt: at, summary: "Plan", revision: 1 }]} draft="" state={ready} labels={{}} permissions={denied} />
);
export const PresenceViewExample = () => (
  <PresenceView members={[{ id: "ari", name: "Ari", status: "online" }]} state={ready} labels={{}} permissions={denied} />
);

export const enterpriseWorkspaceScenarios = [
  { name: "AppLauncherView", Component: AppLauncherViewExample },
  { name: "WorkspaceTabsView", Component: WorkspaceTabsViewExample },
  { name: "UtilityBarView", Component: UtilityBarViewExample },
  { name: "GlobalSearchView", Component: GlobalSearchViewExample },
  { name: "CommandPaletteView", Component: CommandPaletteViewExample },
  { name: "BreadcrumbView", Component: BreadcrumbViewExample },
  { name: "ContextSidebarView", Component: ContextSidebarViewExample },
  { name: "DynamicTabsView", Component: DynamicTabsViewExample },
  { name: "AccordionView", Component: AccordionViewExample },
  { name: "StickyActionBarView", Component: StickyActionBarViewExample },
  { name: "PersonalHomeView", Component: PersonalHomeViewExample },
  { name: "RoleNavigationView", Component: RoleNavigationViewExample },
  { name: "MilestoneTrackerView", Component: MilestoneTrackerViewExample },
  { name: "WorkloadView", Component: WorkloadViewExample },
  {
    name: "ResourceAllocationView",
    Component: ResourceAllocationViewExample,
  },
  { name: "ShiftPlannerView", Component: ShiftPlannerViewExample },
  { name: "BookingGridView", Component: BookingGridViewExample },
  { name: "RoutePlannerView", Component: RoutePlannerViewExample },
  { name: "QuickActionsView", Component: QuickActionsViewExample },
  {
    name: "MobileActionSheetView",
    Component: MobileActionSheetViewExample,
  },
  {
    name: "NotificationCenterView",
    Component: NotificationCenterViewExample,
  },
  { name: "MentionsView", Component: MentionsViewExample },
  { name: "TeamMembersView", Component: TeamMembersViewExample },
  { name: "SharedNotesView", Component: SharedNotesViewExample },
  { name: "HandoffView", Component: HandoffViewExample },
  { name: "WatchersView", Component: WatchersViewExample },
  { name: "AnnouncementView", Component: AnnouncementViewExample },
  { name: "DecisionLogView", Component: DecisionLogViewExample },
  { name: "MeetingNotesView", Component: MeetingNotesViewExample },
  { name: "PresenceView", Component: PresenceViewExample },
] as const;
