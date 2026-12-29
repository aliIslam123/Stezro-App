"use client";

import { ltr, useData, useParam, useUi } from "@/ui/core";
import { Actions, Button, Chip, Facts, List, Load, Note, Panel, send, Split, useAsk, type Field, type Tone } from "@/ui/kit";

/** An approved rule adds the next service to the Pulse of every matching vehicle, counted from its last verified record. */
export function Rules() {
  const { t, pick, km, num, date } = useUi();
  const [id, setId] = useParam("id");
  const data = useData<{ items: any[]; services: { routeKey: string; name: string; nameAr: string }[] }>("/admin/rules");
  const [dialog, ask] = useAsk();

  const status: Record<string, [string, Tone]> = {
    DRAFT: [t("Waiting for approval", "في انتظار الاعتماد"), "wait"],
    APPROVED: [t("Working", "تعمل"), "good"],
    RETIRED: [t("Stopped", "متوقفة"), "calm"],
  };
  const chip = (r: any) => <Chip tone={status[r.status]?.[1]}>{status[r.status]?.[0]}</Chip>;
  const every = (r: any) => [r.intervalKm && km(r.intervalKm), r.intervalMonths && t(`${r.intervalMonths} months`, `${r.intervalMonths} شهر`)].filter(Boolean).join(t(" or ", " أو "));
  const cars = (r: any) => ltr([r.make, r.model, r.engine, (r.yearFrom || r.yearTo) && `${r.yearFrom ?? ""}–${r.yearTo ?? ""}`].filter(Boolean).join(" "));

  return (
    <Load from={data}>
      {({ items, services }) => {
        const r = items.find((x) => x.id === id);
        const service = (key: string) => {
          const s = services.find((x) => x.routeKey === key);
          return s ? pick(s.name, s.nameAr) : key;
        };
        const fields = (x: any = {}): Field[] => [
          { name: "title", label: t("Name (English)", "الاسم بالإنجليزية"), required: true, half: true, value: x.title },
          { name: "titleAr", label: t("Name (Arabic)", "الاسم بالعربية"), half: true, clears: true, value: x.titleAr },
          { name: "serviceKey", label: t("Service", "الخدمة"), type: "select", required: true, value: x.serviceKey, options: services.map((s) => [s.routeKey, pick(s.name, s.nameAr)]) },
          { name: "make", label: t("Make", "الماركة"), required: true, half: true, value: x.make },
          { name: "model", label: t("Model", "الموديل"), half: true, clears: true, value: x.model, hint: t("Empty means every model", "فارغ يعني كل الموديلات") },
          { name: "yearFrom", label: t("From year", "من سنة"), type: "number", half: true, clears: true, value: x.yearFrom },
          { name: "yearTo", label: t("To year", "إلى سنة"), type: "number", half: true, clears: true, value: x.yearTo },
          { name: "engine", label: t("Engine", "المحرك"), clears: true, value: x.engine },
          { name: "intervalKm", label: t("Every (km)", "كل (كم)"), type: "number", half: true, clears: true, value: x.intervalKm },
          { name: "intervalMonths", label: t("Or every (months)", "أو كل (شهر)"), type: "number", half: true, clears: true, value: x.intervalMonths, hint: t("Whichever comes first", "أيهما أقرب") },
          { name: "noticeKm", label: t("Tell the owner before (km)", "تنبيه المالك قبلها بـ (كم)"), type: "number", required: true, half: true, value: x.noticeKm ?? 500 },
          { name: "noticeDays", label: t("Or before (days)", "أو قبلها بـ (يوم)"), type: "number", required: true, half: true, value: x.noticeDays ?? 14 },
          { name: "source", label: t("Source of the interval", "مصدر هذه المدة"), required: true, value: x.source, hint: t("For example: the owner's manual and its page", "مثال: دليل السيارة ورقم الصفحة") },
        ];
        return (
          <Split
            panel={
              r && (
                <Panel title={pick(r.title, r.titleAr)} text={cars(r)} onClose={() => setId(null)}>
                  {chip(r)}
                  <Facts
                    rows={[
                      [t("Service", "الخدمة"), service(r.serviceKey)],
                      [t("Every", "كل"), every(r)],
                      [t("Owner is told before", "تنبيه المالك قبلها بـ"), t(`${km(r.noticeKm)} or ${r.noticeDays} days`, `${km(r.noticeKm)} أو ${r.noticeDays} يوم`)],
                      [t("Source", "المصدر"), r.source],
                      [t("Open in Pulse now", "ظاهرة في النبض الآن"), num(r.openEvents)],
                      [t("Version", "النسخة"), num(r.version)],
                      [t("Approved", "اعتُمدت في"), date(r.approvedAt)],
                    ]}
                  />
                  {r.status === "DRAFT" && <Note>{t("Owners see nothing until you approve it. Check the numbers against the source first.", "لا يظهر شيء للملاك قبل الاعتماد. راجع الأرقام مع المصدر أولًا.")}</Note>}
                  <Actions>
                    {r.status !== "APPROVED" && <Button onClick={() => send(`/admin/rules/${r.id}/status`, "POST", { status: "APPROVED" })}>{t("Approve and start", "اعتماد وتشغيل")}</Button>}
                    <Button look="line" onClick={() => ask({ title: t("Edit rule", "تعديل القاعدة"), text: r.status === "APPROVED" ? t("It stops until you approve it again.", "ستتوقف حتى تعتمدها مرة أخرى.") : undefined, fields: fields(r), submit: t("Save", "حفظ"), run: (v) => send(`/admin/rules/${r.id}`, "PUT", v) })}>
                      {t("Edit rule", "تعديل القاعدة")}
                    </Button>
                    {r.status === "APPROVED" && (
                      <Button look="bad" onClick={() => ask({ title: t("Stop this rule?", "إيقاف هذه القاعدة؟"), text: t("Its open reminders leave every Pulse. Past records stay.", "ستختفي تذكيراتها المفتوحة من النبض. وتبقى السجلات السابقة."), submit: t("Stop rule", "إيقاف القاعدة"), danger: true, run: () => send(`/admin/rules/${r.id}/status`, "POST", { status: "RETIRED" }) })}>
                        {t("Stop rule", "إيقاف القاعدة")}
                      </Button>
                    )}
                  </Actions>
                </Panel>
              )
            }
          >
            <List
              rows={items}
              selected={id}
              onSelect={setId}
              search={(x) => `${x.title} ${x.titleAr ?? ""} ${x.make} ${x.model ?? ""}`}
              empty={t("No rules yet. Add one and Pulse works out each car's next service by itself.", "لا توجد قواعد بعد. أضف قاعدة وسيحسب النبض موعد الخدمة القادمة لكل سيارة وحده.")}
              filter={<Button className="ms-auto" onClick={() => ask({ title: t("Add rule", "إضافة قاعدة"), text: t("It starts only after you approve it.", "تبدأ بعد اعتمادها فقط."), fields: fields(), submit: t("Add rule", "إضافة القاعدة"), run: (v) => send("/admin/rules", "POST", v) })}>{t("Add rule", "إضافة قاعدة")}</Button>}
              columns={[
                { head: t("Rule", "القاعدة"), cell: (x) => pick(x.title, x.titleAr) },
                { head: t("Vehicles", "السيارات"), cell: cars },
                { head: t("Every", "كل"), cell: every },
                { head: t("Open now", "مفتوحة الآن"), cell: (x) => num(x.openEvents) },
                { head: t("Status", "الحالة"), cell: chip },
              ]}
            />
            {dialog}
          </Split>
        );
      }}
    </Load>
  );
}
