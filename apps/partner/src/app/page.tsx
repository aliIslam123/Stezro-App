"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { useWork } from "@/config";
import { carName, ltr, useData, useUi } from "@/ui/core";
import { Button, Card, Chip, Dialog, Facts, Form, Load, Note, Page, send } from "@/ui/kit";
import { useStates } from "@/ui/states";

type Row = { id: string; href: string; title: string; about: string; when: string; chip: { label: string; tone: any } };

export default function TodayPage() {
  const { t, pick, date, dateTime, num, egp } = useUi();
  const { state } = useStates();
  const work = useWork();
  const overview = useData("/partner/overview");
  const bookings = useData<{ items: any[] }>("/bookings");
  const roadside = useData<{ items: any[] }>(work.roadside ? "/roadside" : null, 15);
  const products = useData<{ items: any[] }>(work.parts ? "/product-requests" : null);
  const [voucher, setVoucher] = useState(false);

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const bookingRow = (b: any): Row => ({
    id: b.id,
    href: `/requests?id=${b.id}`,
    title: pick(b.service.name, b.service.nameAr),
    about: `\u2068${b.customer.name}\u2069 · ${carName(b.vehicle)}`,
    when: `${date(b.preferredDate)} ${ltr(b.preferredTime)}`,
    chip: state("booking", b.status),
  });
  const roadsideRow = (r: any): Row => ({ id: r.id, href: `/roadside?id=${r.id}`, title: pick(r.label, r.labelAr), about: `\u2068${r.customer.name}\u2069 · ${carName(r.vehicle)}`, when: dateTime(r.createdAt), chip: state("roadside", r.status) });
  const productRow = (r: any): Row => ({ id: r.id, href: `/products?id=${r.id}`, title: r.itemName, about: `\u2068${r.customer.name}\u2069 · ${carName(r.vehicle)}`, when: dateTime(r.createdAt), chip: state("product", r.status) });

  const b = bookings.data?.items ?? [];
  const r = roadside.data?.items ?? [];
  const p = products.data?.items ?? [];
  const has = (...s: string[]) => (x: { status: string }) => s.includes(x.status);
  const sections: [string, string, Row[], string][] = [
    [
      t("Needs response", "تحتاج ردك"),
      t("Nobody is waiting for you.", "لا أحد ينتظر ردك."),
      [...r.filter(has("QUOTE_REQUESTED", "SUBMITTED")).map(roadsideRow), ...b.filter(has("PENDING_PARTNER_CONFIRMATION", "RESCHEDULE_REQUESTED")).map(bookingRow), ...p.filter(has("REQUESTED", "ACCEPTED")).map(productRow)],
      work.workshop ? "/requests" : "/roadside",
    ],
    ...(work.roadside ? ([[t("Roadside now", "على الطريق الآن"), t("No active jobs.", "لا توجد مهام جارية."), r.filter(has("ACCEPTED", "ASSIGNED", "ON_THE_WAY", "ARRIVED")).map(roadsideRow), "/roadside"]] as [string, string, Row[], string][]) : []),
    ...(work.workshop
      ? ([
          [t("Today's appointments", "مواعيد اليوم"), t("No appointments today.", "لا توجد مواعيد اليوم."), b.filter((x) => has("CONFIRMED", "CHECKED_IN")(x) && (x.preferredDate ?? "").slice(0, 10) === today).map(bookingRow), "/requests?show=confirmed"],
          [t("In progress", "جارٍ العمل عليها"), t("No cars being worked on.", "لا توجد سيارات قيد العمل."), b.filter(has("IN_PROGRESS")).map(bookingRow), "/requests?show=active"],
        ] as [string, string, Row[], string][])
      : []),
  ];

  return (
    <Page title={t("Today", "اليوم")} text={date(new Date())} action={<Button look="line" onClick={() => setVoucher(true)}>{t("Use a customer voucher", "استخدام قسيمة عميل")}</Button>}>
      <Load from={work.workshop ? bookings : roadside}>
        {() => (
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px] xl:items-start">
            <div className="grid gap-4">
              {sections.map(([title, empty, rows, href]) => (
                <Card key={title}>
                  <Link href={href} className="flex min-h-12 items-center gap-2 border-b border-line px-4 hover:bg-gold/5">
                    <h2 className="font-semibold">{title}</h2>
                    <span className={rows.length ? "text-sm font-semibold text-gold" : "text-sm text-faint"}>{rows.length}</span>
                  </Link>
                  {rows.length === 0 ? (
                    <p className="px-4 py-5 text-sm text-faint">{empty}</p>
                  ) : (
                    <ul>
                      {rows.slice(0, 8).map((x) => (
                        <li key={x.id} className="border-t border-line first:border-0">
                          <Link href={x.href} className="flex items-center gap-3 px-4 py-3.5 hover:bg-gold/5">
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-semibold">{x.title}</span>
                              <span className="block text-sm text-soft">{x.about}</span>
                              <span className="block text-xs text-faint">{x.when}</span>
                            </span>
                            <Chip tone={x.chip.tone}>{x.chip.label}</Chip>
                            <ChevronRight className="h-4 w-4 shrink-0 text-gold rtl:rotate-180" aria-hidden />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              ))}
            </div>
            {overview.data && work.workshop && (
              <Card className="p-5">
                <h2 className="font-semibold">{t("This month", "هذا الشهر")}</h2>
                <Facts
                  rows={[
                    [t("Bookings completed", "حجوزات مكتملة"), num(overview.data.monthCompleted)],
                    [t("Value of that work", "قيمة هذه الأعمال"), egp(overview.data.monthAmountEgp)],
                  ]}
                />
              </Card>
            )}
          </div>
        )}
      </Load>
      {voucher && <Voucher onClose={() => setVoucher(false)} />}
    </Page>
  );
}

/** Check first, then use: a code works once. */
function Voucher({ onClose }: { onClose: () => void }) {
  const { t, pick, date, egp, toast } = useUi();
  const [found, setFound] = useState<any>(null);
  return (
    <Dialog title={t("Customer voucher", "قسيمة عميل")} text={t("Ask the customer for the code in their app.", "اطلب من العميل الكود الموجود في التطبيق.")} onClose={onClose}>
      {!found ? (
        <Form
          fields={[{ name: "code", label: t("Code", "الكود"), required: true, latin: true }]}
          submit={t("Check code", "التحقق من الكود")}
          onSubmit={async (v) => setFound(await send("/partner/vouchers/check", "POST", v))}
        />
      ) : (
        <div className="space-y-4">
          <Facts
            rows={[
              [t("Reward", "المكافأة"), pick(found.name, found.nameAr)],
              [t("Customer", "العميل"), found.customerName],
              [t("Sterzo pays you back", "تسترده من ستيرزو"), found.valueEgp && egp(found.valueEgp)],
              [t("Valid until", "صالحة حتى"), date(found.expiresAt)],
            ]}
          />
          <Note>{t("Use it only when you give the service. It cannot be undone.", "استخدمها عند تقديم الخدمة فقط. لا يمكن التراجع.")}</Note>
          <Button
            className="w-full"
            onClick={async () => {
              await send("/partner/vouchers/use", "POST", { code: found.code });
              toast(t("Voucher used.", "تم استخدام القسيمة."));
              onClose();
            }}
          >
            {t("Use voucher now", "استخدام القسيمة الآن")}
          </Button>
        </div>
      )}
    </Dialog>
  );
}
