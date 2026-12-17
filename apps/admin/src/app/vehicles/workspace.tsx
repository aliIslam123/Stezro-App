"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { api } from "@/ui/api";
import { carName, ltr, useData, useParam, useUi } from "@/ui/core";
import { Button, Card, Chip, Dialog, Empty, Facts, FileLink, List, Load, Note, Page, Photo, send, Tabs, useAsk, type Field } from "@/ui/kit";
import { useStates } from "@/ui/states";
import { useCoverageFields, useEventFields } from "../pulse/fields";
import { useListing, useVehicleFields } from "./fields";

type Json = Record<string, any>;

const lines = (o: Json) =>
  Object.entries(o ?? {})
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`)
    .join("\n");
/** "Engine: 3.0 L" per line. A value with commas stays a list when it was one. */
const fromLines = (text: string | undefined, before: Json = {}) =>
  Object.fromEntries(
    (text ?? "")
      .split("\n")
      .map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()])
      .filter(([k, v]) => k && v)
      .map(([k, v]) => [k, Array.isArray(before?.[k]) ? v.split(/[,،]/).map((x) => x.trim()).filter(Boolean) : v])
  );
const table = (items: Json[] | undefined, keys: string[]) => (items ?? []).map((i) => keys.map((k) => i[k] ?? "").join(" | ")).join("\n");
const fromTable = (text: string | undefined, keys: string[]) =>
  (text ?? "")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => {
      const parts = l.split("|").map((x) => x.trim());
      return Object.fromEntries(keys.map((k, i) => [k, parts[i] ?? ""]).filter(([, v]) => v));
    });
const RESULT = ["name", "nameAr", "result", "resultAr"];
const HIGHLIGHT = ["title", "titleAr", "text", "textAr"];

export function VehicleWorkspace({ id, onBack }: { id: string; onBack: () => void }) {
  const ui = useUi();
  const { t, km, egp, date, pick } = ui;
  const { state } = useStates();
  const [section, setSection] = useParam("section");
  const vehicle = useData(`/admin/vehicles/${id}`);
  const customers = useData<{ items: any[] }>(section === "ownership" ? "/admin/customers" : null, 120);
  const requests = useData<{ items: any[] }>(section === "requests" ? "/bookings" : null);
  const [dialog, ask] = useAsk();
  const [links, setLinks] = useState<any>(null);
  const { listing } = useListing();
  const vehicleFields = useVehicleFields();
  const eventFields = useEventFields();
  const coverageFields = useCoverageFields();
  const view = section ?? "overview";

  return (
    <Load from={vehicle}>
      {(v) => {
        const owner = v.ownerships.find((o: any) => o.status === "ACTIVE");
        const edit = () =>
          ask({
            title: t("Edit vehicle", "تعديل السيارة"),
            fields: vehicleFields(v),
            submit: t("Save", "حفظ"),
            done: t("Vehicle saved.", "تم حفظ السيارة."),
            run: (body) => send(`/admin/vehicles/${id}`, "PATCH", body),
          });
        const addMileage = () =>
          ask({
            title: t("Update mileage", "تحديث قراءة العداد"),
            text: t(`Last reading: ${km(v.mileage)}`, `آخر قراءة: ${km(v.mileage)}`),
            fields: [{ name: "mileage", label: t("Mileage (km)", "قراءة العداد (كم)"), type: "number", required: true }],
            submit: t("Save reading", "حفظ القراءة"),
            run: async (body) => {
              const res = await send(`/admin/vehicles/${id}/mileage`, "POST", body);
              ui.toast(
                res.status === "CONFLICT"
                  ? t("This is lower than the last reading, so it is waiting in Logbook Review.", "القراءة أقل من السابقة، لذلك تنتظر في مراجعة السجل.")
                  : t("Mileage saved.", "تم حفظ القراءة.")
              );
            },
          });
        const assign = () =>
          ask({
            title: owner ? t("Transfer ownership", "نقل الملكية") : t("Link an owner", "ربط مالك"),
            text: owner
              ? t(
                  `${owner.name} loses access to this vehicle now. The vehicle history stays with the car; private documents do not move.`,
                  `سيفقد ${owner.name} الوصول لهذه السيارة الآن. يبقى سجل السيارة معها، ولا تنتقل المستندات الخاصة.`
                )
              : t("The vehicle appears in this customer's Garage.", "ستظهر السيارة في جراج هذا العميل."),
            fields: [
              {
                name: "customerId",
                label: t("Customer", "العميل"),
                type: "select",
                required: true,
                options: (customers.data?.items ?? []).filter((c) => c.id !== owner?.customerId).map((c) => [c.id, `${c.user.name} · ${c.user.username ?? ""}`]),
              },
              { name: "handoverAt", label: t("Signature Handover date", "تاريخ التسليم الرسمي"), type: "date", hint: t("Starts the First Chapter. Leave empty for today.", "يبدأ منه الفصل الأول. اتركه فارغًا لليوم.") },
            ],
            submit: owner ? t("Transfer ownership", "نقل الملكية") : t("Link owner", "ربط المالك"),
            danger: Boolean(owner),
            done: t("Ownership updated.", "تم تحديث الملكية."),
            run: (body) => send(`/admin/vehicles/${id}/ownership`, "POST", body),
          });
        const addMedia = () =>
          ask({
            title: t("Add photo, film or document", "إضافة صورة أو فيلم أو مستند"),
            fields: [
              { name: "filePath", label: t("File (up to 4 MB)", "الملف (حتى 4 ميجابايت)"), type: "file", required: true, accept: "image/jpeg,image/png,image/webp,video/mp4,application/pdf" },
              { name: "category", label: t("Where it shows", "مكان الظهور"), type: "select", options: mediaCategories, value: "EXTERIOR", required: true, half: true },
              { name: "mediaType", label: t("Kind", "النوع"), type: "select", options: [["IMAGE", t("Photo", "صورة")], ["VIDEO", t("Film", "فيلم")], ["DOCUMENT", t("Document", "مستند")]], value: "IMAGE", required: true, half: true },
              { name: "title", label: t("Title (English)", "العنوان بالإنجليزية"), half: true },
              { name: "titleAr", label: t("Title (Arabic)", "العنوان بالعربية"), half: true },
              { name: "displayOrder", label: t("Order", "الترتيب"), type: "number", half: true },
              { name: "posterPath", label: t("Cover image for a film", "صورة غلاف للفيلم"), type: "file", accept: "image/jpeg,image/png,image/webp", show: (x) => x.mediaType === "VIDEO" },
              { name: "isHero", label: t("Use as the main photo in the Garage", "استخدامها كصورة رئيسية في الجراج"), type: "check", show: (x) => x.mediaType === "IMAGE" },
              { name: "isPublished", label: t("Show to the owner now", "إظهارها للمالك الآن"), type: "check", value: true },
            ],
            submit: t("Add", "إضافة"),
            done: t("Added.", "تمت الإضافة."),
            run: (body) => send(`/admin/vehicles/${id}/media`, "POST", body),
          });

        const chapter = (title: string, key: string, current: any, fields: Field[], build: (x: Json) => Json, content: React.ReactNode) => (
          <Card className="p-5">
            <div className="mb-1 flex items-center justify-between gap-3">
              <h3 className="font-semibold">{title}</h3>
              <Button
                look="text"
                onClick={() => ask({ title, fields, submit: t("Save", "حفظ"), wide: true, done: t("Logbook updated.", "تم تحديث السجل."), run: (x) => send(`/admin/vehicles/${id}`, "PATCH", { [key]: build(x) }) })}
              >
                {t("Edit", "تعديل")}
              </Button>
            </div>
            {Object.keys(current ?? {}).length === 0 ? <p className="text-sm text-faint">{t("Empty. The owner sees this chapter as not added yet.", "فارغ. يظهر للمالك أنه لم يُضف بعد.")}</p> : content}
          </Card>
        );
        const text = (name: string, label: string, value: any, rows = 4): Field => ({ name, label, type: "textarea", value, rows });
        const reportFields = (r: Json, by: [string, string]): Field[] => [
          { name: "date", label: t("Date", "التاريخ"), type: "date", value: r.date, half: true },
          { name: by[0], label: by[1], value: r[by[0]], half: true },
          text("summary", t("Summary (English)", "الملخص بالإنجليزية"), r.summary, 2),
          text("summaryAr", t("Summary (Arabic)", "الملخص بالعربية"), r.summaryAr, 2),
          { ...text("items", t("Findings", "النتائج"), table(r.items, RESULT), 8), hint: t("One per line: name | Arabic name | result | Arabic result", "كل نتيجة في سطر: الاسم بالإنجليزية | الاسم بالعربية | النتيجة بالإنجليزية | النتيجة بالعربية") },
        ];
        const report = (r: Json, by: string) => (
          <>
            <p className="text-sm text-soft">
              {[date(r.date), r[by]].filter(Boolean).join(" · ")}
            </p>
            <p className="my-2 text-sm">{pick(r.summary, r.summaryAr)}</p>
            <Facts rows={(r.items ?? []).map((i: Json) => [pick(i.name, i.nameAr), pick(i.result, i.resultAr)])} />
          </>
        );

        return (
          <Page
            title={carName(v)}
            text={`${ltr(v.sterzoId)} · ${owner?.name ?? t("No owner", "بدون مالك")}`}
            action={
              <>
                <Button look="line" onClick={onBack}>
                  <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden />
                  {t("All vehicles", "كل السيارات")}
                </Button>
                <Button onClick={edit}>{t("Edit vehicle", "تعديل السيارة")}</Button>
              </>
            }
          >
            <Tabs
              value={view}
              onChange={(x) => setSection(x === "overview" ? null : x)}
              items={[
                ["overview", t("Overview", "نظرة عامة")],
                ["identity", t("Identity", "الهوية")],
                ["logbook", t("Logbook", "السجل")],
                ["media", t("Media", "الصور")],
                ["ownership", t("Ownership", "الملكية")],
                ["pulse", t("Pulse", "النبض")],
                ["requests", t("Requests", "الطلبات")],
              ]}
            />

            {view === "overview" && (
              <div className="grid items-start gap-4 lg:grid-cols-2">
                <Card>
                  {v.media.some((m: any) => m.isHero && m.url) ? (
                    <Photo url={v.media.find((m: any) => m.isHero && m.url).url} alt={carName(v)} className="aspect-[16/9] w-full border-0" />
                  ) : (
                    <Empty title={t("No main photo yet.", "لا توجد صورة رئيسية بعد.")} action={<Button look="line" onClick={addMedia}>{t("Add photo", "إضافة صورة")}</Button>} />
                  )}
                  <div className="p-5">
                    <Facts
                      rows={[
                        [t("Mileage", "العداد"), `${km(v.mileage)} · ${date(v.mileageUpdatedAt) || t("date unknown", "بدون تاريخ")}`],
                        [t("Owner", "المالك"), owner && <Link href={`/customers?id=${owner.customerId}`} className="text-gold hover:underline">{owner.name}</Link>],
                        [t("Signature Handover", "التسليم الرسمي"), date(v.signatureHandoverAt)],
                        [t("Collection", "المعروض"), listing(v.listingStatus)[0]],
                        [t("Price", "السعر"), v.listPriceEgp && egp(v.listPriceEgp)],
                      ]}
                    />
                  </div>
                </Card>
                <div className="grid gap-4">
                  <Card className="grid gap-2 p-5 sm:grid-cols-2">
                    <Button look="line" onClick={addMileage}>{t("Update mileage", "تحديث العداد")}</Button>
                    <Button look="line" onClick={async () => setLinks(await api(`/admin/vehicles/${id}/links`))}>{t("Manage vehicle links", "روابط السيارة")}</Button>
                    <Button look="line" onClick={() => setSection("media")}>{t("Photos and films", "الصور والأفلام")}</Button>
                    <Button look="line" onClick={() => setSection("ownership")}>{t("Ownership", "الملكية")}</Button>
                  </Card>
                  <Card className="p-5">
                    <h3 className="mb-1 font-semibold">{t("Coverage", "التغطية")}</h3>
                    {v.coverageItems.length === 0 ? (
                      <p className="text-sm text-faint">{t("No coverage added.", "لا توجد تغطية مضافة.")}</p>
                    ) : (
                      <Facts
                        rows={v.coverageItems
                          .filter((c: any) => !c.archivedAt)
                          .map((c: any) => [pick(c.title, c.titleAr), <span key={c.id} className="flex flex-wrap items-center gap-2"><Chip tone={state("coverage", c.state).tone}>{state("coverage", c.state).label}</Chip>{date(c.expiryDate)}</span>])}
                      />
                    )}
                  </Card>
                </div>
              </div>
            )}

            {view === "identity" && (
              <div className="grid items-start gap-4 lg:grid-cols-2">
                <Card className="p-5">
                  <h3 className="mb-1 font-semibold">{t("Identity", "الهوية")}</h3>
                  <Facts
                    rows={[
                      ["STERZO ID", ltr(v.sterzoId)],
                      [t("VIN", "رقم الشاسيه"), ltr(v.vin)],
                      [t("Make and model", "الماركة والموديل"), ltr(`${v.make} ${v.model}`)],
                      [t("Year", "السنة"), v.year],
                      [t("Colour", "اللون"), v.color],
                      [t("Plate", "رقم اللوحة"), v.plateNumber],
                    ]}
                  />
                </Card>
                {chapter(
                  t("Specifications", "المواصفات"),
                  "specifications",
                  v.specifications,
                  [{ ...text("lines", t("Specifications", "المواصفات"), lines(v.specifications), 10), hint: t("One per line, for example: Engine: 3.0 L turbo", "كل مواصفة في سطر، مثال: Engine: 3.0 L turbo") }],
                  (x) => fromLines(x.lines, v.specifications),
                  <Facts rows={Object.entries(v.specifications)} />
                )}
              </div>
            )}

            {view === "logbook" && (
              <div className="grid items-start gap-4 lg:grid-cols-2">
                {chapter(
                  t("Blueprint", "المواصفات الأصلية"),
                  "blueprint",
                  v.blueprint,
                  [{ ...text("lines", t("Factory configuration", "تجهيزات المصنع"), lines(v.blueprint), 8), hint: t("One per line: Exterior, Interior, Wheels, Packages, Options. Separate several with commas.", "كل بند في سطر: Exterior وInterior وWheels وPackages وOptions. افصل بين العناصر بفاصلة.") }],
                  (x) => fromLines(x.lines, { Packages: [], Options: [], ...v.blueprint }),
                  <Facts rows={Object.entries(v.blueprint).map(([k, x]) => [k, Array.isArray(x) ? x.join(", ") : (x as string)])} />
                )}
                {chapter(
                  t("About This Model", "عن هذا الموديل"),
                  "about",
                  v.about,
                  [{ name: "generation", label: t("Generation", "الجيل"), value: v.about?.generation }, text("text", t("Text (English)", "النص بالإنجليزية"), v.about?.text), text("textAr", t("Text (Arabic)", "النص بالعربية"), v.about?.textAr)],
                  (x) => x,
                  <p className="text-sm text-soft">{pick(v.about.text, v.about.textAr)}</p>
                )}
                {chapter(
                  t("Engineering Highlights", "أبرز النقاط الهندسية"),
                  "engineering",
                  v.engineering,
                  [{ ...text("items", t("Highlights", "النقاط"), table(v.engineering?.items, HIGHLIGHT), 8), hint: t("One per line: title | Arabic title | text | Arabic text", "كل نقطة في سطر: العنوان بالإنجليزية | العنوان بالعربية | النص بالإنجليزية | النص بالعربية") }],
                  (x) => ({ items: fromTable(x.items, HIGHLIGHT) }),
                  <Facts rows={(v.engineering.items ?? []).map((i: Json) => [pick(i.title, i.titleAr), pick(i.text, i.textAr)])} />
                )}
                {chapter(
                  t("Initial Inspection", "الفحص الأولي"),
                  "inspection",
                  v.inspection,
                  [...reportFields(v.inspection ?? {}, ["inspector", t("Inspector", "الفاحص")]), { name: "mileage", label: t("Mileage at inspection", "العداد وقت الفحص"), type: "number", value: v.inspection?.mileage }],
                  (x) => ({ ...x, items: fromTable(x.items, RESULT) }),
                  report(v.inspection, "inspector")
                )}
                {chapter(
                  t("Diagnostic Baseline", "الفحص الإلكتروني المرجعي"),
                  "diagnostic",
                  v.diagnostic,
                  [...reportFields(v.diagnostic ?? {}, ["provider", t("Provider", "الجهة")]), { name: "tool", label: t("Tool", "الجهاز"), value: v.diagnostic?.tool }],
                  (x) => ({ ...x, items: fromTable(x.items, RESULT) }),
                  report(v.diagnostic, "provider")
                )}
                <div className="lg:col-span-2">
                  <List
                    rows={v.logbookRecords}
                    empty={t("No records yet.", "لا توجد سجلات بعد.")}
                    filter={
                      <>
                        <h3 className="flex-1 font-semibold">{t("Records", "السجلات")}</h3>
                        <Link href={`/logbook?add=${id}`} className="text-sm font-semibold text-gold hover:underline">
                          {t("Add record", "إضافة سجل")}
                        </Link>
                      </>
                    }
                    columns={[
                      { head: t("Record", "السجل"), cell: (r: any) => r.recordType },
                      { head: t("Provider", "الجهة"), cell: (r: any) => r.providerName },
                      { head: t("Date", "التاريخ"), cell: (r: any) => date(r.recordDate) },
                      { head: t("Mileage", "العداد"), cell: (r: any) => km(r.mileage) },
                      { head: t("Status", "الحالة"), cell: (r: any) => <Chip tone={state("record", r.verificationStatus).tone}>{state("record", r.verificationStatus).label}</Chip> },
                    ]}
                  />
                </div>
              </div>
            )}

            {view === "media" && (
              <Card>
                <div className="flex items-center justify-between gap-3 border-b border-line p-4">
                  <p className="text-sm text-soft">{t("Only real photos of this exact vehicle.", "صور حقيقية لهذه السيارة نفسها فقط.")}</p>
                  <Button onClick={addMedia}>{t("Add", "إضافة")}</Button>
                </div>
                {v.media.length === 0 ? (
                  <Empty title={t("No photos or films yet.", "لا توجد صور أو أفلام بعد.")} />
                ) : (
                  <MediaGrid items={v.media} ask={ask} />
                )}
              </Card>
            )}

            {view === "ownership" && (
              <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
                <List
                  rows={v.ownerships}
                  empty={t("This vehicle has no owner yet.", "لا يوجد مالك لهذه السيارة بعد.")}
                  columns={[
                    { head: t("Owner", "المالك"), cell: (o: any) => o.name },
                    { head: t("From", "من"), cell: (o: any) => date(o.linkedAt) },
                    { head: t("To", "إلى"), cell: (o: any) => date(o.unlinkedAt) || "—" },
                    { head: t("Status", "الحالة"), cell: (o: any) => <Chip tone={o.status === "ACTIVE" ? "good" : "calm"}>{o.status === "ACTIVE" ? t("Current owner", "المالك الحالي") : t("Previous", "سابق")}</Chip> },
                  ]}
                />
                <Card className="space-y-4 p-5">
                  <Note>{t("Vehicle history stays with the vehicle. Private documents and the previous owner's account never move.", "سجل السيارة يبقى معها. المستندات الخاصة وحساب المالك السابق لا ينتقلان أبدًا.")}</Note>
                  <Button className="w-full" onClick={assign} disabled={!customers.data}>
                    {owner ? t("Transfer ownership", "نقل الملكية") : t("Link an owner", "ربط مالك")}
                  </Button>
                </Card>
              </div>
            )}

            {view === "pulse" && (
              <div className="grid gap-4">
                <List
                  rows={v.maintenanceEvents}
                  empty={t("No events yet.", "لا توجد أحداث بعد.")}
                  filter={
                    <>
                      <h3 className="flex-1 font-semibold">{t("Events", "الأحداث")}</h3>
                      <Button look="text" onClick={() => ask({ title: t("Add event", "إضافة حدث"), fields: eventFields(), submit: t("Add event", "إضافة الحدث"), done: t("Event added.", "تمت إضافة الحدث."), run: (b) => send("/admin/events", "POST", { ...b, vehicleId: id }) })}>
                        {t("Add event", "إضافة حدث")}
                      </Button>
                    </>
                  }
                  columns={[
                    { head: t("Event", "الحدث"), cell: (e: any) => pick(e.title, e.titleAr) },
                    { head: t("Due", "الموعد"), cell: (e: any) => [date(e.dueDate), km(e.dueMileage)].filter(Boolean).join(" · ") },
                    { head: t("Status", "الحالة"), cell: (e: any) => <Chip tone={e.status === "UPCOMING" ? "wait" : "calm"}>{e.status === "UPCOMING" ? t("Upcoming", "قادم") : e.status === "COMPLETED" ? t("Done", "تم") : t("Dismissed", "ملغي")}</Chip> },
                  ]}
                />
                <List
                  rows={v.coverageItems}
                  empty={t("No coverage yet.", "لا توجد تغطية بعد.")}
                  filter={
                    <>
                      <h3 className="flex-1 font-semibold">{t("Warranty Wallet", "محفظة الضمانات")}</h3>
                      <Button look="text" onClick={() => ask({ title: t("Add coverage", "إضافة تغطية"), fields: coverageFields(), submit: t("Add coverage", "إضافة التغطية"), done: t("Coverage added.", "تمت إضافة التغطية."), run: (b) => send("/admin/coverage", "POST", { ...b, vehicleId: id }) })}>
                        {t("Add coverage", "إضافة تغطية")}
                      </Button>
                    </>
                  }
                  columns={[
                    { head: t("Coverage", "التغطية"), cell: (c: any) => pick(c.title, c.titleAr) },
                    { head: t("Provider", "الجهة"), cell: (c: any) => c.provider },
                    { head: t("Expires", "تنتهي"), cell: (c: any) => [date(c.expiryDate), km(c.expiryMileage)].filter(Boolean).join(" · ") },
                    { head: t("Status", "الحالة"), cell: (c: any) => <Chip tone={state("coverage", c.state).tone}>{state("coverage", c.state).label}</Chip> },
                    { head: t("Document", "المستند"), cell: (c: any) => <FileLink url={c.documentUrl}>{t("Open", "فتح")}</FileLink> },
                  ]}
                />
                <List
                  rows={v.mileageReadings}
                  empty={t("No readings yet.", "لا توجد قراءات بعد.")}
                  filter={
                    <>
                      <h3 className="flex-1 font-semibold">{t("Mileage history", "سجل العداد")}</h3>
                      <Button look="text" onClick={addMileage}>{t("Update mileage", "تحديث العداد")}</Button>
                    </>
                  }
                  columns={[
                    { head: t("Reading", "القراءة"), cell: (m: any) => km(m.value) },
                    { head: t("Date", "التاريخ"), cell: (m: any) => date(m.recordedAt) },
                    { head: t("Status", "الحالة"), cell: (m: any) => <Chip tone={m.status === "ACCEPTED" ? "good" : m.status === "CONFLICT" ? "wait" : "bad"}>{m.status === "ACCEPTED" ? t("Accepted", "مقبولة") : m.status === "CONFLICT" ? t("Needs review", "تحتاج مراجعة") : t("Not accepted", "لم تُقبل")}</Chip> },
                  ]}
                />
              </div>
            )}

            {view === "requests" && (
              <Load from={requests}>
                {({ items }) => (
                  <List
                    rows={items.filter((b) => b.vehicle.id === id)}
                    empty={t("No requests for this vehicle.", "لا توجد طلبات لهذه السيارة.")}
                    columns={[
                      { head: t("Service", "الخدمة"), cell: (b: any) => pick(b.service.name, b.service.nameAr) },
                      { head: t("Partner", "الشريك"), cell: (b: any) => pick(b.partner.businessName, b.partner.businessNameAr) },
                      { head: t("Date", "التاريخ"), cell: (b: any) => date(b.preferredDate) },
                      { head: t("Status", "الحالة"), cell: (b: any) => <Chip tone={state("booking", b.status).tone}>{state("booking", b.status).label}</Chip> },
                    ]}
                  />
                )}
              </Load>
            )}
            {dialog}
            {links && <Links links={links} id={v.sterzoId} onClose={() => setLinks(null)} />}
          </Page>
        );
      }}
    </Load>
  );
}

const mediaCategories: [string, string][] = [
  ["EXTERIOR", "Exterior · الخارج"],
  ["INTERIOR", "Interior · المقصورة"],
  ["ENGINEERING", "Engineering · التفاصيل الهندسية"],
  ["DELIVERY", "Delivery · التسليم"],
  ["INSPECTION", "Inspection · الفحص"],
  ["MODIFICATIONS", "Modifications · التعديلات"],
  ["FILMS", "Films · الأفلام"],
];

export function MediaGrid({ items, ask }: { items: any[]; ask: ReturnType<typeof useAsk>[1] }) {
  const { t, pick } = useUi();
  const edit = (m: any) =>
    ask({
      title: t("Edit", "تعديل"),
      fields: [
        { name: "title", label: t("Title (English)", "العنوان بالإنجليزية"), value: m.title, half: true, blank: true },
        { name: "titleAr", label: t("Title (Arabic)", "العنوان بالعربية"), value: m.titleAr, half: true, blank: true },
        { name: "category", label: t("Where it shows", "مكان الظهور"), type: "select", options: mediaCategories, value: m.category, required: true, half: true },
        { name: "displayOrder", label: t("Order", "الترتيب"), type: "number", value: m.displayOrder, half: true },
        ...(m.mediaType === "IMAGE" ? [{ name: "isHero", label: t("Main photo in the Garage", "الصورة الرئيسية في الجراج"), type: "check", value: m.isHero } as Field] : []),
        { name: "isPublished", label: t("Show to the owner", "إظهارها للمالك"), type: "check", value: m.isPublished },
      ],
      submit: t("Save", "حفظ"),
      done: t("Saved.", "تم الحفظ."),
      run: (b) => send(`/admin/media/${m.id}`, "PATCH", b),
    });
  return (
    <ul className="grid grid-cols-2 gap-4 p-4 md:grid-cols-3 xl:grid-cols-4">
      {items.map((m) => {
        const cover = m.mediaType === "IMAGE" ? m.url : m.posterUrl;
        return (
          <li key={m.id}>
            {cover ? <Photo url={cover} alt={pick(m.title, m.titleAr)} className="aspect-[4/3] w-full rounded-lg" /> : <div className="grid aspect-[4/3] place-items-center rounded-lg border border-line bg-side text-xs text-faint">{m.mediaType === "VIDEO" ? t("Film", "فيلم") : t("Document", "مستند")}</div>}
            <p className="mt-2 truncate text-sm font-semibold">{pick(m.title, m.titleAr) || mediaCategories.find(([k]) => k === m.category)?.[1]}</p>
            <div className="flex flex-wrap items-center gap-x-3">
              <Chip tone={m.isPublished ? "good" : "wait"}>{m.isHero ? t("Main photo", "رئيسية") : m.isPublished ? t("Published", "منشورة") : t("Hidden", "مخفية")}</Chip>
              <FileLink url={m.url}>{t("Open", "فتح")}</FileLink>
              <button className="min-h-9 text-sm font-semibold text-gold hover:underline" onClick={() => edit(m)}>
                {t("Edit", "تعديل")}
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Links({ links, id, onClose }: { links: { nfcLink: string; qrLink: string; qrImage: string }; id: string; onClose: () => void }) {
  const { t, toast } = useUi();
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    toast(t("Link copied.", "تم نسخ الرابط."));
  };
  return (
    <Dialog
      title={t("Vehicle links", "روابط السيارة")}
      text={t("They open a place in the app. Owner data still needs sign-in.", "تفتح مكانًا داخل التطبيق. بيانات المالك تحتاج تسجيل الدخول دائمًا.")}
      onClose={onClose}
    >
      <div className="space-y-5">
        <div>
          <h3 className="text-sm font-semibold">{t("NFC tag · opens the Logbook", "شريحة NFC · تفتح السجل")}</h3>
          <p dir="ltr" className="mt-1 break-all rounded-lg border border-line bg-field p-3 text-xs">{links.nfcLink}</p>
          <Button look="text" onClick={() => copy(links.nfcLink)}>{t("Copy link", "نسخ الرابط")}</Button>
        </div>
        <div>
          <h3 className="text-sm font-semibold">{t("QR code · opens Access", "رمز QR · يفتح الخدمات")}</h3>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={links.qrImage} alt={t("QR code", "رمز QR")} className="mt-2 w-44 rounded-lg bg-white p-2" />
          <div className="flex gap-4">
            <Button look="text" onClick={() => copy(links.qrLink)}>{t("Copy link", "نسخ الرابط")}</Button>
            <a href={links.qrImage} download={`${id}-qr.png`} className="inline-flex min-h-11 items-center text-sm font-semibold text-gold hover:underline">
              {t("Download image", "تنزيل الصورة")}
            </a>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
