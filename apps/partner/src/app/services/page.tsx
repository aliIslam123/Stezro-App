"use client";

import { useData, useUi } from "@/ui/core";
import { Button, Chip, List, Load, Page, send, useAsk, type Field } from "@/ui/kit";
import { useStates } from "@/ui/states";

export default function ServicesPage() {
  const { t, pick, egp, ar } = useUi();
  const { category } = useStates();
  const services = useData<{ catalog: any[]; items: any[] }>("/partner/services", 120);
  const profile = useData("/partner/profile", 300);
  const [dialog, ask] = useAsk();
  const branches = (profile.data?.branches ?? []).filter((b: any) => b.status === "ACTIVE");

  const price = (o: any) =>
    o.priceModel === "QUOTE"
      ? t("Quote for each request", "تسعير لكل طلب")
      : o.priceModel === "DISTANCE"
        ? t(`${egp(o.priceEgp)} for ${o.includedKm ?? 0} km, then ${egp(o.perKmEgp)} per km`, `${egp(o.priceEgp)} حتى ${o.includedKm ?? 0} كم، ثم ${egp(o.perKmEgp)} لكل كم`)
        : egp(o.priceEgp);

  const fields = (o: any = {}, roadside = false): Field[] => [
    {
      name: "priceModel",
      label: t("How you price it", "طريقة التسعير"),
      type: "select",
      required: true,
      value: o.priceModel ?? "FIXED",
      options: [
        ["FIXED", t("Fixed price", "سعر ثابت")],
        ...(roadside ? ([["DISTANCE", t("By distance", "حسب المسافة")]] as [string, string][]) : []),
        ["QUOTE", t("Quote for each request", "تسعير لكل طلب")],
      ],
    },
    { name: "priceEgp", label: t("Price the customer pays (EGP)", "السعر الذي يدفعه العميل (جنيه)"), type: "number", required: true, value: o.priceEgp, show: (v) => v.priceModel !== "QUOTE" },
    { name: "includedKm", label: t("Distance included (km)", "المسافة المشمولة (كم)"), type: "number", half: true, value: o.includedKm, show: (v) => v.priceModel === "DISTANCE" },
    { name: "perKmEgp", label: t("Each extra km (EGP)", "كل كيلومتر إضافي (جنيه)"), type: "number", required: true, half: true, value: o.perKmEgp, show: (v) => v.priceModel === "DISTANCE" },
    ...(roadside
      ? []
      : ([{ name: "instantBooking", label: t("Book instantly", "حجز فوري"), hint: t("The customer picks an open time and the booking is confirmed at once.", "يختار العميل موعدًا متاحًا ويتأكد الحجز فورًا."), type: "check", value: o.instantBooking, show: (v: any) => v.priceModel === "FIXED" }] as Field[])),
    ...(roadside
      ? []
      : ([
          { name: "durationMinutes", label: t("Usual time (minutes)", "المدة المعتادة (دقيقة)"), type: "number", clears: true, value: o.durationMinutes },
          { name: "preparation", label: t("What the customer prepares", "ما يجهزه العميل"), clears: true, value: o.preparation, hint: t("It is in their reminder before the visit.", "يظهر في تذكيره قبل الموعد.") },
        ] as Field[])),
    { name: "compatibleMakes", label: t("Only for these makes", "لهذه الماركات فقط"), blank: true, value: o.compatibleMakes, hint: t("For example: BMW, MINI. Empty means every make.", "مثال: BMW, MINI. اتركه فارغًا لكل الماركات.") },
    { name: "notes", label: t("What it includes", "ما تشمله الخدمة"), type: "textarea", rows: 2, clears: true, value: o.notes },
    { name: "activeStatus", label: t("Offer it to customers", "إتاحتها للعملاء"), type: "check", value: o.activeStatus ?? true },
  ];

  return (
    <Page
      title={t("Services & Pricing", "الخدمات والأسعار")}
      text={t("Customers see exactly the price you set here.", "يرى العملاء السعر الذي تحدده هنا بالضبط.")}
      action={
        <>
          {(["workshop", "roadside"] as const)
            .filter((kind) => services.data && (kind === "roadside") === (profile.data?.category === "ROADSIDE"))
            .map((kind) => {
              const roadside = kind === "roadside";
              return (
                <Button
                  key={kind}
                  disabled={branches.length === 0}
                  onClick={() =>
                    ask({
                      title: t("Add service", "إضافة خدمة"),
                      fields: [
                        {
                          name: "serviceId",
                          label: t("Service", "الخدمة"),
                          type: "select",
                          required: true,
                          options: services.data!.catalog.filter((s) => (s.category === "ROADSIDE") === roadside).map((s) => [s.id, `${category(s.category)} · ${pick(s.name, s.nameAr)}`]),
                        },
                        { name: "branchId", label: t("Branch", "الفرع"), type: "select", required: true, value: branches[0]?.id, options: branches.map((b: any) => [b.id, pick(b.name, b.nameAr)]) },
                        ...fields({}, roadside),
                      ],
                      submit: t("Add service", "إضافة الخدمة"),
                      done: t("Service added.", "تمت إضافة الخدمة."),
                      run: (v) => send("/partner/services", "POST", v),
                    })
                  }
                >
                  {t("Add service", "إضافة خدمة")}
                </Button>
              );
            })}
        </>
      }
    >
      <Load from={services}>
        {({ items }) => (
          <List
            rows={items}
            search={(o) => `${o.service.name} ${o.service.nameAr ?? ""}`}
            empty={t("No services yet. Customers cannot book you until you add one.", "لا توجد خدمات بعد. لن يستطيع العملاء الحجز حتى تضيف خدمة.")}
            columns={[
              { head: t("Service", "الخدمة"), cell: (o) => <span className="font-semibold">{pick(o.service.name, o.service.nameAr)}</span> },
              { head: t("Section", "القسم"), cell: (o) => category(o.service.category) },
              { head: t("Branch", "الفرع"), cell: (o) => (ar ? (branches.find((b: any) => b.id === o.branch.id)?.nameAr ?? o.branch.name) : o.branch.name) },
              { head: t("Price", "السعر"), cell: price },
              { head: t("Booking", "الحجز"), cell: (o) => (o.service.category === "ROADSIDE" ? t("On request", "عند الطلب") : o.instantBooking ? t("Instant", "فوري") : t("You confirm", "بتأكيدك")) },
              { head: t("Status", "الحالة"), cell: (o) => <Chip tone={o.activeStatus ? "good" : "calm"}>{o.activeStatus ? t("Offered", "متاحة") : t("Hidden", "مخفية")}</Chip> },
              {
                head: t("Change", "تغيير"),
                cell: (o) => (
                  <Button
                    look="text"
                    onClick={() =>
                      ask({
                        title: pick(o.service.name, o.service.nameAr),
                        fields: fields(o, o.service.category === "ROADSIDE"),
                        submit: t("Save", "حفظ"),
                        done: t("Service saved.", "تم حفظ الخدمة."),
                        run: (v) => send(`/partner/services/${o.id}`, "PUT", v),
                      })
                    }
                  >
                    {t("Edit", "تعديل")}
                  </Button>
                ),
              },
            ]}
          />
        )}
      </Load>
      {dialog}
    </Page>
  );
}
