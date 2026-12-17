"use client";

import { useState } from "react";
import { ltr, useData, useParam, useUi } from "@/ui/core";
import { CredentialsDialog, temporaryPassword, type Credentials } from "@/credentials";
import { Actions, Button, Chip, Facts, List, Load, Note, Page, Panel, Photo, send, Split, Tabs, useAsk } from "@/ui/kit";
import { useStates } from "@/ui/states";

type Partner = {
  id: string;
  businessName: string;
  businessNameAr: string | null;
  category: string;
  phone: string;
  status: string;
  isSterzoSelect: boolean;
  commissionPct: number;
  description: string | null;
  coverUrl: string | null;
  user: { id: string; username: string | null; email: string | null; status: string };
  branches: { id: string; name: string; nameAr: string | null; city: string; address: string; status: string; latitude: number | null }[];
  partnerServices: { id: string; activeStatus: boolean; service: { name: string; nameAr: string | null } }[];
  _count: { bookings: number; roadsideRequests: number; products: number };
};

/** Ready to appear to customers: a branch, and something to offer. */
const ready = (p: Partner) => p.branches.some((b) => b.status === "ACTIVE") && (p.partnerServices.some((s) => s.activeStatus) || p._count.products > 0);

export default function PartnersPage() {
  const { t, pick, num } = useUi();
  const { category, categories } = useStates();
  const [tab, setTab] = useParam("tab");
  const [id, setId] = useParam("id");
  const partners = useData<{ items: Partner[] }>("/admin/partners");
  const [dialog, ask] = useAsk();
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const view = tab ?? "all";

  const status = (p: Partner) => (p.status !== "ACTIVE" ? { label: t("Paused", "متوقف"), tone: "calm" as const } : ready(p) ? { label: t("Active", "نشط"), tone: "good" as const } : { label: t("Setting up", "قيد الإعداد"), tone: "wait" as const });

  const add = () =>
    ask({
      title: t("Add partner", "إضافة شريك"),
      text: t("The partner signs in to the partner portal, then adds services, prices and hours.", "يدخل الشريك إلى موقع الشركاء، ثم يضيف الخدمات والأسعار ومواعيد العمل."),
      fields: [
        { name: "businessName", label: t("Business name (English)", "اسم النشاط بالإنجليزية"), required: true, half: true },
        { name: "businessNameAr", label: t("Business name (Arabic)", "اسم النشاط بالعربية"), half: true },
        { name: "category", label: t("Section", "القسم"), type: "select", options: categories.filter(([k]) => k !== "ROAD_READY"), required: true, half: true },
        { name: "phone", label: t("Phone", "الهاتف"), required: true, latin: true, half: true },
        { name: "email", label: t("Email", "البريد الإلكتروني"), required: true, latin: true, half: true },
        { name: "username", label: t("Username", "اسم المستخدم"), required: true, latin: true, half: true },
        { name: "password", label: t("Temporary password", "كلمة مرور مؤقتة"), value: temporaryPassword(), required: true, latin: true },
        { name: "branchName", label: t("First branch", "الفرع الأول"), value: "Main branch", required: true, half: true },
        { name: "branchCity", label: t("City", "المدينة"), value: "Cairo", required: true, half: true },
        { name: "branchAddress", label: t("Address", "العنوان"), required: true },
        { name: "isSterzoSelect", label: t("Show in Sterzo Select", "إظهاره في Sterzo Select"), type: "check" },
      ],
      submit: t("Add partner", "إضافة الشريك"),
      run: async (b) => {
        await send("/admin/partners", "POST", b);
        setCredentials({ name: b.businessName, username: b.username.toLowerCase(), password: b.password });
      },
    });

  return (
    <Page
      title={t("Partners", "الشركاء")}
      text={t("The workshops, detailers, parts desks and roadside providers customers can reach.", "مراكز الخدمة والتلميع وقطع الغيار والمساعدة على الطريق المتاحة للعملاء.")}
      action={<Button onClick={add}>{t("Add partner", "إضافة شريك")}</Button>}
    >
      <Load from={partners}>
        {({ items }) => {
          const groups: Record<string, Partner[]> = {
            all: items,
            active: items.filter((p) => p.status === "ACTIVE" && ready(p)),
            setup: items.filter((p) => p.status === "ACTIVE" && !ready(p)),
            paused: items.filter((p) => p.status !== "ACTIVE"),
          };
          const p = items.find((x) => x.id === id);
          return (
            <>
              <Tabs
                value={view}
                onChange={(v) => setTab(v === "all" ? null : v, { id: null })}
                items={[
                  ["all", t("All", "الكل"), items.length],
                  ["active", t("Active", "نشط"), groups.active.length],
                  ["setup", t("Setting up", "قيد الإعداد"), groups.setup.length],
                  ["paused", t("Paused", "متوقف"), groups.paused.length],
                ]}
              />
              <Split
                panel={
                  p && (
                    <Panel title={pick(p.businessName, p.businessNameAr)} text={category(p.category)} onClose={() => setId(null)}>
                      {p.coverUrl && <Photo url={p.coverUrl} alt="" className="aspect-[2/1] w-full rounded-lg" />}
                      <div className="flex flex-wrap gap-2">
                        <Chip tone={status(p).tone}>{status(p).label}</Chip>
                        {p.isSterzoSelect && <Chip tone="good">Sterzo Select</Chip>}
                      </div>
                      {p.status === "ACTIVE" && !ready(p) && <Note>{t("Customers do not see this partner yet. It still needs an active branch and a service or product.", "لا يظهر هذا الشريك للعملاء بعد. ما زال يحتاج فرعًا نشطًا وخدمة أو منتجًا.")}</Note>}
                      <Facts
                        rows={[
                          [t("Username", "اسم المستخدم"), ltr(p.user.username)],
                          [t("Phone", "الهاتف"), ltr(p.phone)],
                          [t("Email", "البريد الإلكتروني"), ltr(p.user.email)],
                          [t("Commission", "العمولة"), `${p.commissionPct}%`],
                          [t("Branches", "الفروع"), p.branches.map((b) => `${pick(b.name, b.nameAr)} · ${b.address}${b.latitude === null ? ` (${t("no map location", "بدون موقع على الخريطة")})` : ""}`).join("\n")],
                          [t("Services", "الخدمات"), p.partnerServices.filter((s) => s.activeStatus).map((s) => pick(s.service.name, s.service.nameAr)).join(t(", ", "، "))],
                          [t("Work so far", "العمل حتى الآن"), t(`${num(p._count.bookings)} bookings, ${num(p._count.roadsideRequests)} roadside jobs, ${num(p._count.products)} products`, `${num(p._count.bookings)} حجز، ${num(p._count.roadsideRequests)} مهمة طريق، ${num(p._count.products)} منتج`)],
                        ]}
                      />
                      <Actions>
                        <Button
                          onClick={() =>
                            ask({
                              title: t("Partner agreement", "اتفاق الشريك"),
                              fields: [
                                { name: "commissionPct", label: t("Commission on completed work (%)", "العمولة على الأعمال المكتملة (%)"), type: "number", value: p.commissionPct, required: true },
                                { name: "isSterzoSelect", label: t("Show in Sterzo Select", "إظهاره في Sterzo Select"), type: "check", value: p.isSterzoSelect },
                              ],
                              submit: t("Save", "حفظ"),
                              done: t("Agreement saved.", "تم حفظ الاتفاق."),
                              run: (b) => send(`/admin/partners/${p.id}`, "PATCH", b),
                            })
                          }
                        >
                          {t("Edit agreement", "تعديل الاتفاق")}
                        </Button>
                        <Button
                          look="line"
                          onClick={() =>
                            ask({
                              title: t("Reset password", "إعادة تعيين كلمة المرور"),
                              text: t(`${p.businessName} is signed out everywhere.`, `سيتم تسجيل خروج ${pick(p.businessName, p.businessNameAr)} من كل الأجهزة.`),
                              fields: [{ name: "password", label: t("Temporary password", "كلمة مرور مؤقتة"), value: temporaryPassword(), required: true, latin: true }],
                              submit: t("Reset password", "إعادة التعيين"),
                              run: async (b) => {
                                await send(`/admin/users/${p.user.id}/reset-password`, "POST", b);
                                setCredentials({ name: p.businessName, username: p.user.username ?? p.user.email ?? "", password: b.password });
                              },
                            })
                          }
                        >
                          {t("Reset password", "إعادة تعيين كلمة المرور")}
                        </Button>
                        <Button
                          look={p.status === "ACTIVE" ? "bad" : "line"}
                          onClick={() =>
                            ask({
                              title: p.status === "ACTIVE" ? t("Pause this partner?", "إيقاف هذا الشريك؟") : t("Activate this partner?", "تفعيل هذا الشريك؟"),
                              text:
                                p.status === "ACTIVE"
                                  ? t("New customers cannot find or book it. Work already agreed continues.", "لن يجده العملاء ولن يتم الحجز معه. وتستمر الأعمال المتفق عليها.")
                                  : t("Customers can find and book it again.", "يمكن للعملاء رؤيته والحجز معه مرة أخرى."),
                              submit: p.status === "ACTIVE" ? t("Pause partner", "إيقاف الشريك") : t("Activate partner", "تفعيل الشريك"),
                              danger: p.status === "ACTIVE",
                              run: () => send(`/admin/partners/${p.id}`, "PATCH", { status: p.status === "ACTIVE" ? "INACTIVE" : "ACTIVE" }),
                            })
                          }
                        >
                          {p.status === "ACTIVE" ? t("Pause partner", "إيقاف الشريك") : t("Activate partner", "تفعيل الشريك")}
                        </Button>
                      </Actions>
                    </Panel>
                  )
                }
              >
                <List
                  key={view}
                  rows={groups[view] ?? items}
                  selected={id}
                  onSelect={setId}
                  search={(x) => `${x.businessName} ${x.businessNameAr ?? ""} ${x.phone} ${x.branches.map((b) => b.city).join(" ")}`}
                  empty={t("No partners here.", "لا يوجد شركاء هنا.")}
                  columns={[
                    { head: t("Partner", "الشريك"), cell: (x) => pick(x.businessName, x.businessNameAr) },
                    { head: t("Section", "القسم"), cell: (x) => category(x.category) },
                    { head: t("City", "المدينة"), cell: (x) => [...new Set(x.branches.map((b) => b.city))].join(t(", ", "، ")) },
                    { head: t("Phone", "الهاتف"), cell: (x) => ltr(x.phone) },
                    { head: t("Status", "الحالة"), cell: (x) => <Chip tone={status(x).tone}>{status(x).label}</Chip> },
                  ]}
                />
              </Split>
            </>
          );
        }}
      </Load>
      {dialog}
      {credentials && <CredentialsDialog value={credentials} onClose={() => setCredentials(null)} />}
    </Page>
  );
}
