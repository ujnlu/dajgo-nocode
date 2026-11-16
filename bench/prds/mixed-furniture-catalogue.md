# Nordhaus — Furniture Catalogue & Custom Order Workflow

## 1. Context

Nordhaus is a mid-size furniture retailer with a showroom in Copenhagen and an
online catalogue. Roughly 40% of revenue comes from *made-to-order* pieces where a
customer picks a frame, a fabric and a finish, and the order then moves through
quoting, deposit, production, shipping and installation. Today the catalogue lives
in a CMS and the custom orders live in a spreadsheet; nobody can tell a customer
where their sofa is.

We need one product that is both a **public catalogue** customers browse and buy
from, and an **internal workflow** the sales and production teams run the custom
orders through.

## 2. Roles

- **Visitor** — browses the catalogue and lookbooks, requests a custom quote. No login.
- **Customer** — registered; tracks their own orders, approves quotes, uploads room photos.
- **Sales Consultant** — builds quotes, manages customer conversations, books showroom visits.
- **Production Planner** — schedules workshop slots, tracks build progress.
- **Logistics Coordinator** — schedules delivery and installation.
- **Store Manager** — approves discounts above 10%, sees revenue dashboards, manages the catalogue.

## 3. Entities

### Product
Name, collection, category (sofa / chair / table / storage / lighting), base price,
lead time in weeks, hero image, gallery images, dimensions, materials, description,
designer, publish state (draft / published / archived), featured flag.

### Collection
Name, season, story text, cover image, launch date, publish state.

### FabricOption
Name, supplier, composition, colour, martindale rub count, price tier (A/B/C),
swatch image, stock state (available / low / discontinued).

### FinishOption
Name, wood species, colour, sheen, swatch image, surcharge, availability.

### Lookbook
Title, cover image, styled photos, featured products, publish state, published date.

### QuoteRequest
Reference, customer, product, chosen fabric, chosen finish, quantity, room photos,
notes, requested-by date, assigned consultant,
state (new / in review / quoted / accepted / declined / expired).

### CustomOrder
Order number, customer, quote, agreed price, discount percent, deposit amount,
deposit paid date, balance paid date, promised delivery week,
state (deposit pending / in production queue / in production / quality check /
ready to ship / scheduled / delivered / cancelled).

### ProductionSlot
Workshop, week, capacity in units, assigned orders, planner, state (open / full / closed).

### DeliveryJob
Order, delivery window, crew, vehicle, address, access notes, installation required,
state (unscheduled / scheduled / out for delivery / delivered / failed / rescheduled).

### ShowroomVisit
Customer, consultant, date and time, purpose (browse / measure / handover),
state (requested / confirmed / attended / no-show / cancelled).

### Customer
Name, email, phone, delivery address, preferred contact channel, account state.

### Supplier
Name, country, material types, lead time, contact, contract state.

## 4. Pages

### Public
1. **Home** — full-bleed hero of the current collection, three featured products,
   the latest lookbook, and a "design your own" entry point. It must read like a
   furniture brand site, not an admin table.
2. **Catalogue** — image-first grid with category, collection, price and lead-time filters.
3. **Product detail** — large gallery, dimensions, fabric and finish pickers, price
   that updates with the options, "request a quote" action.
4. **Collections** and **Collection detail** — editorial layout.
5. **Lookbooks** and **Lookbook detail** — photo-led.
6. **Request a quote** — a form bound to the chosen product.
7. **Book a showroom visit** — calendar-style picker.

### Customer account
8. **My quotes** — with an accept / decline action.
9. **My orders** — a progress timeline per order.

### Internal
10. **Sales dashboard** — open quotes, conversion, revenue this month, orders at risk.
11. **Quote pipeline** — a board by quote state.
12. **Quote detail** — line items, discount request, send action.
13. **Order pipeline** — a board by order state.
14. **Order detail** — full history, deposit and balance actions, state transitions.
15. **Production calendar** — slots by week with capacity.
16. **Delivery schedule** — a calendar of delivery jobs with crew assignment.
17. **Catalogue management** — products, collections, fabrics, finishes, lookbooks.
18. **Supplier directory**.
19. **Customer directory**.

## 5. Rules

- Visitors and customers must never see draft or archived catalogue content.
- A customer sees only their own quotes, orders, visits and photos.
- Discounts above 10% require Store Manager approval before the quote can be sent.
- An order cannot enter production before the deposit is paid.
- A delivery job cannot be scheduled before the order reaches "ready to ship".
- Cancelling an order after production has started requires a reason.
- Sales consultants cannot edit the published catalogue.

## 6. Visual requirements

Calm Scandinavian palette, generous whitespace, big photography, a serif display
face for headings. The public pages carry real furniture photography; the internal
pages stay dense and functional. The two halves must feel like one product.

## 7. Acceptance

- No horizontal scrolling at 390 / 768 / 1440.
- Every action button must actually mutate state and be visible in the list afterwards.
- Navigating directly to an internal URL as a visitor must be refused, not rendered empty.
- Quote → order → production → delivery must be walkable end to end in the UI.
