// The observable markers, as a by-product of writing the page.
//
// Browser QA reads the DOM, not the source: `data-view-id` is how a View is found
// at all, and without it a finished page is unverifiable, which at delivery time is
// indistinguishable from missing. Asking an author to remember four attributes is
// how they go missing, so they are attached by the things an author reaches for
// anyway -- a wrapper, a link, a button.
//
// Nothing here decides layout. `ViewRoot` is a bare `div`, `ActionButton` is a bare
// `button` with no class of its own. Style them, replace them, or spread the
// `*Props` helpers onto your own markup; the marker is the only thing that is not
// yours to move.

import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { useLocation } from 'wouter';
import { CONTRACT } from '@/contract';

export function viewPath(viewId: string): string {
  return CONTRACT.views.find(view => view.id === viewId)?.path ?? `/${viewId}`;
}

// Spread onto whatever renders a View. Prefer `<ViewRoot>` unless the View's outer
// node has to be something else -- a `<main>`, a `<section>`, a component's root.
// Every marker the View root has to carry, not just the id.
//
// `data-domain-signature` is derived from the contract -- the view's entity, query,
// type, columns, state field and actions -- and browser QA reads it off the root to
// tell one route's business result from another's. Nothing attached it, so a page that
// rendered its records perfectly still failed `has no domain result signature`, and
// the marker table in the brief did not list it because forge did not know it existed.
// It is contract-derived, so it belongs here rather than in anything the author writes.
export function viewProps(viewId: string) {
  const signature = CONTRACT.views.find(view => view.id === viewId)?.domainSignature;
  return {
    'data-view-id': viewId,
    ...(signature ? { 'data-domain-signature': signature } : {}),
  } as const;
}

// The columns this View is held to, for the pages that render a list. Reading it off
// the contract beats hard-coding the same list in the page: they are the same list,
// and only one of them is checked.
export function viewColumns(viewId: string): readonly string[] {
  return CONTRACT.views.find(view => view.id === viewId)?.columns ?? [];
}

// Spread onto anything that navigates to another View. The value is the destination
// View's id, and the element must actually change `location.pathname`: an in-page
// anchor fails every destination check no matter what it is marked with.
export function viewTargetProps(viewId: string) {
  return { 'data-view-target': viewId } as const;
}

// Spread onto any visible business command. The value is the action's declared id
// from the contract -- `create`, `update`, a workflow id -- so the command can be
// traced to what it claims to do.
export function actionProps(actionId: string) {
  return { 'data-business-action': actionId } as const;
}

// Spread onto the one `Card` (`@/components/ui/card`) that should carry
// `--business-shadow-surface` -- see that component's own comment for why it carries no
// shadow by default. `selected` takes a boolean rather than always attaching the
// attribute so the call site reads as a decision (`selectedSurfaceProps(record.id ===
// activeId)`) instead of a marker that is technically present on every card and merely
// says `"false"` half the time -- CSS only ever needs to ask whether the attribute
// exists, not what it says.
export function selectedSurfaceProps(selected: boolean) {
  return selected ? { 'data-selected': 'true' } as const : {};
}

// Binding a declared field to the value on screen.
//
// Browser QA counts a declared field as *rendered* when a visible `[data-field-name]`,
// `[data-column]`, `th`, `dt` or `label` carries its name or its contract label, and
// as *bound* only when a visible value sits with it: `dt` -> `dd`, `th` -> a cell in
// that column, `[data-field-name]` -> a nested `[data-field-value]`. Restating the
// value as plain text in a `div` satisfies neither.
//
// The business components this layer replaced took the declared columns as a prop
// and emitted that pairing themselves. In hand-written JSX it is the author's, and
// it is the one part of the marker vocabulary that is easy to miss because the page
// looks correct without it.
export function fieldProps(field: string) {
  return { 'data-field-name': field } as const;
}

export function fieldValueProps(field?: string) {
  return field ? { 'data-field-value': field } as const : { 'data-field-value': '' } as const;
}

