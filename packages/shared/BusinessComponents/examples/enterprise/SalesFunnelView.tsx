import { SalesFunnelView } from "../../enterprise/SalesFunnelView";

export function SalesFunnelViewExample() {
  return (
    <SalesFunnelView
      stages={[
        { id: "qualified", label: "Qualified" },
        { id: "proposal", label: "Proposal" },
      ]}
      records={[
        { id: "opportunity-1", title: "Expansion", stageId: "qualified" },
      ]}
      allowedTransitions={[]}
      state={{ status: "ready" }}
      labels={{ title: "Sales funnel" }}
      permissions={{ canCreate: false, canUpdate: false, canDelete: false }}
    />
  );
}
