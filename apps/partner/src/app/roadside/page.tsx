"use client";

import { useState } from "react";
import { useCompletion } from "@/completion";
import { APP } from "@/config";
import { carName, ltr, useData, useParam, useUi } from "@/ui/core";
import { Actions, Button, Chip, Dialog, Facts, List, Load, Note, Page, Panel, send, Split, Tabs, useAsk } from "@/ui/kit";
import { useStates } from "@/ui/states";

const GROUPS: Record<string, string[]> = {
  reply: ["QUOTE_REQUESTED", "SUBMITTED"],
  customer: ["QUOTED"],
  assign: ["ACCEPTED"],
  active: ["ASSIGNED", "ON_THE_WAY", "ARRIVED"],
  past: ["COMPLETED", "CANCELLED", "REJECTED"],
};

const mapLink = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;

export default function RoadsidePage() {
  const { t, pick, dateTime, egp } = useUi();
  const { state } = useStates();
  const [show, setShow] = useParam("show");
  const [id, setId] = useParam("id");
  const requests = useData<{ items: any[] }>("/roadside", 10);
  const [dialog, ask] = useAsk();
  const completion = useCompletion();
  const [link, setLink] = useState<{ url: string; name: string; phone: string; hours: number } | null>(null);

  const eta = { name: "etaMinutes", label: t("Arrives in about (minutes)", "الوصول خلال (دقيقة)"), type: "number" as const, hint: t("Your own estimate. The customer sees it.", "تقديرك أنت. سيراه العميل.") };
  const assign = (r: any) =>
    ask({
      title: r.status === "ACCEPTED" ? t("Assign a driver", "تعيين سائق") : t("Change the driver", "تغيير السائق"),
      text: r.status === "ACCEPTED" ? t("You get a link to send to the driver.", "ستحصل على رابط ترسله للسائق.") : t("The old job link stops working.", "سيتوقف رابط المهمة القديم."),
      fields: [
        { name: "driverName", label: t("Driver name", "اسم السائق"), required: true, value: r.driverName },
        { name: "driverPhone", label: t("Driver phone", "هاتف السائق"), required: true, latin: true, value: r.driverPhone },
        { name: "unitPlate", label: t("Truck plate", "رقم سيارة المساعدة"), value: r.unitPlate },
        { ...eta, value: r.etaMinutes },
      ],
      submit: t("Assign and create link", "تعيين وإنشاء الرابط"),
      run: async (v) => {
        const res = await send(`/roadside/${r.id}/assign`, "POST", v);
        setLink({ url: `${window.location.origin}${APP.basePath}/job#${res.driverToken}`, name: v.driverName, phone: v.driverPhone, hours: res.expiresInHours });
      },
    });

  return (
    <Page title={t("Roadside", "المساعدة على الطريق")} text={t("Reply fast. The customer is waiting on the road.", "قم بالرد سريعًا. العميل ينتظر على الطريق.")}>
      <Load from={requests}>
        {({ items }) => {
          const count = (k: string) => items.filter((r) => GROUPS[k].includes(r.status)).length;
          const chosen = show ?? "reply";
          const r = items.find((x) => x.id === id);
          return (
            <>
              <Tabs
                value={chosen}
                onChange={(v) => setShow(v === "reply" ? null : v, { id: null })}
                items={[
                  ["reply", t("Needs response", "تحتاج ردك"), count("reply")],
                  ["customer", t("Awaiting quote approval", "في انتظار موافقة العميل"), count("customer")],
                  ["assign", t("Ready to assign", "جاهزة لتعيين سائق"), count("assign")],
                  ["active", t("Active", "جارية"), count("active")],
                  ["past", t("Past", "السابقة")],
                ]}
              />
              <Split
                panel={
                  r && (
                    <Panel title={pick(r.label, r.labelAr)} text={ltr(r.reference)} onClose={() => setId(null)}>
                      <Chip tone={state("roadside", r.status).tone}>{state("roadside", r.status).label}</Chip>
                      <Facts
                        rows={[
                          [t("Customer", "العميل"), r.customer.name],
                          [t("Phone", "الهاتف"), r.customer.phone && <a href={`tel:${r.customer.phone}`} className="text-gold hover:underline">{ltr(r.customer.phone)}</a>],
                          [t("Vehicle", "السيارة"), [carName(r.vehicle), r.vehicle.color].filter(Boolean).join(" · ")],
                          [t("Plate", "رقم اللوحة"), r.vehicle.plateNumber],
                          [t("Pickup", "مكان السيارة"), r.latitude != null ? <a href={mapLink(r.latitude, r.longitude)} target="_blank" rel="noreferrer" className="text-gold hover:underline">{r.addressText || t("Open on the map", "فتح على الخريطة")}</a> : r.addressText],
                          [t("Destination", "الوجهة"), r.destinationLatitude != null ? <a href={mapLink(r.destinationLatitude, r.destinationLongitude)} target="_blank" rel="noreferrer" className="text-gold hover:underline">{r.destinationText || t("Open on the map", "فتح على الخريطة")}</a> : r.destinationText],
                          [t("Customer note", "ملاحظة العميل"), r.notes],
                          [t("Price", "السعر"), egp(r.finalAmountEgp ?? r.priceEgp ?? r.quoteEgp)],
                          [t("Driver", "السائق"), [r.driverName, ltr(r.driverPhone), r.unitPlate].filter(Boolean).join(" · ")],
                          [t("Asked", "وقت الطلب"), dateTime(r.createdAt)],
                          [t("On the way", "تحرك"), dateTime(r.onTheWayAt)],
                          [t("Arrived", "وصل"), dateTime(r.arrivedAt)],
                          [t("Completed", "اكتمل"), dateTime(r.completedAt)],
                        ]}
                      />
                      {r.driverLocation && (
                        <a href={mapLink(r.driverLocation.latitude, r.driverLocation.longitude)} target="_blank" rel="noreferrer" className="block text-sm font-semibold text-gold hover:underline">
                          {t(`Driver location, updated ${dateTime(r.driverLocation.updatedAt)}`, `موقع السائق، آخر تحديث ${dateTime(r.driverLocation.updatedAt)}`)}
                        </a>
                      )}
                      <Actions>
                        {r.status === "SUBMITTED" && <Button onClick={() => ask({ title: t("Accept this job?", "قبول المهمة؟"), text: `${pick(r.label, r.labelAr)} · ${egp(r.priceEgp)}`, fields: [eta], submit: t("Accept job", "قبول المهمة"), run: (v) => send(`/roadside/${r.id}/accept`, "POST", v) })}>{t("Accept job", "قبول المهمة")}</Button>}
                        {["QUOTE_REQUESTED", "QUOTED"].includes(r.status) && (
                          <Button
                            look={r.status === "QUOTED" ? "line" : "gold"}
                            onClick={() =>
                              ask({
                                title: t("Send a quote", "إرسال عرض سعر"),
                                fields: [
                                  { name: "amountEgp", label: t("Full price (EGP)", "السعر الكامل (جنيه)"), type: "number", required: true, value: r.quoteEgp },
                                  eta,
                                  { name: "note", label: t("What it includes", "ما يشمله السعر"), value: r.quoteNote },
                                ],
                                submit: t("Send quote", "إرسال العرض"),
                                done: t("Quote sent.", "تم إرسال العرض."),
                                run: (v) => send(`/roadside/${r.id}/quote`, "POST", v),
                              })
                            }
                          >
                            {r.status === "QUOTED" ? t("Change the quote", "تعديل العرض") : t("Send a quote", "إرسال عرض سعر")}
                          </Button>
                        )}
                        {r.status === "ACCEPTED" && <Button onClick={() => assign(r)}>{t("Assign a driver", "تعيين سائق")}</Button>}
                        {GROUPS.active.includes(r.status) && (
                          <>
                            {r.status === "ARRIVED" && <Button onClick={() => ask(completion(`/roadside/${r.id}/complete`, { agreed: r.priceEgp, workshop: false }))}>{t("Complete service", "إنهاء الخدمة")}</Button>}
                            <Button look="line" onClick={() => assign(r)}>{t("Change driver or make a new link", "تغيير السائق أو رابط جديد")}</Button>
                          </>
                        )}
                        {["QUOTE_REQUESTED", "QUOTED", "SUBMITTED"].includes(r.status) && (
                          <Button
                            look="bad"
                            onClick={() =>
                              ask({ title: t("Decline this job?", "الاعتذار عن المهمة؟"), text: t("The customer is told now so they can choose someone else.", "سيصل إشعار للعميل الآن ليختار مقدم خدمة آخر."), submit: t("Decline job", "الاعتذار"), danger: true, run: () => send(`/roadside/${r.id}/decline`, "POST") })
                            }
                          >
                            {t("Decline job", "الاعتذار عن المهمة")}
                          </Button>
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
                  search={(x) => `${x.reference} ${x.customer.name} ${x.vehicle.make} ${x.vehicle.model} ${x.vehicle.plateNumber ?? ""}`}
                  empty={chosen === "reply" ? t("No one is waiting.", "لا أحد في الانتظار.") : t("Nothing here.", "لا يوجد شيء هنا.")}
                  columns={[
                    { head: t("Help needed", "المساعدة"), cell: (x) => pick(x.label, x.labelAr) },
                    { head: t("Customer", "العميل"), cell: (x) => x.customer.name },
                    { head: t("Vehicle", "السيارة"), cell: (x) => carName(x.vehicle) },
                    { head: t("Asked", "وقت الطلب"), cell: (x) => dateTime(x.createdAt) },
                    { head: t("Status", "الحالة"), cell: (x) => <Chip tone={state("roadside", x.status).tone}>{state("roadside", x.status).label}</Chip> },
                  ]}
                />
              </Split>
            </>
          );
        }}
      </Load>
      {dialog}
      {link && <JobLink link={link} onClose={() => setLink(null)} />}
    </Page>
  );
}

function JobLink({ link, onClose }: { link: { url: string; name: string; phone: string; hours: number }; onClose: () => void }) {
  const { t, toast } = useUi();
  // Egyptian numbers are typed as 01… and WhatsApp needs the country code.
  const phone = link.phone.replace(/\D/g, "").replace(/^0(?=1)/, "20");
  const text = t(`Sterzo job for ${link.name}: ${link.url}`, `مهمة ستيرزو لـ ${link.name}: ${link.url}`);
  return (
    <Dialog title={t("Job link for the driver", "رابط المهمة للسائق")} text={t(`Works for this job only, for ${link.hours} hours. No sign-in needed.`, `يعمل لهذه المهمة فقط ولمدة ${link.hours} ساعة. بدون تسجيل دخول.`)} onClose={onClose}>
      <div className="space-y-4">
        <p dir="ltr" className="break-all rounded-lg border border-line bg-field p-3 text-xs">{link.url}</p>
        <Note>{t("Send it now. It is shown only once.", "أرسله الآن. يظهر مرة واحدة فقط.")}</Note>
        <div className="grid gap-2">
          <a href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-gold px-4 text-sm font-semibold text-on-gold hover:opacity-90">
            {t("Send on WhatsApp", "إرسال عبر واتساب")}
          </a>
          <Button
            look="line"
            onClick={async () => {
              await navigator.clipboard.writeText(link.url);
              toast(t("Link copied.", "تم نسخ الرابط."));
            }}
          >
            {t("Copy link", "نسخ الرابط")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
