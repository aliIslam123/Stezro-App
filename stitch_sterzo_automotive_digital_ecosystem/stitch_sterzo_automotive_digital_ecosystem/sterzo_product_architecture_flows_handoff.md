# STERZO AUTOMOBILI — Master Product Architecture, Flows & Developer Handoff (V1)

## 1. Ecosystem Overview
- **Market:** Egypt (EGP currency, Arabic RTL & English LTR full parity).
- **Applications:**
  1. **Customer Mobile App** (Flutter, 390px mobile-first) — 5 persistent pillars: `Garage`, `Logbook`, `Pulse`, `Access`, `Profile`.
  2. **Admin Web Dashboard** (Desktop-first 1280px+, tablet/mobile responsive) — Single Super Admin in V1; 13 operational modules.
  3. **Partner Web Dashboard** (Desktop-first 1280px+, tablet/mobile responsive) — Independent per-partner portal with strict data isolation; 8 modules.

## 2. Product Sitemap & Screen Inventory

### A. Customer Mobile App
1. **Splash & Onboarding** (`SplashOnboarding.html`) — Branded dark entrance, 4-pillar onboarding (Your Vehicle, Your Record, Your Advantage, Your Access) with Skip/Continue.
2. **Authentication & QR Activation** (`AuthQRActivation.html`) — Email/password sign-in, QR scan & server-side vehicle ownership verification, invalid/used/expired QR states, support escalation.
3. **Garage (Home)** (`GarageHome.html`) — Owner identity (`MOHAMED SHERIF`), `BMW M340i · 2024`, interactive media carousel (hero, exterior, interior, muted-by-default video with poster), verified status (`EVERYTHING IS IN ORDER`), single Next Relevant Event (`Oil Service`), 4 Quick Access cards (`Logbook`, `Pulse`, `Coverage`, `Access`), multi-vehicle selector.
4. **Sterzo Logbook** (`LogbookHome.html` & `LogbookAddRecord.html`) — Vehicle passport book visual, `STZ-000023`, 12 chapters (`01 Overview` to `12 Chain Record`), Records & Timeline with verification states (`Draft`, `Submitted`, `Under Review`, `Verified`, `Rejected / Needs Update`), and multi-step `Add to Logbook` flow.
5. **Sterzo Pulse** (`PulseHome.html`) — Calm Pulse Teal waveform, single verified vehicle state, Latest Verified Event, 5 Pulse systems (`Smart Maintenance Calendar`, `Scheduled Check-In`, `Mileage Pulse`, `Warranty & Expiry Wallet`, `Value Preservation Checklist`), and 5 Pulse categories (`Attention`, `Care`, `Coverage`, `Opportunity`, `Ownership`).
6. **Sterzo Access & Partner Booking** (`AccessHome.html`, `PartnerDiscoveryBooking.html`) — Primary categories (`Service Bay`, `Road Ready`, `Roadside`), Secondary tools (`Parts Desk`, `Detail Bay`, `Sterzo Select`), Partner Discovery (List/Map, branch selection, published time slots, no invented ratings/prices), and 14-step Booking Flow with `Pending Partner Confirmation` and `Price Upon Inspection` / `Quotation Provided`.
7. **Roadside Assistance** (`RoadsideAssistance.html`) — Emergency type selector (`Safe Tow`, `Jump Start`, `Flat Tyre`, `Battery Emergency`, `Fuel Support`, `Accident First Step`), partner selection, GPS/manual location pin, emergency notes, request tracking & direct partner contact (no fake live tow tracking).
8. **Rewards & Loyalty** (`LoyaltyRewards.html`) — Current Balance, Pending Points, Approved Points, Points History, Rewards Catalog (Maintenance Discounts, Free Services, Partner Offers), and Redemption Confirmation.
9. **Profile, Theme & RTL** (`CustomerProfile.html`, `CustomerGarageLightRTL.html`) — Personal details, vehicles, Light/Dark/System theme toggle, English/Arabic RTL switcher, push notifications, security/sessions, support, logout.

### B. Admin Web Dashboard
1. **Admin Login** (`AdminLogin.html`) — Secure login, password reset, error & unauthorized states.
2. **Overview** (`AdminOverview.html`) — Operational KPIs (customers, vehicles, bookings, pending invoices, points issued), booking trends, category distribution, pending tasks, partner summaries.
3. **Booking & Partner Management** (`AdminBookingsPartners.html`) — Centralized booking table with filters, reassign/reschedule/cancel actions, multi-branch partner management, global booking rules.
4. **Invoice Verification & Loyalty** (`AdminInvoiceLoyalty.html`) — Split-pane invoice preview, duplicate prevention, Approve/Reject/Request Info actions, automatic points calculation & ledger crediting, configurable points rules & campaigns.
5. **Customers, Vehicles, Logbook, Maintenance & Roadside** (`AdminFleetOperations.html`) — Customer/vehicle directory, QR activation status, Logbook verification queue, manufacturer maintenance schedules, roadside dispatch monitor, reports.

### C. Partner Web Dashboard
1. **Partner Overview & Incoming Requests** (`PartnerOverviewRequests.html`) — Daily stats, today's schedule, incoming booking requests with `Confirm` / `Reject with Reason` / `Suggest Another Time`.
2. **Partner Calendar & Availability** (`PartnerCalendarAvailability.html`) — Daily/Weekly/Monthly calendar, working hours, slot duration, daily capacity, breaks, holidays, blocked periods, branch availability.
3. **Active Services, Quotations & Invoice Upload** (`PartnerServiceExecution.html`) — Service lifecycle (`Confirmed` → `Customer Arrived` → `In Progress` → `Awaiting Customer Approval` → `Completed`), post-inspection quotation entry, invoice upload linked to booking (routed to Admin verification).

## 3. Core Business Rules
- **System Separation:** `Garage` = Your vehicle; `Logbook` = Your record (what happened); `Pulse` = What matters next (proactive, no fake health scores); `Access` = Take action.
- **Booking Rule:** Customers can only request slots published by the selected partner. Submitting temporarily reserves the slot (`Pending Partner Confirmation`). Partner confirmation locks the slot (`Confirmed`) and updates Customer, Partner, and Admin views.
- **Pricing & Payment (V1):** No in-app payment gateway. Customer pays partner directly. Labels: `Price Upon Inspection`, `Quotation Requested`, `Quotation Provided`, `Customer Approval Required`, `Paid Directly to Partner`.
- **Loyalty & Invoice Rule:** Uploaded invoices enter `Pending Review`. Points are calculated and credited **exactly once** only after Admin approval. Duplicate invoice numbers/hashes are blocked.
- **Partner Isolation:** Partner portal queries are strictly scoped to `partner_id`; no cross-partner data is ever exposed.
