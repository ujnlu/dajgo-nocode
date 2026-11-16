import type { ComponentType } from "react";
import { AgentCapacityView } from "../../enterprise/AgentCapacityView";
import { ApprovalChainView } from "../../enterprise/ApprovalChainView";
import { ApprovalPanelView } from "../../enterprise/ApprovalPanelView";
import { AssignmentQueueView } from "../../enterprise/AssignmentQueueView";
import { ChecklistView } from "../../enterprise/ChecklistView";
import { DispatchBoardView } from "../../enterprise/DispatchBoardView";
import { EntitlementView } from "../../enterprise/EntitlementView";
import { EscalationPanelView } from "../../enterprise/EscalationPanelView";
import { ExceptionCenterView } from "../../enterprise/ExceptionCenterView";
import { IncidentTimelineView } from "../../enterprise/IncidentTimelineView";
import { OmniQueueView } from "../../enterprise/OmniQueueView";
import { ProcessTimelineView } from "../../enterprise/ProcessTimelineView";
import { ResolutionChecklistView } from "../../enterprise/ResolutionChecklistView";
import { RetryConsoleView } from "../../enterprise/RetryConsoleView";
import { RootCauseView } from "../../enterprise/RootCauseView";
import { RuleEvaluationView } from "../../enterprise/RuleEvaluationView";
import { ServiceAppointmentView } from "../../enterprise/ServiceAppointmentView";
import { SignatureView } from "../../enterprise/SignatureView";
import { StateTransitionView } from "../../enterprise/StateTransitionView";
import { WorkflowStepperView } from "../../enterprise/WorkflowStepperView";

const permissions = {
  canCreate: false,
  canUpdate: false,
  canDelete: false,
} as const;
const ready = { status: "ready" } as const;
const ignoreIntent = () => undefined;

export function EscalationPanelViewExample() {
  return (
    <EscalationPanelView
      escalations={[
        {
          id: "escalation-1",
          title: "Response-time risk",
          status: "open",
          reason: "Enterprise response window is at risk",
          targetId: "tier-2",
          targetLabel: "Tier 2 support",
        },
      ]}
      state={ready}
      labels={{ title: "Service escalations" }}
      permissions={{ ...permissions, actions: { escalate: true } }}
      actions={{ custom: { escalate: ignoreIntent } }}
      appearance={{ surface: "outlined", density: "compact" }}
    />
  );
}

export function OmniQueueViewExample() {
  return (
    <OmniQueueView
      lanes={[
        { id: "urgent", label: "Urgent" },
        { id: "standard", label: "Standard" },
      ]}
      items={[
        {
          id: "conversation-1",
          title: "Installation chat",
          laneId: "urgent",
          channel: "chat",
          status: "waiting",
          targetAgentId: "agent-2",
        },
      ]}
      state={ready}
      labels={{ title: "Omnichannel queue" }}
      permissions={{ ...permissions, actions: { assign: true } }}
      actions={{ custom: { assign: ignoreIntent } }}
    />
  );
}

export function AgentCapacityViewExample() {
  return (
    <AgentCapacityView
      agents={[
        {
          id: "agent-1",
          name: "Field support",
          status: "available",
          suppliedCapacity: 8,
          suppliedAssigned: 3,
          suppliedAvailable: 5,
          candidateWorkItemId: "work-1",
        },
      ]}
      state={ready}
      labels={{ title: "Agent capacity" }}
      permissions={{ ...permissions, actions: { requestAssignment: true } }}
      actions={{ custom: { requestAssignment: ignoreIntent } }}
    />
  );
}

export function EntitlementViewExample() {
  return (
    <EntitlementView
      entitlements={[
        {
          id: "entitlement-1",
          label: "Premium support",
          scope: "24 × 7",
          status: "active",
          validUntil: "2026-12-31",
        },
      ]}
      state={ready}
      labels={{ title: "Service entitlements" }}
      permissions={{ ...permissions, actions: { requestReview: true } }}
      actions={{ custom: { requestReview: ignoreIntent } }}
    />
  );
}

export function IncidentTimelineViewExample() {
  return (
    <IncidentTimelineView
      events={[
        {
          id: "incident-event-2",
          title: "Service restored",
          status: "resolved",
          occurredAt: "2026-08-06T09:30:00.000Z",
          description: "The host confirmed recovery.",
        },
        {
          id: "incident-event-1",
          title: "Incident opened",
          status: "open",
          occurredAt: "2026-08-06T08:00:00.000Z",
        },
      ]}
      state={ready}
      labels={{ title: "Incident chronology" }}
      permissions={{ ...permissions, actions: { selectEvent: true } }}
      actions={{ custom: { selectEvent: ignoreIntent } }}
    />
  );
}

