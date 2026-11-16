import { knowledgeBaseViewDescriptor } from "../descriptors/knowledgeBaseViewDescriptor";
import { OperationalCompositeView } from "../OperationalCompositeView";
import type { OperationalActionPayload, OperationalCompositeAppearance, OperationalCompositeViewProps } from "../types";
export type KnowledgeBaseViewAction = "update";
export type KnowledgeBaseViewActionPayload = OperationalActionPayload<KnowledgeBaseViewAction>;
export type KnowledgeBaseViewProps = OperationalCompositeViewProps<KnowledgeBaseViewAction>;
export type KnowledgeBaseViewAppearance = OperationalCompositeAppearance;
export { knowledgeBaseViewDescriptor };
export function KnowledgeBaseView(props: KnowledgeBaseViewProps) {
  return <OperationalCompositeView descriptor={knowledgeBaseViewDescriptor} props={props} />;
}
