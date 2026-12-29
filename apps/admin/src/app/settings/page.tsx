"use client";

import { useState } from "react";
import { ApiError } from "@/ui/api";
import { ltr, useData, useParam, useUi } from "@/ui/core";
import { CredentialsDialog, temporaryPassword, type Credentials } from "@/credentials";
import { Button, Card, Chip, Form, List, Load, Page, send, Tabs, useAsk } from "@/ui/kit";

export default function SettingsPage() {
  const { t, date, dateTime, toast } = useUi();
  const [tab, setTab] = useParam("tab");
  const view = tab ?? "staff";
  const me = useData("/auth/me", 300);
  const staff = useData<{ items: any[] }>(view === "staff" ? "/admin/staff" : null);
  const audit = useData<{ items: any[] }>(view === "audit" ? "/admin/audit-logs" : null);
  const settings = useData(view === "app" ? "/admin/settings" : null, 300);
  const [dialog, ask] = useAsk();
  const [credentials, setCredentials] = useState<Credentials | null>(null);

  const roles: [string, string][] = [
    ["FULL", t("Full access", "صلاحية كاملة")],
    ["OPERATIONS", t("Daily work: no accounts or settings", "الشغل اليومي: بدون الحسابات والإعدادات")],
    ["CONTENT", t("Articles and photos only", "المقالات والصور فقط")],
  ];
  const role = (value?: string) => ({ name: "staffRole", label: t("What they can use", "الصلاحية"), type: "select" as const, required: true, value: value ?? "OPERATIONS", options: roles });

  const add = () =>
    ask({
      title: t("Add staff", "إضافة موظف"),
      fields: [
        { name: "name", label: t("Name", "الاسم"), required: true },
        { name: "username", label: t("Username", "اسم المستخدم"), required: true, latin: true },
        { name: "email", label: t("Email", "البريد الإلكتروني"), latin: true },
        role(),
        { name: "password", label: t("Temporary password", "كلمة مرور مؤقتة"), value: temporaryPassword(), required: true, latin: true },
      ],
      submit: t("Add staff", "إضافة الموظف"),
      run: async (b) => {
        await send("/admin/staff", "POST", b);
        setCredentials({ name: b.name, username: b.username.toLowerCase(), password: b.password });
      },
    });

  /** "INVOICE_VERIFIED" reads as "Invoice verified". */
  const action = (a: string) => a.charAt(0) + a.slice(1).toLowerCase().replaceAll("_", " ");

  return (
    <Page
      title={t("Settings", "الإعدادات")}
      text={t("Staff, what changed and the details customers see.", "الموظفون وسجل التغييرات والبيانات التي يراها العملاء.")}
      action={view === "staff" && <Button onClick={add}>{t("Add staff", "إضافة موظف")}</Button>}
    >
      <Tabs
        value={view}
        onChange={(v) => setTab(v === "staff" ? null : v)}
        items={[
          ["staff", t("Staff", "الموظفون")],
          ["app", t("App", "التطبيق")],
          ["audit", t("Change history", "سجل التغييرات")],
        ]}
      />

      {view === "staff" && (
        <Load from={staff}>
          {({ items }) => (
            <List
              rows={items}
              empty={t("No staff yet.", "لا يوجد موظفون بعد.")}
              columns={[
                { head: t("Name", "الاسم"), cell: (u) => u.name },
                { head: t("Username", "اسم المستخدم"), cell: (u) => ltr(u.username) },
                { head: t("Role", "الصلاحية"), cell: (u) => roles.find(([k]) => k === u.staffRole)?.[1] },
                { head: t("Since", "منذ"), cell: (u) => date(u.createdAt) },
                { head: t("Access", "الدخول"), cell: (u) => <Chip tone={u.status !== "ACTIVE" ? "bad" : u.mustChangePassword ? "wait" : "good"}>{u.status !== "ACTIVE" ? t("Suspended", "موقوف") : u.mustChangePassword ? t("Not activated", "لم يُفعّل") : t("Active", "نشط")}</Chip> },
                {
                  head: t("Change", "تغيير"),
                  cell: (u) =>
                    u.id === me.data?.id ? (
                      <span className="text-faint">{t("You", "أنت")}</span>
                    ) : (
                      <span className="flex flex-wrap gap-3">
                        <Button look="text" onClick={() => ask({ title: t("Change role", "تغيير الصلاحية"), text: u.name, fields: [role(u.staffRole)], submit: t("Save", "حفظ"), run: (b) => send(`/admin/staff/${u.id}`, "PATCH", b) })}>
                          {t("Change role", "تغيير الصلاحية")}
                        </Button>
                        <Button
                          look="text"
                          onClick={() =>
                            ask({
                              title: t("Reset password", "إعادة تعيين كلمة المرور"),
                              text: u.name,
                              fields: [{ name: "password", label: t("Temporary password", "كلمة مرور مؤقتة"), value: temporaryPassword(), required: true, latin: true }],
                              submit: t("Reset password", "إعادة التعيين"),
                              run: async (b) => {
                                await send(`/admin/users/${u.id}/reset-password`, "POST", b);
                                setCredentials({ name: u.name, username: u.username, password: b.password });
                              },
                            })
                          }
                        >
                          {t("Reset password", "إعادة تعيين كلمة المرور")}
                        </Button>
                        <Button
                          look="text"
                          onClick={() =>
                            ask({
                              title: u.status === "ACTIVE" ? t("Remove access?", "إلغاء الصلاحية؟") : t("Give access back?", "إعادة الصلاحية؟"),
                              text: u.name,
                              submit: u.status === "ACTIVE" ? t("Remove access", "إلغاء الصلاحية") : t("Give access", "إعادة الصلاحية"),
                              danger: u.status === "ACTIVE",
                              run: () => send(`/admin/users/${u.id}`, "PATCH", { status: u.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" }),
                            })
                          }
                        >
                          {u.status === "ACTIVE" ? t("Remove access", "إلغاء الصلاحية") : t("Give access", "إعادة الصلاحية")}
                        </Button>
                      </span>
                    ),
                },
              ]}
            />
          )}
        </Load>
      )}

      {view === "app" && (
        <Load from={settings}>
          {(s) => (
            <Card className="max-w-3xl p-5">
              <Form
                fields={[
                  { name: "supportPhone", label: t("Support phone", "هاتف الدعم"), value: s.supportPhone, latin: true, half: true, blank: true },
                  { name: "supportWhatsapp", label: t("WhatsApp number", "رقم واتساب"), value: s.supportWhatsapp, latin: true, half: true, blank: true },
                  { name: "supportEmail", label: t("Support email", "بريد الدعم"), value: s.supportEmail, latin: true, blank: true },
                  { name: "bookingReminderHours", label: t("Remind customers before a booking (hours)", "تذكير العميل قبل الموعد (ساعات)"), value: s.bookingReminderHours.join(", "), latin: true, blank: true, hint: t("Example: 24, 2. Empty stops the reminders.", "مثال: 24, 2. اتركه فارغًا لإيقاف التذكير.") },
                  { name: "quietFrom", label: t("No routine messages from", "لا رسائل عادية من"), type: "time", required: true, half: true, value: s.quietFrom },
                  { name: "quietTo", label: t("Until", "حتى"), type: "time", required: true, half: true, value: s.quietTo },
                  { name: "privacyPolicy", label: t("Privacy policy (English)", "سياسة الخصوصية بالإنجليزية"), type: "textarea", rows: 6, value: s.privacyPolicy, blank: true },
                  { name: "privacyPolicyAr", label: t("Privacy policy (Arabic)", "سياسة الخصوصية بالعربية"), type: "textarea", rows: 6, value: s.privacyPolicyAr, blank: true },
                  { name: "termsOfUse", label: t("Terms of use (English)", "شروط الاستخدام بالإنجليزية"), type: "textarea", rows: 6, value: s.termsOfUse, blank: true },
                  { name: "termsOfUseAr", label: t("Terms of use (Arabic)", "شروط الاستخدام بالعربية"), type: "textarea", rows: 6, value: s.termsOfUseAr, blank: true },
                ]}
                submit={t("Save", "حفظ")}
                onSubmit={async (b) => {
                  const hours = String(b.bookingReminderHours).split(/[,،\s]+/).filter(Boolean).map(Number);
                  if (hours.some((h) => !Number.isInteger(h))) throw new ApiError("HOURS", "Write the hours as numbers, such as 24, 2.", "اكتب الساعات بالأرقام، مثل 24, 2.");
                  await send("/admin/settings", "PATCH", { ...b, bookingReminderHours: hours });
                  toast(t("Saved. Customers see it now.", "تم الحفظ. يراها العملاء الآن."));
                }}
              />
            </Card>
          )}
        </Load>
      )}

      {view === "audit" && (
        <Load from={audit}>
          {({ items }) => (
            <List
              rows={items}
              search={(a) => `${action(a.action)} ${a.actor?.name ?? ""} ${a.entityType}`}
              empty={t("No changes yet.", "لا توجد تغييرات بعد.")}
              columns={[
                { head: t("Change", "التغيير"), cell: (a) => <span dir="ltr">{action(a.action)}</span> },
                { head: t("By", "بواسطة"), cell: (a) => a.actor?.name ?? t("System", "النظام") },
                { head: t("When", "الوقت"), cell: (a) => dateTime(a.createdAt) },
              ]}
            />
          )}
        </Load>
      )}
      {dialog}
      {credentials && <CredentialsDialog value={credentials} onClose={() => setCredentials(null)} />}
    </Page>
  );
}