export function RootCauseViewExample() {
  return (
    <RootCauseView
      causes={[
        {
          id: "cause-1",
          title: "Dependency timeout",
          status: "proposed",
          evidence: [
            { id: "trace-1", label: "Trace", value: "upstream timeout" },
          ],
        },
      ]}
      state={ready}
      labels={{ title: "Root-cause evidence" }}
      permissions={{ ...permissions, actions: { confirmCause: true } }}
      actions={{ custom: { confirmCause: ignoreIntent } }}
    />
  );
}

export function ResolutionChecklistViewExample() {
  return (
    <ResolutionChecklistView
      incidentId="incident-1"
      items={[
        {
          id: "resolution-1",
          label: "Verify service recovery",
          status: "pending",
          required: true,
        },
      ]}
      state={ready}
      labels={{ title: "Resolution checklist" }}
      permissions={{ ...permissions, actions: { setCompletion: true } }}
      actions={{ custom: { setCompletion: ignoreIntent } }}
    />
  );
}

export function ServiceAppointmentViewExample() {
  return (
    <ServiceAppointmentView
      appointments={[
        {
          id: "appointment-1",
          title: "On-site inspection",
          status: "scheduled",
          start: "2026-08-06T08:00:00.000Z",
          end: "2026-08-06T09:00:00.000Z",
          resourceId: "team-a",
          resourceLabel: "Field service team A",
          proposedStart: "2026-08-06T10:00:00.000Z",
          proposedEnd: "2026-08-06T11:00:00.000Z",
          targetResourceId: "team-b",
          targetResourceLabel: "Field service team B",
        },
      ]}
      state={ready}
      labels={{ title: "Service appointments" }}
      permissions={{ ...permissions, actions: { reschedule: true } }}
      actions={{ custom: { reschedule: ignoreIntent } }}
    />
  );
}

export function DispatchBoardViewExample() {
  return (
    <DispatchBoardView
      jobs={[
        {
          id: "job-1",
          title: "Equipment repair",
          status: "ready",
          targetAgentId: "agent-1",
          targetAgentLabel: "Field agent",
          scheduledStart: "2026-08-06T12:00:00.000Z",
          scheduledEnd: "2026-08-06T13:00:00.000Z",
        },
      ]}
      state={ready}
      labels={{ title: "Dispatch board" }}
      permissions={{ ...permissions, actions: { dispatch: true } }}
      actions={{ custom: { dispatch: ignoreIntent } }}
    />
  );
}

export function AssignmentQueueViewExample() {
  return (
    <AssignmentQueueView
      items={[
        {
          id: "work-1",
          title: "Customer follow-up",
          status: "unassigned",
          targetAssigneeId: "agent-3",
        },
      ]}
      state={ready}
      labels={{ title: "Assignment queue" }}
      permissions={{ ...permissions, actions: { assign: true } }}
      actions={{ custom: { assign: ignoreIntent } }}
    />
  );
}

export function ApprovalPanelViewExample() {
  return (
    <ApprovalPanelView
      requests={[
        {
          id: "request-1",
          title: "Policy exception",
          status: "pending",
          decisionReason: "Supporting evidence is attached",
        },
      ]}
      state={ready}
      labels={{ title: "Approval decisions" }}
      permissions={{ ...permissions, actions: { approve: true, reject: true } }}
      actions={{
        custom: { approve: ignoreIntent, reject: ignoreIntent },
      }}
    />
  );
}

export function ApprovalChainViewExample() {
  return (
    <ApprovalChainView
      chains={[
        {
          id: "chain-1",
          title: "Change approval",
          status: "active",
          steps: [
            {
              id: "step-1",
              label: "Manager review",
              status: "pending",
              actorLabel: "Service manager",
            },
          ],
        },
      ]}
      state={ready}
      labels={{ title: "Approval chain" }}
      permissions={{ ...permissions, actions: { advance: true } }}
      actions={{ custom: { advance: ignoreIntent } }}
    />
  );
}

export function WorkflowStepperViewExample() {
  return (
    <WorkflowStepperView
      workflows={[
        {
          id: "workflow-1",
          title: "Customer onboarding",
          status: "active",
          currentStepId: "step-1",
          steps: [
            {
              id: "step-1",
              label: "Review",
              status: "current",
              targetStepId: "step-2",
            },
            { id: "step-2", label: "Complete", status: "pending" },
          ],
        },
      ]}
      state={ready}
      labels={{ title: "Workflow progress" }}
      permissions={{ ...permissions, actions: { advance: true } }}
      actions={{ custom: { advance: ignoreIntent } }}
    />
  );
}

export function StateTransitionViewExample() {
  return (
    <StateTransitionView
      records={[
        {
          id: "case-1",
          title: "Service case",
          state: "open",
          transitions: [
            {
              id: "resolve",
              label: "Resolve",
              fromState: "open",
              targetState: "resolved",
            },
          ],
        },
      ]}
      state={ready}
      labels={{ title: "Available transitions" }}
      permissions={{ ...permissions, actions: { transition: true } }}
      actions={{ custom: { transition: ignoreIntent } }}
    />
  );
}

