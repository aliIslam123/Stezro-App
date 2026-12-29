"use client";

import { useState } from "react";
import { ltr, useData, useParam, useUi } from "@/ui/core";
import { Button, Card, Form, List, Load, Note, Page, send, Tabs, useAsk } from "@/ui/kit";
import { useStates } from "@/ui/states";

export default function CommercialPage() {
  const { t, pick, num, egp } = useUi();
  const { category } = useStates();
  const [tab, setTab] = useParam("tab");
  const view = tab ?? "reconciliation";
  const settings = useData(view === "chapter" ? "/admin/settings" : null, 120);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const reconciliation = useData<{ items: any[] }>(view === "reconciliation" && month ? `/admin/reconciliation?month=${month}` : null);
  const partners = useData<{ items: any[] }>(view === "agreements" ? "/admin/partners" : null);
  const [dialog, ask] = useAsk();

  return (
    <Page title={t("Partner accounts", "حسابات الشركاء")} text={t("What each partner owes, the agreed commission and the length of the First Chapter.", "مستحقات كل شريك والعمولة المتفق عليها ومدة الفصل الأول.")}>
      <Tabs
        value={view}
        onChange={(v) => setTab(v === "reconciliation" ? null : v)}
        items={[
          ["reconciliation", t("Monthly statement", "التسوية الشهرية")],
          ["agreements", t("Agreements", "الاتفاقات")],
          ["chapter", t("First Chapter", "الفصل الأول")],
        ]}
      />

      {view === "chapter" && (
        <Load from={settings}>
          {(s) => (
            <Card className="max-w-lg p-5">
              <h2 className="font-semibold">{t("First Chapter length", "مدة الفصل الأول")}</h2>
              <p className="mb-4 mt-1 text-sm text-soft">{t("The welcome period counted from Signature Handover. It changes for every current owner.", "فترة الترحيب التي تبدأ من التسليم الرسمي. التغيير يسري على كل الملاك الحاليين.")}</p>
              <Form fields={[{ name: "firstChapterDays", label: t("Days", "عدد الأيام"), type: "number", value: s.firstChapterDays, required: true }]} submit={t("Save", "حفظ")} onSubmit={(b) => send("/admin/settings", "PATCH", b)} />
            </Card>
          )}
        </Load>
      )}

      {view === "agreements" && (
        <Load from={partners}>
          {({ items }) => (
            <List
              rows={items}
              search={(p) => p.businessName}
              empty={t("No partners yet.", "لا يوجد شركاء بعد.")}
              columns={[
                { head: t("Partner", "الشريك"), cell: (p) => pick(p.businessName, p.businessNameAr) },
                { head: t("Section", "القسم"), cell: (p) => category(p.category) },
                { head: t("Commission", "العمولة"), cell: (p) => ltr(`${p.commissionPct}%`) },
                {
                  head: t("Change", "تغيير"),
                  cell: (p) => (
                    <Button look="text" onClick={() => ask({ title: pick(p.businessName, p.businessNameAr), fields: [{ name: "commissionPct", label: t("Commission on completed work (%)", "العمولة على الأعمال المكتملة (%)"), type: "number", value: p.commissionPct, required: true }], submit: t("Save", "حفظ"), done: t("Agreement saved.", "تم حفظ الاتفاق."), run: (b) => send(`/admin/partners/${p.id}`, "PATCH", b) })}>
                      {t("Edit", "تعديل")}
                    </Button>
                  ),
                },
              ]}
            />
          )}
        </Load>
      )}

      {view === "reconciliation" && (
        <div className="grid gap-4">
          <label className="w-fit text-sm text-soft">
            {t("Month", "الشهر")}
            <input type="month" dir="ltr" value={month} onChange={(e) => setMonth(e.target.value)} className="mt-1.5 block h-11 rounded-lg border border-line bg-field px-3 text-ink" />
          </label>
          <Load from={reconciliation}>
            {({ items }) => (
              <List
                rows={items.filter((r) => r.jobs || r.vouchers).map((r) => ({ ...r, id: r.partnerId }))}
                empty={t("No completed work in this month.", "لا توجد أعمال مكتملة في هذا الشهر.")}
                columns={[
                  { head: t("Partner", "الشريك"), cell: (r) => r.businessName },
                  { head: t("Jobs", "الأعمال"), cell: (r) => num(r.jobs) },
                  { head: t("Work value", "قيمة الأعمال"), cell: (r) => egp(r.revenueEgp) },
                  { head: t("Commission", "العمولة"), cell: (r) => `${egp(r.commissionEgp)} (${r.commissionPct}%)` },
                  ...(items.some((r) => r.vouchers) ? [{ head: t("Vouchers", "القسائم"), cell: (r: any) => (r.vouchers ? `${egp(r.vouchersEgp)} (${r.vouchers})` : "—") }] : []),
                  {
                    head: t("Balance", "الصافي"),
                    cell: (r) =>
                      r.netDueToSterzoEgp >= 0
                        ? t(`Partner owes ${egp(r.netDueToSterzoEgp)}`, `على الشريك ${egp(r.netDueToSterzoEgp)}`)
                        : t(`Sterzo owes ${egp(-r.netDueToSterzoEgp)}`, `على ستيرزو ${egp(-r.netDueToSterzoEgp)}`),
                  },
                ]}
              />
            )}
          </Load>
          <Note>{t("This is a statement to settle outside the app. Sterzo does not collect or pay money here.", "هذا كشف للتسوية خارج التطبيق. لا يتم تحصيل أو دفع أموال من هنا.")}</Note>
        </div>
      )}
      {dialog}
    </Page>
  );
}
