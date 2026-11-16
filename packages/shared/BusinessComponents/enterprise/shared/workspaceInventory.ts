import { AccordionView, accordionViewDescriptor } from "../AccordionView";
import {
  AnnouncementView,
  announcementViewDescriptor,
} from "../AnnouncementView";
import { AppLauncherView, appLauncherViewDescriptor } from "../AppLauncherView";
import { BookingGridView, bookingGridViewDescriptor } from "../BookingGridView";
import { BreadcrumbView, breadcrumbViewDescriptor } from "../BreadcrumbView";
import {
  CommandPaletteView,
  commandPaletteViewDescriptor,
} from "../CommandPaletteView";
import {
  ContextSidebarView,
  contextSidebarViewDescriptor,
} from "../ContextSidebarView";
import { DecisionLogView, decisionLogViewDescriptor } from "../DecisionLogView";
import { DynamicTabsView, dynamicTabsViewDescriptor } from "../DynamicTabsView";
import { GlobalSearchView, globalSearchViewDescriptor } from "../GlobalSearchView";
import { HandoffView, handoffViewDescriptor } from "../HandoffView";
import {
  MeetingNotesView,
  meetingNotesViewDescriptor,
} from "../MeetingNotesView";
import { MentionsView, mentionsViewDescriptor } from "../MentionsView";
import {
  MilestoneTrackerView,
  milestoneTrackerViewDescriptor,
} from "../MilestoneTrackerView";
import {
  MobileActionSheetView,
  mobileActionSheetViewDescriptor,
} from "../MobileActionSheetView";
import {
  NotificationCenterView,
  notificationCenterViewDescriptor,
} from "../NotificationCenterView";
import { PersonalHomeView, personalHomeViewDescriptor } from "../PersonalHomeView";
import { PresenceView, presenceViewDescriptor } from "../PresenceView";
import { QuickActionsView, quickActionsViewDescriptor } from "../QuickActionsView";
import {
  ResourceAllocationView,
  resourceAllocationViewDescriptor,
} from "../ResourceAllocationView";
import { RoleNavigationView, roleNavigationViewDescriptor } from "../RoleNavigationView";
import { RoutePlannerView, routePlannerViewDescriptor } from "../RoutePlannerView";
import { SharedNotesView, sharedNotesViewDescriptor } from "../SharedNotesView";
import { ShiftPlannerView, shiftPlannerViewDescriptor } from "../ShiftPlannerView";
import {
  StickyActionBarView,
  stickyActionBarViewDescriptor,
} from "../StickyActionBarView";
import { TeamMembersView, teamMembersViewDescriptor } from "../TeamMembersView";
import { UtilityBarView, utilityBarViewDescriptor } from "../UtilityBarView";
import { WatchersView, watchersViewDescriptor } from "../WatchersView";
import { WorkloadView, workloadViewDescriptor } from "../WorkloadView";
import {
  WorkspaceTabsView,
  workspaceTabsViewDescriptor,
} from "../WorkspaceTabsView";

export const enterpriseWorkspaceEntries = [
  [AppLauncherView, appLauncherViewDescriptor],
  [WorkspaceTabsView, workspaceTabsViewDescriptor],
  [UtilityBarView, utilityBarViewDescriptor],
  [GlobalSearchView, globalSearchViewDescriptor],
  [CommandPaletteView, commandPaletteViewDescriptor],
  [BreadcrumbView, breadcrumbViewDescriptor],
  [ContextSidebarView, contextSidebarViewDescriptor],
  [DynamicTabsView, dynamicTabsViewDescriptor],
  [AccordionView, accordionViewDescriptor],
  [StickyActionBarView, stickyActionBarViewDescriptor],
  [PersonalHomeView, personalHomeViewDescriptor],
  [RoleNavigationView, roleNavigationViewDescriptor],
  [MilestoneTrackerView, milestoneTrackerViewDescriptor],
  [WorkloadView, workloadViewDescriptor],
  [ResourceAllocationView, resourceAllocationViewDescriptor],
  [ShiftPlannerView, shiftPlannerViewDescriptor],
  [BookingGridView, bookingGridViewDescriptor],
  [RoutePlannerView, routePlannerViewDescriptor],
  [QuickActionsView, quickActionsViewDescriptor],
  [MobileActionSheetView, mobileActionSheetViewDescriptor],
  [NotificationCenterView, notificationCenterViewDescriptor],
  [MentionsView, mentionsViewDescriptor],
  [TeamMembersView, teamMembersViewDescriptor],
  [SharedNotesView, sharedNotesViewDescriptor],
  [HandoffView, handoffViewDescriptor],
  [WatchersView, watchersViewDescriptor],
  [AnnouncementView, announcementViewDescriptor],
  [DecisionLogView, decisionLogViewDescriptor],
  [MeetingNotesView, meetingNotesViewDescriptor],
  [PresenceView, presenceViewDescriptor],
] as const;

export const enterpriseWorkspaceNames = enterpriseWorkspaceEntries.map(
  ([, descriptor]) => descriptor.name,
);
