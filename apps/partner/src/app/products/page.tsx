"use client";

import { carName, ltr, useData, useParam, useUi } from "@/ui/core";
import { Actions, Button, Chip, Facts, List, Load, Page, Panel, Photo, Photos, send, Split, Tabs, useAsk, type Field } from "@/ui/kit";
import { useStates } from "@/ui/states";

const CLOSED = ["COMPLETED", "DECLINED", "CANCELLED"];

export default function ProductsPage() {
  const { t, pick, dateTime, egp } = useUi();
  const { state } = useStates();
  const [tab, setTab] = useParam("tab");
  const [id, setId] = useParam("id");
  const view = tab ?? "open";
  const requests = useData<{ items: any[] }>(view === "catalogue" ? null : "/product-requests");
  const catalogue = useData<{ items: any[] }>(view === "catalogue" ? "/partner/products" : null);
  const [dialog, ask] = useAsk();

  const categories: [string, string][] = [
    ["INTERIOR", t("Interior", "المقصورة")],
    ["EXTERIOR", t("Exterior", "الخارج")],
    ["CARE", t("Care", "العناية")],
    ["FILTERS", t("Filters", "الفلاتر")],
    ["BRAKES", t("Brakes", "الفرامل")],
    ["BATTERY", t("Battery", "البطارية")],
    ["TYRES", t("Tyres", "الإطارات")],
    ["OTHER", t("Other", "أخرى")],
  ];
  const productFields = (p: any = {}): Field[] => [
    { name: "kind", label: t("Kind", "النوع"), type: "select", required: true, half: true, value: p.kind ?? "PART", options: [["PART", t("Spare part", "قطعة غيار")], ["ACCESSORY", t("Accessory", "إكسسوار")]] },
    { name: "category", label: t("Section", "القسم"), type: "select", required: true, half: true, value: p.category, options: categories },
    { name: "name", label: t("Name (English)", "الاسم بالإنجليزية"), required: true, half: true, value: p.name },
    { name: "nameAr", label: t("Name (Arabic)", "الاسم بالعربية"), half: true, blank: true, value: p.nameAr },
    { name: "brand", label: t("Brand", "الماركة"), half: true, blank: true, value: p.brand },
    { name: "priceEgp", label: t("Price (EGP)", "السعر (جنيه)"), type: "number", half: true, clears: true, value: p.priceEgp, hint: t("Empty means a quote for each request", "اتركه فارغًا لتسعير كل طلب") },
    { name: "compatibleMakes", label: t("Fits these makes", "مناسب لهذه الماركات"), blank: true, value: p.compatibleMakes, hint: t("For example: BMW, MINI. Empty means every make.", "مثال: BMW, MINI. اتركه فارغًا لكل الماركات.") },
    { name: "description", label: t("Details (English)", "التفاصيل بالإنجليزية"), type: "textarea", rows: 2, blank: true, value: p.description },
    { name: "descriptionAr", label: t("Details (Arabic)", "التفاصيل بالعربية"), type: "textarea", rows: 2, blank: true, value: p.descriptionAr },
    { name: "imagePath", label: p.imageUrl ? t("Replace the photo", "استبدال الصورة") : t("Photo", "الصورة"), type: "file", accept: "image/jpeg,image/png,image/webp" },
    { name: "installationOffered", label: t("We can install it", "يمكننا تركيبها"), type: "check", value: p.installationOffered },
    { name: "activeStatus", label: t("Show to customers", "إظهارها للعملاء"), type: "check", value: p.activeStatus ?? true },
  ];
  const step = (r: any, status: string) => send(`/product-requests/${r.id}/status`, "PATCH", { status });

  return (
    <Page
      title={t("Product Requests", "طلبات المنتجات")}
      text={t("Parts and accessories customers ask for, and what you offer.", "قطع الغيار والإكسسوارات المطلوبة وما تعرضه للعملاء.")}
      action={
        view === "catalogue" && (
          <Button onClick={() => ask({ title: t("Add product", "إضافة منتج"), fields: productFields(), submit: t("Add product", "إضافة المنتج"), done: t("Product added.", "تمت إضافة المنتج."), run: (v) => send("/partner/products", "POST", v) })}>
            {t("Add product", "إضافة منتج")}
          </Button>
        )
      }
    >
      <Tabs
        value={view}
        onChange={(v) => setTab(v === "open" ? null : v, { id: null })}
        items={[
          ["open", t("Open requests", "الطلبات المفتوحة"), requests.data?.items.filter((r) => !CLOSED.includes(r.status)).length],
          ["past", t("Past", "السابقة")],
          ["catalogue", t("Your products", "منتجاتك")],
        ]}
      />
      {view === "catalogue" ? (
        <Load from={catalogue}>
          {({ items }) => (
            <List
              rows={items}
              search={(p) => `${p.name} ${p.nameAr ?? ""} ${p.brand ?? ""} ${p.compatibleMakes}`}
              empty={t("No products yet. Customers can still send you part requests.", "لا توجد منتجات بعد. يمكن للعملاء إرسال طلبات قطع غيار لك.")}
              columns={[
                {
                  head: t("Product", "المنتج"),
                  cell: (p) => (
                    <span className="flex items-center gap-3 font-semibold">
                      {p.imageUrl && <Photo url={p.imageUrl} alt="" className="h-10 w-12 shrink-0 rounded-md" />}
                      {pick(p.name, p.nameAr)}
                    </span>
                  ),
                },
                { head: t("Price", "السعر"), cell: (p) => egp(p.priceEgp) },
                { head: t("Fits", "مناسب لـ"), cell: (p) => p.compatibleMakes || t("Every make", "كل الماركات") },
                { head: t("Status", "الحالة"), cell: (p) => <Chip tone={p.activeStatus ? "good" : "calm"}>{p.activeStatus ? t("Shown", "ظاهر") : t("Hidden", "مخفي")}</Chip> },
                {
                  head: t("Change", "تغيير"),
                  cell: (p) => (
                    <Button look="text" onClick={() => ask({ title: t("Edit product", "تعديل المنتج"), fields: productFields(p), submit: t("Save", "حفظ"), done: t("Product saved.", "تم حفظ المنتج."), run: (v) => send(`/partner/products/${p.id}`, "PATCH", v) })}>
                      {t("Edit", "تعديل")}
                    </Button>
                  ),
                },
              ]}
            />
          )}
        </Load>
      ) : (
        <Load from={requests}>
          {({ items }) => {
            const r = items.find((x) => x.id === id);
            return (
              <Split
                panel={
                  r && (
                    <Panel title={r.itemName} text={ltr(r.reference)} onClose={() => setId(null)}>
                      <Chip tone={state("product", r.status).tone}>{state("product", r.status).label}</Chip>
                      <Facts
                        rows={[
                          [t("Customer", "العميل"), r.customer.name],
                          [t("Phone", "الهاتف"), r.customer.phone && <a href={`tel:${r.customer.phone}`} className="text-gold hover:underline">{ltr(r.customer.phone)}</a>],
                          [t("Vehicle", "السيارة"), carName(r.vehicle)],
                          [t("VIN", "رقم الشاسيه"), r.vehicle.vin && <span dir="ltr" className="font-mono">{r.vehicle.vin}</span>],
                          [t("Installation", "التركيب"), r.wantsInstallation && t("The customer wants it installed", "العميل يريد التركيب")],
                          [t("Customer note", "ملاحظة العميل"), r.note],
                          [t("List price", "السعر المعلن"), r.product?.priceEgp && egp(r.product.priceEgp)],
                          [t("Your quote", "عرضك"), r.quoteEgp && egp(r.quoteEgp)],
                          [t("Your note", "ملاحظتك"), r.responseNote],
                          [t("Asked", "وقت الطلب"), dateTime(r.createdAt)],
                        ]}
                      />
                      <Photos urls={[r.photoUrl]} />
                      <Actions>
                        {["REQUESTED", "QUOTED"].includes(r.status) && (
                          <Button
                            look={r.status === "QUOTED" ? "line" : "gold"}
                            onClick={() =>
                              ask({
                                title: t("Send a quote", "إرسال عرض سعر"),
                                fields: [
                                  { name: "quoteEgp", label: r.wantsInstallation ? t("Price with installation (EGP)", "السعر شامل التركيب (جنيه)") : t("Price (EGP)", "السعر (جنيه)"), type: "number", required: true, value: r.quoteEgp ?? r.product?.priceEgp },
                                  { name: "responseNote", label: t("Brand, warranty and when it is ready", "الماركة والضمان وموعد التوفر"), type: "textarea", rows: 2, value: r.responseNote },
                                ],
                                text: t("By sending it you confirm the item fits this VIN.", "بإرسال العرض تؤكد أن القطعة مناسبة لرقم الشاسيه هذا."),
                                submit: t("Confirm fit and send", "تأكيد التوافق والإرسال"),
                                done: t("Quote sent.", "تم إرسال العرض."),
                                run: (v) => send(`/product-requests/${r.id}/quote`, "POST", { ...v, compatibilityConfirmed: true }),
                              })
                            }
                          >
                            {r.status === "QUOTED" ? t("Change the quote", "تعديل العرض") : t("Send a quote", "إرسال عرض سعر")}
                          </Button>
                        )}
                        {r.status === "ACCEPTED" && <Button onClick={() => step(r, "READY")}>{t("Ready for the customer", "جاهزة للعميل")}</Button>}
                        {r.status === "READY" && <Button onClick={() => step(r, "COMPLETED")}>{t("Delivered", "تم التسليم")}</Button>}
                        {["REQUESTED", "QUOTED", "ACCEPTED"].includes(r.status) && (
                          <Button
                            look="bad"
                            onClick={() =>
                              ask({
                                title: t("Not available?", "غير متوفرة؟"),
                                fields: [{ name: "note", label: t("Reason for the customer", "السبب الذي سيراه العميل"), required: true }],
                                submit: t("Decline request", "الاعتذار عن الطلب"),
                                danger: true,
                                run: (v) => send(`/product-requests/${r.id}/status`, "PATCH", { ...v, status: "DECLINED" }),
                              })
                            }
                          >
                            {t("Decline request", "الاعتذار عن الطلب")}
                          </Button>
                        )}
                      </Actions>
                    </Panel>
                  )
                }
              >
                <List
                  key={view}
                  rows={items.filter((x) => CLOSED.includes(x.status) === (view === "past"))}
                  selected={id}
                  onSelect={setId}
                  search={(x) => `${x.reference} ${x.itemName} ${x.customer.name} ${x.vehicle.make} ${x.vehicle.model}`}
                  empty={t("No requests here.", "لا توجد طلبات هنا.")}
                  columns={[
                    { head: t("Item", "القطعة"), cell: (x) => x.itemName },
                    { head: t("Customer", "العميل"), cell: (x) => x.customer.name },
                    { head: t("Vehicle", "السيارة"), cell: (x) => carName(x.vehicle) },
                    { head: t("Asked", "وقت الطلب"), cell: (x) => dateTime(x.createdAt) },
                    { head: t("Status", "الحالة"), cell: (x) => <Chip tone={state("product", x.status).tone}>{state("product", x.status).label}</Chip> },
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
