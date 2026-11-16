import { operationalDescriptor } from "./descriptor-factory";

export const quoteConfiguratorViewDescriptor = operationalDescriptor({
  name: "QuoteConfiguratorView",
  family: "composite",
  description: "Supplied quote fields with guarded update authority.",
  capabilities: ["quote-summary", "field-review", "quote-update"],
  fieldCandidates: ["title", "status", "fields"],
  requiredInputs: ["record", "permissions", "proposedFields"],
  actions: ["update-quote"],
  useWhen: "An authorized quote record needs controlled updates.",
  avoidWhen: "Pricing must be invented in the browser.",
});
