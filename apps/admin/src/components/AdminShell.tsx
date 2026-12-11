"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  CalendarCheck,
  FileCheck2,
  CarFront,
  LogOut,
  Sun,
  Moon,
  Languages,
  Radio,
  Users,
} from "lucide-react";
import { clearToken, getRealtimeUrl, getToken } from "@/lib/api";

const NAV_ITEMS = [
  { href: "/", label: "Overview", labelAr: "نظرة عامة", icon: LayoutDashboard },
  { href: "/customers", label: "Customer Accounts", labelAr: "حسابات العملاء", icon: Users },
  { href: "/bookings", label: "Bookings & Partners", labelAr: "الحجوزات والشركاء", icon: CalendarCheck },
  { href: "/invoices", label: "Invoices & Loyalty", labelAr: "الفواتير والولاء", icon: FileCheck2 },
  { href: "/fleet", label: "Fleet, QR & Roadside", labelAr: "الأسطول والطوارئ", icon: CarFront },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [dark, setDark] = useState(true);
  const [locale, setLocale] = useState<"en" | "ar">("en");
  const [live, setLive] = useState(false);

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

  return (
    <div className="min-h-screen flex bg-light-surface text-[#141A1C] dark:bg-dark-surface dark:text-[#F4F5F2]">
      {/* Fixed Left Sidebar */}
      <aside className="w-64 shrink-0 border-e border-light-outline dark:border-dark-outline bg-light-surface-secondary dark:bg-dark-surface-secondary flex flex-col">
        <div className="p-6 border-b border-light-outline dark:border-dark-outline">
          <div className="font-display text-xl tracking-wide text-light-primary dark:text-champagne">
            STERZO AUTOMOBILI
          </div>
          <div className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#4F5451] dark:text-champagne-light mt-1">
            {locale === "ar" ? "لوحة الإدارة" : "ADMINISTRATION"}
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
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

        <div className="p-4 border-t border-light-outline dark:border-dark-outline space-y-2">
          <button
            onClick={() => {
              clearToken();
              router.push("/login");
            }}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-sm font-semibold text-red-500 hover:bg-red-500/10 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>{locale === "ar" ? "تسجيل الخروج" : "Sign Out"}</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-6 border-b border-light-outline dark:border-dark-outline bg-light-surface-card/80 dark:bg-dark-surface-secondary/80 backdrop-blur flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-2 text-xs font-mono">
            <Radio className={`w-3.5 h-3.5 ${live ? "text-pulse-teal" : "text-amber-500"}`} />
            <span className="text-[#4F5451] dark:text-champagne-light">
              {live ? "REALTIME SYNC ACTIVE" : "SYNC STANDBY"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setLocale(locale === "en" ? "ar" : "en")}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-light-outline dark:border-dark-outline text-xs font-semibold hover:border-champagne"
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

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
