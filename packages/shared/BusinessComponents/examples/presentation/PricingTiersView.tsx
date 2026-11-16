import { PricingTiersView } from "../../presentation/PricingTiersView";

export default function PricingTiersViewExample() {
  return (
    <PricingTiersView
      state={{ status: "ready" }}
      labels={{ title: "Plans" }}
      tiers={[
        {
          id: "team",
          name: "Team",
          price: "$20",
          period: "month",
          features: ["Shared workspace", "Priority support"],
          recommended: true,
          ctaLabel: "Choose Team",
        },
      ]}
      permissions={{
        canCreate: false,
        canUpdate: false,
        canDelete: false,
        actions: { choose: true },
      }}
      onChoose={() => undefined}
    />
  );
}
