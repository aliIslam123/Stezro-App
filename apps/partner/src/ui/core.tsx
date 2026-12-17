"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { api, ApiError } from "./api";

// ---------- Language and theme ----------

type Lang = "en" | "ar";
type Ui = {
  lang: Lang;
  dark: boolean;
  setLang: (l: Lang) => void;
  setDark: (d: boolean) => void;
  toast: (text: string, bad?: boolean) => void;
};
const UiContext = createContext<Ui>(null!);

export function Providers({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [lang, setLang] = useState<Lang>("en");
  const [dark, setDark] = useState(true);
  const [note, setNote] = useState<{ text: string; bad: boolean; key: number } | null>(null);

  useEffect(() => {
    if (localStorage.getItem("sterzo_lang") === "ar") setLang("ar");
    if (localStorage.getItem("sterzo_theme") === "light") setDark(false);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("sterzo_lang", lang);
    localStorage.setItem("sterzo_theme", dark ? "dark" : "light");
  }, [ready, lang, dark]);

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), note.bad ? 7000 : 4000);
    return () => clearTimeout(timer);
  }, [note]);

  const toast = useCallback((text: string, bad = false) => setNote({ text, bad, key: Date.now() }), []);
  const value = useMemo(() => ({ lang, dark, setLang, setDark, toast }), [lang, dark, toast]);

  return (
    <UiContext.Provider value={value}>
      {ready && children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-5 z-[60] flex justify-center px-4">
        {note && (
          <div
            key={note.key}
            className={`appear pointer-events-auto max-w-md rounded-card border bg-card px-4 py-3 text-sm shadow-xl ${note.bad ? "border-bad/60 text-bad" : "border-line"}`}
          >
            {note.text}
          </div>
        )}
      </div>
    </UiContext.Provider>
  );
}

const zone = "Africa/Cairo";

/** Keeps IDs, times and phone numbers in order inside Arabic text. */
export const ltr = (text: string | number | null | undefined) => (text === null || text === undefined || text === "" ? "" : `⁦${text}⁩`);

export function useUi() {
  const ui = useContext(UiContext);
  const { lang, toast } = ui;
  return useMemo(() => {
    const ar = lang === "ar";
    const locale = ar ? "ar-EG-u-nu-latn" : "en-GB";
    const t = (en: string, arabic: string) => (ar ? arabic : en);
    const day = (value: string | Date | null | undefined, options: Intl.DateTimeFormatOptions) => {
      if (!value) return "";
      // A plain calendar day has no time zone to convert.
      const plain = typeof value === "string" && value.length === 10;
      return new Intl.DateTimeFormat(locale, { ...options, timeZone: plain ? "UTC" : zone }).format(new Date(value));
    };
    return {
      ...ui,
      ar,
      t,
      pick: (en?: string | null, arabic?: string | null) => (ar ? arabic || en : en || arabic) ?? "",
      date: (v?: string | Date | null) => day(v, { day: "numeric", month: "short", year: "numeric" }),
      dateTime: (v?: string | Date | null) => day(v, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }),
      weekday: (v?: string | Date | null) => day(v, { weekday: "long" }),
      num: (n?: number | null) => (n ?? 0).toLocaleString("en"),
      egp: (n?: number | null) => (n === null || n === undefined ? t("To be quoted", "يُحدد لاحقًا") : ar ? `${n.toLocaleString("en")} جنيه` : `EGP ${n.toLocaleString("en")}`),
      km: (n?: number | null) => (n === null || n === undefined ? "" : `${n.toLocaleString("en")} ${t("km", "كم")}`),
      fail: (e: unknown) => {
        const known = e instanceof ApiError ? e : new ApiError("UNKNOWN", "Something went wrong. Try again.", "حدث خطأ. حاول مرة أخرى.");
        if (!(e instanceof ApiError)) console.error(e);
        toast(t(known.message, known.messageAr), true);
      },
    };
  }, [ui, lang, toast]);
}

// ---------- Data ----------

const REFRESH = "sterzo:refresh";
/** Every open list reloads: after a change here, or when the server announces one. */
export const refreshAll = () => window.dispatchEvent(new Event(REFRESH));

export function useData<T = any>(path: string | null, everySeconds = 30) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: unknown }>({ path });
  const latest = useRef(0);

  const load = useCallback(async () => {
    if (!path) return;
    const turn = ++latest.current;
    try {
      const data = await api<T>(path);
      if (turn === latest.current) setState({ path, data });
    } catch (error) {
      if (turn === latest.current) setState((s) => (s.path === path && s.data ? s : { path, error }));
    }
  }, [path]);

  useEffect(() => {
    load();
    const visible = () => document.visibilityState === "visible" && load();
    const timer = setInterval(visible, everySeconds * 1000);
    window.addEventListener(REFRESH, load);
    document.addEventListener("visibilitychange", visible);
    return () => {
      latest.current++;
      clearInterval(timer);
      window.removeEventListener(REFRESH, load);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [load, everySeconds]);

  const current = state.path === path;
  return { data: current ? state.data : undefined, error: current ? state.error : undefined, reload: load };
}

/** A value kept in the address, so a link or a refresh opens the same thing. */
export function useParam(key: string): [string | null, (value: string | null, also?: Record<string, string | null>) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const set = useCallback(
    (value: string | null, also: Record<string, string | null> = {}) => {
      const next = new URLSearchParams(window.location.search);
      for (const [k, v] of Object.entries({ [key]: value, ...also })) v ? next.set(k, v) : next.delete(k);
      router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
    },
    [key, pathname, router]
  );
  return [params.get(key), set];
}

export const carName = (v?: { make: string; model: string; year?: number } | null) => (v ? ltr(`${v.make} ${v.model}${v.year ? ` · ${v.year}` : ""}`) : "");
