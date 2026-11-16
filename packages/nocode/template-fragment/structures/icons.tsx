// Icons, from the library that has shipped in every generated app's `package.json` since
// the first scaffold and that `<main>` contained exactly zero of.
//
// Two maps, and the difference between them is the whole reason this file is short.
//
// `actionIcon` is a *closed* mapping: the contract's action vocabulary is
// create/update/delete plus declared commands, and Plus/Pencil/Trash for the first three
// is not a judgment call — it is the convention every admin product in existence uses.
// A declared command gets a neutral Play, because what a workflow does is exactly the
// thing this file cannot know.
//
// `entityIcon` is an *open* one, matched on the entity's label the same way the photo
// library and the value vocabulary are, and it falls back rather than guessing — an
// unmatched entity gets no icon at all, not a random one. A wrong icon is worse than no
// icon for the same reason a clothing store is worse than no photograph on a pet site:
// it asserts something, and the assertion is false.
//
// The label vocabulary and the matching rule are next door in `icon-vocabulary.ts`, a
// plain `.ts` module a test can import; this file only binds the names it resolves to
// components. That split is what a wrong icon cost: 套餐 matched the food row as a bare
// substring, and nothing in the suite could ask "what icon does 考证套餐 get" — every
// check on this table was a regex over its own source.
import {
  Bell, BedDouble, Boxes, Building2, CalendarDays, ClipboardCheck, ClipboardList, Cpu,
  CreditCard, FileText, GraduationCap, Handshake,
  // Aliased at the import: `Image` under its own name reads as the DOM constructor at
  // every use site, and the binding below has to stay shorthand for the suite's own
  // check that every resolvable name has a component.
  Image as ImageIcon,
  LayoutGrid, MapPin, Pencil, Pill,
  Play, Plus, Receipt, Settings, ShieldCheck, Stethoscope, Trash2, TrendingUp, Truck,
  UtensilsCrossed, Users, Warehouse, Wrench,
  type LucideIcon,
} from 'lucide-react';
import { entityIconName, type EntityIconName } from './icon-vocabulary';

export function actionIcon(action: string): LucideIcon {
  if (action === 'create') return Plus;
  if (action === 'update') return Pencil;
  if (action === 'delete') return Trash2;
  return Play;
}

// Every name `icon-vocabulary.ts` can resolve, bound to the component that draws it. The
// `Record` is not decoration: it is the reason a name added to the vocabulary cannot ship
// without a component here, which a lookup typed `string` would have allowed.
const ENTITY_ICON_COMPONENTS: Record<EntityIconName, LucideIcon> = {
  Bell, BedDouble, Boxes, Building2, CalendarDays, ClipboardCheck, ClipboardList, Cpu,
  CreditCard, FileText, GraduationCap, Handshake, ImageIcon,
  LayoutGrid, MapPin, Pill, Receipt, Settings, ShieldCheck, Stethoscope, TrendingUp,
  Truck, UtensilsCrossed, Users, Warehouse, Wrench,
};

export function entityIcon(label: string | undefined): LucideIcon | null {
  const name = entityIconName(label);
  return name === null ? null : ENTITY_ICON_COMPONENTS[name];
}
