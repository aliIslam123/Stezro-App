"use client";

import Link from "next/link";
import { carName, ltr, useData, useParam, useUi } from "@/ui/core";
import { Actions, Button, Chip, Facts, List, Load, Note, Page, Panel, send, Split, Tabs, useAsk, type Field, type Tone } from "@/ui/kit";

type Case = {
  id: string;
  reference: string;
  type: string;
  status: string;
  contactName: string;
  contactPhone: string | null;
  customerId: string | null;
  vehicleId: string | null;
  vehicleLabel: string | null;
  amountEgp: number | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  vehicle: { id: string; sterzoId: string; make: string; model: string; year: number } | null;
  customer: { user: { name: string } } | null;
};
const DONE = ["CLOSED", "HANDED_OVER"];

export default function TransactionsPage() {
  const { t, date, egp } = useUi();
  const [tab, setTab] = useParam("tab");
  const [id, setId] = useParam("id");
  const cases = useData<{ items: Case[] }>("/admin/cases");
  const vehicles = useData<{ items: any[] }>("/admin/vehicles", 120);
  const customers = useData<{ items: any[] }>("/admin/customers", 120);
  const [dialog, ask] = useAsk();
  const view = tab ?? "open";

  const types: [string, string][] = [
    ["PURCHASE", t("Purchase", "شراء")],
    ["SELL", t("Sell", "بيع")],
    ["TRADE_IN", t("Trade-in", "استبدال")],
    ["RESERVATION", t("Reservation", "حجز سيارة")],
    ["ENQUIRY", t("Enquiry", "استفسار")],
  ];
  const type = (x: string) => types.find(([k]) => k === x)?.[1] ?? x;
  const statuses: Record<string, [string, Tone]> = {
    NEW: [t("New", "جديدة"), "wait"],
    IN_REVIEW: [t("In review", "قيد الدراسة"), "wait"],
    OFFER: [t("Offer made", "تم تقديم عرض"), "wait"],
    RESERVED: [t("Reserved", "محجوزة"), "good"],
    HANDED_OVER: [t("Handed over", "تم التسليم"), "good"],
    CLOSED: [t("Closed", "مغلقة"), "calm"],
  };
  const chip = (x: string) => <Chip tone={statuses[x]?.[1] ?? "calm"}>{statuses[x]?.[0] ?? x}</Chip>;

  const fields = (c?: Case): Field[] => [
    ...(c ? [] : [{ name: "type", label: t("Kind", "النوع"), type: "select", options: types, required: true } as Field]),
    { name: "contactName", label: t("Name", "الاسم"), value: c?.contactName, required: true, half: true },
    { name: "contactPhone", label: t("Phone", "الهاتف"), value: c?.contactPhone, latin: true, half: true },
    {
      name: "customerId",
      label: t("Customer account", "حساب العميل"),
      type: "select",
      clears: true,
      value: c?.customerId ?? "",
      options: [["", t("No account yet", "لا يوجد حساب بعد")], ...(customers.data?.items ?? []).map((x) => [x.id, `${x.user.name} · ${x.user.username ?? ""}`] as [string, string])],
    },
    {
      name: "vehicleId",
      label: t("Sterzo vehicle", "سيارة من ستيرزو"),
      type: "select",
      clears: true,
      value: c?.vehicleId ?? "",
      options: [["", t("Not linked", "غير مرتبطة")], ...(vehicles.data?.items ?? []).map((v) => [v.id, `${v.make} ${v.model} · ${v.sterzoId}`] as [string, string])],
    },
    { name: "vehicleLabel", label: t("Or describe the vehicle", "أو اكتب وصف السيارة"), value: c?.vehicleLabel, blank: Boolean(c) },
    { name: "amountEgp", label: t("Amount (EGP)", "المبلغ (جنيه)"), type: "number", value: c?.amountEgp, clears: true },
    { name: "notes", label: t("Notes", "ملاحظات"), type: "textarea", value: c?.notes, blank: Boolean(c) },
  ];

  const move = (c: Case, status: string, title: string, text?: string, danger = false) =>
    ask({ title, text, submit: title, danger, done: t("Case updated.", "تم تحديث الحالة."), run: () => send(`/admin/cases/${c.id}`, "PATCH", { status }) });

  return (
    <Page
      title={t("Transactions", "البيع والشراء")}
      text={t("Purchases, sales, trade-ins and reservations, from first contact to Signature Handover.", "الشراء والبيع والاستبدال والحجز، من أول تواصل حتى التسليم الرسمي.")}
      action={
        <Button
          disabled={!vehicles.data || !customers.data}
          onClick={() => ask({ title: t("New case", "حالة جديدة"), fields: fields(), submit: t("Create case", "إنشاء الحالة"), done: t("Case created.", "تم إنشاء الحالة."), run: (b) => send("/admin/cases", "POST", b) })}
        >
          {t("New case", "حالة جديدة")}
        </Button>
      }
    >
      <Load from={cases}>
        {({ items }) => {
          const open = items.filter((c) => !DONE.includes(c.status));
          const rows = view === "open" ? open : view === "done" ? items.filter((c) => DONE.includes(c.status)) : open.filter((c) => c.type === view);
          const c = items.find((x) => x.id === id);
          const ready = c && ["PURCHASE", "RESERVATION"].includes(c.type) && c.vehicleId && c.customerId;
          return (
            <>
              <Tabs
                value={view}
                onChange={(v) => setTab(v === "open" ? null : v, { id: null })}
                items={[["open", t("Open", "المفتوحة"), open.length], ...types.map(([k, label]) => [k, label, open.filter((x) => x.type === k).length] as [string, string, number]), ["done", t("Finished", "المنتهية")]]}
              />
              <Split
                panel={
                  c && (
                    <Panel title={c.contactName} text={`${type(c.type)} · ${ltr(c.reference)}`} onClose={() => setId(null)}>
                      {chip(c.status)}
                      <Facts
                        rows={[
                          [t("Vehicle", "السيارة"), c.vehicle ? <Link href={`/vehicles?id=${c.vehicle.id}`} className="text-gold hover:underline">{carName(c.vehicle)} · {ltr(c.vehicle.sterzoId)}</Link> : c.vehicleLabel],
                          [t("Customer account", "حساب العميل"), c.customer?.user.name ?? t("Not linked", "غير مرتبط")],
                          [t("Phone", "الهاتف"), c.contactPhone && <a href={`tel:${c.contactPhone}`} className="text-gold hover:underline">{ltr(c.contactPhone)}</a>],
                          [t("Amount", "المبلغ"), c.amountEgp && egp(c.amountEgp)],
                          [t("Notes", "ملاحظات"), c.notes],
                          [t("Opened", "بدأت في"), date(c.createdAt)],
                          [t("Last change", "آخر تحديث"), date(c.updatedAt)],
                        ]}
                      />
                      {!DONE.includes(c.status) && (
                        <Actions>
                          {ready ? (
                            <Button
                              onClick={() =>
                                ask({
                                  title: t("Complete Signature Handover", "إتمام التسليم الرسمي"),
                                  text: t(
                                    `${carName(c.vehicle)} moves to ${c.customer?.user.name}'s Garage and the First Chapter starts today.`,
                                    `ستنتقل ${carName(c.vehicle)} إلى جراج ${c.customer?.user.name} ويبدأ الفصل الأول اليوم.`
                                  ),
                                  submit: t("Complete handover", "إتمام التسليم"),
                                  done: t("Handover complete.", "تم التسليم."),
                                  run: () => send(`/admin/cases/${c.id}/handover`, "POST"),
                                })
                              }
                            >
                              {t("Complete Signature Handover", "إتمام التسليم الرسمي")}
                            </Button>
                          ) : (
                            ["PURCHASE", "RESERVATION"].includes(c.type) && <Note>{t("To hand over, link the vehicle and the customer account.", "لإتمام التسليم، اربط السيارة وحساب العميل.")}</Note>
                          )}
                          {c.status === "NEW" && <Button look="line" onClick={() => send(`/admin/cases/${c.id}`, "PATCH", { status: "IN_REVIEW" })}>{t("Start review", "بدء الدراسة")}</Button>}
                          {c.status === "IN_REVIEW" && <Button look="line" onClick={() => send(`/admin/cases/${c.id}`, "PATCH", { status: "OFFER" })}>{t("Offer made", "تم تقديم عرض")}</Button>}
                          {c.vehicleId && c.status !== "RESERVED" && ["PURCHASE", "RESERVATION"].includes(c.type) && (
                            <Button look="line" onClick={() => move(c, "RESERVED", t("Reserve vehicle", "حجز السيارة"), t("It is marked as reserved in the Collection.", "ستظهر السيارة كمحجوزة في المعروض."))}>
                              {t("Reserve vehicle", "حجز السيارة")}
                            </Button>
                          )}
                          <Button look="line" onClick={() => ask({ title: t("Edit case", "تعديل الحالة"), fields: fields(c), submit: t("Save", "حفظ"), done: t("Case saved.", "تم حفظ الحالة."), run: (b) => send(`/admin/cases/${c.id}`, "PATCH", b) })}>
                            {t("Edit case", "تعديل الحالة")}
                          </Button>
                          <Button look="bad" onClick={() => move(c, "CLOSED", t("Close case", "إغلاق الحالة"), t("A vehicle reserved for this case becomes available again.", "ستعود السيارة المحجوزة لهذه الحالة متاحة."), true)}>
                            {t("Close case", "إغلاق الحالة")}
                          </Button>
                        </Actions>
                      )}
                    </Panel>
                  )
                }
              >
                <List
                  key={view}
                  rows={rows}
                  selected={id}
                  onSelect={setId}
                  search={(x) => `${x.contactName} ${x.reference} ${x.contactPhone ?? ""} ${x.vehicleLabel ?? ""} ${x.vehicle ? `${x.vehicle.make} ${x.vehicle.model} ${x.vehicle.sterzoId}` : ""}`}
                  empty={t("No cases here.", "لا توجد حالات هنا.")}
                  columns={[
                    { head: t("Contact", "العميل"), cell: (x) => x.contactName },
                    { head: t("Kind", "النوع"), cell: (x) => type(x.type) },
                    { head: t("Vehicle", "السيارة"), cell: (x) => (x.vehicle ? carName(x.vehicle) : x.vehicleLabel) },
                    { head: t("Amount", "المبلغ"), cell: (x) => x.amountEgp && egp(x.amountEgp) },
                    { head: t("Status", "الحالة"), cell: (x) => chip(x.status) },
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
