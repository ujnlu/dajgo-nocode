import { FeatureComparisonView } from "../../presentation/FeatureComparisonView";

export default function FeatureComparisonViewExample() {
  return (
    <FeatureComparisonView
      state={{ status: "ready" }}
      labels={{ title: "Compare options", select: "Select option" }}
      alternatives={[
        { id: "standard", name: "Standard" },
        { id: "advanced", name: "Advanced", recommended: true },
      ]}
      features={[
        {
          id: "support",
          label: "Support",
          values: { standard: "Email", advanced: "Priority" },
        },
      ]}
      permissions={{
        canCreate: false,
        canUpdate: false,
        canDelete: false,
        actions: { select: true },
      }}
      onSelect={() => undefined}
    />
  );
}