// A label/value pair that satisfies the binding rule by construction. `dl` wrappers
// are yours to place; this renders the two halves and nothing else.
export function FieldPair(
  { field, label, children, labelProps, valueProps }: {
    field: string;
    label: string;
    children?: ReactNode;
    labelProps?: HTMLAttributes<HTMLElement>;
    valueProps?: HTMLAttributes<HTMLElement>;
  },
) {
  return (
    <>
      <dt {...fieldProps(field)} {...labelProps}>{label}</dt>
      <dd {...fieldValueProps(field)} {...valueProps}>{children}</dd>
    </>
  );
}

// The control that opens one record for editing.
//
// Spread onto the wrapper or onto the button; both are matched. Browser QA looks for
// `[data-action="select"]`, `[data-business-action="update"]` on a button or on any
// ancestor of one, or a `[data-update-entry-picker="true"] select`, and it clicks the
// control *inside* whatever it matched rather than the box around it.
//
// It did neither for a long time. The selector was the descendant form only
// (`[data-business-action="update"] button`), which an `ActionButton` -- attribute on
// the button itself -- cannot satisfy, so those rows reported `missing update entry`
// while working under a human click; and moving the attribute to the wrapper traded
// that for `missing update form`, because the click landed at the wrapper's centre and
// `flex justify-end` puts nothing there. One measured run alternated between the two
// for 13 browser rounds over 31 minutes.
export function recordEntryProps(recordId?: string) {
  return {
    'data-action': 'select',
    ...(recordId ? { 'data-record-id': recordId } : {}),
  } as const;
}

export function ViewRoot(
  { viewId, children, ...rest }: { viewId: string; children?: ReactNode } & HTMLAttributes<HTMLDivElement>,
) {
  return <div {...viewProps(viewId)} {...rest}>{children}</div>;
}

// `aria-current="page"` on the link whose target is the route being shown. It is the
// standard way to say "you are here" and it is the only handle a *stylesheet* has on
// that fact: the current route lives in wouter's state, not in the DOM, so a navigation
// styled purely in CSS cannot mark its active entry without it. A nineteen-destination
// sidebar with nothing highlighted reads as a list of links rather than as a position
// in the product. Additive — a caller that never styles `[aria-current]` renders
// exactly what it rendered before, and the attribute is correct regardless.
export function ViewLink(
  { to, children, onNavigate, ...rest }:
    { to: string; children?: ReactNode; onNavigate?: () => void }
    & Omit<HTMLAttributes<HTMLAnchorElement>, 'href' | 'onClick'>,
) {
  const [location, setLocation] = useLocation();
  const target = viewPath(to);
  return (
    <a
      href={target}
      {...(location === target ? { 'aria-current': 'page' as const } : {})}
      {...viewTargetProps(to)}
      {...rest}
      onClick={event => {
        event.preventDefault();
        setLocation(viewPath(to));
        onNavigate?.();
      }}
    >
      {children}
    </a>
  );
}

// A command whose handler is missing is worse than an absent command: it renders,
// it is marked as a business action, and it produces nothing -- which is exactly
// what the browser pass reports as inert. `onAction` is required for that reason.
//
// `type` is not a prop this takes, on purpose. A caller who drops this inside a
// `<form onSubmit={...}>` and passes `type="submit"` -- reaching for the native
// submit button's usual affordance -- got a button that fired the same handler
// twice: once through `onClick` here, once through the form's own `onSubmit` when
// the browser ran the submit button's default action. Measured: four create forms
// wired this way, each stuck for two straight browser rounds on `create-not-persisted`
// / `create-result-not-visible`, the network call landing in a state neither path's
// author intended. `type="button"` used to sit before `{...rest}`, so `rest` could
// silently win and switch it back to `submit`. Omitting `type` from the prop type
// closes that at compile time; the literal below closes it even if a caller casts
// around the type.
export function ActionButton(
  { action, onAction, children, ...rest }:
    { action: string; onAction: () => void | Promise<unknown>; children?: ReactNode }
    & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'type'>,
) {
  return (
    <button {...actionProps(action)} {...rest} onClick={() => void onAction()} type="button">
      {children}
    </button>
  );
}
