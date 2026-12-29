import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Suspense } from "react";
import { Providers } from "@/ui/core";
import { Shell } from "@/ui/shell";
import { APP } from "@/config";
import "./globals.css";

const latin = localFont({
  src: [
    { path: "../assets/Manrope-Regular.woff2", weight: "400" },
    { path: "../assets/Manrope-Medium.woff2", weight: "500" },
    { path: "../assets/Manrope-SemiBold.woff2", weight: "600" },
    { path: "../assets/Manrope-Bold.woff2", weight: "700" },
  ],
  variable: "--font-latin",
});
const arabic = localFont({
  src: [
    { path: "../assets/IBMPlexSansArabic-Regular.woff2", weight: "400" },
    { path: "../assets/IBMPlexSansArabic-Medium.woff2", weight: "500" },
    { path: "../assets/IBMPlexSansArabic-SemiBold.woff2", weight: "600" },
  ],
  variable: "--font-arabic",
  preload: false,
});

export const metadata: Metadata = { title: APP.title, robots: { index: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

/** Sets theme and language before the first paint, and keeps the page covered until the opening signature starts. */
const early = `try{var d=document.documentElement,l=localStorage.getItem("sterzo_lang");
if(localStorage.getItem("sterzo_theme")==="light")d.classList.remove("dark");
if(l==="ar"){d.lang="ar";d.dir="rtl"}
if(!sessionStorage.getItem("sterzo_splash")&&!/\\/job/.test(location.pathname)&&!matchMedia("(prefers-reduced-motion: reduce)").matches)d.classList.add("opening")}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${latin.variable} ${arabic.variable}`} suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: early }} />
        <Providers>
          <Suspense>
            <Shell>{children}</Shell>
          </Suspense>
        </Providers>
      </body>
    </html>
  );
}
