"use client";

import Link from "next/link";
import { carName, ltr, useData, useParam, useUi } from "@/ui/core";
import { Button, Chip, List, Load, Page, Photo, send, Tabs, useAsk } from "@/ui/kit";
import { useListing, useVehicleFields, type Vehicle } from "./fields";
import { VehicleWorkspace } from "./workspace";

export default function VehiclesPage() {
  const { t, km, egp } = useUi();
  const [id, setId] = useParam("id");
  const [tab, setTab] = useParam("tab");
  const vehicles = useData<{ items: Vehicle[] }>(id ? null : "/admin/vehicles");
  const { listing } = useListing();
  const fields = useVehicleFields();
  const [dialog, ask] = useAsk();

  if (id) return <VehicleWorkspace id={id} onBack={() => setId(null, { section: null })} />;

  const add = () =>
    ask({
      title: t("Add vehicle", "إضافة سيارة"),
      text: t("The vehicle starts without an owner. Link it to a customer from its page.", "تبدأ السيارة بدون مالك. اربطها بالعميل من صفحتها."),
      fields: fields(),
      submit: t("Add vehicle", "إضافة السيارة"),
      run: async (body) => {
        const created = await send("/admin/vehicles", "POST", body);
        setId(created.id);
      },
    });

  return (
    <Page
      title={t("Vehicles & Collection", "السيارات والمعروض")}
      text={t("Every documented vehicle, its owner and its place in the Collection.", "كل سيارة موثقة ومالكها ومكانها في المعروض.")}
      action={<Button onClick={add}>{t("Add vehicle", "إضافة سيارة")}</Button>}
    >
      <Load from={vehicles}>
        {({ items }) => {
          const inCollection = items.filter((v) => ["DRAFT", "AVAILABLE", "RESERVED"].includes(v.listingStatus));
          const archive = items.filter((v) => !v.owner && ["NONE", "SOLD"].includes(v.listingStatus));
          const rows = tab === "collection" ? inCollection : tab === "archive" ? archive : items;
          return (
            <>
              <Tabs
                value={tab ?? "all"}
                onChange={(v) => setTab(v === "all" ? null : v)}
                items={[
                  ["all", t("All vehicles", "كل السيارات")],
                  ["collection", t("Collection", "المعروض"), inCollection.length],
                  ["archive", t("Archive", "الأرشيف")],
                ]}
              />
                <List
                  rows={rows}
                  onSelect={setId}
                  search={(v) => `${v.make} ${v.model} ${v.year} ${v.sterzoId} ${v.vin} ${v.owner?.name ?? ""}`}
                  empty={t("No vehicles here yet.", "لا توجد سيارات هنا بعد.")}
                  columns={[
                    {
                      head: t("Vehicle", "السيارة"),
                      cell: (v) => (
                        <span className="flex items-center gap-3">
                          {v.heroUrl ? <Photo url={v.heroUrl} alt="" className="h-10 w-16 shrink-0 rounded-md" /> : <span className="h-10 w-16 shrink-0 rounded-md border border-line bg-side" />}
                          {carName(v)}
                        </span>
                      ),
                    },
                    { head: "STERZO ID", cell: (v) => ltr(v.sterzoId) },
                    { head: t("Owner", "المالك"), cell: (v) => v.owner?.name ?? <span className="text-faint">{t("No owner", "بدون مالك")}</span> },
                    { head: t("Mileage", "العداد"), cell: (v) => km(v.mileage) },
                    {
                      head: t("Collection", "المعروض"),
                      cell: (v) => {
                        const [label, tone] = listing(v.listingStatus);
                        return (
                          <span className="inline-flex flex-wrap items-center gap-2">
                            <Chip tone={tone}>{label}</Chip>
                            {v.listPriceEgp && v.listingStatus !== "SOLD" ? <span className="text-xs text-soft">{egp(v.listPriceEgp)}</span> : null}
                          </span>
                        );
                      },
                    },
                  ]}
                />
              {tab === "collection" && (
                <p className="mt-3 text-sm text-soft">
                  {t("Sales, reservations and trade-ins are followed in ", "متابعة البيع والحجز والاستبدال في ")}
                  <Link href="/transactions" className="font-semibold text-gold hover:underline">
                    {t("Transactions", "البيع والشراء")}
                  </Link>
                  .
                </p>
              )}
            </>
          );
        }}
      </Load>
      {dialog}
    </Page>
  );
}
