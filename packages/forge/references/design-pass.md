# Handing the product to a design skill

Forge's static gates decide whether the product is correct. Nothing in them decides
whether it is good-looking, and a run authoring thirty pages under fourteen gates
optimises for the gates — a delivered restaurant product answered an empty data layer by
typing four dishes into the page, and every gate agreed.

A pass whose only job is how it looks is the one step in this pipeline with that
objective. This is what to give it.

## The four things that are not its to change

**The theme tokens.** `client/src/business-theme.css` is compiled from the pack's
`visualSystem` — colour, type stack, density, spacing, radius, elevation. Paint with
`var(--business-color-*)`, `var(--business-font-*)`, `var(--business-space-*)`. A literal
hex does not follow dark mode, and a swapped font family throws away the one thing in the
product that is specific to its industry. Most general-purpose design skills will want to
do both — they are written for a blank page, where choosing the palette *is* the work.
Here it is done.

**The markers.** `data-view-id` on each View's root, `data-view-target` on navigation
destinations, `data-business-action` on visible business commands, `data-role-switcher`
with `data-active-role` on the persona control, `data-view="EntityForm"` with
`data-mode="create"`/`"update"` on mutation forms, `recordEntryProps(recordId)` on record
rows, and the declared-column markers. Browser QA finds nothing without them: a perfect
page with a stripped marker is indistinguishable from a broken one at delivery.

**The copy and the records.** Labels come from the contract, records from
`forge fixtures`. Rewriting a state label breaks the state machine's vocabulary;
hardcoding a record makes the page render whether or not the data layer works.

The contract is the vocabulary, not the language. The knowledge base is largely
Chinese and the product speaks the language of the prompt, so on a Portuguese product
a column header reading `逝者姓名` is a defect and not a fidelity. Translating it is
free as long as the header still declares which column it is: `<th data-column="name">`
is read by attribute, and the exact-projection check skips its text entirely. The
row-actions header is the same shape — `data-column-role="actions"` and it may say
`Ações`; without it, only the English and Chinese words for *actions* are recognised as
chrome and anything else is reported as an unexpected business field. A delivered
memorial back-office shipped Chinese headers over Portuguese records with an `ACTIONS`
column in English, which is what avoiding both of those attributes looks like.

**The routes.** One distinct pathname per View. An in-page anchor changes nothing about
`location.pathname` and fails every destination check.

Everything else is open: composition, hierarchy, spacing rhythm, what is a card and what
is a row, where the eye lands first, what gets emphasis and what recedes, the empty and
loading states, the responsive behaviour.

## A numeric floor under the open half

Everything in the previous section is open, and "open" has occasionally been read as
"nothing here has a wrong answer." Some of it does. None of `forge verify`'s gates measure
an absolute floor — `house-style` only checks that a product agrees with itself, so a
product that is uniformly too small or too low-contrast passes it exactly as cleanly as one
that is not. These are the floors nothing downstream enforces yet, stated so a pass does
not have to rediscover them by shipping under them first:

- **Type**: ordinary UI text — controls, table cells, form labels, navigation, body copy —
  renders at 14px or larger. 12–13px is reserved for text that is explicitly secondary
  metadata, never a component's default size, and nothing on the page renders below 12px.
  This sits underneath the pack's own typeface (`--business-font-display`/`-body`/
  `-utility`), not in competition with it — the pack decides which face, this decides how
  small any of them is allowed to go.
- **Padding**: a table cell, a filter, a card, a dialog, a menu keeps clear inner padding
  rather than content touching its own edge — roughly 12–16px on an ordinary cell, more on
  a card or an overlay. The compiled `--business-space-inline`/`-stack`/`-region` tokens
  already carry the pack's own density (compact/spacious/airy); this floor is what keeps
  even a `compact` product's cells readable, not a second spacing scale layered on top of
  the one already compiled.
- **The first viewport as one composition**: a banner, the navigation, a hero or media
  block, the page background and the first row of real content are one relationship, not
  regions each individually eyeballed and declared fine. A mismatched surface between two
  of them, an accidental seam, or a blank strip neither region claims reads as a defect even
  when every region in isolation looks resolved. Fix this on the first key route at its
  actual working width — and once more at a narrow width — before reusing the same
  composition down the rest of the product; re-deciding it per page is how it drifts.
