import { ConversionFunnelView } from "../../enterprise/ConversionFunnelView";

export function ConversionFunnelViewExample() {
  return (
    <ConversionFunnelView
      stages={[
        {
          id: "qualified",
          label: "Qualified",
          suppliedCount: 12,
          suppliedRate: 0.4,
        },
      ]}
      state={{ status: "ready" }}
      labels={{ title: "Conversion funnel" }}
      permissions={{ canCreate: false, canUpdate: false, canDelete: false }}
    />
  );
}
