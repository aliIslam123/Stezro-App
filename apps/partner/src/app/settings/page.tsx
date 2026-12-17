"use client";

import { ltr, useData, useUi } from "@/ui/core";
import { Button, Card, Chip, Facts, List, Load, Note, Page, Photo, send, useAsk, type Field } from "@/ui/kit";
import { useStates } from "@/ui/states";

export default function SettingsPage() {
  const { t, pick } = useUi();
  const { category } = useStates();
  const profile = useData("/partner/profile", 300);
  const [dialog, ask] = useAsk();

  const branchFields = (b: any = {}): Field[] => [
    { name: "name", label: t("Name (English)", "الاسم بالإنجليزية"), required: true, half: true, value: b.name },
    { name: "nameAr", label: t("Name (Arabic)", "الاسم بالعربية"), half: true, blank: true, value: b.nameAr },
    { name: "city", label: t("City", "المدينة"), required: true, half: true, value: b.city },
    { name: "phone", label: t("Phone", "الهاتف"), latin: true, half: true, blank: true, value: b.phone },
    { name: "address", label: t("Address", "العنوان"), required: true, value: b.address },
    { name: "latitude", label: t("Latitude", "خط العرض"), type: "number", half: true, clears: true, value: b.latitude, hint: t("Example: 30.0444", "مثال: 30.0444") },
    { name: "longitude", label: t("Longitude", "خط الطول"), type: "number", half: true, clears: true, value: b.longitude, hint: t("Example: 31.2357", "مثال: 31.2357") },
    ...(b.id ? [{ name: "open", label: t("Branch is open to customers", "الفرع متاح للعملاء"), type: "check", value: b.status === "ACTIVE" } as Field] : []),
  ];
  const where = t("On Google Maps, press and hold your location to copy the two numbers. Customers then see you on the map.", "في خرائط جوجل اضغط مطولًا على موقعك لنسخ الرقمين. بعدها يظهر موقعك للعملاء على الخريطة.");
  const branchBody = ({ open, ...v }: any) => ({ ...v, ...(open === undefined ? {} : { status: open ? "ACTIVE" : "INACTIVE" }) });

  return (
    <Page title={t("Settings", "الإعدادات")} text={t("What customers see about your business.", "ما يراه العملاء عن نشاطك.")}>
      <Load from={profile}>
        {(p) => (
          <div className="grid items-start gap-4 xl:grid-cols-[380px_minmax(0,1fr)]">
            <Card>
              {p.coverUrl && <Photo url={p.coverUrl} alt="" className="aspect-[2/1] w-full border-0" />}
              <div className="space-y-4 p-5">
                <Facts
                  rows={[
                    [t("Business name", "اسم النشاط"), pick(p.businessName, p.businessNameAr)],
                    [t("Section", "القسم"), category(p.category)],
                    [t("Phone", "الهاتف"), ltr(p.phone)],
                    [t("About", "نبذة"), p.description],
                  ]}
                />
                <Button
                  className="w-full"
                  onClick={() =>
                    ask({
                      title: t("Edit business", "تعديل بيانات النشاط"),
                      fields: [
                        { name: "businessName", label: t("Business name (English)", "اسم النشاط بالإنجليزية"), required: true, value: p.businessName },
                        { name: "businessNameAr", label: t("Business name (Arabic)", "اسم النشاط بالعربية"), blank: true, value: p.businessNameAr },
                        { name: "phone", label: t("Phone", "الهاتف"), required: true, latin: true, value: p.phone },
                        { name: "description", label: t("About", "نبذة"), type: "textarea", rows: 3, blank: true, value: p.description },
                        { name: "coverPath", label: t("Photo of your place", "صورة المكان"), type: "file", accept: "image/jpeg,image/png,image/webp" },
                      ],
                      submit: t("Save", "حفظ"),
                      done: t("Saved.", "تم الحفظ."),
                      run: (v) => send("/partner/profile", "PATCH", v),
                    })
                  }
                >
                  {t("Edit business", "تعديل بيانات النشاط")}
                </Button>
              </div>
            </Card>
            <div className="grid gap-4">
              {p.branches.some((b: any) => b.status === "ACTIVE" && b.latitude === null) && <Note>{t("A branch has no map location. Customers see it without distance.", "يوجد فرع بدون موقع على الخريطة. سيظهر للعملاء بدون مسافة.")}</Note>}
              <List<any>
                rows={p.branches}
                empty={t("No branches yet.", "لا توجد فروع بعد.")}
                filter={
                  <>
                    <h2 className="flex-1 font-semibold">{t("Branches", "الفروع")}</h2>
                    <Button look="text" onClick={() => ask({ title: t("Add branch", "إضافة فرع"), text: where, fields: branchFields(), submit: t("Add branch", "إضافة الفرع"), done: t("Branch added. Set its hours in Availability.", "تمت إضافة الفرع. حدد ساعات العمل من صفحة المواعيد."), run: (v) => send("/partner/branches", "POST", branchBody(v)) })}>
                      {t("Add branch", "إضافة فرع")}
                    </Button>
                  </>
                }
                columns={[
                  { head: t("Branch", "الفرع"), cell: (b) => <span className="font-semibold">{pick(b.name, b.nameAr)}</span> },
                  { head: t("Address", "العنوان"), cell: (b) => [b.address, b.city].join(t(", ", "، ")) },
                  { head: t("Map", "الخريطة"), cell: (b) => (b.latitude === null ? <Chip tone="wait">{t("Missing", "غير محدد")}</Chip> : <a href={`https://www.google.com/maps?q=${b.latitude},${b.longitude}`} target="_blank" rel="noreferrer" className="font-semibold text-gold hover:underline">{t("Open", "فتح")}</a>) },
                  { head: t("Status", "الحالة"), cell: (b) => <Chip tone={b.status === "ACTIVE" ? "good" : "calm"}>{b.status === "ACTIVE" ? t("Open", "مفتوح") : t("Closed", "مغلق")}</Chip> },
                  {
                    head: t("Change", "تغيير"),
                    cell: (b) => (
                      <Button look="text" onClick={() => ask({ title: t("Edit branch", "تعديل الفرع"), text: where, fields: branchFields(b), submit: t("Save", "حفظ"), done: t("Branch saved.", "تم حفظ الفرع."), run: (v) => send(`/partner/branches/${b.id}`, "PATCH", branchBody(v)) })}>
                        {t("Edit", "تعديل")}
                      </Button>
                    ),
                  },
                ]}
              />
            </div>
          </div>
        )}
      </Load>
      {dialog}
    </Page>
  );
}