- **Contrast**: a visible, enabled control's foreground against its effective background
  clears a 3.0 WCAG contrast ratio. A muted-foreground token paired with a light surface (or
  the reverse, in dark mode) is the usual way this is missed — check the specific pairing
  before assuming the compiled palette itself is at fault.

None of these four are industry-specific the way `imagery`/`signatureElement`/
`antiPatterns` are — they hold regardless of pack, the same way the touch-target floor on
`RoleSwitcher`/`ViewNav` holds regardless of pack. Type and contrast now have a report-only
machine check behind them (`forge explain "visual-floor"`) that finds real violations
without failing `forge verify` over them; padding and the first-viewport rule still cannot
point at anything when they are missed, which is the reason to know all four going in
rather than finding out from a screenshot.

## The house-style gate checks four things, not whether it hangs together

`forge verify`'s browser pass compares four computed values across pages — the title's
face, the body's face, a record frame's radius/border/shadow, a command's shape — and
fails on a minority that disagrees with the rest. Passing that says those four agree; it
says nothing about two other ways a product reads as several designs stapled together
instead of one, and nothing catches either before a person looks:

**A surface treatment used without a rule for where it goes.** A dark, elevated panel is
a legitimate choice — for navigation chrome, for one recurring "needs attention" surface —
but only if every page agrees on what it means and where it sits. A delivered hotel
operations product used the same dark-navy panel two ways with no shared rule between
them: a full-width row of eight status tiles under a data table on one page, a narrow
queue list docked to the right edge on another. Both individually reasonable, together
they read as two different products' chrome grafted onto one shell, because nothing
declared "dark means X, and X always lives here." Before adding a second dark (or
otherwise distinct) surface anywhere, name what it means and where it goes, once, and
reuse that exact placement — the same discipline `house-style` already asks of a
page's fonts and frames, just applied to a decision that gate cannot see.

**A shared control left at its unstyled default next to ones that are not.** `RoleSwitcher`
and `ViewNav` ship unstyled on purpose — `client/src/business/RoleSwitcher.tsx`'s own
header explains why — but unstyled is a starting point the design pass is expected to
finish, not a state a shipped header should still be in. The same product's account
switcher sat in an otherwise fully styled header (a branded search bar, an icon-button
notification bell, a two-line hotel-name card) as bare wrapped text with no button
chrome at all, because nothing had ever passed it a `className`. A single unstyled
control in a polished header is more visible than a plain header would have been —
finish the pass on every persona/navigation control this product actually renders, not
only the ones the design pass happened to remember.

## Register: half this catalogue is not a landing page

218 of the 416 packs are back-office. For those, *bolder* does not mean theatrical —
theatrics undermine trust in a tool someone uses for eight hours. It means stronger
hierarchy, clearer weight contrast, sharper information density, more decisive
prioritisation of what matters during a shift. The amplification is in clarity.

For the consumer half, the register opens up, and the pack says how far: `signatureElement`
names the one idea the industry hangs on, `imagery` says what photography is for, and
`antiPatterns` says what this specific industry must not become.

Reach for these first, from the brief: `antiPatterns`, `statePresentation`,
`layoutTopology`, `signatureElement`, `viewPresentation` — the last one carries the only
per-page composition instruction in the brief.

Reworking a page an hour after `scaffold`, when the brief has scrolled away:
`forge facts ./app --section statePresentation,informationHierarchy,layoutTopology,antiPatterns`
is this industry's own answer for empty, loading and error states, for what must not
become a decorative number, and for what the wide and narrow layouts each keep. Cheaper
to re-read than to re-derive, and it is what the brief said before the rewrites.

**Defaulting to the entity's own raw shape is a register mismatch too, sharper than how
bold or restrained a page reads.** A consumer-facing View whose whole body is "every
record, every field, in a table" hands a visitor the entity's working shape instead of
what `viewPresentation` actually asked for. A delivered pet-boarding product's "care
commitments" page — the pack's own composition line for it: "a trust checklist leads
directly into the requested stay date" — shipped as a raw list of Commitment records
complete with an `启用`/enabled toggle column and a `发布状态` filter defaulted to "全部",
`草稿`(draft) and `停用`(disabled) rows sitting in the same table a visitor reads. Those
two columns are the CMS's own working state, not the product's; a visitor has no use for
which commitment is still a draft, and every gate here passed because nothing checks
*which* rows and fields of an entity's own shape a public View is allowed to carry
through, only whether the ones it does carry are bound and labelled. Read
`viewPresentation`'s composition line as the actual brief for the page, filter to what
the declared audience should see (published, not draft or disabled) before composing
anything, and treat "which columns exist on the entity" and "which columns this View
shows" as two separate decisions — the second one is the design pass's, not a table
component's default.

