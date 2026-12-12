"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  CalendarClock,
  Wrench,
  LogOut,
  Sun,
  Moon,
  Languages,
  Radio,
  KeyRound,
  Menu,
  X,
} from "lucide-react";
import { clearToken, getRealtimeUrl, getToken } from "@/lib/api";

const NAV_ITEMS = [
  { href: "/", label: "Overview & Requests", labelAr: "الطلبات والنظرة العامة", icon: LayoutDashboard },
  { href: "/availability", label: "Calendar & Availability", labelAr: "المواعيد والتوافر", icon: CalendarClock },
  { href: "/services", label: "Active Services & Invoices", labelAr: "الخدمات والفواتير", icon: Wrench },
  { href: "/account", label: "Change Password", labelAr: "تغيير كلمة المرور", icon: KeyRound },
];

export function PartnerShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [dark, setDark] = useState(true);
  const [locale, setLocale] = useState<"en" | "ar">("en");
  const [live, setLive] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    const es = new EventSource(getRealtimeUrl());
    es.addEventListener("connected", () => setLive(true));
    es.onerror = () => setLive(false);
    return () => es.close();
  }, [router]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  const sidebar = (
    <>
      <div className="p-5 md:p-6 border-b border-light-outline dark:border-dark-outline flex items-start justify-between gap-3">
        <div>
          <div className="font-display text-lg md:text-xl tracking-wide text-light-primary dark:text-champagne">
            STERZO AUTOMOBILI
          </div>
          <div className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#4F5451] dark:text-pulse-teal mt-1">
            {locale === "ar" ? "بوابة الشركاء" : "PARTNER PORTAL"}
          </div>
        </div>
        <button
          onClick={() => setMenuOpen(false)}
          className="md:hidden p-2 -m-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/5"
          aria-label="Close menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto p-4 space-y-1.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 px-3.5 py-3 md:py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                active
                  ? "bg-light-primary/15 text-light-primary dark:bg-champagne/15 dark:text-champagne border border-light-primary/30 dark:border-champagne/30"
                  : "text-[#4F5451] dark:text-[#B1B4B0] hover:bg-black/5 dark:hover:bg-white/5"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{locale === "ar" ? item.labelAr : item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="p-4 border-t border-light-outline dark:border-dark-outline">
        <button
          onClick={() => {
            clearToken();
            router.push("/login");
          }}
          className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-red-500 hover:bg-red-500/10 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>{locale === "ar" ? "تسجيل الخروج" : "Sign Out"}</span>
        </button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen flex bg-light-surface text-[#141A1C] dark:bg-dark-surface dark:text-[#F4F5F2]">
      {/* Desktop sidebar */}
      <aside className="hidden md:flex w-64 shrink-0 sticky top-0 h-screen border-e border-light-outline dark:border-dark-outline bg-light-surface-secondary dark:bg-dark-surface-secondary flex-col">
        {sidebar}
      </aside>

      {/* Mobile drawer */}
      {menuOpen && (
        <div className="md:hidden fixed inset-0 z-40">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMenuOpen(false)} />
          <aside className="absolute inset-y-0 start-0 w-72 max-w-[85vw] flex flex-col bg-light-surface-secondary dark:bg-dark-surface-secondary shadow-2xl">
            {sidebar}
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 md:h-16 px-3 md:px-6 border-b border-light-outline dark:border-dark-outline bg-light-surface-card/80 dark:bg-dark-surface-secondary/80 backdrop-blur flex items-center justify-between gap-2 sticky top-0 z-30">
          <div className="flex items-center gap-2 min-w-0">
            <button
              onClick={() => setMenuOpen(true)}
              className="md:hidden p-2 rounded-lg border border-light-outline dark:border-dark-outline"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="md:hidden font-display text-sm tracking-wide text-light-primary dark:text-champagne truncate">
              STERZO
            </span>
            <div className="flex items-center gap-1.5 text-[10px] md:text-xs font-mono">
              <Radio className={`w-3.5 h-3.5 shrink-0 ${live ? "text-pulse-teal" : "text-amber-500"}`} />
              <span className="hidden sm:inline text-[#4F5451] dark:text-champagne-light">
                {live ? "PARTNER LIVE SYNC" : "SYNC STANDBY"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setLocale(locale === "en" ? "ar" : "en")}
              className="flex items-center gap-1.5 px-2.5 md:px-3 py-1.5 rounded-lg border border-light-outline dark:border-dark-outline text-xs font-semibold hover:border-champagne"
            >
              <Languages className="w-3.5 h-3.5" />
              <span>{locale === "en" ? "العربية" : "English"}</span>
            </button>
            <button
              onClick={() => setDark(!dark)}
              className="p-2 rounded-lg border border-light-outline dark:border-dark-outline hover:border-champagne"
              aria-label="Toggle theme"
            >
              {dark ? <Sun className="w-4 h-4 text-champagne" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
