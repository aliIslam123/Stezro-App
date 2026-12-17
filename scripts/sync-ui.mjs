// Both portals use the same components, but each deploys from its own folder.
// Edit them in apps/admin, then run: npm run sync:ui
import { cpSync, rmSync } from "node:fs";

rmSync("apps/partner/src/ui", { recursive: true, force: true });
for (const path of ["src/ui", "src/assets", "src/app/globals.css", "src/app/layout.tsx", "src/app/icon.png", "tailwind.config.ts"]) {
  cpSync(`apps/admin/${path}`, `apps/partner/${path}`, { recursive: true });
}
console.log("apps/partner now matches apps/admin.");
