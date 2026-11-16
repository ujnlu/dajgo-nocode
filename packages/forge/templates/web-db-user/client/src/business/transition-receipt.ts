import type { DomainRecord, TransitionContract } from './types';
export const TRANSITION_RECEIPT_EVENT = 'manus:transition-receipt';
export type TransitionReceiptPayload = {
  receipt: NonNullable<TransitionContract['receipt']>;
  entity: string;
  record: DomainRecord;
};
export function publishTransitionReceipt(receipt: TransitionReceiptPayload['receipt'], entity: string, record: DomainRecord): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(TRANSITION_RECEIPT_EVENT, {detail: {receipt, entity, record}}));
}
