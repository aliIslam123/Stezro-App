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
- **Super Admin**: `admin@sterzo.eg` / `SterzoAdmin@2026`
- **Partner (Bavarian Auto Care)**: `bavarian@sterzo.eg` / `SterzoPartner@2026`
- **Partner (Roadside Elite)**: `roadside@sterzo.eg` / `SterzoPartner@2026`
- **Customer (Mohamed Sherif)**: `+201012345678` (Dev OTP: `123456`)
- **Unactivated Vehicle QR Token**: `STZ-QR-DEMO2026` (Porsche 911 Carrera `STZ-000088`)

## 4. Production Deployment Checklist
1. Set `NODE_ENV=production` and remove `DEV_OTP_BYPASS_CODE`.
2. Configure `DATABASE_URL` to managed PostgreSQL with automated daily snapshots.
3. Configure `SMS_PROVIDER` (`vodafone_eg` / `infobip`) and `SMS_API_KEY`.
4. Configure `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` for mobile push notifications.
5. Generate 64-character random secrets for `JWT_SECRET` and `SIGNED_URL_SECRET`.
6. Enable HTTPS/TLS termination and restrict `CORS_ORIGINS` to production Admin & Partner domains.
7. Run `flutter build apk --release --dart-define=API_URL=https://api.sterzo.eg/api/v1` and `flutter build ipa --release`.

## 5. Known Limitations / V1 Scope
- **Local Dev Database**: Uses SQLite (`dev.db`) locally because PostgreSQL is not installed on this workstation; switching `provider = "postgresql"` in `schema.prisma` deploys to PostgreSQL.
- **External SMS / FCM**: Abstracted behind `SmsProvider` and `DeviceToken` interfaces; requires production Egyptian SMS gateway & Firebase credentials.
- **Payment Gateway**: V1 settles payments directly between customer and partner (`Price Upon Inspection` / `Quotation Provided` / `Customer Approved`).
