import { LeadConversionView } from "../../enterprise/LeadConversionView";

export function LeadConversionViewExample() {
  return (
    <LeadConversionView
      lead={{ id: "lead-1", title: "Qualified lead", status: "qualified" }}
      mappings={[
        {
          sourceField: "email",
          targetField: "email",
          value: "lead@example.test",
        },
      ]}
      state={{ status: "ready" }}
      labels={{ title: "Lead conversion" }}
      permissions={{ canCreate: false, canUpdate: false, canDelete: false }}
    />
  );
}
