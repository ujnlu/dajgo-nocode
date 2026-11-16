import { quoteConfiguratorViewDescriptor } from "../descriptors/quoteConfiguratorViewDescriptor";
import { OperationalCompositeView } from "../OperationalCompositeView";
import type { OperationalActionPayload, OperationalCompositeAppearance, OperationalCompositeViewProps } from "../types";
export type QuoteConfiguratorViewAction = "update-quote";
export type QuoteConfiguratorViewActionPayload = OperationalActionPayload<QuoteConfiguratorViewAction>;
export type QuoteConfiguratorViewProps = OperationalCompositeViewProps<QuoteConfiguratorViewAction>;
export type QuoteConfiguratorViewAppearance = OperationalCompositeAppearance;
export { quoteConfiguratorViewDescriptor };
export function QuoteConfiguratorView(props: QuoteConfiguratorViewProps) {
  return <OperationalCompositeView descriptor={quoteConfiguratorViewDescriptor} props={props} />;
}
