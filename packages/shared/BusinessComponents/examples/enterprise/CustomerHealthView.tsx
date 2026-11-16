import { CustomerHealthView } from "../../enterprise/CustomerHealthView";

export function CustomerHealthViewExample() {
  return (
    <CustomerHealthView
      customerId="customer-1"
      suppliedScore={82}
      signals={[
        { id: "signal-1", label: "Adoption", value: 82, status: "healthy" },
      ]}
      state={{ status: "ready" }}
      labels={{ title: "Customer health" }}
      permissions={{ canCreate: false, canUpdate: false, canDelete: false }}
    />
  );
}
