"use client";

import { useData, useUi } from "@/ui/core";
import { Button, Chip, List, Load, Note, send, useAsk, type Tone } from "@/ui/kit";

/** Booking reminders, owners' own reminders and messages written here, with what happened to each one. */
export function Schedule() {
  const { t, pick, dateTime, toast } = useUi();
  const data = useData<{ last: any; items: any[] }>("/admin/schedule");
  const [dialog, ask] = useAsk();

  const status: Record<string, [string, Tone]> = {
    QUEUED: [t("Waiting for its time", "في انتظار موعدها"), "wait"],
    SENT: [t("Sent", "أُرسلت"), "good"],
    CANCELLED: [t("Cancelled", "أُلغيت"), "calm"],
    SKIPPED: [t("No longer needed", "لم تعد مطلوبة"), "calm"],
    FAILED: [t("Failed", "فشلت"), "bad"],
  };
  const what = (x: any) =>
    x.source === "MESSAGE" ? pick(x.title, x.titleAr) : x.source === "BOOKING" ? t(`Booking reminder, ${x.hours} h before`, `تذكير حجز قبل ${x.hours} ساعة`) : t("Owner's own reminder", "تذكير شخصي للمالك");
  const to = (x: any) => x.recipientName ?? (x.audience === "PARTNERS" ? t("Partners", "الشركاء") : x.audience === "CUSTOMERS" ? t("Customers", "العملاء") : null);

  return (
    <Load from={data}>
      {({ last, items }) => (
        <>
          {last?.error && <div className="mb-4"><Note>{t("The last automatic run failed. Run it again, and call your developer if it repeats.", "فشل آخر تشغيل تلقائي. أعد التشغيل، وتواصل مع المطور لو تكرر.")}</Note></div>}
          <List
            rows={[...items].sort((a, b) => Number(b.status === "QUEUED") - Number(a.status === "QUEUED") || (a.status === "QUEUED" ? a.sendAt.localeCompare(b.sendAt) : 0))}
            search={(x) => `${what(x)} ${to(x) ?? ""}`}
            empty={t("Nothing is scheduled. Confirmed bookings add their reminders here.", "لا يوجد شيء مجدول. الحجوزات المؤكدة تضيف تذكيراتها هنا.")}
            filter={
              <span className="flex flex-1 flex-wrap items-center justify-between gap-2 text-sm text-soft">
                {last ? `${t("Last checked", "آخر تشغيل")} ${dateTime(last.at)}` : t("Not run yet", "لم يعمل بعد")}
                <Button
                  look="text"
                  onClick={async () => {
                    const run = await send("/admin/schedule/run", "POST", {});
                    toast(t(`Done. ${run.sent} sent.`, `تم. أُرسل ${run.sent}.`));
                  }}
                >
                  {t("Check now", "تشغيل الآن")}
                </Button>
              </span>
            }
            columns={[
              {
                head: t("Message", "الرسالة"),
                cell: (x) => (
                  <span className="block max-w-md">
                    <span className="font-semibold">{what(x)}</span>
                    {x.body && <span className="mt-0.5 block text-sm font-normal text-soft">{x.body}</span>}
                  </span>
                ),
              },
              { head: t("To", "إلى"), cell: to },
              { head: t("Time", "الوقت"), cell: (x) => dateTime(x.sentAt ?? x.sendAt) },
              {
                head: t("Status", "الحالة"),
                cell: (x) => (
                  <span>
                    <Chip tone={status[x.status]?.[1]}>{status[x.status]?.[0]}</Chip>
                    {x.status === "FAILED" && x.lastError && <span className="mt-1 block max-w-56 text-xs text-soft">{x.lastError}</span>}
                  </span>
                ),
              },
              {
                head: t("Change", "تغيير"),
                cell: (x) =>
                  x.status === "FAILED" ? (
                    <Button look="text" onClick={() => send(`/admin/schedule/${x.id}/retry`, "POST", {})}>{t("Try again", "إعادة الإرسال")}</Button>
                  ) : x.status === "QUEUED" && x.source === "MESSAGE" ? (
                    <Button look="text" onClick={() => ask({ title: t("Cancel this message?", "إلغاء هذه الرسالة؟"), text: what(x), submit: t("Cancel message", "إلغاء الرسالة"), danger: true, run: () => send(`/admin/schedule/${x.id}/cancel`, "POST", {}) })}>{t("Cancel", "إلغاء")}</Button>
                  ) : null,
              },
            ]}
          />
          {dialog}
        </>
      )}
    </Load>
  );
}
