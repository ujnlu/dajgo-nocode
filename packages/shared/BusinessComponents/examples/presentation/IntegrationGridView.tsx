import { IntegrationGridView } from "../../presentation/IntegrationGridView";

export default function IntegrationGridViewExample() {
  return (
    <IntegrationGridView
      state={{ status: "ready" }}
      labels={{ title: "Integrations", activate: "Connect" }}
      items={[
        {
          id: "warehouse",
          name: "Data warehouse",
          description: "Keep analytical records synchronized.",
          category: "Data",
          status: "Available",
          actionLabel: "Connect",
        },
      ]}
      permissions={{
        canCreate: false,
        canUpdate: false,
        canDelete: false,
        actions: { activate: true },
      }}
      onActivate={() => undefined}
    />
  );
}
