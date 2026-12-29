"use client";

import Link from "next/link";
import { carName, ltr, useData, useParam, useUi } from "@/ui/core";
import { Actions, Button, Chip, Facts, List, Load, Page, Panel, Photos, send, Split, Tabs, useAsk } from "@/ui/kit";
import { WorkQuotes } from "@/ui/jobs";
import { useStates } from "@/ui/states";
import { Feedback, Issues } from "./issues";

/** What Sterzo may do on a partner's behalf at each step. The server checks the same rules. */
const STEPS: Record<string, string[]> = {
  PENDING_PARTNER_CONFIRMATION: ["CONFIRMED", "CANCELLED"],
  PROPOSED: ["CANCELLED"],
  RESCHEDULE_REQUESTED: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["CHECKED_IN", "NO_SHOW", "CANCELLED"],
  CHECKED_IN: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["CANCELLED"],
};
const CLOSED = ["COMPLETED", "CANCELLED", "REJECTED", "NO_SHOW", "DECLINED"];

export default function AccessPage() {
  const ui = useUi();
  const { t, pick, date, dateTime, egp } = ui;
  const { state, category } = useStates();
  const [tab, setTab] = useParam("tab");
  const [filter, setFilter] = useParam("show");
  const [id, setId] = useParam("id");
  const bookings = useData<{ items: any[] }>("/bookings");
  const roadside = useData<{ items: any[] }>("/roadside", 15);
  const products = useData<{ items: any[] }>("/product-requests");
  const accidents = useData<{ items: any[] }>("/accidents");
  const issues = useData<{ items: any[] }>("/issues");
  const partners = useData<{ items: any[] }>("/admin/partners", 120);
  const [dialog, ask] = useAsk();

  const view = tab ?? "bookings";
  const source = { bookings, roadside, products, accidents }[view] ?? bookings;
  const kind = view === "roadside" ? "roadside" : view === "products" ? "product" : "booking";

  const bookingWords: Record<string, string> = {
    CONFIRMED: t("Confirm for the partner", "تأكيد نيابة عن الشريك"),
    CHECKED_IN: t("Mark as checked in", "تسجيل استلام السيارة"),
    IN_PROGRESS: t("Mark as started", "تسجيل بدء العمل"),
    NO_SHOW: t("Mark as missed", "تسجيل عدم الحضور"),
    CANCELLED: t("Cancel request", "إلغاء الطلب"),
  };
  const step = (b: any, to: string) =>
    ask({
      title: `${bookingWords[to]}؟`.replace("؟", ui.ar ? "؟" : "?"),
      text: t("The customer and the partner are told now.", "سيصل إشعار للعميل والشريك الآن."),
      fields: to === "CANCELLED" ? [{ name: "reason", label: t("Reason", "السبب"), required: true }] : [],
      submit: bookingWords[to],
      danger: to === "CANCELLED",
      run: (body) => send(`/bookings/${b.id}/status`, "PATCH", { ...body, status: to }),
    });

  /** Sterzo speaks for a partner or a customer only after talking to them, and writes down how. */
  const consent = { name: "note", label: t("Who agreed, and how", "مين وافق وإزاي"), type: "textarea" as const, rows: 2, required: true, hint: t("Example: called the customer at 14:10", "مثال: تم الاتصال بالعميل الساعة 14:10") };
  const propose = (b: any) =>
    ask({
      title: t("Propose a time for the partner", "اقتراح موعد نيابة عن الشريك"),
      text: t("The customer accepts it in the app before it is confirmed.", "يوافق العميل من التطبيق قبل التأكيد."),
      fields: [
        { name: "date", label: t("Date", "التاريخ"), type: "date", required: true, value: (b.suggestedDate ?? b.preferredDate)?.slice(0, 10) },
        { name: "startTime", label: t("From", "من"), type: "time", required: true, half: true, value: b.suggestedTime ?? b.preferredTime },
        { name: "endTime", label: t("To", "إلى"), type: "time", half: true },
        { name: "priceEgp", label: t("Total price (EGP)", "السعر الإجمالي (جنيه)"), type: "number", required: true, value: b.priceEgp ?? b.proposedPriceEgp },
        { ...consent, label: t("What the partner agreed to, and how", "ما وافق عليه الشريك وإزاي") },
      ],
      submit: t("Send to the customer", "إرسال للعميل"),
      run: (v) => send(`/bookings/${b.id}/propose`, "POST", v),
    });
  const delay = (b: any) =>
    ask({
      title: t("Tell the customer about a delay", "إبلاغ العميل بتأخير"),
      fields: [
        { name: "minutes", label: t("About how many minutes", "حوالي كام دقيقة"), type: "number", required: true },
        { name: "note", label: t("Why", "السبب"), required: true },
      ],
      submit: t("Tell the customer", "إبلاغ العميل"),
      run: (v) => send(`/bookings/${b.id}/delay`, "POST", v),
    });
  const answer = (b: any, q: any, approve: boolean) =>
    ask({
      title: approve ? t("Record the customer's approval", "تسجيل موافقة العميل") : t("Record the customer's refusal", "تسجيل رفض العميل"),
      text: t("Only after the customer told you clearly.", "فقط بعد رد واضح من العميل."),
      fields: [{ ...consent, name: "consentNote" }],
      submit: t("Save the answer", "حفظ الرد"),
      run: (v) => send(`/bookings/${b.id}/work-quotes/${q.id}/respond`, "POST", { ...v, approve }),
    });

  const open = (rows?: { status: string }[]) => (rows ?? []).filter((r) => !CLOSED.includes(r.status)).length;

  return (
    <Page title={t("Service requests", "طلبات الخدمات")} text={t("Follow every request and step in when a partner does not reply.", "تابع كل طلب وتدخل عندما لا يرد الشريك.")}>
      <Tabs
        value={view}
        onChange={(v) => setTab(v === "bookings" ? null : v, { id: null, show: null })}
        items={[
          ["bookings", t("Bookings", "الحجوزات"), open(bookings.data?.items)],
          ["roadside", t("Roadside", "على الطريق"), open(roadside.data?.items)],
          ["products", t("Product requests", "طلبات المنتجات"), open(products.data?.items)],
          ["accidents", t("Accident reports", "بلاغات الحوادث"), accidents.data?.items.length],
          ["issues", t("Issues", "المشكلات"), (issues.data?.items ?? []).filter((x) => ["SUBMITTED", "IN_REVIEW"].includes(x.status)).length],
          ["feedback", t("Feedback", "التقييمات")],
        ]}
      />
      {view === "issues" ? (
        <Issues />
      ) : view === "feedback" ? (
        <Feedback />
      ) : (
      <Load from={source}>
        {({ items }: { items: any[] }) => {
          const modes: [string, string, (r: any) => boolean][] =
            view === "bookings"
              ? [
                  ["", t("Open", "المفتوحة"), (r) => !CLOSED.includes(r.status)],
                  ["instant", t("Instant booking", "حجز فوري"), (r) => r.mode === "INSTANT"],
                  ["request", t("Request to confirm", "طلب للتأكيد"), (r) => r.mode !== "INSTANT"],
                  ["past", t("Past", "السابقة"), (r) => CLOSED.includes(r.status)],
                ]
              : view === "roadside"
                ? [
                    ["", t("Open", "المفتوحة"), (r) => !CLOSED.includes(r.status)],
                    ["reply", t("Needs response", "تحتاج رد"), (r) => ["QUOTE_REQUESTED", "SUBMITTED"].includes(r.status)],
                    ["quote", t("Awaiting customer", "في انتظار العميل"), (r) => r.status === "QUOTED"],
                    ["active", t("Active", "جارية"), (r) => ["ACCEPTED", "ASSIGNED", "ON_THE_WAY", "ARRIVED"].includes(r.status)],
                    ["past", t("Past", "السابقة"), (r) => CLOSED.includes(r.status)],
                  ]
                : view === "products"
                  ? [
                      ["", t("Open", "المفتوحة"), (r) => !CLOSED.includes(r.status)],
                      ["route", t("No partner yet", "بدون شريك"), (r) => !r.partner],
                      ["past", t("Past", "السابقة"), (r) => CLOSED.includes(r.status)],
                    ]
                  : [];
          const rule = modes.find(([k]) => k === (filter ?? ""))?.[2];
          const rows = rule ? items.filter(rule) : items;
          const r = items.find((x) => x.id === id);
          // The same car, partner, service and day twice is worth a look. Nothing is removed by itself.
          const same = (x: any) => (view === "bookings" && !CLOSED.includes(x.status) ? [x.vehicleId, x.partnerId, x.serviceId, x.preferredDate].join() : null);
          const twice = (x: any) => same(x) !== null && items.filter((y) => same(y) === same(x)).length > 1;
          const chip = (x: any) => (
            <span className="inline-flex flex-wrap gap-1.5">
              <Chip tone={state(kind, x.status).tone}>{state(kind, x.status).label}</Chip>
              {twice(x) && <Chip tone="bad">{t("Asked twice?", "مكرر؟")}</Chip>}
            </span>
          );
          const what = (x: any) =>
            view === "bookings" ? pick(x.service.name, x.service.nameAr) : view === "roadside" ? pick(x.label, x.labelAr) : view === "products" ? x.itemName : t("Accident report", "بلاغ حادث");
          const people = r && [
            [t("Customer", "العميل"), r.customer?.name],
            [t("Customer phone", "هاتف العميل"), r.customer?.phone && <a href={`tel:${r.customer.phone}`} className="text-gold hover:underline">{ltr(r.customer.phone)}</a>],
            [t("Vehicle", "السيارة"), r.vehicle && `${carName(r.vehicle)} · ${ltr(r.vehicle.sterzoId)}`],
            [t("Partner", "الشريك"), r.partner && pick(r.partner.businessName, r.partner.businessNameAr)],
            [t("Partner phone", "هاتف الشريك"), r.partner?.phone && <a href={`tel:${r.partner.phone}`} className="text-gold hover:underline">{ltr(r.partner.phone)}</a>],
          ];
          return (
            <Split
              panel={
                r ? (
                  <Panel title={what(r)} text={ltr(r.reference)} onClose={() => setId(null)}>
                    {view !== "accidents" && chip(r)}
                    <Facts rows={people as any} />
                    {view === "bookings" && (
                      <>
                        <Facts
                          rows={[
                            [t("Section", "القسم"), category(r.service.category)],
                            [t("Branch", "الفرع"), r.branch && pick(r.branch.name, r.branch.nameAr)],
                            [t("Asked for", "الموعد المطلوب"), `${date(r.preferredDate)} ${ltr(r.preferredTime)}`],
                            [t("Proposed", "الموعد المقترح"), r.suggestedDate && `${date(r.suggestedDate)} ${ltr(r.suggestedTime)}`],
                            [t("Price", "السعر"), egp(r.finalAmountEgp ?? r.proposedPriceEgp ?? r.priceEgp)],
                            [t("Delay", "تأخير"), r.delayMinutes && t(`${r.delayMinutes} min · ${r.delayNote}`, `${r.delayMinutes} دقيقة · ${r.delayNote}`)],
                            [t("Before the visit", "قبل الموعد"), r.preparation],
                            [t("Customer note", "ملاحظة العميل"), r.notes],
                          ]}
                        />
                        <WorkQuotes
                          items={r.workQuotes}
                          action={(q) =>
                            q.status === "PENDING" && (
                              <span className="flex flex-wrap gap-4">
                                <Button look="text" onClick={() => answer(r, q, true)}>{t("Customer approved by phone", "العميل وافق بالتليفون")}</Button>
                                <Button look="text" onClick={() => answer(r, q, false)}>{t("Customer declined", "العميل رفض")}</Button>
                              </span>
                            )
                          }
                        />
                        {r.statusHistory?.length > 0 && (
                          <div>
                            <h3 className="mb-2 text-sm font-semibold">{t("History", "السجل")}</h3>
                            <ul className="space-y-2 text-sm">
                              {r.statusHistory.map((h: any) => (
                                <li key={h.id} className="flex justify-between gap-3">
                                  <span>
                                    {state("booking", h.newStatus).label}
                                    {h.reason && <span className="block text-xs text-soft">{h.reason}</span>}
                                  </span>
                                  <span className="whitespace-nowrap text-xs text-faint">{dateTime(h.createdAt)}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        <Actions>
                          {(STEPS[r.status] ?? []).map((to, i) => (
                            <Button key={to} look={to === "CANCELLED" ? "bad" : i === 0 ? "gold" : "line"} onClick={() => step(r, to)}>
                              {bookingWords[to]}
                            </Button>
                          ))}
                          {["PENDING_PARTNER_CONFIRMATION", "PROPOSED", "RESCHEDULE_REQUESTED", "CONFIRMED"].includes(r.status) && <Button look="line" onClick={() => propose(r)}>{r.status === "CONFIRMED" ? t("Move to another time", "نقل لموعد آخر") : t("Propose a time", "اقتراح موعد")}</Button>}
                          {["CONFIRMED", "CHECKED_IN", "IN_PROGRESS"].includes(r.status) && <Button look="line" onClick={() => delay(r)}>{t("Report a delay", "إبلاغ عن تأخير")}</Button>}
                        </Actions>
                      </>
                    )}
                    {view === "roadside" && (
                      <>
                        <Facts
                          rows={[
                            [t("Location", "الموقع"), r.addressText],
                            [t("Destination", "الوجهة"), r.destinationText],
                            [t("Price", "السعر"), egp(r.finalAmountEgp ?? r.priceEgp ?? r.quoteEgp)],
                            [t("Driver", "السائق"), [r.driverName, ltr(r.driverPhone)].filter(Boolean).join(" · ")],
                            [t("Unit", "السيارة المساعدة"), r.unitPlate],
                            [t("Asked", "وقت الطلب"), dateTime(r.createdAt)],
                            [t("On the way", "تحرك"), dateTime(r.onTheWayAt)],
                            [t("Arrived", "وصل"), dateTime(r.arrivedAt)],
                            [t("Completed", "اكتمل"), dateTime(r.completedAt)],
                            [t("Note", "ملاحظة"), r.notes],
                          ]}
                        />
                        {r.latitude != null && (
                          <a href={`https://www.google.com/maps?q=${r.latitude},${r.longitude}`} target="_blank" rel="noreferrer" className="text-sm font-semibold text-gold hover:underline">
                            {t("Open location on the map", "فتح الموقع على الخريطة")}
                          </a>
                        )}
                        {r.isOpen && (
                          <Button
                            look="bad"
                            className="w-full"
                            onClick={() =>
                              ask({
                                title: t("Cancel this roadside request?", "إلغاء طلب المساعدة؟"),
                                text: t("The customer, the provider and the driver link stop now. Call the customer first.", "سيتوقف الطلب لدى العميل ومقدم الخدمة ورابط السائق الآن. اتصل بالعميل أولًا."),
                                submit: t("Cancel request", "إلغاء الطلب"),
                                danger: true,
                                run: () => send(`/roadside/${r.id}/cancel`, "POST"),
                              })
                            }
                          >
                            {t("Cancel request", "إلغاء الطلب")}
                          </Button>
                        )}
                      </>
                    )}
                    {view === "products" && (
                      <>
                        <Facts
                          rows={[
                            [t("Quote", "عرض السعر"), r.quoteEgp && egp(r.quoteEgp)],
                            [t("Fits this vehicle", "متوافق مع السيارة"), r.compatibilityConfirmed && t("Confirmed by the partner", "أكده الشريك")],
                            [t("Installation", "التركيب"), r.wantsInstallation && t("Requested", "مطلوب")],
                            [t("Customer note", "ملاحظة العميل"), r.note],
                            [t("Partner note", "ملاحظة الشريك"), r.responseNote],
                            [t("Asked", "وقت الطلب"), dateTime(r.createdAt)],
                          ]}
                        />
                        <Photos urls={[r.photoUrl]} />
                        <Actions>
                          {r.status === "REQUESTED" && (
                            <Button
                              disabled={!partners.data}
                              onClick={() =>
                                ask({
                                  title: t("Send to a partner", "توجيه إلى شريك"),
                                  fields: [
                                    {
                                      name: "partnerId",
                                      label: t("Partner", "الشريك"),
                                      type: "select",
                                      required: true,
                                      value: r.partner?.id,
                                      options: (partners.data?.items ?? [])
                                        .filter((p) => p.status === "ACTIVE" && p.category !== "ROADSIDE")
                                        .sort((a, b) => Number(b.category === "PARTS_DESK") - Number(a.category === "PARTS_DESK"))
                                        .map((p) => [p.id, `${p.businessName} · ${category(p.category)}`]),
                                    },
                                  ],
                                  submit: t("Send request", "إرسال الطلب"),
                                  done: t("Sent to the partner.", "تم الإرسال إلى الشريك."),
                                  run: (b) => send(`/admin/product-requests/${r.id}/assign`, "POST", b),
                                })
                              }
                            >
                              {r.partner ? t("Send to another partner", "توجيه إلى شريك آخر") : t("Send to a partner", "توجيه إلى شريك")}
                            </Button>
                          )}
                          {!CLOSED.includes(r.status) && (
                            <Button
                              look="bad"
                              onClick={() =>
                                ask({
                                  title: t("Cancel this request?", "إلغاء هذا الطلب؟"),
                                  text: t("The customer is told now.", "سيصل إشعار للعميل الآن."),
                                  submit: t("Cancel request", "إلغاء الطلب"),
                                  danger: true,
                                  run: () => send(`/product-requests/${r.id}/status`, "PATCH", { status: "CANCELLED" }),
                                })
                              }
                            >
                              {t("Cancel request", "إلغاء الطلب")}
                            </Button>
                          )}
                        </Actions>
                      </>
                    )}
                    {view === "accidents" && (
                      <>
                        <Facts
                          rows={[
                            [t("Happened", "وقت الحادث"), dateTime(r.occurredAt)],
                            [t("Place", "المكان"), r.addressText],
                            [t("What happened", "ما حدث"), r.notes],
                            [t("Other party", "الطرف الآخر"), r.otherParty],
                          ]}
                        />
                        <Photos urls={r.photos} />
                      </>
                    )}
                    {r.vehicleId && (
                      <Link href={`/vehicles?id=${r.vehicleId}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-gold hover:underline">
                        {t("Open vehicle", "فتح السيارة")}
                      </Link>
                    )}
                  </Panel>
                ) : null
              }
            >
              <List
                key={view}
                rows={rows}
                selected={id}
                onSelect={setId}
                search={(x) => `${x.reference} ${what(x)} ${x.customer?.name ?? ""} ${x.vehicle?.make} ${x.vehicle?.model} ${x.vehicle?.sterzoId} ${x.partner?.businessName ?? ""}`}
                filter={
                  modes.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {modes.map(([key, label]) => (
                        <button
                          key={key}
                          aria-pressed={(filter ?? "") === key}
                          onClick={() => setFilter(key || null)}
                          className={`min-h-10 rounded-full border px-3.5 text-sm ${(filter ?? "") === key ? "border-gold bg-gold/10 text-gold" : "border-line text-soft hover:text-ink"}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )
                }
                empty={t("Nothing here.", "لا يوجد شيء هنا.")}
                columns={[
                  { head: t("Request", "الطلب"), cell: what },
                  { head: t("Customer", "العميل"), cell: (x) => x.customer?.name },
                  { head: t("Vehicle", "السيارة"), cell: (x) => carName(x.vehicle) },
                  ...(view === "accidents"
                    ? [{ head: t("Happened", "وقت الحادث"), cell: (x: any) => dateTime(x.occurredAt) }]
                    : [
                        { head: t("Partner", "الشريك"), cell: (x: any) => (x.partner ? pick(x.partner.businessName, x.partner.businessNameAr) : t("No partner yet", "بدون شريك")) },
                        { head: t("When", "الموعد"), cell: (x: any) => (x.preferredDate ? `${date(x.preferredDate)} ${ltr(x.preferredTime)}` : dateTime(x.createdAt)) },
                        { head: t("Status", "الحالة"), cell: chip },
                      ]),
                ]}
              />
            </Split>
          );
        }}
      </Load>
      )}
      {dialog}
    </Page>
  );
}
