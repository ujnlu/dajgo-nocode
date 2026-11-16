import { accountPlanViewDescriptor } from "./descriptors/accountPlanViewDescriptor";
import { activityTimelineViewDescriptor } from "./descriptors/activityTimelineViewDescriptor";
import { anomalyDetectionViewDescriptor } from "./descriptors/anomalyDetectionViewDescriptor";
import { approvalCenterViewDescriptor } from "./descriptors/approvalCenterViewDescriptor";
import { auditTrailViewDescriptor } from "./descriptors/auditTrailViewDescriptor";
import { automationRunViewDescriptor } from "./descriptors/automationRunViewDescriptor";
import { campaignROIViewDescriptor } from "./descriptors/campaignROIViewDescriptor";
import { capacityPlannerViewDescriptor } from "./descriptors/capacityPlannerViewDescriptor";
import { contactRelationshipViewDescriptor } from "./descriptors/contactRelationshipViewDescriptor";
import { contractRenewalViewDescriptor } from "./descriptors/contractRenewalViewDescriptor";
import { customer360ViewDescriptor } from "./descriptors/customer360ViewDescriptor";
import { customerJourneyViewDescriptor } from "./descriptors/customerJourneyViewDescriptor";
import { customerSuccessViewDescriptor } from "./descriptors/customerSuccessViewDescriptor";
import { dependencyMapViewDescriptor } from "./descriptors/dependencyMapViewDescriptor";
import { experimentBoardViewDescriptor } from "./descriptors/experimentBoardViewDescriptor";
import { feedbackClusterViewDescriptor } from "./descriptors/feedbackClusterViewDescriptor";
import { forecastCommitViewDescriptor } from "./descriptors/forecastCommitViewDescriptor";
import { goalTreeViewDescriptor } from "./descriptors/goalTreeViewDescriptor";
import { insightsBoardViewDescriptor } from "./descriptors/insightsBoardViewDescriptor";
import { knowledgeBaseViewDescriptor } from "./descriptors/knowledgeBaseViewDescriptor";
import { knowledgeSuggestionViewDescriptor } from "./descriptors/knowledgeSuggestionViewDescriptor";
import { leadRoutingViewDescriptor } from "./descriptors/leadRoutingViewDescriptor";
import { opportunityStageViewDescriptor } from "./descriptors/opportunityStageViewDescriptor";
import { partnerPipelineViewDescriptor } from "./descriptors/partnerPipelineViewDescriptor";
import { quoteConfiguratorViewDescriptor } from "./descriptors/quoteConfiguratorViewDescriptor";
import { relationshipGraphViewDescriptor } from "./descriptors/relationshipGraphViewDescriptor";
import { releaseTrackerViewDescriptor } from "./descriptors/releaseTrackerViewDescriptor";
import { resourceUtilizationViewDescriptor } from "./descriptors/resourceUtilizationViewDescriptor";
import { riskRadarViewDescriptor } from "./descriptors/riskRadarViewDescriptor";
import { salesCadenceViewDescriptor } from "./descriptors/salesCadenceViewDescriptor";
import { scenarioPlannerViewDescriptor } from "./descriptors/scenarioPlannerViewDescriptor";
import { serviceConsoleViewDescriptor } from "./descriptors/serviceConsoleViewDescriptor";
import { shiftSchedulerViewDescriptor } from "./descriptors/shiftSchedulerViewDescriptor";
import { slaMonitorViewDescriptor } from "./descriptors/slaMonitorViewDescriptor";
import { taskTriageViewDescriptor } from "./descriptors/taskTriageViewDescriptor";
import { territoryBoardViewDescriptor } from "./descriptors/territoryBoardViewDescriptor";

export { accountPlanViewDescriptor, activityTimelineViewDescriptor, anomalyDetectionViewDescriptor, approvalCenterViewDescriptor, auditTrailViewDescriptor, automationRunViewDescriptor, campaignROIViewDescriptor, capacityPlannerViewDescriptor, contactRelationshipViewDescriptor, contractRenewalViewDescriptor, customer360ViewDescriptor, customerJourneyViewDescriptor, customerSuccessViewDescriptor, dependencyMapViewDescriptor, experimentBoardViewDescriptor, feedbackClusterViewDescriptor, forecastCommitViewDescriptor, goalTreeViewDescriptor, insightsBoardViewDescriptor, knowledgeBaseViewDescriptor, knowledgeSuggestionViewDescriptor, leadRoutingViewDescriptor, opportunityStageViewDescriptor, partnerPipelineViewDescriptor, quoteConfiguratorViewDescriptor, relationshipGraphViewDescriptor, releaseTrackerViewDescriptor, resourceUtilizationViewDescriptor, riskRadarViewDescriptor, salesCadenceViewDescriptor, scenarioPlannerViewDescriptor, serviceConsoleViewDescriptor, shiftSchedulerViewDescriptor, slaMonitorViewDescriptor, taskTriageViewDescriptor, territoryBoardViewDescriptor };

export const operationDescriptors = [
  approvalCenterViewDescriptor,
  auditTrailViewDescriptor,
  automationRunViewDescriptor,
  insightsBoardViewDescriptor,
  scenarioPlannerViewDescriptor,
  relationshipGraphViewDescriptor,
  riskRadarViewDescriptor,
  slaMonitorViewDescriptor,
  anomalyDetectionViewDescriptor,
  taskTriageViewDescriptor,
  capacityPlannerViewDescriptor,
  shiftSchedulerViewDescriptor,
  resourceUtilizationViewDescriptor,
  knowledgeBaseViewDescriptor,
  releaseTrackerViewDescriptor,
  experimentBoardViewDescriptor,
  feedbackClusterViewDescriptor,
  goalTreeViewDescriptor,
  dependencyMapViewDescriptor,
  customerJourneyViewDescriptor,
  customer360ViewDescriptor,
  accountPlanViewDescriptor,
  opportunityStageViewDescriptor,
  forecastCommitViewDescriptor,
  salesCadenceViewDescriptor,
  leadRoutingViewDescriptor,
  activityTimelineViewDescriptor,
  contactRelationshipViewDescriptor,
  quoteConfiguratorViewDescriptor,
  contractRenewalViewDescriptor,
  customerSuccessViewDescriptor,
  serviceConsoleViewDescriptor,
  knowledgeSuggestionViewDescriptor,
  campaignROIViewDescriptor,
  territoryBoardViewDescriptor,
  partnerPipelineViewDescriptor,
] as const;

export const operationalComponentNames = operationDescriptors.map(descriptor => descriptor.name);
