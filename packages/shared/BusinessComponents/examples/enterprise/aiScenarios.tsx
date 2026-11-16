import { AIApprovalReviewView } from "../../enterprise/AIApprovalReviewView";
import { AIRecordSummaryView } from "../../enterprise/AIRecordSummaryView";
import { AIRiskExplanationView } from "../../enterprise/AIRiskExplanationView";
import { AskRecordView } from "../../enterprise/AskRecordView";
import { ConversationToRecordView } from "../../enterprise/ConversationToRecordView";
import { DashboardGeneratorView } from "../../enterprise/DashboardGeneratorView";
import { DataCleanupAssistantView } from "../../enterprise/DataCleanupAssistantView";
import { DocumentToObjectView } from "../../enterprise/DocumentToObjectView";
import { MessageComposerView } from "../../enterprise/MessageComposerView";
import { NaturalLanguageFilterView } from "../../enterprise/NaturalLanguageFilterView";
import { RecordBriefingView } from "../../enterprise/RecordBriefingView";
import { SimilarRecordsView } from "../../enterprise/SimilarRecordsView";
import { SmartFormFillView } from "../../enterprise/SmartFormFillView";
import { WorkflowGeneratorView } from "../../enterprise/WorkflowGeneratorView";

const ready = { status: "ready" } as const;
const permissions = {
  canCreate: false,
  canUpdate: true,
  canDelete: false,
} as const;
const supplied = {
  id: "artifact-1",
  status: "ready",
  confidence: 0.86,
  revision: "artifact-r1",
  provenance: { sourceIds: ["source-1"] },
} as const;
const ignoreIntent = () => undefined;

export function AIRecordSummaryViewExample() {
  return (
    <AIRecordSummaryView
      summaries={[{ ...supplied, recordId: "record-1", summary: "Supplied summary." }]}
      state={ready}
      labels={{ title: "Record summary" }}
      permissions={{ ...permissions, actions: { acceptSummary: true } }}
      actions={{ custom: { acceptSummary: ignoreIntent } }}
    />
  );
}

export function AskRecordViewExample() {
  return (
    <AskRecordView
      recordId="record-1"
      recordRevision="record-r1"
      requestId="request-1"
      requestStatus="pending"
      value="What changed?"
      answers={[{ ...supplied, recordId: "record-1", question: "What changed?", answer: "Supplied answer." }]}
      state={ready}
      labels={{ title: "Ask record" }}
      permissions={{ ...permissions, actions: { submitQuestion: true, cancelQuestion: true } }}
      actions={{ custom: { submitQuestion: ignoreIntent, cancelQuestion: ignoreIntent } }}
    />
  );
}

export function NaturalLanguageFilterViewExample() {
  return (
    <NaturalLanguageFilterView
      requestId="request-1"
      scopeId="cases"
      scopeRevision="scope-r1"
      value="Open high priority cases"
      proposals={[{ ...supplied, expression: "status = open AND priority = high" }]}
      state={ready}
      labels={{ title: "Filter preview" }}
      permissions={{ ...permissions, actions: { requestProposal: true, applyFilter: true } }}
      actions={{ custom: { requestProposal: ignoreIntent, applyFilter: ignoreIntent } }}
    />
  );
}

export function SmartFormFillViewExample() {
  return (
    <SmartFormFillView
      formRevision="form-r1"
      proposals={[{ ...supplied, formId: "form-1", changes: [{ field: "priority", value: "high" }] }]}
      state={ready}
      labels={{ title: "Form fill preview" }}
      permissions={{ ...permissions, actions: { applyFill: true } }}
      actions={{ custom: { applyFill: ignoreIntent } }}
    />
  );
}

export function MessageComposerViewExample() {
  return (
    <MessageComposerView
      draftId="draft-1"
      contextId="case-1"
      draftRevision="draft-r1"
      value="Host controlled draft"
      suggestions={[{ ...supplied, text: "Supplied suggestion." }]}
      state={ready}
      labels={{ title: "Message composer" }}
      permissions={{ ...permissions, actions: { submitMessage: true, cancelMessage: true } }}
      actions={{ custom: { submitMessage: ignoreIntent, cancelMessage: ignoreIntent } }}
    />
  );
}

export function AIRiskExplanationViewExample() {
  return (
    <AIRiskExplanationView
      explanations={[{ ...supplied, riskId: "risk-1", label: "Delivery risk", suppliedLevel: "medium", explanation: "Supplied explanation." }]}
      state={ready}
      labels={{ title: "Risk explanation" }}
      permissions={{ ...permissions, actions: { requestRiskReview: true } }}
      actions={{ custom: { requestRiskReview: ignoreIntent } }}
    />
  );
}

export function SimilarRecordsViewExample() {
  return (
    <SimilarRecordsView
      matches={[{ ...supplied, sourceRecordId: "record-1", matchedRecordId: "record-2", matchedRecordLabel: "Related case", reason: "Supplied match reason." }]}
      state={ready}
      labels={{ title: "Similar records" }}
      permissions={{ ...permissions, actions: { selectMatch: true } }}
      actions={{ custom: { selectMatch: ignoreIntent } }}
    />
  );
}

