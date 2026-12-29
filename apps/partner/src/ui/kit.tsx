"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, Paperclip, Search, X } from "lucide-react";
import { api, ApiError, fileUrl, upload } from "./api";
import { Loader } from "./brand";
import { refreshAll, useUi } from "./core";

// ---------- Buttons and chips ----------

const looks = {
  gold: "bg-gold text-on-gold hover:opacity-90",
  line: "border border-line text-ink hover:border-gold",
  bad: "border border-bad/60 text-bad hover:bg-bad/10",
  text: "text-gold hover:underline !px-1",
};

/** Waits for its work, shows it, and reports a failure in plain words. */
export function Button({
  children,
  onClick,
  look = "gold",
  type = "button",
  disabled,
  busy,
  className = "",
}: {
  children: React.ReactNode;
  onClick?: () => unknown;
  look?: keyof typeof looks;
  type?: "button" | "submit";
  disabled?: boolean;
  busy?: boolean;
  className?: string;
}) {
  const { fail } = useUi();
  const [running, setRunning] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);
  const working = running || busy;
  const run = async () => {
    setRunning(true);
    try {
      await onClick!();
    } catch (e) {
      fail(e);
    } finally {
      if (mounted.current) setRunning(false);
    }
  };
  return (
    <button
      type={type}
      disabled={disabled || working}
      onClick={onClick && run}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-45 ${looks[look]} ${className}`}
    >
      {working && <Loader className="h-5" />}
      {children}
    </button>
  );
}

export type Tone = "good" | "wait" | "bad" | "calm";
const tones: Record<Tone, string> = {
  good: "border-good/40 bg-good/10 text-good",
  wait: "border-wait/40 bg-wait/10 text-wait",
  bad: "border-bad/40 bg-bad/10 text-bad",
  calm: "border-line text-soft",
};
export function Chip({ tone = "calm", children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}

// ---------- Page frame ----------

export function Page({ title, text, action, children }: { title: string; text?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[1400px] p-4 pb-16 md:p-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">{title}</h1>
          {text && <p className="mt-1 text-sm text-soft">{text}</p>}
        </div>
        {action && <div className="flex flex-wrap gap-2">{action}</div>}
      </div>
      {children}
    </div>
  );
}

export function Tabs({ items, value, onChange }: { items: [string, string, number?][]; value: string; onChange: (v: string) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  // On a phone the row scrolls: the chosen tab comes into view and a fade shows that more tabs follow.
  useEffect(() => {
    const el = list.current!;
    const measure = () => setMore(el.scrollWidth - el.clientWidth - Math.abs(el.scrollLeft) > 8);
    const tab = el.querySelector<HTMLElement>("[aria-selected=true]");
    if (tab === el.firstElementChild) el.scrollTo({ left: 0 });
    else if (tab) {
      const box = el.getBoundingClientRect();
      const own = tab.getBoundingClientRect();
      if (own.left < box.left || own.right > box.right) el.scrollBy({ left: own.left + own.width / 2 - box.left - box.width / 2, behavior: "smooth" });
    }
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      el.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [value, items.length]);
  return (
    <div ref={list} className={`tabs mb-5 flex gap-6 overflow-x-auto border-b border-line ${more ? "tabs-more" : ""}`} role="tablist">
      {items.map(([key, label, count]) => (
        <button
          key={key}
          role="tab"
          aria-selected={key === value}
          onClick={() => onChange(key)}
          className={`tab relative min-h-11 whitespace-nowrap text-sm font-semibold transition-colors ${key === value ? "text-gold" : "text-soft hover:text-ink"}`}
        >
          {label}
          {count ? <span className="ms-1.5 text-xs opacity-80">{count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Empty({ title, text, action }: { title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
      <p className="font-semibold">{title}</p>
      {text && <p className="max-w-sm text-sm text-soft">{text}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div className={`overflow-hidden rounded-card border border-line bg-card ${className}`}>{children}</div>
);

/** Loading, failure and content of one server screen. */
export function Load<T>({ from, children }: { from: { data?: T; error?: unknown; reload: () => void }; children: (data: T) => React.ReactNode }) {
  const { t } = useUi();
  if (from.data !== undefined) return <>{children(from.data)}</>;
  if (from.error) {
    const e = from.error instanceof ApiError ? from.error : null;
    return (
      <Card>
        <Empty
          title={e ? t(e.message, e.messageAr) : t("This could not be loaded.", "تعذر تحميل هذه الصفحة.")}
          action={
            <Button look="line" onClick={from.reload}>
              {t("Try again", "حاول مرة أخرى")}
            </Button>
          }
        />
      </Card>
    );
  }
  return (
    <div className="late grid place-items-center py-24 text-gold" role="status" aria-label={t("Loading", "جارٍ التحميل")}>
      <Loader className="h-16" />
    </div>
  );
}

// ---------- List with a detail panel ----------

export type Column<T> = { head: string; cell: (row: T) => React.ReactNode };

export function List<T extends { id: string }>({
  rows,
  columns,
  search,
  selected,
  onSelect,
  empty,
  filter,
}: {
  rows: T[];
  columns: Column<T>[];
  search?: (row: T) => string;
  selected?: string | null;
  onSelect?: (id: string) => void;
  empty: string;
  filter?: React.ReactNode;
}) {
  const { t } = useUi();
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(50);
  const term = q.trim().toLowerCase();
  const found = term && search ? rows.filter((r) => search(r).toLowerCase().includes(term)) : rows;
  const page = found.slice(0, shown);
  return (
    <Card>
      {(search || filter) && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          {search && (
            <label className="relative w-full sm:w-64">
              <span className="sr-only">{t("Search", "بحث")}</span>
              <Search className="pointer-events-none absolute start-3 top-3 h-4 w-4 text-faint" aria-hidden />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t("Search", "بحث")}
                className="h-10 w-full rounded-lg border border-line bg-field pe-3 ps-9 text-base sm:text-sm"
              />
            </label>
          )}
          {filter}
        </div>
      )}
      {found.length === 0 ? (
        <Empty title={term ? t("No match.", "لا توجد نتائج.") : empty} />
      ) : (
        <>
          <table className="hidden w-full text-sm md:table">
            <thead>
              <tr className="bg-side text-xs text-soft">
                {columns.map((c) => (
                  <th key={c.head} className="px-4 py-3 text-start font-semibold">
                    {c.head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {page.map((row) => (
                <tr
                  key={row.id}
                  onClick={onSelect && (() => onSelect(row.id))}
                  className={`border-t border-line ${onSelect ? "cursor-pointer hover:bg-gold/5" : ""} ${selected === row.id ? "bg-gold/10" : ""}`}
                >
                  {columns.map((c, i) => (
                    <td key={c.head} className="px-4 py-3.5 align-middle">
                      {i === 0 && onSelect ? (
                        <button className="text-start font-semibold" aria-pressed={selected === row.id}>
                          {c.cell(row)}
                        </button>
                      ) : (
                        c.cell(row)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="md:hidden">
            {page.map((row) => {
              const body = (
                <>
                  <span className="min-w-0 flex-1 space-y-1.5">
                    <span className="block font-semibold">{columns[0].cell(row)}</span>
                    {columns.slice(1).map((c) => {
                      const value = c.cell(row);
                      return (
                        value !== null &&
                        value !== undefined &&
                        value !== "" && (
                          <span key={c.head} className="flex flex-wrap items-center gap-x-2 text-sm">
                            <span className="text-faint">{c.head}</span>
                            <span className="text-soft">{value}</span>
                          </span>
                        )
                      );
                    })}
                  </span>
                  {onSelect && <ChevronRight className="h-5 w-5 shrink-0 text-gold rtl:rotate-180" aria-hidden />}
                </>
              );
              const style = "flex w-full items-center gap-3 p-4 text-start";
              return (
                <li key={row.id} className="border-t border-line first:border-0">
                  {onSelect ? (
                    <button onClick={() => onSelect(row.id)} className={style}>
                      {body}
                    </button>
                  ) : (
                    <div className={style}>{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-xs text-soft">
            <span>{t(found.length === 1 ? "1 result" : `${found.length} results`, `النتائج: ${found.length}`)}</span>
            {found.length > shown && (
              <button className="min-h-8 font-semibold text-gold" onClick={() => setShown(shown + 100)}>
                {t("Show more", "عرض المزيد")}
              </button>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

/** The list stays in place; the chosen item opens beside it, or over it on a phone. */
export function Split({ children, panel }: { children: React.ReactNode; panel: React.ReactNode }) {
  return (
    <div className={panel ? "xl:grid xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start xl:gap-4" : ""}>
      <div className="min-w-0">{children}</div>
      {panel}
    </div>
  );
}

export function Panel({ title, text, onClose, children }: { title: React.ReactNode; text?: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  const { t } = useUi();
  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/50 xl:hidden" onClick={onClose} />
      <aside className="appear fixed inset-y-0 end-0 z-40 w-full overflow-y-auto border-line bg-card sm:max-w-md sm:border-s xl:sticky xl:inset-auto xl:top-20 xl:z-0 xl:max-h-[calc(100vh-6rem)] xl:rounded-card xl:border">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-card p-5">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">{title}</h2>
            {text && <p className="mt-0.5 text-sm text-soft">{text}</p>}
          </div>
          <button onClick={onClose} aria-label={t("Close", "إغلاق")} className="-me-2 -mt-1 rounded-lg p-2.5 text-soft hover:text-ink">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-5 p-5">{children}</div>
      </aside>
    </>
  );
}

/** Label and value pairs. Empty values are left out. */
export function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl>
      {rows
        .filter(([, v]) => v !== null && v !== undefined && v !== "" && v !== false)
        .map(([label, value]) => (
          <div key={label} className="border-b border-line py-2.5 last:border-0">
            <dt className="text-xs text-faint">{label}</dt>
            <dd className="mt-0.5 whitespace-pre-line break-words text-sm font-medium">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

export const Actions = ({ children }: { children: React.ReactNode }) => <div className="grid gap-2 empty:hidden">{children}</div>;
export const Note = ({ children }: { children: React.ReactNode }) => (
  <p className="rounded-lg border-s-2 border-gold bg-side px-3.5 py-3 text-sm leading-relaxed text-soft">{children}</p>
);

export function FileLink({ url, children }: { url?: string | null; children: React.ReactNode }) {
  if (!url) return null;
  return (
    <a href={fileUrl(url)} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-2 text-sm font-semibold text-gold underline-offset-4 hover:underline">
      <Paperclip className="h-4 w-4" aria-hidden />
      {children}
    </a>
  );
}

export function Photo({ url, alt, className = "" }: { url: string; alt: string; className?: string }) {
  // Signed links change on every load, so Next's image cache would not help here.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={fileUrl(url)} alt={alt} loading="lazy" className={`border border-line object-cover ${className}`} />;
}

export function Photos({ urls }: { urls: (string | null | undefined)[] }) {
  const { t } = useUi();
  const real = urls.filter(Boolean) as string[];
  if (real.length === 0) return null;
  return (
    <div className="grid grid-cols-3 gap-2">
      {real.map((u, i) => (
        <a key={u} href={fileUrl(u)} target="_blank" rel="noreferrer">
          <Photo url={u} alt={t(`Photo ${i + 1}`, `صورة ${i + 1}`)} className="aspect-square w-full rounded-lg" />
        </a>
      ))}
    </div>
  );
}

// ---------- Dialogs and forms ----------

export function Dialog({ title, text, onClose, children, wide }: { title: string; text?: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const { t } = useUi();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        // A file picker inside the form also sends "cancel" when it closes.
        if (e.target !== ref.current) return;
        e.preventDefault();
        onClose();
      }}
      aria-label={title}
      className={`appear m-auto max-h-[92dvh] w-[calc(100vw-1.5rem)] overflow-y-auto rounded-card border border-line bg-card p-0 text-ink backdrop:bg-black/65 ${wide ? "max-w-3xl" : "max-w-lg"}`}
    >
      <div className="flex items-start justify-between gap-3 p-5 pb-0">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          {text && <p className="mt-1 text-sm leading-relaxed text-soft">{text}</p>}
        </div>
        <button onClick={onClose} aria-label={t("Close", "إغلاق")} className="-me-2 -mt-1 rounded-lg p-2.5 text-soft hover:text-ink">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  );
}

export type Field = {
  name: string;
  label: string;
  type?: "text" | "number" | "date" | "time" | "textarea" | "select" | "check" | "password" | "file";
  options?: [string, string][];
  value?: string | number | boolean | null;
  required?: boolean;
  hint?: string;
  /** Emptying this field sends null, which clears the stored value. */
  clears?: boolean;
  /** Emptying this field sends an empty text. */
  blank?: boolean;
  /** Always left to right: codes, usernames, phone numbers. */
  latin?: boolean;
  half?: boolean;
  rows?: number;
  accept?: string;
  show?: (values: Record<string, any>) => boolean;
};

const digits = (s: string) =>
  s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/٫/g, ".")
    .replace(/[,،٬\s]/g, "");
const box = "mt-1.5 w-full rounded-lg border border-line bg-field px-3 text-base text-ink sm:text-sm";

/** Makes the body a form sends: numbers as numbers, files uploaded, blanks left out. */
async function collect(fields: Field[], values: Record<string, any>) {
  const body: Record<string, any> = {};
  for (const f of fields) {
    if (f.show && !f.show(values)) continue;
    const v = values[f.name];
    if (f.type === "check") body[f.name] = Boolean(v);
    else if (f.type === "file") {
      if (v) body[f.name] = await upload(v);
    } else if (v === undefined || v === null || String(v).trim() === "") {
      if (f.clears) body[f.name] = null;
      else if (f.blank) body[f.name] = "";
    } else if (f.type === "number") {
      const n = Number(digits(String(v)));
      if (!Number.isFinite(n)) throw new ApiError("NUMBER", `${f.label}: use numbers only.`, `${f.label}: استخدم أرقامًا فقط.`);
      body[f.name] = n;
    } else body[f.name] = f.type === "password" ? v : String(v).trim();
  }
  return body;
}

export function Form({
  fields,
  submit,
  onSubmit,
  danger,
  children,
}: {
  fields: Field[];
  submit: string;
  onSubmit: (values: Record<string, any>) => Promise<unknown>;
  danger?: boolean;
  children?: React.ReactNode;
}) {
  const { t } = useUi();
  const [values, setValues] = useState<Record<string, any>>(() =>
    Object.fromEntries(fields.map((f) => [f.name, f.value ?? (f.type === "check" ? false : f.type === "select" && f.required ? (f.options?.length === 1 ? f.options[0][0] : "") : "")]))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (name: string, v: unknown) => setValues((old) => ({ ...old, [name]: v }));

  async function sendForm(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await onSubmit(await collect(fields, values));
    } catch (err) {
      if (!(err instanceof ApiError)) console.error(err);
      setError(err instanceof ApiError ? t(err.message, err.messageAr) : t("Something went wrong. Try again.", "حدث خطأ. حاول مرة أخرى."));
    } finally {
      setBusy(false);
    }
  }

  const control = (f: Field) => {
    const change = (e: { target: { value: string } }) => set(f.name, e.target.value);
    const common = { name: f.name, required: f.required, value: values[f.name], onChange: change };
    const dir = f.latin || ["number", "password", "date", "time"].includes(f.type ?? "") ? "ltr" : "auto";
    switch (f.type) {
      case "textarea":
        return <textarea {...common} dir="auto" rows={f.rows ?? 4} className={`${box} py-2.5`} />;
      case "select":
        return (
          <select {...common} className={`${box} h-11`}>
            {!f.options?.some(([v]) => v === "") && <option value="">{t("Choose", "اختر")}</option>}
            {f.options?.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        );
      case "file":
        return (
          <input
            name={f.name}
            required={f.required}
            type="file"
            accept={f.accept ?? "image/jpeg,image/png,image/webp,application/pdf"}
            onChange={(e) => set(f.name, e.target.files?.[0] ?? null)}
            className="mt-1.5 block w-full text-sm text-soft file:me-3 file:min-h-11 file:rounded-lg file:border file:border-solid file:border-line file:bg-transparent file:px-4 file:text-sm file:font-semibold file:text-ink"
          />
        );
      default:
        return (
          <input
            {...common}
            dir={dir}
            type={f.type === "number" ? "text" : (f.type ?? "text")}
            inputMode={f.type === "number" ? "decimal" : undefined}
            autoComplete={f.type === "password" ? "new-password" : "off"}
            className={`${box} h-11`}
          />
        );
    }
  };

  return (
    <form onSubmit={sendForm} className="space-y-4">
      {fields.length > 0 && (
        <div className="grid grid-cols-2 gap-x-3 gap-y-4">
          {fields
            .filter((f) => !f.show || f.show(values))
            .map((f) =>
              f.type === "check" ? (
                <label key={f.name} className="col-span-2 flex min-h-11 items-center gap-3 text-sm">
                  <input type="checkbox" checked={Boolean(values[f.name])} onChange={(e) => set(f.name, e.target.checked)} className="h-5 w-5 shrink-0 accent-[rgb(var(--gold))]" />
                  <span>
                    {f.label}
                    {f.hint && <span className="block text-xs text-faint">{f.hint}</span>}
                  </span>
                </label>
              ) : (
                <label key={f.name} className={`block text-sm text-soft ${f.half ? "col-span-2 sm:col-span-1" : "col-span-2"}`}>
                  {f.label}
                  {!f.required && f.type !== "select" && <span className="text-faint"> ({t("optional", "اختياري")})</span>}
                  {control(f)}
                  {f.hint && <span className="mt-1 block text-xs text-faint">{f.hint}</span>}
                </label>
              )
            )}
        </div>
      )}
      {children}
      {error && (
        <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-3.5 py-3 text-sm text-bad">
          {error}
        </p>
      )}
      <Button type="submit" busy={busy} look={danger ? "bad" : "gold"} className="w-full">
        {submit}
      </Button>
    </form>
  );
}

/** What a page opens over itself: a form that saves, refreshes every list and closes. */
export type Ask = {
  title: string;
  text?: string;
  fields?: Field[];
  submit: string;
  danger?: boolean;
  wide?: boolean;
  done?: string;
  run: (values: Record<string, any>) => Promise<unknown>;
};

export function useAsk() {
  const [ask, setAsk] = useState<Ask | null>(null);
  const { toast } = useUi();
  const dialog = ask && (
    <Dialog title={ask.title} text={ask.text} wide={ask.wide} onClose={() => setAsk(null)}>
      <Form
        fields={ask.fields ?? []}
        submit={ask.submit}
        danger={ask.danger}
        onSubmit={async (values) => {
          await ask.run(values);
          setAsk(null);
          refreshAll();
          if (ask.done) toast(ask.done);
        }}
      />
    </Dialog>
  );
  return [dialog, setAsk] as const;
}

/** Sends a change, then reloads what is on screen. */
export async function send<T = any>(path: string, method: "POST" | "PATCH" | "PUT" | "DELETE", body: unknown = {}): Promise<T> {
  const result = await api<T>(path, method, body);
  refreshAll();
  return result;
}
