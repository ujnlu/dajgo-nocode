import type { ReactElement } from "react";
import type { BusinessDataState } from "../../contracts";
import type { OperationalFamily } from "../../operations";
import { AccountPlanViewExample } from "./AccountPlanView";
import { ActivityTimelineViewExample } from "./ActivityTimelineView";
import { AnomalyDetectionViewExample } from "./AnomalyDetectionView";
import { ApprovalCenterViewExample } from "./ApprovalCenterView";
import { AuditTrailViewExample } from "./AuditTrailView";
import { AutomationRunViewExample } from "./AutomationRunView";
import { CampaignROIViewExample } from "./CampaignROIView";
import { CapacityPlannerViewExample } from "./CapacityPlannerView";
import { ContactRelationshipViewExample } from "./ContactRelationshipView";
import { ContractRenewalViewExample } from "./ContractRenewalView";
import { Customer360ViewExample } from "./Customer360View";
import { CustomerJourneyViewExample } from "./CustomerJourneyView";
import { CustomerSuccessViewExample } from "./CustomerSuccessView";
import { DependencyMapViewExample } from "./DependencyMapView";
import { ExperimentBoardViewExample } from "./ExperimentBoardView";
import { FeedbackClusterViewExample } from "./FeedbackClusterView";
import { ForecastCommitViewExample } from "./ForecastCommitView";
import type { OperationalExampleProps } from "./fixtures";
import { GoalTreeViewExample } from "./GoalTreeView";
import { InsightsBoardViewExample } from "./InsightsBoardView";
import { KnowledgeBaseViewExample } from "./KnowledgeBaseView";
import { KnowledgeSuggestionViewExample } from "./KnowledgeSuggestionView";
import { LeadRoutingViewExample } from "./LeadRoutingView";
import { OpportunityStageViewExample } from "./OpportunityStageView";
import { PartnerPipelineViewExample } from "./PartnerPipelineView";
import { QuoteConfiguratorViewExample } from "./QuoteConfiguratorView";
import { RelationshipGraphViewExample } from "./RelationshipGraphView";
import { ReleaseTrackerViewExample } from "./ReleaseTrackerView";
import { ResourceUtilizationViewExample } from "./ResourceUtilizationView";
import { RiskRadarViewExample } from "./RiskRadarView";
import { SalesCadenceViewExample } from "./SalesCadenceView";
import { ScenarioPlannerViewExample } from "./ScenarioPlannerView";
import { ServiceConsoleViewExample } from "./ServiceConsoleView";
import { ShiftSchedulerViewExample } from "./ShiftSchedulerView";
import { SLAMonitorViewExample } from "./SLAMonitorView";
import { TaskTriageViewExample } from "./TaskTriageView";
import { TerritoryBoardViewExample } from "./TerritoryBoardView";

type ExampleComponent = (props: OperationalExampleProps) => ReactElement;

export interface OperationalExampleScenario {
  readonly name: string;
  readonly family: OperationalFamily;
  readonly render: (state: BusinessDataState) => ReactElement;
}

function scenario(
  name: string,
  family: OperationalFamily,
  Component: ExampleComponent,
): OperationalExampleScenario {
  return {
    name,
    family,
    render: (state) => <Component state={state} />,
  };
}

export const operationalExampleScenarios = [
  scenario("ApprovalCenterView", "queue", ApprovalCenterViewExample),
  scenario("AuditTrailView", "timeline", AuditTrailViewExample),
  scenario("AutomationRunView", "timeline", AutomationRunViewExample),
  scenario("InsightsBoardView", "analytics", InsightsBoardViewExample),
  scenario("ScenarioPlannerView", "analytics", ScenarioPlannerViewExample),
  scenario("RelationshipGraphView", "graph", RelationshipGraphViewExample),
  scenario("RiskRadarView", "analytics", RiskRadarViewExample),
  scenario("SLAMonitorView", "analytics", SLAMonitorViewExample),
  scenario("AnomalyDetectionView", "analytics", AnomalyDetectionViewExample),
  scenario("TaskTriageView", "queue", TaskTriageViewExample),
  scenario("CapacityPlannerView", "schedule", CapacityPlannerViewExample),
  scenario("ShiftSchedulerView", "schedule", ShiftSchedulerViewExample),
  scenario(
    "ResourceUtilizationView",
    "analytics",
    ResourceUtilizationViewExample,
  ),
  scenario("KnowledgeBaseView", "composite", KnowledgeBaseViewExample),
  scenario("ReleaseTrackerView", "timeline", ReleaseTrackerViewExample),
  scenario("ExperimentBoardView", "analytics", ExperimentBoardViewExample),
  scenario("FeedbackClusterView", "analytics", FeedbackClusterViewExample),
  scenario("GoalTreeView", "graph", GoalTreeViewExample),
  scenario("DependencyMapView", "graph", DependencyMapViewExample),
  scenario("CustomerJourneyView", "timeline", CustomerJourneyViewExample),
  scenario("Customer360View", "composite", Customer360ViewExample),
  scenario("AccountPlanView", "composite", AccountPlanViewExample),
  scenario("OpportunityStageView", "graph", OpportunityStageViewExample),
  scenario("ForecastCommitView", "queue", ForecastCommitViewExample),
  scenario("SalesCadenceView", "timeline", SalesCadenceViewExample),
  scenario("LeadRoutingView", "queue", LeadRoutingViewExample),
  scenario("ActivityTimelineView", "timeline", ActivityTimelineViewExample),
  scenario(
    "ContactRelationshipView",
    "graph",
    ContactRelationshipViewExample,
  ),
  scenario("QuoteConfiguratorView", "composite", QuoteConfiguratorViewExample),
  scenario("ContractRenewalView", "timeline", ContractRenewalViewExample),
  scenario("CustomerSuccessView", "analytics", CustomerSuccessViewExample),
  scenario("ServiceConsoleView", "queue", ServiceConsoleViewExample),
  scenario(
    "KnowledgeSuggestionView",
    "queue",
    KnowledgeSuggestionViewExample,
  ),
  scenario("CampaignROIView", "analytics", CampaignROIViewExample),
  scenario("TerritoryBoardView", "graph", TerritoryBoardViewExample),
  scenario("PartnerPipelineView", "graph", PartnerPipelineViewExample),
] as const satisfies readonly OperationalExampleScenario[];