export function ProcessTimelineViewExample() {
  return (
    <ProcessTimelineView
      events={[
        {
          id: "process-event-2",
          processId: "process-1",
          title: "Validation complete",
          status: "complete",
          occurredAt: "2026-08-06T11:00:00.000Z",
        },
        {
          id: "process-event-1",
          processId: "process-1",
          title: "Validation started",
          status: "started",
          occurredAt: "2026-08-06T10:00:00.000Z",
        },
      ]}
      state={ready}
      labels={{ title: "Process timeline" }}
      permissions={{ ...permissions, actions: { selectStep: true } }}
      actions={{ custom: { selectStep: ignoreIntent } }}
    />
  );
}

export function RuleEvaluationViewExample() {
  return (
    <RuleEvaluationView
      evaluations={[
        {
          id: "evaluation-1",
          ruleLabel: "Priority routing",
          inputLabel: "Case facts",
          result: "matched",
          status: "complete",
          explanation: "The host supplied this match explanation.",
        },
      ]}
      state={ready}
      labels={{ title: "Rule evaluations" }}
      permissions={{
        ...permissions,
        actions: { requestReevaluation: true },
      }}
      actions={{ custom: { requestReevaluation: ignoreIntent } }}
    />
  );
}

export function ExceptionCenterViewExample() {
  return (
    <ExceptionCenterView
      exceptions={[
        {
          id: "exception-1",
          title: "Delivery failure",
          status: "failed",
          reason: "The downstream service rejected the request.",
          retryTargetId: "delivery-1",
        },
      ]}
      state={ready}
      labels={{ title: "Exception center" }}
      permissions={{ ...permissions, actions: { retry: true } }}
      actions={{ custom: { retry: ignoreIntent } }}
    />
  );
}

export function RetryConsoleViewExample() {
  return (
    <RetryConsoleView
      attempts={[
        {
          id: "attempt-1",
          label: "Delivery attempt",
          status: "failed",
          retryToken: "host-issued-retry-token",
          lastAttemptAt: "2026-08-06T12:00:00.000Z",
        },
      ]}
      state={ready}
      labels={{ title: "Retry console" }}
      permissions={{ ...permissions, actions: { retry: true } }}
      actions={{ custom: { retry: ignoreIntent } }}
    />
  );
}

export function ChecklistViewExample() {
  return (
    <ChecklistView
      checklistId="checklist-1"
      items={[
        {
          id: "item-1",
          label: "Confirm service owner",
          status: "pending",
          required: true,
        },
      ]}
      state={ready}
      labels={{ title: "Service checklist" }}
      permissions={{ ...permissions, actions: { setCompletion: true } }}
      actions={{ custom: { setCompletion: ignoreIntent } }}
    />
  );
}

export function SignatureViewExample() {
  return (
    <SignatureView
      requests={[
        {
          id: "signature-1",
          title: "Service acceptance",
          status: "pending",
          signerId: "contact-1",
          signerLabel: "Authorized contact",
          purpose: "Confirm service completion",
        },
      ]}
      state={ready}
      labels={{ title: "Signature requests" }}
      permissions={{ ...permissions, actions: { requestSignature: true } }}
      actions={{ custom: { requestSignature: ignoreIntent } }}
    />
  );
}

export interface EnterpriseServiceScenario {
  readonly name: string;
  readonly Component: ComponentType;
}

export const enterpriseServiceScenarios = [
  { name: "EscalationPanelView", Component: EscalationPanelViewExample },
  { name: "OmniQueueView", Component: OmniQueueViewExample },
  { name: "AgentCapacityView", Component: AgentCapacityViewExample },
  { name: "EntitlementView", Component: EntitlementViewExample },
  { name: "IncidentTimelineView", Component: IncidentTimelineViewExample },
  { name: "RootCauseView", Component: RootCauseViewExample },
  {
    name: "ResolutionChecklistView",
    Component: ResolutionChecklistViewExample,
  },
  {
    name: "ServiceAppointmentView",
    Component: ServiceAppointmentViewExample,
  },
  { name: "DispatchBoardView", Component: DispatchBoardViewExample },
  { name: "AssignmentQueueView", Component: AssignmentQueueViewExample },
  { name: "ApprovalPanelView", Component: ApprovalPanelViewExample },
  { name: "ApprovalChainView", Component: ApprovalChainViewExample },
  { name: "WorkflowStepperView", Component: WorkflowStepperViewExample },
  { name: "StateTransitionView", Component: StateTransitionViewExample },
  { name: "ProcessTimelineView", Component: ProcessTimelineViewExample },
  { name: "RuleEvaluationView", Component: RuleEvaluationViewExample },
  { name: "ExceptionCenterView", Component: ExceptionCenterViewExample },
  { name: "RetryConsoleView", Component: RetryConsoleViewExample },
  { name: "ChecklistView", Component: ChecklistViewExample },
  { name: "SignatureView", Component: SignatureViewExample },
] as const satisfies readonly EnterpriseServiceScenario[];
