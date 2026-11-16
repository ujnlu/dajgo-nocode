import { territoryBoardViewDescriptor } from "../descriptors/territoryBoardViewDescriptor";
import { OperationalGraphView } from "../OperationalGraphView";
import type { OperationalActionPayload, OperationalGraphAppearance, OperationalGraphViewProps } from "../types";

export type TerritoryBoardViewAction = "select";
export type TerritoryBoardViewActionPayload = OperationalActionPayload<TerritoryBoardViewAction>;
export type TerritoryBoardViewProps = OperationalGraphViewProps<TerritoryBoardViewAction>;
export type TerritoryBoardViewAppearance = OperationalGraphAppearance;
export { territoryBoardViewDescriptor };
export function TerritoryBoardView(props: TerritoryBoardViewProps) {
  return <OperationalGraphView descriptor={territoryBoardViewDescriptor} props={props} />;
}
