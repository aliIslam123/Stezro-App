"use client";

import { useCompletion } from "@/completion";
import { carName, ltr, useData, useParam, useUi } from "@/ui/core";
import { Actions, Button, Chip, Facts, List, Load, Page, Panel, send, Split, Tabs, useAsk } from "@/ui/kit";
import { WorkQuotes } from "@/ui/jobs";
import { useStates } from "@/ui/states";

const GROUPS: Record<string, string[]> = {
  reply: ["PENDING_PARTNER_CONFIRMATION", "RESCHEDULE_REQUESTED"],
  customer: ["PROPOSED"],
  confirmed: ["CONFIRMED", "CHECKED_IN"],
  active: ["IN_PROGRESS"],
  past: ["COMPLETED", "CANCELLED", "REJECTED", "NO_SHOW"],
};

export default function RequestsPage() {
  const { t, pick, date, dateTime, egp, km } = useUi();
  const { state } = useStates();
  const [show, setShow] = useParam("show");
  const [id, setId] = useParam("id");
  const bookings = useData<{ items: any[] }>("/bookings");
  const [dialog, ask] = useAsk();
  const completion = useCompletion();

  const move = (b: any, status: string) => send(`/bookings/${b.id}/status`, "PATCH", { status });
  const decline = (b: any, status: string, title: string) =>
    ask({
      title,
      text: t("The customer sees your reason.", "سيرى العميل السبب."),
      fields: [{ name: "reason", label: t("Reason", "السبب"), type: "textarea", rows: 2, required: true }],
      submit: title,
      danger: true,
      run: (v) => send(`/bookings/${b.id}/status`, "PATCH", { ...v, status }),
    });
  const propose = (b: any) => {
    const moving = b.status === "CONFIRMED";
    return ask({
      title: moving ? t("Ask for another time", "طلب موعد آخر") : t("Propose a time and price", "اقتراح موعد وسعر"),
      text: t("The booking is confirmed when the customer accepts.", "يتأكد الحجز عندما يوافق العميل."),
      fields: [
        { name: "date", label: t("Date", "التاريخ"), type: "date", required: true, value: (b.suggestedDate ?? b.preferredDate)?.slice(0, 10) },
        { name: "startTime", label: t("From", "من"), type: "time", required: true, half: true, value: b.suggestedTime ?? b.preferredTime },
        { name: "endTime", label: t("To", "إلى"), type: "time", half: true },
        ...(moving && b.priceEgp !== null ? [] : [{ name: "priceEgp", label: t("Total price (EGP)", "السعر الإجمالي (جنيه)"), type: "number" as const, required: true, value: b.proposedPriceEgp ?? b.priceEgp }]),
        { name: "note", label: moving ? t("Why", "السبب") : t("What it includes", "ما يشمله السعر"), type: "textarea", rows: 2, required: moving },
        { name: "preparation", label: t("What the customer prepares", "ما يجهزه العميل"), value: b.preparation },
      ],
      submit: t("Send proposal", "إرسال الاقتراح"),
      done: t("Proposal sent to the customer.", "تم إرسال الاقتراح للعميل."),
      run: (v) => send(`/bookings/${b.id}/propose`, "POST", { ...(moving ? { priceEgp: b.priceEgp } : {}), ...v }),
    });
  };
  const extra = (b: any) =>
    ask({
      title: t("Ask for extra work", "طلب شغل إضافي"),
      text: t("Do not start it until the customer approves.", "لا تبدأ فيه قبل موافقة العميل."),
      fields: [
        { name: "reason", label: t("What the car needs, and why", "السيارة محتاجة إيه وليه"), type: "textarea", rows: 3, required: true },
        { name: "additionalEgp", label: t("Added to the price (EGP)", "يُضاف على السعر (جنيه)"), type: "number", required: true, hint: t(`Agreed now: ${egp(b.priceEgp)}`, `المتفق عليه الآن: ${egp(b.priceEgp)}`) },
        { name: "validHours", label: t("Price is valid for", "السعر ساري لمدة"), type: "select", required: true, value: "48", options: [["4", t("4 hours", "4 ساعات")], ["24", t("1 day", "يوم")], ["48", t("2 days", "يومين")], ["168", t("1 week", "أسبوع")]] },
        { name: "photoPath", label: t("Photo of the part", "صورة القطعة"), type: "file", accept: "image/jpeg,image/png,image/webp" },
      ],
      submit: t("Send for approval", "إرسال للموافقة"),
      done: t("Sent to the customer.", "تم الإرسال للعميل."),
      run: (v) => send(`/bookings/${b.id}/work-quotes`, "POST", { ...v, validHours: Number(v.validHours) }),
    });
  const delay = (b: any) =>
    ask({
      title: t("Tell the customer you are late", "إبلاغ العميل بالتأخير"),
      fields: [
        { name: "minutes", label: t("About how long", "حوالي قد إيه"), type: "select", required: true, value: "60", options: [["30", t("30 minutes", "30 دقيقة")], ["60", t("1 hour", "ساعة")], ["120", t("2 hours", "ساعتين")], ["240", t("4 hours", "4 ساعات")], ["1440", t("1 day", "يوم")], ["2880", t("2 days", "يومين")]] },
        { name: "note", label: t("Why", "السبب"), required: true },
      ],
      submit: t("Tell the customer", "إبلاغ العميل"),
      done: t("The customer was told.", "وصل الإشعار للعميل."),
      run: (v) => send(`/bookings/${b.id}/delay`, "POST", { ...v, minutes: Number(v.minutes) }),
    });
  /** A customer is late only once the time has passed. */
  const started = (b: any) => (b.startsAt ? new Date(b.startsAt) <= new Date() : true);

  return (
    <Page title={t("Requests & Bookings", "الطلبات والحجوزات")} text={t("Reply, receive the car, then complete the service.", "قم بالرد، ثم استلم السيارة، ثم أنهِ الخدمة.")}>
      <Load from={bookings}>
        {({ items }) => {
          const count = (k: string) => items.filter((b) => GROUPS[k].includes(b.status)).length;
          const chosen = show ?? "reply";
          const b = items.find((x) => x.id === id);
          const price = b && (b.finalAmountEgp ?? b.priceEgp ?? b.proposedPriceEgp);
          return (
            <>
              <Tabs
                value={chosen}
                onChange={(v) => setShow(v === "reply" ? null : v, { id: null })}
                items={[
                  ["reply", t("Needs response", "تحتاج ردك"), count("reply")],
                  ["customer", t("Awaiting customer", "في انتظار العميل"), count("customer")],
                  ["confirmed", t("Confirmed", "مؤكدة"), count("confirmed")],
                  ["active", t("In progress", "جارٍ العمل"), count("active")],
                  ["past", t("Past", "السابقة")],
                ]}
              />
              <Split
                panel={
                  b && (
                    <Panel title={pick(b.service.name, b.service.nameAr)} text={ltr(b.reference)} onClose={() => setId(null)}>
                      <Chip tone={state("booking", b.status).tone}>{state("booking", b.status).label}</Chip>
                      <Facts
                        rows={[
                          [t("Customer", "العميل"), b.customer.name],
                          [t("Phone", "الهاتف"), b.customer.phone && <a href={`tel:${b.customer.phone}`} className="text-gold hover:underline">{ltr(b.customer.phone)}</a>],
                          [t("Vehicle", "السيارة"), carName(b.vehicle)],
                          [t("Plate", "رقم اللوحة"), b.vehicle.plateNumber],
                          [t("Mileage on file", "العداد المسجل"), km(b.vehicle.mileage)],
                          [t("Branch", "الفرع"), b.branch && pick(b.branch.name, b.branch.nameAr)],
                          [b.status === "RESCHEDULE_REQUESTED" ? t("New time asked for", "الموعد الجديد المطلوب") : t("Time", "الموعد"), `${date(b.preferredDate)} ${ltr(b.preferredTime)}`],
                          [t("Your proposal", "اقتراحك"), b.status === "PROPOSED" && `${date(b.suggestedDate)} ${ltr(b.suggestedTime)}`],
                          [t("Price", "السعر"), price ? egp(price) : t("You set it", "أنت تحدده")],
                          [t("Delay you reported", "التأخير الذي أبلغت به"), b.delayMinutes && t(`${b.delayMinutes} min · ${b.delayNote}`, `${b.delayMinutes} دقيقة · ${b.delayNote}`)],
                          [t("Customer note", "ملاحظة العميل"), b.notes],
                          [t("Work done", "ما تم عمله"), b.completionSummary],
                          [t("Completed", "اكتمل"), dateTime(b.completedAt)],
                        ]}
                      />
                      <WorkQuotes
                        items={b.workQuotes}
                        action={(q) => q.status === "PENDING" && <Button look="text" onClick={() => send(`/bookings/${b.id}/work-quotes/${q.id}/withdraw`, "POST", {})}>{t("Withdraw", "سحب الطلب")}</Button>}
                      />
                      <Actions>
                        {GROUPS.reply.includes(b.status) && (
                          <>
                            {b.priceEgp !== null && <Button onClick={() => move(b, "CONFIRMED")}>{t("Confirm booking", "تأكيد الحجز")}</Button>}
                            <Button look={b.priceEgp !== null ? "line" : "gold"} onClick={() => propose(b)}>{t("Propose a time and price", "اقتراح موعد وسعر")}</Button>
                            <Button look="bad" onClick={() => decline(b, "REJECTED", t("Decline request", "الاعتذار عن الطلب"))}>{t("Decline request", "الاعتذار عن الطلب")}</Button>
                          </>
                        )}
                        {b.status === "PROPOSED" && (
                          <>
                            <Button look="line" onClick={() => propose(b)}>{t("Change the proposal", "تعديل الاقتراح")}</Button>
                            <Button look="bad" onClick={() => decline(b, "REJECTED", t("Withdraw and decline", "سحب الاقتراح والاعتذار"))}>{t("Withdraw and decline", "سحب الاقتراح والاعتذار")}</Button>
                          </>
                        )}
                        {b.status === "CONFIRMED" && <Button onClick={() => move(b, "CHECKED_IN")}>{t("Car received", "تم استلام السيارة")}</Button>}
                        {b.status === "CHECKED_IN" && <Button onClick={() => move(b, "IN_PROGRESS")}>{t("Start work", "بدء العمل")}</Button>}
                        {b.status === "IN_PROGRESS" && <Button onClick={() => ask(completion(`/bookings/${b.id}/complete`, { agreed: b.priceEgp, mileage: b.vehicle.mileage, workshop: true }))}>{t("Complete service", "إنهاء الخدمة")}</Button>}
                        {["CHECKED_IN", "IN_PROGRESS"].includes(b.status) && b.priceEgp !== null && <Button look="line" onClick={() => extra(b)}>{t("Ask for extra work", "طلب شغل إضافي")}</Button>}
                        {["CONFIRMED", "CHECKED_IN", "IN_PROGRESS"].includes(b.status) && <Button look="line" onClick={() => delay(b)}>{t("Report a delay", "إبلاغ عن تأخير")}</Button>}
                        {b.status === "CONFIRMED" && (
                          <>
                            <Button look="line" onClick={() => propose(b)}>{t("Ask for another time", "طلب موعد آخر")}</Button>
                            {started(b) && <Button look="line" onClick={() => ask({ title: t("The customer did not come?", "العميل لم يحضر؟"), text: t("The booking closes as missed and the customer is told.", "سيُغلق الحجز كموعد لم يحضره العميل، وسيصله إشعار."), submit: t("Mark as missed", "تسجيل عدم الحضور"), run: () => move(b, "NO_SHOW") })}>
                              {t("Customer did not come", "العميل لم يحضر")}
                            </Button>}
                            <Button look="bad" onClick={() => decline(b, "CANCELLED", t("Cancel booking", "إلغاء الحجز"))}>{t("Cancel booking", "إلغاء الحجز")}</Button>
                          </>
                        )}
                      </Actions>
                    </Panel>
                  )
                }
              >
                <List
                  key={chosen}
                  rows={items.filter((x) => (GROUPS[chosen] ?? GROUPS.reply).includes(x.status))}
                  selected={id}
                  onSelect={setId}
                  search={(x) => `${x.reference} ${x.customer.name} ${x.service.name} ${x.service.nameAr ?? ""} ${x.vehicle.make} ${x.vehicle.model} ${x.vehicle.plateNumber ?? ""}`}
                  empty={chosen === "reply" ? t("No request is waiting for you.", "لا يوجد طلب في انتظار ردك.") : t("Nothing here.", "لا يوجد شيء هنا.")}
                  columns={[
                    { head: t("Service", "الخدمة"), cell: (x) => pick(x.service.name, x.service.nameAr) },
                    { head: t("Customer", "العميل"), cell: (x) => x.customer.name },
                    { head: t("Vehicle", "السيارة"), cell: (x) => carName(x.vehicle) },
                    { head: t("Time", "الموعد"), cell: (x) => `${date(x.status === "PROPOSED" ? x.suggestedDate : x.preferredDate)} ${ltr(x.status === "PROPOSED" ? x.suggestedTime : x.preferredTime)}` },
                    { head: t("Status", "الحالة"), cell: (x) => <Chip tone={state("booking", x.status).tone}>{state("booking", x.status).label}</Chip> },
                  ]}
                />
              </Split>
            </>
          );
        }}
      </Load>
      {dialog}
    </Page>
  );
}
