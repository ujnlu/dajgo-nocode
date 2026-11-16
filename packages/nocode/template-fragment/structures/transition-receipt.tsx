import { useEffect, useState } from 'react';
import { TRANSITION_RECEIPT_EVENT, type TransitionReceiptPayload } from '@/business/transition-receipt';
import { CONTRACT } from './contract-i18n';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PRIMARY_ACTION } from './design-system';

export function TransitionReceipt() {
  const [payload, setPayload] = useState<TransitionReceiptPayload | null>(null);
  useEffect(() => {
    const receive = (event: Event) => setPayload((event as CustomEvent<TransitionReceiptPayload>).detail);
    window.addEventListener(TRANSITION_RECEIPT_EVENT, receive);
    return () => window.removeEventListener(TRANSITION_RECEIPT_EVENT, receive);
  }, []);
  const entity = CONTRACT.entities.find(item => item.name === payload?.entity);
  return <Dialog open={Boolean(payload)} onOpenChange={open => {if (!open) setPayload(null);}}>
    {payload && <DialogContent data-transition-receipt className="max-h-[85vh] overflow-auto">
      <DialogHeader><DialogTitle>{payload.receipt.title}</DialogTitle>
        {payload.receipt.description && <DialogDescription>{payload.receipt.description}</DialogDescription>}
      </DialogHeader>
      <dl className="space-y-4">{payload.receipt.fields.map(name => {
        const field = entity?.fields.find(item => item.name === name);
        if (!field) return null;
        return <div key={name}><dt className="text-sm text-muted-foreground">{field.label}</dt>
          <dd className="mt-1 whitespace-pre-wrap break-words">{String(payload.record[name] ?? '—')}</dd></div>;
      })}</dl>
      <DialogFooter><button type="button" className={PRIMARY_ACTION} onClick={() => setPayload(null)}>{payload.receipt.closeLabel ?? 'OK'}</button></DialogFooter>
    </DialogContent>}
  </Dialog>;
}
