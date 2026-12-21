# Farmstay Operations PWA — Design System (Arva Editorial Ops)

## Aesthetic Direction
Calm, high-speed internal operations app built on the exact **Arva Editorial** brand language as the customer website. Warm Bone canvas with Forest Ink structural anchors and crisp Pure White data cards. Depth is created strictly through surface color shifts (Bone → Pure White → Pastel Semantic Surfaces → Forest Ink) and `1px` Moss borders—**never** through `box-shadow`, gradients, or glassmorphism.

**Operations Overrides (Strict):**
- Mobile-first PWA (`375px–430px` primary viewport) configured with `"display": "standalone"`.
- Zero marketing hero banners, decorative marquees, or heavy scroll animations.
- Optimize for one-thumb data entry under 30 seconds per booking.
- Respect mobile safe areas (`env(safe-area-inset-top)` and `env(safe-area-inset-bottom)`) on fixed headers and bottom navigation.

---

## Color Palette (Import from `theme.css`)
- **Page Canvas (Default Light):** Bone (`#f1efdf`) — NEVER use pure `#ffffff` as the page background.
- **Primary Brand & Structural Anchors:** Forest Ink (`#07503f`) — used for the fixed bottom navigation bar, top app header / CEO summary band, primary buttons, and active tab backgrounds.
- **Card & Form Surfaces:** Pure White (`#ffffff`) for booking list cards, form sheets, and payment rows.
- **Semantic Pastel Surfaces (Repurposed from Website Tiles):**
  - **Sage (`#e6ecd5`)** with Forest Ink (`#07503f`) text → `Fully Paid`, `Confirmed`, `Owner Amount Set`, or zero pending balance.
  - **Peach (`#fceace`)** with Charcoal (`#212529`) text → `Pending Balance`, `Advance Paid`, or `Owner Amount Missing` (CEO action required).
  - **Sky (`#b2cee7`)** with Charcoal (`#212529`) text → `Half-Day` badge, `Bank Transfer` tag, `Corporate` tag, or `Today's Check-in`.
  - **Muted Terracotta (`#f5d8d4`)** with Deep Rust (`#7a261f`) text → `Cancelled` status or form validation errors only.
- **Single High-Energy Accent:** Vivid Lime (`#e8fe85`) — used **exclusively on Forest Ink (`#07503f`) surfaces** (e.g., active bottom-nav icon/indicator, `+ New Booking` primary action accent, or live unread dot). Never place Vivid Lime text directly on Bone or Pure White.
- **Typography & Borders:** Charcoal (`#212529`) for primary text, Graphite (`#353535`) for secondary labels/metadata, Moss (`#c3cda7`) for `1px` hairline dividers and input borders.

---

