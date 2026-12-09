# STERZO AUTOMOBILI — System Architecture & Engineering Specification (V1)

## 1. System Architecture Diagram

```mermaid
flowchart TB
    subgraph Clients
        M["Flutter Mobile App<br/>(Customer — EN/AR RTL, Light/Dark)"]
        A["Next.js Admin Dashboard<br/>(Super Admin — Port 3001)"]
        P["Next.js Partner Dashboard<br/>(Partner Portal — Port 3002)"]
    end

    subgraph Backend["Centralized REST & Realtime API (Fastify + TypeScript — Port 4000)"]
        AUTH["Auth & RBAC<br/>(OTP, JWT, Partner Isolation)"]
        QR["QR Vehicle Activation"]
        BOOK["Booking Engine<br/>(Slot Locking & Concurrency)"]
        LOG["Logbook & Pulse Engine"]
        INV["Invoice Verification &<br/>Configurable Loyalty Ledger"]
        ROAD["Roadside Assistance"]
        NOTIF["Notifications &<br/>WebSocket / SSE Broadcaster"]
        FILES["Private Media &<br/>Signed Document Storage"]
    end

    subgraph Data["Shared Persistence & Infra"]
        DB[("Database<br/>(PostgreSQL Prod / SQLite Local Dev)")]
        FS["Private File Storage<br/>(./storage/private & public)"]
    end

    M -->|HTTPS REST + WS/SSE| Backend
    A -->|HTTPS REST + WS/SSE| Backend
    P -->|HTTPS REST + WS/SSE| Backend
    Backend --> DB
    FILES --> FS
```

## 2. Repository Structure

```text
StezroApp/
├── apps/
│   ├── api/            # Fastify + TypeScript + Prisma REST & WebSocket API
│   ├── admin/          # Next.js (App Router, TypeScript, Tailwind) Admin Dashboard
│   ├── partner/        # Next.js (App Router, TypeScript, Tailwind) Partner Dashboard
│   └── mobile/         # Flutter (Clean Architecture, Riverpod, GoRouter, Dio)
├── docs/               # Architecture, ERD, API Spec, Deployment & Release Guides
├── .env.example        # Environment variables template
└── package.json        # Workspace scripts
```

## 3. Database Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    USERS ||--o| CUSTOMERS : has
    USERS ||--o| PARTNERS : manages
    CUSTOMERS ||--o{ VEHICLE_OWNERSHIPS : owns
    VEHICLES ||--o{ VEHICLE_OWNERSHIPS : linked_to
    VEHICLES ||--o{ QR_ACTIVATION_TOKENS : generates
    VEHICLES ||--o{ VEHICLE_MEDIA : has
    VEHICLES ||--o{ LOGBOOK_RECORDS : records
    VEHICLES ||--o{ MAINTENANCE_EVENTS : schedules
    PARTNERS ||--o{ PARTNER_BRANCHES : operates
    PARTNERS ||--o{ PARTNER_SERVICES : offers
    PARTNER_BRANCHES ||--o{ PARTNER_AVAILABILITY : defines
    PARTNER_BRANCHES ||--o{ BOOKING_SLOTS : publishes
    SERVICES ||--o{ PARTNER_SERVICES : mapped
    CUSTOMERS ||--o{ BOOKINGS : requests
    VEHICLES ||--o{ BOOKINGS : serviced_in
    PARTNERS ||--o{ BOOKINGS : receives
    PARTNER_BRANCHES ||--o{ BOOKINGS : hosts
    BOOKING_SLOTS ||--o{ BOOKINGS : reserves
    BOOKINGS ||--o{ BOOKING_STATUS_HISTORY : tracks
    BOOKINGS ||--o| QUOTATIONS : estimates
    BOOKINGS ||--o{ INVOICES : bills
    INVOICES ||--o{ INVOICE_REVIEWS : reviewed_by
    CUSTOMERS ||--o{ POINTS_LEDGER : earns_spends
    INVOICES ||--o| POINTS_LEDGER : credits
    REWARDS ||--o{ REDEMPTIONS : redeemed_as
    CUSTOMERS ||--o{ REDEMPTIONS : redeems
    USERS ||--o{ NOTIFICATIONS : receives
    USERS ||--o{ AUDIT_LOGS : performs
```

## 4. Core Business Rules & Security Invariants

1. **System Separation:**
   - `Garage`: Vehicle identity, media carousel, verified status, single next relevant event, quick access.
   - `Sterzo Logbook`: Historical record (12 chapters + customer/partner timeline entries).
   - `Sterzo Pulse`: Proactive ownership intelligence (maintenance calendar, check-ins, mileage, warranty/expiry, value preservation). No fake health scores.
   - `Sterzo Access`: Action layer (Service Bay, Road Ready, Roadside, Parts Desk, Detail Bay, Sterzo Select).
2. **Authentication & Isolation:**
   - Customer: Mobile number (`+20...`) + OTP with rate limiting, expiry, attempt limits, and resend cooldown. SMS provider abstracted via `SmsProvider` interface (dev mode logs/returns dev OTP indicator only when `NODE_ENV !== 'production'`).
   - QR Activation: Cryptographically random single-use token, SHA-256 hashed in DB, expiration & revocation support, server-side ownership binding.
   - Admin: Email + password + JWT with `ADMIN` role.
   - Partner: Email + password + JWT with `PARTNER` role; every query strictly scoped to `req.user.partnerId`.
3. **Booking Engine & Concurrency:**
   - Partners publish working rules & slots.
   - Customer booking runs inside a database transaction with atomic capacity decrement / slot lock (`reservedCount < capacity`) and idempotency key check.
   - Status transitions are validated server-side via an explicit state machine.
4. **Invoicing & Loyalty Ledger:**
   - V1 has no in-app payment gateway; payment is settled directly with the partner.
   - Uploaded invoices start as `PENDING_REVIEW`. Duplicate invoice numbers (per partner) and duplicate SHA-256 file hashes are flagged/blocked.
   - Only `ADMIN` can approve an invoice. Approval runs an atomic transaction: updates invoice to `VERIFIED`, computes points from active `LoyaltyRule` records, inserts an immutable `POINTS_LEDGER` credit entry (enforced unique per `invoiceId` for `EARN`), updates customer cached balance, creates notification, and writes audit log.
5. **Real-Time Synchronization:**
   - Server-Sent Events (SSE) + WebSocket channel (`/api/v1/realtime/stream`) broadcasts domain events (`booking.updated`, `invoice.verified`, `points.credited`, `roadside.updated`, `availability.updated`) to connected Customer, Partner, and Admin clients with automatic polling fallback.