## Where general design advice is wrong here

Design skills written for greenfield work carry rules that are correct in general and
wrong in this pipeline. Expect and override these:

- *"Pick an extreme aesthetic direction."* Already picked, per industry, per pack, in the
  compiled tokens — there is no separate direction-picking moment to layer on top.
- *"Never use system fonts / never converge across generations."* The font stack is the
  pack's. Convergence within an industry is the product working, not failing.
- *"Add motion and entrance animation."* Browser QA clicks an entry control and waits two
  seconds for a visible form. An entrance animation on a marker-bearing element reads as
  `missing create form`. Motion is fine where it is not on the path QA walks.
- *"Audit-first on redesigns, then overhaul the IA."* The information architecture is
  yours to shape while authoring, but a pass over authored files that moves Views between
  routes breaks `routes` and `coverage`.
- *"Scroll-trigger the sections; pin, stack, scrub."* The product is routed Views, not one
  scrolling page — there is no section sequence to scrub, and the motion lands on the path
  browser QA walks.
- *"Lead with full-bleed photography."* Only as wide as what the records actually carry.
  A record whose entity declares an `image` field has a real photograph — `forge fixtures`
  seeds one URL apiece — and the page renders it at the size the content deserves. Where an
  entity declares no image field there is nothing to lead with, and the pack's
  `imagery.fallback` is what goes in that region instead. This cuts one way, not both: where
  the pack's own composition names a section full-bleed, a reading-width container wrapped
  around it anyway is the opposite mistake — canvas-coloured dead space beside the photo on
  a wide viewport, which is what `fillTarget` measures. That section's own width is `width:
  calc(100% - 40px)` centred, or plain `100%` — not a fixed cap like `min(1180px, calc(100%
  - 40px))`, which is a reading-width number with no basis in anything this pipeline compiles
  and shrinks a wide viewport's hero back down to the same dead space.
- *"Write the DESIGN.md / define the token system first."* `business-theme.css` is
  compiled from the pack before the first page. A second token file is a second design,
  and the pages then get built against whichever one was read last.
- *"Randomize the layout so sections do not repeat."* Variance between pages of one product
  is the defect, not the goal. Consistency — one composition vocabulary, held across every
  page — is the product working; nothing upstream spends that decision for you, so it is
  made once, early, and reused rather than re-decided per page.

## The one moment a design skill fits

Every general design skill opens by choosing an aesthetic direction, a palette and a type
pairing, and all three are already decided here before a page is written — the palette and
type stack are compiled into `business-theme.css` from the pack's own `visualSystem`. A
skill written for a blank page has nothing left to contribute at that moment, and several
of its core instructions (see above) actively work against this pipeline's own gates.

**A polish pass over already-authored pages is the shape that fits**: a skill scoped to
*polish the visual design of an existing frontend UI, only when explicitly invoked* is
exactly right — the pages exist, the markers are in them, the gates are green, and what is
left is hierarchy, rhythm and weight. Hand it this file, run it under the protocol at the
end, and treat its output as an edit to review rather than a first draft to trust — the
same run that types four dishes into an empty page can also generalise "add more visual
interest" into changes to routes or markers that break the gates it was told not to touch.

One caution about scope. Most polish-pass bundles carry the same essay — approach this as
the design lead at a small studio, ground it in the subject, pair the typefaces — and the
harness usually already ships that, so adding it adds a second voice rather than a second
opinion. The section worth having that a general skill does not carry is the *register*
one: what "bolder" means for a tool someone uses for eight hours, which is stronger
hierarchy and sharper density rather than theatrics. That is the `Register` section above.

## When there is nothing to photograph

First establish that there is nothing. The brief prints `photographs:` for this product —
every `image` field its entities declare, or `none`. Where it names fields, the answer to
this whole section is the photograph: the records carry an https URL apiece, the page
renders them at the size the content deserves, and drawing a plate instead is how a menu
of real dishes ships as geometry. Where the product plainly presents things a person
looks at and the line reads `none`, the missing thing is a contract field, and `forge
extend` adds it before page one — a delivered app of 35 entities and 59 Views shipped
without a single `<img>` because nobody noticed the schema had nowhere to put one.

The rest of this section is for what is genuinely left over. A back-office domain usually
has no photographs in it — 202 of the catalogue's 1,453 entities declare an `image` field
and the other 1,251 do not — and the register note above ("theatrics undermine trust")
reads, to a careful author, as *draw nothing*. That is the wrong reading, and what it
ships is the product this section exists to prevent: a sidebar, a row of numeric tiles,
and eight tables.

Every pack says what to put there. `imagery.role` is what photography would have been
for, `imagery.treatment` is how it is handled, and `imagery.fallback` is the answer when
there is none — 343 of the 416 say some form of *use a branded typographic or
iconographic fallback that preserves layout and meaning*, and the rest name labelled
geometry or a domain icon.

What that permits, concretely — each one an accent sized to the content it sits beside,
not a replacement for having content:

- Inline SVG you draw yourself: a domain mark, a divider, a watermark behind a heading,
  a small diagram of the process the page is part of. "Small" is the floor, not a
  suggestion the mark can grow past once it is the only thing on the page. A process-intro
  screen reported from a generated app had exactly three words of real content ("了解 ·
  填写 · 人工确认") and a full-viewport concentric-circle mark with a lettered medallion at
  its center — a domain mark, a watermark behind a heading and a small diagram of the
  process, each individually licensed above, fused into one composite that filled the
  first screen because nothing here capped how large the fusion could get. Where a page's
  own content is this thin, the fix is more content — what the process is, who confirms
  what — before it is a bigger mark.
- Labelled geometry where a relationship is the content — a flow between states, a
  proportion, a spine of events. If the shape carries a real quantity it is a chart and
  it takes the chart markers; if it is illustration, it carries no numbers at all.
- Empty states drawn rather than typed, which is now the one part of this section a gate
  holds you to: every `EntityList` must render a `data-empty-state` region, and `forge
  verify` fails a list without one. What goes inside it is still yours — a mark, a
  sentence in the product's own voice, and the single action that would fill it. `暂无
  数据` centred in grey is the answer that keeps shipping, on the screen a new product
  shows most often.
- Charts at real size. A declared chart drawn 120px tall in a corner satisfies the gate
  and communicates nothing.
- A better shape than the one that was declared. `chartType` is a floor: nothing compares
  it to what you render, so a sankey for a flow, a treemap for a composition, a
  small-multiple for a comparison the pack wrote as one bar are all open, provided the
  numbers are the declared aggregate and the root carries `data-chart-type`,
  `data-chart-point-count` and `data-chart-invalid-count`. The catalogue's own vocabulary
  is eight shapes — donut, bar, funnel, line, ranking, area, gauge, treemap — because
  that is what generated it, not because a question cannot look like anything else.
- Typographic plates: a large numeral, a quoted line, a section opener that is set
  rather than boxed.

None of the above is the only option where a page answers to no entity at all — a welcome
screen, a process explainer, the kind of page the process-intro example above was. Such a
page may reach for a real photograph the same way an `image` field does: an https URL on
images.unsplash.com or images.pexels.com, chosen for what the product itself is rather
than for a record. Neither this nor the geometry above is the default over the other — a
divider, a domain mark or a chart still wants to stay a mark, and reaching for a photograph
only where one genuinely reads better than a drawn accent is what keeps this from becoming
the opposite failure, a stock photo standing in wherever a mark had a real job to do.

The one line it may not cross is data. Decoration must not read as a record, a count or
a state — a drawn number is a fabricated number, and the gates that catch invented data
do not care that it was meant as texture. Nor may it land on the path browser QA walks:
an entrance animation on a marker-bearing element reads as `missing create form`.

## The protocol

`forge verify --static` green → run the pass → `forge verify --static` again. A
`REGRESSION` block naming a gate that was green and is not now means something
load-bearing was stripped: revert the pass rather than patch after it. On a product with
many pages, run it on one page first and read the diff before spending the rest.
