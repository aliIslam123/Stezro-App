"use client";

import Link from "next/link";
import { useEffect } from "react";
import { carName, ltr, useData, useParam, useUi } from "@/ui/core";
import { Actions, Button, Chip, Facts, FileLink, List, Load, Note, Page, Panel, Photos, send, Split, Tabs, useAsk } from "@/ui/kit";
import { useStates } from "@/ui/states";

const WAITING = ["SUBMITTED", "UNDER_REVIEW"];

export default function LogbookPage() {
  const { t, pick, date, dateTime, km } = useUi();
  const { state } = useStates();
  const [tab, setTab] = useParam("tab");
  const [id, setId] = useParam("id");
  const [addFor, setAddFor] = useParam("add");
  const data = useData("/admin/logbook");
  const vehicles = useData<{ items: any[] }>("/admin/vehicles", 120);
  const rules = useData<{ services: { routeKey: string; name: string; nameAr: string }[] }>("/admin/rules", 300);
  const [dialog, ask] = useAsk();
  const view = tab ?? "review";

  const source = (s: string) =>
    ({ OWNER: t("Sent by the owner", "أرسله المالك"), PARTNER: t("Sent by the partner", "أرسله الشريك"), INSPECTION: t("From inspection", "من الفحص") })[s] ?? t("Recorded by Sterzo", "سجلته ستيرزو");

  // Maintenance rules count from records linked to the same work.
  const work = {
    name: "serviceKey",
    label: t("Counts for", "يُحسب لخدمة"),
    type: "select" as const,
    clears: true,
    options: [["", t("Nothing", "لا شيء")], ...(rules.data?.services ?? []).map((s) => [s.routeKey, pick(s.name, s.nameAr)])] as [string, string][],
    hint: t("Pulse counts the next service from this record.", "يحسب النبض الخدمة القادمة من هذا السجل."),
  };
  const add = (vehicleId?: string) =>
    ask({
      title: t("Add record", "إضافة سجل"),
      text: t("It is saved as verified by Sterzo.", "يُحفظ كسجل موثق من ستيرزو."),
      fields: [
        { name: "vehicleId", label: t("Vehicle", "السيارة"), type: "select", required: true, value: vehicleId, options: (vehicles.data?.items ?? []).map((v) => [v.id, `${v.make} ${v.model} · ${v.sterzoId}`]) },
        { name: "recordType", label: t("What was done", "ما تم عمله"), required: true },
        { name: "recordDate", label: t("Date", "التاريخ"), type: "date", required: true, half: true },
        { name: "mileage", label: t("Mileage (km)", "قراءة العداد (كم)"), type: "number", required: true, half: true },
        { name: "providerName", label: t("Done by", "الجهة المنفذة"), value: "Sterzo", required: true },
        work,
        { name: "notes", label: t("Details", "التفاصيل"), type: "textarea" },
        { name: "documentPath", label: t("Document", "المستند"), type: "file" },
      ],
      submit: t("Add record", "إضافة السجل"),
      done: t("Record added to the Logbook.", "تمت إضافة السجل."),
      run: (b) => send("/admin/logbook", "POST", b),
    });

  // "Add record" on a vehicle page lands here with the vehicle chosen.
  useEffect(() => {
    if (addFor && vehicles.data) {
      add(addFor);
      setAddFor(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addFor, vehicles.data]);

  const review = (r: any, verificationStatus: string, title: string, text: string) =>
    ask({
      title,
      text,
      fields: [{ name: "reviewerNotes", label: t("Reason for the owner", "السبب الذي سيراه المالك"), type: "textarea", required: true }],
      submit: title,
      danger: verificationStatus === "REJECTED",
      done: t("The owner was told.", "وصل الرد إلى المالك."),
      run: (b) => send(`/admin/logbook/${r.id}/review`, "PATCH", { ...b, verificationStatus }),
    });

  return (
    <Page
      title={t("Logbook Review", "مراجعة السجل")}
      text={t("Check what owners and partners send before it becomes part of the vehicle's history.", "راجع ما يرسله الملاك والشركاء قبل أن يصبح جزءًا من تاريخ السيارة.")}
      action={<Button onClick={() => add()} disabled={!vehicles.data}>{t("Add record", "إضافة سجل")}</Button>}
    >
      <Load from={data}>
        {({ records, conflicts }) => {
          const groups: Record<string, any[]> = {
            review: records.filter((r: any) => WAITING.includes(r.verificationStatus)),
            documents: records.filter((r: any) => r.documentUrl || r.photos.length),
            verified: records.filter((r: any) => r.verificationStatus === "VERIFIED"),
            returned: records.filter((r: any) => ["NEEDS_UPDATE", "REJECTED"].includes(r.verificationStatus)),
          };
          const record = view !== "mileage" && records.find((r: any) => r.id === id);
          const conflict = view === "mileage" && conflicts.find((c: any) => c.id === id);
          return (
            <>
              <Tabs
                value={view}
                onChange={(v) => setTab(v === "review" ? null : v, { id: null })}
                items={[
                  ["review", t("Needs review", "تحتاج مراجعة"), groups.review.length],
                  ["mileage", t("Mileage conflicts", "تعارض العداد"), conflicts.length],
                  ["documents", t("Documents", "المستندات")],
                  ["verified", t("Verified", "موثقة")],
                  ["returned", t("Sent back", "أُعيدت")],
                ]}
              />
              <Split
                panel={
                  record ? (
                    <Panel title={record.recordType} text={carName(record.vehicle)} onClose={() => setId(null)}>
                      <Chip tone={state("record", record.verificationStatus).tone}>{state("record", record.verificationStatus).label}</Chip>
                      <Facts
                        rows={[
                          ["STERZO ID", ltr(record.vehicle.sterzoId)],
                          [t("Date", "التاريخ"), date(record.recordDate)],
                          [t("Mileage", "العداد"), km(record.mileage)],
                          [t("Done by", "الجهة المنفذة"), record.providerName],
                          [t("Source", "المصدر"), source(record.sourceType)],
                          [t("Owner", "المالك"), record.ownerName],
                          [t("Details", "التفاصيل"), record.notes],
                          [t("Your last note", "آخر ملاحظة"), record.reviewerNotes],
                        ]}
                      />
                      <FileLink url={record.documentUrl}>{t("Open document", "فتح المستند")}</FileLink>
                      <Photos urls={record.photos} />
                      {WAITING.includes(record.verificationStatus) && (
                        <Actions>
                          <Button
                            onClick={() =>
                              ask({
                                title: t("Verify record", "اعتماد السجل"),
                                fields: [{ ...work, value: record.serviceKey ?? "" }],
                                submit: t("Verify record", "اعتماد السجل"),
                                run: (b) => send(`/admin/logbook/${record.id}/review`, "PATCH", { ...b, verificationStatus: "VERIFIED" }),
                              })
                            }
                          >
                            {t("Verify record", "اعتماد السجل")}
                          </Button>
                          <Button look="line" onClick={() => review(record, "NEEDS_UPDATE", t("Ask for changes", "طلب تعديل"), t("The owner can correct it and send it again.", "يمكن للمالك تصحيحه وإرساله مرة أخرى."))}>
                            {t("Ask for changes", "طلب تعديل")}
                          </Button>
                          <Button look="bad" onClick={() => review(record, "REJECTED", t("Do not accept", "رفض السجل"), t("It stays out of the vehicle's verified history.", "لن يدخل ضمن السجل الموثق للسيارة."))}>
                            {t("Do not accept", "رفض السجل")}
                          </Button>
                        </Actions>
                      )}
                      <Link href={`/vehicles?id=${record.vehicleId}&section=logbook`} className="inline-flex min-h-11 items-center text-sm font-semibold text-gold hover:underline">
                        {t("Open vehicle", "فتح السيارة")}
                      </Link>
                    </Panel>
                  ) : conflict ? (
                    <Panel title={km(conflict.value)} text={carName(conflict.vehicle)} onClose={() => setId(null)}>
                      <Facts
                        rows={[
                          [t("Reading on file", "القراءة المسجلة"), km(conflict.vehicle.mileage)],
                          [t("New reading", "القراءة الجديدة"), km(conflict.value)],
                          [t("Sent", "أُرسلت في"), dateTime(conflict.recordedAt)],
                          [t("Source", "المصدر"), source(conflict.source)],
                        ]}
                      />
                      <Note>{t("The new reading is lower than the one on file. Check with the owner or the partner before you accept it.", "القراءة الجديدة أقل من المسجلة. تأكد من المالك أو الشريك قبل قبولها.")}</Note>
                      <Actions>
                        <Button onClick={() => send(`/admin/mileage/${conflict.id}/review`, "POST", { decision: "ACCEPT" }).then(() => setId(null))}>{t("Use the new reading", "اعتماد القراءة الجديدة")}</Button>
                        <Button look="line" onClick={() => send(`/admin/mileage/${conflict.id}/review`, "POST", { decision: "REJECT" }).then(() => setId(null))}>{t("Keep the reading on file", "الإبقاء على المسجلة")}</Button>
                      </Actions>
                    </Panel>
                  ) : null
                }
              >
                {view === "mileage" ? (
                  <List<any>
                    key="mileage"
                    rows={conflicts}
                    selected={id}
                    onSelect={setId}
                    empty={t("No conflicts. Every reading makes sense.", "لا يوجد تعارض في القراءات.")}
                    columns={[
                      { head: t("Vehicle", "السيارة"), cell: (c) => carName(c.vehicle) },
                      { head: t("On file", "المسجلة"), cell: (c) => km(c.vehicle.mileage) },
                      { head: t("New reading", "الجديدة"), cell: (c) => km(c.value) },
                      { head: t("Sent", "أُرسلت في"), cell: (c) => dateTime(c.recordedAt) },
                    ]}
                  />
                ) : (
                  <List<any>
                    key={view}
                    rows={groups[view] ?? groups.review}
                    selected={id}
                    onSelect={setId}
                    search={(r) => `${r.recordType} ${r.providerName} ${r.ownerName ?? ""} ${r.vehicle.make} ${r.vehicle.model} ${r.vehicle.sterzoId}`}
                    empty={view === "review" ? t("Nothing to review.", "لا يوجد ما يحتاج مراجعة.") : t("Nothing here.", "لا يوجد شيء هنا.")}
                    columns={[
                      { head: t("Record", "السجل"), cell: (r) => r.recordType },
                      { head: t("Vehicle", "السيارة"), cell: (r) => carName(r.vehicle) },
                      { head: t("Source", "المصدر"), cell: (r) => source(r.sourceType) },
                      { head: t("Date", "التاريخ"), cell: (r) => date(r.recordDate) },
                      { head: t("Status", "الحالة"), cell: (r) => <Chip tone={state("record", r.verificationStatus).tone}>{state("record", r.verificationStatus).label}</Chip> },
                    ]}
                  />
                )}
              </Split>
            </>
          );
        }}
      </Load>
      {dialog}
    </Page>
  );
}
