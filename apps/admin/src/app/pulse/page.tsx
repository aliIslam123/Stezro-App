"use client";

import Link from "next/link";
import { carName, ltr, useData, useParam, useUi } from "@/ui/core";
import { Actions, Button, Chip, Facts, FileLink, List, Load, Page, Panel, send, Split, Tabs, useAsk } from "@/ui/kit";
import { useStates } from "@/ui/states";
import { useCoverageFields, useEventFields } from "./fields";
import { Rules } from "./rules";

export default function PulsePage() {
  const { t, pick, date, km } = useUi();
  const { state } = useStates();
  const [tab, setTab] = useParam("tab");
  const [id, setId] = useParam("id");
  const data = useData("/admin/pulse");
  const vehicles = useData<{ items: any[] }>("/admin/vehicles", 120);
  const [dialog, ask] = useAsk();
  const eventFields = useEventFields();
  const coverageFields = useCoverageFields();
  const view = tab ?? "events";
  const showsCoverage = view === "coverage" || view === "expiring";

  const vehicleField = {
    name: "vehicleId",
    label: t("Vehicle", "السيارة"),
    type: "select" as const,
    required: true,
    options: (vehicles.data?.items ?? []).map((v) => [v.id, `${v.make} ${v.model} · ${v.sterzoId}`] as [string, string]),
  };
  const addCoverage = () =>
    ask({
      title: t("Add coverage", "إضافة تغطية"),
      fields: [vehicleField, ...coverageFields()],
      submit: t("Add coverage", "إضافة التغطية"),
      done: t("Coverage added.", "تمت إضافة التغطية."),
      run: (b) => send("/admin/coverage", "POST", b),
    });
  const addEvent = () =>
    ask({ title: t("Add event", "إضافة حدث"), fields: [vehicleField, ...eventFields()], submit: t("Add event", "إضافة الحدث"), done: t("Event added.", "تمت إضافة الحدث."), run: (b) => send("/admin/events", "POST", b) });

  return (
    <Page
      title={t("Pulse & Coverage", "النبض والتغطية")}
      text={t("Dates, mileage and cover that keep each vehicle's Pulse right.", "المواعيد والعداد والتغطية التي تحافظ على دقة نبض كل سيارة.")}
      action={
        <>
          {!showsCoverage && view !== "rules" && <Button onClick={addEvent}>{t("Add event", "إضافة حدث")}</Button>}
          {showsCoverage && <Button onClick={addCoverage}>{t("Add coverage", "إضافة تغطية")}</Button>}
        </>
      }
    >
      <Load from={data}>
        {({ events, coverage }) => {
          const open = events.filter((e: any) => e.status === "UPCOMING");
          const maintenance = open.filter((e: any) => e.systemType !== "CHECK_IN" && e.category === "CARE");
          const groups: Record<string, any[]> = { events: open, maintenance, closed: events.filter((e: any) => e.status !== "UPCOMING") };
          const expiring = coverage.filter((c: any) => c.state !== "ACTIVE");
          const event = !showsCoverage && events.find((e: any) => e.id === id);
          const cover = showsCoverage && coverage.find((c: any) => c.id === id);
          return (
            <>
              <Tabs
                value={view}
                onChange={(v) => setTab(v === "events" ? null : v, { id: null })}
                items={[
                  ["events", t("Events", "الأحداث"), open.length],
                  ["maintenance", t("Maintenance", "الصيانة"), maintenance.length],
                  ["coverage", t("Warranty Wallet", "محفظة الضمانات"), coverage.length],
                  ["expiring", t("Needs attention", "تحتاج متابعة"), expiring.length],
                  ["closed", t("Past", "السابقة")],
                  ["rules", t("Maintenance rules", "قواعد الصيانة")],
                ]}
              />
              {view === "rules" ? <Rules /> : <Split
                panel={
                  event ? (
                    <Panel title={pick(event.title, event.titleAr)} text={carName(event.vehicle)} onClose={() => setId(null)}>
                      <Facts
                        rows={[
                          ["STERZO ID", ltr(event.vehicle.sterzoId)],
                          [t("Due date", "تاريخ الاستحقاق"), date(event.dueDate)],
                          [t("Due mileage", "العداد عند الاستحقاق"), km(event.dueMileage)],
                          [t("Mileage now", "العداد الآن"), km(event.vehicle.mileage)],
                          [t("Why it matters", "أهميته"), pick(event.description, event.descriptionAr)],
                          [t("Where it comes from", "مصدره"), pick(event.reason, event.reasonAr)],
                        ]}
                      />
                      {event.status === "UPCOMING" && (
                        <Actions>
                          <Button onClick={() => ask({ title: t("Edit event", "تعديل الحدث"), fields: eventFields(event), submit: t("Save", "حفظ"), done: t("Event saved.", "تم حفظ الحدث."), run: (b) => send(`/admin/events/${event.id}`, "PATCH", b) })}>
                            {t("Edit event", "تعديل الحدث")}
                          </Button>
                          <Button look="line" onClick={() => send(`/admin/events/${event.id}`, "PATCH", { status: "COMPLETED" })}>{t("Mark as done", "تم إنجازه")}</Button>
                          <Button look="line" onClick={() => send(`/admin/events/${event.id}`, "PATCH", { status: "DISMISSED" })}>{t("Remove from Pulse", "إزالته من النبض")}</Button>
                        </Actions>
                      )}
                      <VehicleLink id={event.vehicleId} />
                    </Panel>
                  ) : cover ? (
                    <Panel title={pick(cover.title, cover.titleAr)} text={carName(cover.vehicle)} onClose={() => setId(null)}>
                      <Facts
                        rows={[
                          [t("Status", "الحالة"), <Chip key="s" tone={state("coverage", cover.state).tone}>{state("coverage", cover.state).label}</Chip>],
                          [t("Provider", "الجهة"), cover.provider],
                          [t("Policy or certificate", "الوثيقة أو الشهادة"), ltr(cover.policyNumber)],
                          [t("Starts", "تبدأ"), date(cover.startDate)],
                          [t("Expires", "تنتهي"), [date(cover.expiryDate), km(cover.expiryMileage)].filter(Boolean).join(" · ")],
                          [t("Conditions", "الشروط"), cover.notes],
                          [t("Checked by Sterzo", "راجعتها ستيرزو"), cover.isVerified ? t("Yes", "نعم") : t("Not yet", "ليس بعد")],
                        ]}
                      />
                      <FileLink url={cover.documentUrl}>{t("Open document", "فتح المستند")}</FileLink>
                      <Actions>
                        <Button onClick={() => ask({ title: t("Edit coverage", "تعديل التغطية"), fields: coverageFields(cover), submit: t("Save", "حفظ"), done: t("Coverage saved.", "تم حفظ التغطية."), run: (b) => send(`/admin/coverage/${cover.id}`, "PATCH", b) })}>
                          {t("Edit coverage", "تعديل التغطية")}
                        </Button>
                        <Button
                          look="bad"
                          onClick={() =>
                            ask({
                              title: t("Remove this coverage?", "إزالة هذه التغطية؟"),
                              text: t("The owner no longer sees it. The record is kept in the archive.", "لن تظهر للمالك. ويبقى السجل في الأرشيف."),
                              submit: t("Remove", "إزالة"),
                              danger: true,
                              run: async () => {
                                await send(`/admin/coverage/${cover.id}`, "PATCH", { archive: true });
                                setId(null);
                              },
                            })
                          }
                        >
                          {t("Remove", "إزالة")}
                        </Button>
                      </Actions>
                      <VehicleLink id={cover.vehicleId} />
                    </Panel>
                  ) : null
                }
              >
                {showsCoverage ? (
                  <List<any>
                    key="coverage"
                    rows={view === "expiring" ? expiring : coverage}
                    selected={id}
                    onSelect={setId}
                    search={(c) => `${c.title} ${c.titleAr ?? ""} ${c.provider ?? ""} ${c.vehicle.make} ${c.vehicle.model} ${c.vehicle.sterzoId}`}
                    empty={t("Nothing here.", "لا يوجد شيء هنا.")}
                    columns={[
                      { head: t("Coverage", "التغطية"), cell: (c) => pick(c.title, c.titleAr) },
                      { head: t("Vehicle", "السيارة"), cell: (c) => carName(c.vehicle) },
                      { head: t("Expires", "تنتهي"), cell: (c) => [date(c.expiryDate), km(c.expiryMileage)].filter(Boolean).join(" · ") },
                      { head: t("Status", "الحالة"), cell: (c) => <Chip tone={state("coverage", c.state).tone}>{state("coverage", c.state).label}</Chip> },
                    ]}
                  />
                ) : (
                  <List<any>
                    key="events"
                    rows={groups[view] ?? open}
                    selected={id}
                    onSelect={setId}
                    search={(e) => `${e.title} ${e.titleAr ?? ""} ${e.vehicle.make} ${e.vehicle.model} ${e.vehicle.sterzoId}`}
                    empty={t("Nothing here.", "لا يوجد شيء هنا.")}
                    columns={[
                      { head: t("Event", "الحدث"), cell: (e) => pick(e.title, e.titleAr) },
                      { head: t("Vehicle", "السيارة"), cell: (e) => carName(e.vehicle) },
                      { head: t("Due", "الموعد"), cell: (e) => [date(e.dueDate), km(e.dueMileage)].filter(Boolean).join(" · ") },
                    ]}
                  />
                )}
              </Split>}
            </>
          );
        }}
      </Load>
      {dialog}
    </Page>
  );
}

function VehicleLink({ id }: { id: string }) {
  const { t } = useUi();
  return (
    <Link href={`/vehicles?id=${id}&section=pulse`} className="inline-flex min-h-11 items-center text-sm font-semibold text-gold hover:underline">
      {t("Open vehicle", "فتح السيارة")}
    </Link>
  );
}
