# Sterzo Automobili

| Folder | What it is | Local address |
| --- | --- | --- |
| `apps/api` | API and database (Fastify, Prisma, PostgreSQL) | `http://localhost:4000/api/v1` |
| `apps/admin` | Admin site (Next.js) | `http://localhost:3001` |
| `apps/partner` | Partner site and driver job page (Next.js) | `http://localhost:3002/partner` |
| `apps/mobile` | Customer app (Flutter) | phone, emulator or browser |

The app and both sites use the same API and the same database.

## Run it locally

1. `npm install`, then `npm run setup`
2. Copy `apps/api/.env.example` to `apps/api/.env`
3. `npm run db:local` starts PostgreSQL. Keep it open in its own terminal.
4. `npm run db:push`, then `npm run db:seed`
5. `npm run api:dev`
6. Set `NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1`, then run `npm run admin:dev` and `npm run partner:dev`
7. In `apps/mobile`: `flutter run --dart-define=API_URL=http://10.0.2.2:4000/api/v1` (Android emulator)

The demo accounts are in `apps/api/prisma/demo.ts` and `apps/api/prisma/seed.ts`.

## Before a real launch

- Set `JWT_SECRET` and `SIGNED_URL_SECRET` to long random values.
- Set `SEED_DEMO=false` before the first deployment, or the demo accounts are created in production.
- Change the admin password.
- Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` so uploaded files are kept.
- In the admin site, open Settings and fill in the support contacts, privacy policy and terms.

## Shared web components

Both sites use the same components. Edit them in `apps/admin`, then run `npm run sync:ui`.
