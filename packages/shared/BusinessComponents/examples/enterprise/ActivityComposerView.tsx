import { ActivityComposerView } from "../../enterprise/ActivityComposerView";

export function ActivityComposerViewExample() {
  return (
    <ActivityComposerView
      context={{ customerId: "customer-1" }}
      initialSubject="Renewal call"
      initialBody="Discuss supplied renewal context."
      state={{ status: "ready" }}
      labels={{ title: "Compose activity" }}
      permissions={{ canCreate: false, canUpdate: false, canDelete: false }}
    />
  );
}