export function DataCleanupAssistantViewExample() {
  return (
    <DataCleanupAssistantView
      datasetRevision="dataset-r1"
      proposals={[{ ...supplied, reason: "Normalize supplied value.", changes: [{ recordId: "record-1", field: "status", from: "OPEN", to: "open" }] }]}
      state={ready}
      labels={{ title: "Cleanup preview" }}
      permissions={{ ...permissions, actions: { applyCleanup: true } }}
      actions={{ custom: { applyCleanup: ignoreIntent } }}
    />
  );
}

export function WorkflowGeneratorViewExample() {
  return (
    <WorkflowGeneratorView
      workflowRevision="workflow-r1"
      proposals={[{ ...supplied, workflowId: "workflow-1", title: "Case workflow", steps: [{ id: "step-1", label: "Review", targetState: "reviewed" }] }]}
      state={ready}
      labels={{ title: "Workflow preview" }}
      permissions={{ ...permissions, actions: { applyWorkflow: true } }}
      actions={{ custom: { applyWorkflow: ignoreIntent } }}
    />
  );
}

export function DashboardGeneratorViewExample() {
  return (
    <DashboardGeneratorView
      dashboardRevision="dashboard-r1"
      proposals={[{ ...supplied, dashboardId: "dashboard-1", title: "Operations", widgets: [{ id: "widget-1", label: "Open cases", kind: "metric", bindingId: "open-cases" }] }]}
      state={ready}
      labels={{ title: "Dashboard preview" }}
      permissions={{ ...permissions, actions: { applyDashboard: true } }}
      actions={{ custom: { applyDashboard: ignoreIntent } }}
    />
  );
}

export function RecordBriefingViewExample() {
  return (
    <RecordBriefingView
      briefings={[{ ...supplied, recordId: "record-1", title: "Case briefing", highlights: ["Supplied highlight"] }]}
      state={ready}
      labels={{ title: "Record briefing" }}
      permissions={{ ...permissions, actions: { acceptBriefing: true } }}
      actions={{ custom: { acceptBriefing: ignoreIntent } }}
    />
  );
}

export function ConversationToRecordViewExample() {
  return (
    <ConversationToRecordView
      objectRevision="object-r1"
      proposals={[{ ...supplied, conversationId: "conversation-1", targetObjectId: "case", fields: [{ field: "subject", value: "Service request" }] }]}
      state={ready}
      labels={{ title: "Record conversion preview" }}
      permissions={{ ...permissions, actions: { applyConversion: true } }}
      actions={{ custom: { applyConversion: ignoreIntent } }}
    />
  );
}

export function DocumentToObjectViewExample() {
  return (
    <DocumentToObjectView
      schemaRevision="schema-r1"
      proposals={[{ ...supplied, documentId: "document-1", objectName: "Inspection", fields: [{ name: "result", type: "text", required: true }] }]}
      state={ready}
      labels={{ title: "Object preview" }}
      permissions={{ ...permissions, actions: { applyObject: true } }}
      actions={{ custom: { applyObject: ignoreIntent } }}
    />
  );
}

export function AIApprovalReviewViewExample() {
  return (
    <AIApprovalReviewView
      reviews={[{ ...supplied, approvalId: "approval-1", recommendation: "manual-review", explanation: "Supplied recommendation.", expectedApprovalStatus: "pending", expectedApprovalRevision: "approval-r1" }]}
      state={ready}
      labels={{ title: "Approval recommendation" }}
      permissions={{ ...permissions, actions: { acceptRecommendation: true } }}
      actions={{ custom: { acceptRecommendation: ignoreIntent } }}
    />
  );
}

export const aiEnhancementScenarios = [
  { name: "AIRecordSummaryView", Component: AIRecordSummaryViewExample },
  { name: "AskRecordView", Component: AskRecordViewExample },
  { name: "NaturalLanguageFilterView", Component: NaturalLanguageFilterViewExample },
  { name: "SmartFormFillView", Component: SmartFormFillViewExample },
  { name: "MessageComposerView", Component: MessageComposerViewExample },
  { name: "AIRiskExplanationView", Component: AIRiskExplanationViewExample },
  { name: "SimilarRecordsView", Component: SimilarRecordsViewExample },
  { name: "DataCleanupAssistantView", Component: DataCleanupAssistantViewExample },
  { name: "WorkflowGeneratorView", Component: WorkflowGeneratorViewExample },
  { name: "DashboardGeneratorView", Component: DashboardGeneratorViewExample },
  { name: "RecordBriefingView", Component: RecordBriefingViewExample },
  { name: "ConversationToRecordView", Component: ConversationToRecordViewExample },
  { name: "DocumentToObjectView", Component: DocumentToObjectViewExample },
  { name: "AIApprovalReviewView", Component: AIApprovalReviewViewExample },
] as const;
