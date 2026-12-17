"use client";

import { useState } from "react";
import { useData, useUi, ltr } from "@/ui/core";
import { Button, Card, Empty, Load, Page, send, useAsk } from "@/ui/kit";

type Rule = { dayOfWeek: number; isOpen: boolean; openTime: string; closeTime: string; slotDurationMinutes: number; dailyCapacity: number; breakStart?: string | null; breakEnd?: string | null };

/** The week starts on Saturday in Egypt. */
const WEEK = [6, 0, 1, 2, 3, 4, 5];
const usual = (dayOfWeek: number): Rule => ({ dayOfWeek, isOpen: dayOfWeek !== 5, openTime: "09:00", closeTime: "18:00", slotDurationMinutes: 60, dailyCapacity: 1 });

export default function AvailabilityPage() {
  const { t, pick } = useUi();
  const profile = useData("/partner/profile", 300);
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <Page title={t("Availability", "مواعيد العمل")} text={t("Customers can book only the times you open here.", "يمكن للعملاء حجز المواعيد التي تفتحها هنا فقط.")}>
      <Load from={profile}>
        {(p) => {
          const branches = p.branches.filter((b: any) => b.status === "ACTIVE");
          const branchId = chosen ?? branches[0]?.id;
          if (!branchId) return <Card><Empty title={t("Add a branch in Settings first.", "أضف فرعًا من الإعدادات أولًا.")} /></Card>;
          return (
            <>
              {branches.length > 1 && (
                <label className="mb-4 block w-fit text-sm text-soft">
                  {t("Branch", "الفرع")}
                  <select value={branchId} onChange={(e) => setChosen(e.target.value)} className="mt-1.5 block h-11 min-w-60 rounded-lg border border-line bg-field px-3 text-ink">
                    {branches.map((b: any) => (
                      <option key={b.id} value={b.id}>
                        {pick(b.name, b.nameAr)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <Branch key={branchId} id={branchId} />
            </>
          );
        }}
      </Load>
    </Page>
  );
}

function Branch({ id }: { id: string }) {
  const data = useData(`/partner/availability?branchId=${id}`, 300);
  return (
    <Load from={data}>
      {(d) => (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <Week branchId={id} saved={d.rules} />
          <div className="grid gap-4">
            <Closed branchId={id} dates={d.blockedDates} />
            <Next slots={d.slots} />
          </div>
        </div>
      )}
    </Load>
  );
}

function Week({ branchId, saved }: { branchId: string; saved: Rule[] }) {
  const { t, weekday, toast } = useUi();
  const [rules, setRules] = useState<Rule[]>(() => WEEK.map((d) => saved.find((r) => r.dayOfWeek === d) ?? usual(d)));
  const set = (day: number, change: Partial<Rule>) => setRules((all) => all.map((r) => (r.dayOfWeek === day ? { ...r, ...change } : r)));
  // 4 January 2026 is a Sunday, which is day 0.
  const name = (d: number) => weekday(new Date(Date.UTC(2026, 0, 4 + d, 12)));
  const box = "mt-1 h-10 w-full rounded-lg border border-line bg-field px-2 text-base text-ink sm:text-sm";

  const save = async () => {
    const res = await send("/partner/availability/rules", "PUT", {
      branchId,
      rules: rules.map(({ dayOfWeek, isOpen, openTime, closeTime, slotDurationMinutes, dailyCapacity, breakStart, breakEnd }) => ({
        dayOfWeek, isOpen, openTime, closeTime, slotDurationMinutes, dailyCapacity,
        breakStart: breakStart && breakEnd ? breakStart : null,
        breakEnd: breakStart && breakEnd ? breakEnd : null,
      })),
    });
    toast(t(`Saved. ${res.createdSlots} new times are open.`, `تم الحفظ. تم فتح ${res.createdSlots} موعد جديد.`));
  };

  return (
    <Card>
      <h2 className="border-b border-line p-4 font-semibold">{t("Weekly hours", "ساعات العمل الأسبوعية")}</h2>
      <ul>
        {rules.map((r) => (
          <li key={r.dayOfWeek} className="border-t border-line p-4 first:border-0">
            <label className="flex min-h-9 items-center gap-3 font-semibold">
              <input type="checkbox" checked={r.isOpen} onChange={(e) => set(r.dayOfWeek, { isOpen: e.target.checked })} className="h-5 w-5 accent-[rgb(var(--gold))]" />
              {name(r.dayOfWeek)}
              {!r.isOpen && <span className="text-sm font-normal text-faint">{t("Closed", "مغلق")}</span>}
            </label>
            {r.isOpen && (
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-6">
                {(
                  [
                    ["openTime", t("Opens", "يفتح")],
                    ["closeTime", t("Closes", "يغلق")],
                    ["breakStart", t("Break from", "الراحة من")],
                    ["breakEnd", t("Break to", "الراحة إلى")],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="text-xs text-soft">
                    {label}
                    <input type="time" dir="ltr" value={r[key] ?? ""} onChange={(e) => set(r.dayOfWeek, { [key]: e.target.value })} className={box} />
                  </label>
                ))}
                <label className="text-xs text-soft">
                  {t("Each visit", "مدة الموعد")}
                  <select value={r.slotDurationMinutes} onChange={(e) => set(r.dayOfWeek, { slotDurationMinutes: Number(e.target.value) })} className={box}>
                    {[...new Set([30, 45, 60, 90, 120, 180, 240, r.slotDurationMinutes])].sort((a, b) => a - b).map((m) => (
                      <option key={m} value={m}>
                        {t(`${m} min`, `${m} دقيقة`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-soft">
                  {t("Cars at a time", "سيارات في الموعد")}
                  <input type="number" dir="ltr" min={1} max={20} value={r.dailyCapacity} onChange={(e) => set(r.dayOfWeek, { dailyCapacity: Number(e.target.value) })} className={box} />
                </label>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="border-t border-line p-4">
        <Button onClick={save}>{t("Save hours", "حفظ المواعيد")}</Button>
        <p className="mt-2 text-sm text-soft">{t("Times customers already booked stay as they are.", "المواعيد المحجوزة بالفعل لن تتغير.")}</p>
      </div>
    </Card>
  );
}

function Closed({ branchId, dates }: { branchId: string; dates: { id: string; blockedDate: string; reason: string | null }[] }) {
  const { t, date, toast } = useUi();
  const [dialog, ask] = useAsk();
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-line px-4 py-1.5">
        <h2 className="font-semibold">{t("Days off", "أيام الإجازة")}</h2>
        <Button
          look="text"
          onClick={() =>
            ask({
              title: t("Add a day off", "إضافة يوم إجازة"),
              fields: [
                { name: "blockedDate", label: t("Date", "التاريخ"), type: "date", required: true },
                { name: "reason", label: t("Reason, for you only", "السبب، لك فقط") },
              ],
              submit: t("Close this day", "إغلاق هذا اليوم"),
              run: async (v) => {
                const res = await send("/partner/availability/block-date", "POST", { ...v, branchId });
                toast(
                  res.existingBookings
                    ? t(`Day closed. ${res.existingBookings} bookings are still on it; contact those customers.`, `تم إغلاق اليوم. ما زال عليه ${res.existingBookings} حجز، تواصل مع العملاء.`)
                    : t("Day closed.", "تم إغلاق اليوم."),
                  Boolean(res.existingBookings)
                );
              },
            })
          }
        >
          {t("Add", "إضافة")}
        </Button>
      </div>
      {dates.length === 0 ? (
        <p className="p-4 text-sm text-faint">{t("No days off planned.", "لا توجد إجازات.")}</p>
      ) : (
        <ul>
          {dates.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 border-t border-line px-4 py-1.5 text-sm first:border-0">
              <span>
                {date(d.blockedDate)}
                {d.reason && <span className="block text-xs text-faint">{d.reason}</span>}
              </span>
              <Button look="text" onClick={() => send(`/partner/availability/block-date/${d.id}`, "DELETE")}>
                {t("Open again", "إعادة فتحه")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {dialog}
    </Card>
  );
}

function Next({ slots }: { slots: { id: string; slotDate: string; startTime: string; capacity: number; reservedCount: number; status: string }[] }) {
  const { t, date } = useUi();
  const days = [...new Set(slots.map((s) => s.slotDate))].slice(0, 5).map((day) => [day, slots.filter((s) => s.slotDate === day)] as const);
  return (
    <Card>
      <h2 className="border-b border-line p-4 font-semibold">{t("Next days", "الأيام القادمة")}</h2>
      {days.length === 0 ? (
        <p className="p-4 text-sm text-faint">{t("No open times. Save your hours to create them.", "لا توجد مواعيد. احفظ ساعات العمل لإنشائها.")}</p>
      ) : (
        days.map(([day, list]) => (
          <div key={day} className="border-t border-line p-4 first:border-0">
            <p className="mb-2 text-sm font-semibold">{date(day)}</p>
            <div className="flex flex-wrap gap-1.5">
              {list.map((s) => {
                const full = s.status !== "AVAILABLE";
                return (
                  <span key={s.id} title={full ? t("Booked or closed", "محجوز أو مغلق") : t("Open", "متاح")} className={`rounded-md border px-2 py-1 text-xs ${full ? "border-line text-faint line-through" : "border-good/40 text-good"}`}>
                    {ltr(s.startTime)}
                  </span>
                );
              })}
            </div>
          </div>
        ))
      )}
    </Card>
  );
}
