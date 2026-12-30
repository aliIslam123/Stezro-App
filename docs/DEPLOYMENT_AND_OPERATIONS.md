# STERZO AUTOMOBILI — Deployment, Operations & Release Checklist

## 1. Environments
- **Local Development**: SQLite (`DATABASE_URL="file:./dev.db"`), API on `:4000`, Admin on `:3001`, Partner on `:3002`, Flutter Mobile pointing to `http://10.0.2.2:4000/api/v1` (Android) or `http://localhost:4000/api/v1`.
- **Staging / Production**: PostgreSQL 16 + Redis 7 + S3/Object Storage + HTTPS reverse proxy (Nginx/Caddy/Cloudflare).

## 2. Installation & Local Run
```powershell
# 1. API Setup
cd apps/api
npm install
npx prisma generate
npx prisma db push
npx tsx prisma/seed.ts
npm run dev

# 2. Admin Web Dashboard (port 3001)
cd apps/admin
npm install
npm run dev

# 3. Partner Web Dashboard (port 3002)
cd apps/partner
npm install
npm run dev

# 4. Customer Flutter App
cd apps/mobile
flutter pub get
flutter run
```

## 3. Demo Credentials (Seeded)
Sign in with the **username** (email still works as a fallback).
- **Super Admin**: `admin` / `SterzoAdmin@2026`
- **Partner (Bavarian Auto Care)**: `bavarian` / `SterzoPartner@2026`
- **Partner (Roadside Elite)**: `roadside` / `SterzoPartner@2026`
- **Customer (Mohamed Sherif)**: `msherif` / `SterzoCustomer@2026`
- **Unactivated Vehicle QR Token**: `STZ-QR-DEMO2026` (Porsche 911 Carrera `STZ-000088`)

### Customer accounts
Admins create customer logins from **Admin → Customer Accounts** (`POST /api/v1/admin/customers`) with a username and a
temporary password. The account is flagged `mustChangePassword`; on first sign-in the mobile app forces the owner to set
their own password (and optionally a new username) via `POST /api/v1/auth/change-password`. Admins can issue a new
temporary password with `POST /api/v1/admin/users/:userId/reset-password`.

## 3b. Vercel (single project, three services)
`vercel.json` deploys `admin` (`/`), `partner` (`/partner`) and `api` (`/api/*`) together. Project settings:
- Framework preset: **Services**; Root Directory: repository root.
- Environment variables: `DATABASE_URL` (Supabase **session pooler / direct** URL, port 5432 — the build runs
  `prisma db push` and the idempotent seed), `JWT_SECRET`, `SIGNED_URL_SECRET`, `NODE_ENV=production`.
- Mobile download page: `/download` (links to `releases/latest/download/sterzo.apk`, built by GitHub Actions).
  Set the GitHub repository variable `STERZO_API_URL` to `https://<your-vercel-domain>/api/v1` so the APK talks to production.

## 4. Production Deployment Checklist
1. Set `NODE_ENV=production` and provision customer email/password credentials securely.
2. Configure `DATABASE_URL` to managed PostgreSQL with automated daily snapshots.
3. Set `FIREBASE_SERVICE_ACCOUNT` (the whole key file of Firebase project `srezro-app`) for instant phone alerts: download the key, then `npm run push:connect`.
4. Generate 64-character random secrets for `JWT_SECRET` and `SIGNED_URL_SECRET`.
5. Enable HTTPS/TLS termination and restrict `CORS_ORIGINS` to production Admin & Partner domains.
6. Run `flutter build apk --release --dart-define=API_URL=https://api.sterzo.eg/api/v1` and `flutter build ipa --release`.

## 5. Known Limitations / V1 Scope
- **Local Dev Database**: Uses SQLite (`dev.db`) locally because PostgreSQL is not installed on this workstation; switching `provider = "postgresql"` in `schema.prisma` deploys to PostgreSQL.
- **Phone alerts**: Firebase on Android (`apps/api/src/lib/push.ts`). iPhone needs an Apple developer account.
- **Payment Gateway**: V1 settles payments directly between customer and partner (`Price Upon Inspection` / `Quotation Provided` / `Customer Approved`).
