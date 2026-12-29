"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Languages, Menu, Moon, Sun, X } from "lucide-react";
import gold from "@/assets/wordmark-gold.png";
import black from "@/assets/wordmark-black.png";
import { APP, useNavigation } from "@/config";
import { api, clearToken, getToken, realtimeUrl } from "./api";
import { Splash } from "./brand";
import { refreshAll, useData, useUi } from "./core";
import { Button, Dialog } from "./kit";

const EVENTS = [
  "booking.created",
  "booking.updated",
  "availability.updated",
  "roadside.updated",
  "product.updated",
  "invoice.submitted",
  "invoice.reviewed",
  "logbook.updated",
  "notification.created",
];

export function Wordmark({ className = "w-32" }: { className?: string }) {
  const { dark } = useUi();
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={(dark ? gold : black).src} alt="Sterzo Automobili" className={className} />;
}

export function Switches() {
  const { lang, dark, setLang, setDark, t } = useUi();
  const style = "inline-flex min-h-11 items-center gap-2 rounded-lg px-2.5 text-sm text-soft hover:text-ink";
  return (
    <>
      <button className={style} onClick={() => setLang(lang === "ar" ? "en" : "ar")}>
        <Languages className="h-4 w-4" aria-hidden />
        <span lang={lang === "ar" ? "en" : "ar"}>{lang === "ar" ? "English" : "العربية"}</span>
      </button>
      <button className={style} onClick={() => setDark(!dark)} aria-label={dark ? t("Light mode", "الوضع الفاتح") : t("Dark mode", "الوضع الداكن")}>
        {dark ? <Sun className="h-4 w-4" aria-hidden /> : <Moon className="h-4 w-4" aria-hidden />}
      </button>
    </>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <>
      {APP.open.some((p) => pathname.startsWith(p)) ? children : <SignedIn>{children}</SignedIn>}
      {/* A driver opens a job link on the road. Nothing comes before it. */}
      {!pathname.startsWith("/job") && <Splash />}
    </>
  );
}

function SignedIn({ children }: { children: React.ReactNode }) {
  const [allowed, setAllowed] = useState(false);
  const router = useRouter();
  useEffect(() => {
    if (getToken()) setAllowed(true);
    else router.replace("/login");
  }, [router]);
  return allowed ? <Frame>{children}</Frame> : null;
}

function Frame({ children }: { children: React.ReactNode }) {
  const { t } = useUi();
  const pathname = usePathname();
  const router = useRouter();
  const sections = useNavigation();
  const [drawer, setDrawer] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const me = useData("/auth/me", 300);

  useEffect(() => {
    // Announcements refresh the lists at once. Polling covers the rest if this connection drops.
    const stream = new EventSource(realtimeUrl());
    let timer: ReturnType<typeof setTimeout>;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(refreshAll, 400);
    };
    EVENTS.forEach((e) => stream.addEventListener(e, soon));
    return () => {
      clearTimeout(timer);
      stream.close();
    };
  }, []);

  useEffect(() => setDrawer(false), [pathname]);
  useEffect(() => {
    if (me.data?.mustChangePassword && pathname !== "/account") router.replace("/account");
  }, [me.data, pathname, router]);

  const items = sections.flatMap((s) => s.items);
  const current = items.find((i) => (i.href === "/" ? pathname === "/" : pathname.startsWith(i.href)));

  const menu = (
    <>
      <div className="flex items-start justify-between p-6 pb-3">
        <div>
          <Wordmark />
          <p className="mt-3 text-xs font-semibold text-soft">{t(...APP.name)}</p>
        </div>
        <button onClick={() => setDrawer(false)} aria-label={t("Close menu", "إغلاق القائمة")} className="-m-2 p-2.5 md:hidden">
          <X className="h-5 w-5" />
        </button>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {sections.map((s) => (
          <div key={s.title} className="mt-4">
            <p className="px-3 pb-1.5 text-xs font-semibold text-faint">{s.title}</p>
            {s.items.map((i) => (
              <Link
                key={i.href}
                href={i.href}
                aria-current={i === current ? "page" : undefined}
                className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 text-sm font-medium md:min-h-10 ${i === current ? "border-gold/30 bg-gold/10 text-gold" : "border-transparent text-soft hover:text-ink"}`}
              >
                <i.icon className="h-4 w-4 shrink-0" aria-hidden />
                <span className="flex-1">{i.label}</span>
                {i.count ? <span className="rounded-full bg-gold px-1.5 text-[11px] font-bold leading-5 text-on-gold">{i.count}</span> : null}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="flex gap-4 border-t border-line px-6 py-3 text-sm">
        <Link href="/account" className="flex min-h-11 items-center text-soft hover:text-ink">
          {t("Account", "حسابي")}
        </Link>
        <button onClick={() => setLeaving(true)} className="min-h-11 text-soft hover:text-ink">
          {t("Sign out", "تسجيل الخروج")}
        </button>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-e border-line bg-side md:flex">{menu}</aside>
      {drawer && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 start-0 flex w-72 max-w-[85vw] flex-col bg-side">{menu}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-line bg-page px-2 md:px-8">
          <button onClick={() => setDrawer(true)} aria-label={t("Open menu", "فتح القائمة")} className="p-2.5 md:hidden">
            <Menu className="h-5 w-5" />
          </button>
          <p className="min-w-0 flex-1 truncate text-sm text-soft">{current?.label ?? t("Account", "حسابي")}</p>
          <Switches />
          <Link href="/account" aria-label={t("Account", "حسابي")} className="ms-1 grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line text-sm font-semibold text-gold">
            {(me.data?.name ?? "S").trim().charAt(0)}
          </Link>
        </header>
        <main className="flex-1">{children}</main>
      </div>
      {leaving && (
        <Dialog title={t("Sign out of Sterzo?", "تسجيل الخروج من ستيرزو؟")} onClose={() => setLeaving(false)}>
          <div className="grid gap-2">
            <Button
              onClick={async () => {
                await api("/auth/logout", "POST", {}).catch(() => {});
                clearToken();
                router.replace("/login");
              }}
            >
              {t("Sign out", "تسجيل الخروج")}
            </Button>
            <Button look="line" onClick={() => setLeaving(false)}>
              {t("Stay signed in", "البقاء")}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
