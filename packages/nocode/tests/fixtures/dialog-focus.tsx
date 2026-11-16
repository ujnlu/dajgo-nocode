// Browser regression fixture: real React + Radix + the shared source primitive.
// No application data, network requests, or benchmark-specific cases.
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import {
  Dialog, DialogContent, DialogTitle, DialogDescription, DialogTrigger,
} from 'dialog-under-test';

function Scenario({ name, modal = true, trigger = false, custom = false,
  removeOpener = false, preventOutside = false,
  programmatic = false }: {
  name: string; modal?: boolean; trigger?: boolean; custom?: boolean;
  removeOpener?: boolean; preventOutside?: boolean;
  programmatic?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const destination = React.useRef<HTMLInputElement>(null);
  const titleId = `${name}-title`;
  const opener = <button id={`${name}-opener`}
    onClick={trigger ? undefined : () => setOpen(true)}>Open {name}</button>;
  return <section aria-labelledby={titleId}>
    <h2 id={titleId}>{name}</h2>
    <Dialog modal={modal} open={open} onOpenChange={setOpen}>
      {!(removeOpener && open) && (trigger ? <DialogTrigger asChild>{opener}</DialogTrigger> : opener)}
      {programmatic && <button id={`${name}-alternate`} onClick={() => setOpen(true)}>
        Alternate {name}
      </button>}
      <label>Outside {name}<input id={`${name}-outside`} ref={destination} /></label>
      <DialogContent
        onInteractOutside={preventOutside ? event => event.preventDefault() : undefined}
        onCloseAutoFocus={custom ? event => {
          event.preventDefault();
          destination.current?.focus();
        } : undefined}
      >
        <DialogTitle>{name} dialog</DialogTitle>
        <DialogDescription>Focus must follow the user's next action.</DialogDescription>
        <label>Inside {name}<input id={`${name}-inside`} /></label>
        <button onClick={() => setOpen(false)}>Done {name}</button>
      </DialogContent>
    </Dialog>
  </section>;
}

createRoot(document.getElementById('root')!).render(<>
  <h1>Dialog focus regression</h1>
  <p>Close and Escape return focus; outside interaction and custom handlers retain control.</p>
  <Scenario name="controlled" />
  <Scenario name="standard" trigger programmatic />
  <Scenario name="nonmodal" modal={false} />
  <Scenario name="nonmodal-trigger" modal={false} trigger />
  <Scenario name="outside-prevented" modal={false} preventOutside />
  <Scenario name="custom" custom />
  <Scenario name="removed" removeOpener />
</>);
