"use client";

import { useData, useParam, useUi } from "@/ui/core";
import { Button, Chip, List, Load, Page, send, Tabs, useAsk } from "@/ui/kit";

export default function NotificationsPage() {
  const { t, pick, dateTime, toast } = useUi();
  const [tab, setTab] = useParam("tab");
  const data = useData<{ items: any[] }>("/admin/notifications");
  const customers = useData<{ items: any[] }>("/admin/customers", 120);
  const [dialog, ask] = useAsk();
  const view = tab ?? "all";

  const create = () =>
    ask({
      title: t("Create message", "إنشاء رسالة"),
      text: t("It appears in the app's notifications right away. It is not an SMS or an email.", "تظهر فورًا في إشعارات التطبيق. وليست رسالة نصية أو بريدًا."),
      fields: [
        { name: "audience", label: t("Send to", "إرسال إلى"), type: "select", required: true, value: "ONE", options: [["ONE", t("One customer", "عميل واحد")], ["CUSTOMERS", t("All customers", "كل العملاء")], ["PARTNERS", t("All partners", "كل الشركاء")]] },
        { name: "userId", label: t("Customer", "العميل"), type: "select", required: true, show: (v) => v.audience === "ONE", options: (customers.data?.items ?? []).map((c) => [c.user.id, c.user.name]) },
        { name: "title", label: t("Title (English)", "العنوان بالإنجليزية"), required: true, half: true },
        { name: "titleAr", label: t("Title (Arabic)", "العنوان بالعربية"), half: true },
        { name: "body", label: t("Message (English)", "الرسالة بالإنجليزية"), type: "textarea", rows: 3, required: true },
        { name: "bodyAr", label: t("Message (Arabic)", "الرسالة بالعربية"), type: "textarea", rows: 3 },
      ],
      submit: t("Send message", "إرسال الرسالة"),
      run: async (b) => {
        const res = await send("/admin/notifications", "POST", b);
        toast(t(`Sent to ${res.recipients}.`, `تم الإرسال إلى ${res.recipients}.`));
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
                  ["unread", t("Not read yet", "لم تُقرأ بعد"), groups.unread.length],
                ]}
              />
              <List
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
              />
            </>
          );
        }}
      </Load>
      {dialog}
    </Page>
  );
}
