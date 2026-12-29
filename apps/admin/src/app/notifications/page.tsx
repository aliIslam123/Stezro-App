"use client";

import { useState } from "react";
import { ApiError } from "@/ui/api";
import { useData, useParam, useUi } from "@/ui/core";
import { Schedule } from "./schedule";
import { Button, Chip, Dialog, Facts, List, Load, Note, Page, send, Tabs, useAsk } from "@/ui/kit";

export default function NotificationsPage() {
  const { t, pick, dateTime, toast } = useUi();
  const [tab, setTab] = useParam("tab");
  const data = useData<{ items: any[] }>("/admin/notifications");
  const customers = useData<{ items: any[] }>("/admin/customers", 120);
  const vehicles = useData<{ items: any[] }>("/admin/vehicles", 120);
  const [dialog, ask] = useAsk();
  const [draft, setDraft] = useState<{ body: any; count: number; names: string[] } | null>(null);
  const view = tab ?? "all";
  const makes = [...new Set((vehicles.data?.items ?? []).map((v) => v.make as string))].sort();

  const create = () =>
    ask({
      title: t("Create message", "إنشاء رسالة"),
      text: t("It appears in the app's notifications right away. It is not an SMS or an email.", "تظهر فورًا في إشعارات التطبيق. وليست رسالة نصية أو بريدًا."),
      fields: [
        { name: "audience", label: t("Send to", "إرسال إلى"), type: "select", required: true, value: "ONE", options: [["ONE", t("One customer", "عميل واحد")], ["CUSTOMERS", t("All customers", "كل العملاء")], ["PARTNERS", t("All partners", "كل الشركاء")]] },
        { name: "userId", label: t("Customer", "العميل"), type: "select", required: true, show: (v) => v.audience === "ONE", options: (customers.data?.items ?? []).map((c) => [c.user.id, c.user.name]) },
        { name: "make", label: t("Only owners of", "ملاك ماركة محددة"), type: "select", show: (v) => v.audience === "CUSTOMERS", options: [["", t("Every make", "كل الماركات")], ...makes.map((m) => [m, m] as [string, string])] },
        { name: "title", label: t("Title (English)", "العنوان بالإنجليزية"), required: true, half: true },
        { name: "titleAr", label: t("Title (Arabic)", "العنوان بالعربية"), half: true },
        { name: "body", label: t("Message (English)", "الرسالة بالإنجليزية"), type: "textarea", rows: 3, required: true },
        { name: "bodyAr", label: t("Message (Arabic)", "الرسالة بالعربية"), type: "textarea", rows: 3 },
        {
          name: "priority",
          label: t("How it arrives", "طريقة الوصول"),
          type: "select",
          required: true,
          half: true,
          value: "3",
          options: [["2", t("Shows a banner", "تظهر كتنبيه")], ["3", t("Normal", "عادية")], ["4", t("Quiet", "هادئة")]],
        },
        { name: "deepLink", label: t("Opens", "تفتح"), type: "select", half: true, show: (v) => v.audience !== "PARTNERS", options: [["", t("Nothing", "لا شيء")], ["/garage", t("Garage", "الجراج")], ["/pulse", t("Pulse", "النبض")], ["/access", t("Access", "الخدمات")], ["/logbook", t("Logbook", "السجل")]] },
        { name: "later", label: t("Send it later", "إرسالها في وقت لاحق"), type: "check" },
        { name: "date", label: t("Date", "التاريخ"), type: "date", required: true, half: true, show: (v) => v.later },
        { name: "time", label: t("Time", "الوقت"), type: "time", required: true, half: true, show: (v) => v.later },
      ],
      submit: t("Review", "مراجعة"),
      run: async ({ later, date, time, ...b }) => {
        const body = { ...b, priority: Number(b.priority), ...(later ? { sendAt: new Date(`${date}T${time}`).toISOString() } : {}) };
        const who = await send("/admin/notifications/preview", "POST", { audience: b.audience, userId: b.userId, make: b.make });
        setDraft({ body, ...who });
      },
    });

  return (
    <Page
      title={t("Notifications", "الإشعارات")}
      text={t("What customers and partners were told, and whether they read it.", "ما وصل للعملاء والشركاء، وهل تمت قراءته.")}
      action={<Button onClick={create} disabled={!customers.data}>{t("Create message", "إنشاء رسالة")}</Button>}
    >
      <Load from={data}>
        {({ items }) => {
          const groups: Record<string, any[]> = {
            all: items,
            messages: items.filter((n) => n.type === "STERZO_MESSAGE"),
            pulse: items.filter((n) => /PULSE|COVERAGE|MAINTENANCE|REMINDER/.test(n.type)),
            unread: items.filter((n) => !n.readAt),
          };
          return (
            <>
              <Tabs
                value={view}
                onChange={(v) => setTab(v === "all" ? null : v)}
                items={[
                  ["all", t("All", "الكل")],
                  ["messages", t("Your messages", "رسائلك")],
                  ["pulse", t("Pulse", "النبض")],
                  ["scheduled", t("Automatic and scheduled", "التلقائية والمجدولة")],
                  ["unread", t("Not read yet", "لم تُقرأ بعد"), groups.unread.length],
                ]}
              />
              {view === "scheduled" ? <Schedule /> : <List
                key={view}
                rows={groups[view] ?? items}
                search={(n) => `${n.title} ${n.titleAr ?? ""} ${n.user.name}`}
                empty={t("Nothing here.", "لا يوجد شيء هنا.")}
                columns={[
                  {
                    head: t("Message", "الرسالة"),
                    cell: (n) => (
                      <span className="block max-w-xl">
                        <span className="font-semibold">{pick(n.title, n.titleAr)}</span>
                        <span className="mt-0.5 block text-sm font-normal text-soft">{pick(n.body, n.bodyAr)}</span>
                      </span>
                    ),
                  },
                  { head: t("To", "إلى"), cell: (n) => n.user.name },
                  { head: t("Sent", "أُرسلت في"), cell: (n) => dateTime(n.createdAt) },
                  { head: t("Status", "الحالة"), cell: (n) => <Chip tone={n.readAt ? "calm" : "wait"}>{n.readAt ? t("Read", "مقروءة") : t("Not read", "غير مقروءة")}</Chip> },
                ]}
              />}
            </>
          );
        }}
      </Load>
      {dialog}
      {draft && (
        <Dialog title={draft.body.sendAt ? t("Schedule this message?", "جدولة هذه الرسالة؟") : t("Send this message?", "إرسال هذه الرسالة؟")} onClose={() => setDraft(null)}>
          <div className="space-y-4">
            <div className="rounded-lg border border-line bg-side p-4">
              <p className="font-semibold">{pick(draft.body.title, draft.body.titleAr)}</p>
              <p className="mt-1 text-sm text-soft">{pick(draft.body.body, draft.body.bodyAr)}</p>
            </div>
            <Facts
              rows={[
                [t("Reaches", "تصل إلى"), t(`${draft.count}: ${draft.names.join(", ")}${draft.count > draft.names.length ? "…" : ""}`, `${draft.count}: ${draft.names.join("، ")}${draft.count > draft.names.length ? "…" : ""}`)],
                [t("When", "الوقت"), draft.body.sendAt ? dateTime(draft.body.sendAt) : t("Now", "الآن")],
              ]}
            />
            {!draft.body.titleAr && <Note>{t("There is no Arabic text. Arabic readers will see the English one.", "لا يوجد نص عربي. سيرى مستخدمو العربية النص الإنجليزي.")}</Note>}
            <Button
              className="w-full"
              disabled={draft.count === 0}
              onClick={async () => {
                const res = await send("/admin/notifications", "POST", draft.body);
                setDraft(null);
                if (res.status === "FAILED") throw new ApiError("FAILED", "It could not be sent. Try again from the scheduled tab.", "تعذر الإرسال. حاول مرة أخرى من تبويب المجدولة.");
                toast(draft.body.sendAt ? t("Message scheduled.", "تمت جدولة الرسالة.") : t(`Sent to ${res.recipients}.`, `تم الإرسال إلى ${res.recipients}.`));
              }}
            >
              {draft.body.sendAt ? t("Schedule message", "جدولة الرسالة") : t("Send message", "إرسال الرسالة")}
            </Button>
          </div>
        </Dialog>
      )}
    </Page>
  );
}