## Typography
- **Screen Titles (24px–32px):** `Cormorant Garamond` at weight `300` (light) with tight tracking (`-0.012em`) for top-level page headers only (e.g., *Bookings*, *Owner Amounts*, *New Booking*). **Never** use serif below `24px`, for numbers/currency, or inside form fields.
- **UI, Forms, Cards & Financial Figures:** `Inter` (weights `400`, `500`, `600`).
  - **Mandatory for Numbers:** Apply `font-variant-numeric: tabular-nums` on all Booking IDs (`20-26`), dates, payment logs, pending balances, and CEO profit figures so digits align cleanly.
  - **Financial Summary Totals (28px–40px):** `Inter` weight `300–400` with tight tracking (`-0.03em`) inside KPI summary blocks (scaled down from the website's 72px–90px counters to fit mobile screens without wrapping).
  - **Field Labels & Badges:** `Inter` `12px–13px`, weight `500–600`, Graphite (`#353535`).
  - **Input Values & Primary Card Text:** `Inter` `16px` minimum on mobile inputs (prevents automatic iOS Safari zoom on focus).

---

## Shape Language & Touch Targets
- **Buttons, Pills & Segmented Tab Switchers:** `100px` border-radius (non-negotiable on all CTAs, `+ New Booking` button, `Details / Payments` tab toggle, WhatsApp links, and status pills).
- **Booking Cards, Summary Blocks & Bottom Sheets:** `20px` border-radius with compact `16px` internal padding (reduced from `30px` website spacing for mobile information density).
- **Search Bars:** `33px` border-radius.
- **Form Inputs, Dropdowns & Date Pickers:** `16px` border-radius with `1px solid #c3cda7` (Moss) border, `#ffffff` background, and `#07503f` (Forest Ink) focus border. Minimum height `48px` for comfortable thumb tapping.
- **Elevation:** Zero `box-shadow` on cards, nav bars, or buttons. Use a `1px solid #c3cda7` border or surface contrast against Bone (`#f1efdf`) to define edges.

---

## Glassmorphism Ban (Updated Restraint Rule)
- Do **NOT** use Liquid Glass, `backdrop-filter: blur()`, or translucent glass surfaces anywhere in the Operations PWA (there is no full-bleed hero video).
- Modals and bottom drawers use a solid Pure White (`#ffffff`) or Bone (`#f1efdf`) sheet over a simple flat dark scrim (`rgba(33, 37, 41, 0.45)`).

---

## Core Operations Components

### 1. Fixed Bottom Navigation Bar
- Full-width bar anchored to the bottom of the screen in **Forest Ink (`#07503f`)**, height `64px` + `env(safe-area-inset-bottom)`.
- Active tab uses **Vivid Lime (`#e8fe85`)** icon and label; inactive tabs use Bone (`#f1efdf`) at `65%` opacity.
- **Booking Manager tabs:** `Bookings`, `Calendar` (optional), `Profile`.
- **CEO tabs:** `Bookings`, `Owner Amounts`, `Profile`.

### 2. Booking List Card
- Pure White (`#ffffff`) card, `20px` radius, `16px` padding, `12px` vertical gap between cards on the Bone (`#f1efdf`) canvas.
- **Top Row:** Monospaced/tabular Booking ID pill (e.g., `#20-26`) on the left + Payment Status pill (`Pending Balance` in Peach or `Fully Paid` in Sage) on the right.
- **Middle Row:** Guest Name (`16px` SemiBold Charcoal) + optional Corporate badge + Property Name & Check-in → Check-out dates (with Sky `Half-Day` pill when `num_days = 0.5`).
- **Bottom Row:** Customer Amount & Balance remaining on the left + compact one-tap `WhatsApp` pill button (`100px` radius) on the right.

### 3. Two-Tab Booking Form (`Details` / `Payments`)
- Full-screen sheet on Bone (`#f1efdf`) with a sticky top header containing a `100px`-radius segmented switcher for **Details** and **Payments**.
- **Tab 1 — Details:** White grouped card sections (`20px` radius) separating Booking Info (auto-ID, Property, Dates/Half-day), Guest Info (Google Contacts search/attach, Name, Company, Guests), and Pricing (Customer Amount, Final Amount Medium). Sticky full-width **Forest Ink (`#07503f`)** `Save Booking` pill button at the bottom.
- **Tab 2 — Payments:**
  - Pinned summary tile at the top showing `Customer Amount`, `Total Paid`, and `Pending Balance` — surface turns **Peach (`#fceace`)** while balance > 0 and **Sage (`#e6ecd5`)** once paid in full.
  - Prominent `+ Add Payment` pill button opening a clean bottom drawer (`Amount`, `Advance / Normal` pill toggle, `Cash / Bank Transfer` pill toggle, conditional `Bank Account` dropdown).
  - Chronological list of logged payments below in Pure White cards separated by `1px` Moss dividers.

### 4. CEO-Only "Owner Amounts" Dashboard
- Opens with a **Forest Ink (`#07503f`)** top summary band displaying `Total Customer Revenue`, `Total Owner Payouts`, and `Net Margin` (highlighted in **Vivid Lime (`#e8fe85`)**). This distinct dark band visually signals private CEO-only financial data.
- Bookings missing an `owner_amount` pin to the top with a **Peach (`#fceace`)** `"Set Owner Amount"` action pill so nothing gets missed.

---

## Tablet & Desktop Architecture (`≥768px`)

The app scales smoothly from phones to tablets and laptops while preserving every Arva Editorial Ops surface rule (**zero `box-shadow`**, **zero glassmorphism**, `1px` Moss borders, Vivid Lime strictly on Forest Ink):

### Responsive Breakpoint Tiers
- **Mobile (`<768px`):** Unchanged mobile-first PWA (`430px` focused canvas, fixed Forest Ink `BottomNav`, full-screen sheets, bottom-anchored drawers, safe-area insets).
- **Tablet (`768px–1023px`, `md`):** Fixed bottom nav is hidden and replaced by a collapsible left **Bone (`#f1efdf`) Icon-Rail Sidebar** (`72px` collapsed by default, expandable to `240px`) framing a **Pure White (`#ffffff`)** rounded workspace canvas (`24px` radius, `1px solid #c3cda7` Moss border). Pages use 2-column card grids and 2-pane splits.
- **Laptop / Desktop (`≥1024px`, `lg` / `xl`):** Expanded collapsible Bone sidebar (`240px`, collapsible to `72px`) + Pure White rounded workspace stage (fluid up to `1600px` centered). User Profile moves into a bottom-left sidebar profile card.

### Desktop Surface & Interaction Rules
- **Outer Shell & Sidebar:** Bone (`#f1efdf`). Active navigation items use Forest Ink (`#07503f`) pills with Bone labels and Vivid Lime (`#e8fe85`) icons.
- **Workspace Stage:** Pure White (`#ffffff`), `24px` border-radius, `1px solid #c3cda7` Moss border. Inner cards use Pure White with `1px` Moss borders or subtle Bone (`#f1efdf`) surfaces for toolbars, KPI blocks, and table headers.
- **Hover States (`@media (hover: hover)`):** Flat border transitions (`Moss` → `Forest Ink`) and subtle surface shifts (`Pure White` → `Bone` or `Sage`) only—never shadows or blur.
- **Data Tables (`.ops-table`):** Bone sticky header strip, `1px` Moss row hairlines, `tabular-nums` right-aligned currency columns, and clean hover tinting on clickable rows.
- **Adaptive Overlays:**
  - **Major Forms (`BookingFormSheet`, `PropertyFormSheet`, `AddOwnerTransferDrawer`, `ManageOwnersSheet`):** Right-anchored Slide-Over Panels (`640px–1060px`) over a flat dark scrim (`rgba(33, 37, 41, 0.45)`), with a `1px` Moss left border. On `≥1024px`, `BookingFormSheet` displays Details (left) and Payments (right) side-by-side simultaneously.
  - **Utility & Action Drawers (`AddPaymentDrawer`, `BlockDatesDrawer`, `BookingFilterSheet`, `BookingsSortSheet`, `BulkEditBookingsSheet`, `ManageDayTypesSheet`, `AvailabilityCalendarSheet`, `PropertySelect`, Edit Owner Amount):** Centered modal dialogs (`440px–600px`, `20px` radius, `1px` Moss border).
