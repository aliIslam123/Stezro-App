"use client";

import { useState } from "react";
import { ltr, useData, useParam, useUi } from "@/ui/core";
import { Button, Card, Chip, Form, List, Load, Note, Page, send, Tabs, useAsk, type Field } from "@/ui/kit";
import { useStates } from "@/ui/states";

export default function CommercialPage() {
  const { t, pick, num, egp, date } = useUi();
  const { category, categories } = useStates();
  const [tab, setTab] = useParam("tab");
  const view = tab ?? "privileges";
  const settings = useData("/admin/settings", 120);
  const rules = useData<{ items: any[] }>(view === "privileges" ? "/loyalty/rules" : null);
  const rewards = useData<{ items: any[] }>(view === "privileges" ? "/rewards" : null);
  const vouchers = useData<{ items: any[] }>(view === "vouchers" ? "/redemptions" : null);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const reconciliation = useData<{ items: any[] }>(view === "reconciliation" && month ? `/admin/reconciliation?month=${month}` : null);
  const partners = useData<{ items: any[] }>(view === "agreements" ? "/admin/partners" : null);
  const [dialog, ask] = useAsk();

  // ---------- Owner Privileges ----------

  const ruleText = (r: any) => {
    const where = r.serviceCategory ? category(r.serviceCategory) : t("All services", "كل الخدمات");
    if (r.ruleType === "BASE_RATE")
      return t(`${r.pointsPer100Egp} points for every EGP 100${r.maxPoints ? `, up to ${num(r.maxPoints)} per invoice` : ""}`, `${r.pointsPer100Egp} نقطة لكل 100 جنيه${r.maxPoints ? `، بحد أقصى ${num(r.maxPoints)} للفاتورة` : ""}`);
    if (r.ruleType === "CATEGORY_MULTIPLIER") return t(`${where}: ×${r.multiplier}`, `${where}: ×${r.multiplier}`);
    return t(`${num(r.bonusPoints)} extra points from ${egp(r.minInvoiceAmount)} · ${where}`, `${num(r.bonusPoints)} نقطة إضافية من ${egp(r.minInvoiceAmount)} · ${where}`);
  };
  const ruleFields = (type: string, r: any = {}): Field[] => [
    { name: "name", label: t("Name", "الاسم"), value: r.name, required: true },
    ...(type === "BASE_RATE"
      ? ([
          { name: "pointsPer100Egp", label: t("Points for every EGP 100", "نقاط لكل 100 جنيه"), type: "number", value: r.pointsPer100Egp, required: true, half: true },
          { name: "maxPoints", label: t("Most points per invoice", "الحد الأقصى للفاتورة"), type: "number", value: r.maxPoints, clears: true, half: true },
        ] as Field[])
      : ([{ name: "serviceCategory", label: t("Section", "القسم"), type: "select", clears: true, value: r.serviceCategory ?? "", options: [["", t("All services", "كل الخدمات")], ...categories.filter(([k]) => k !== "STERZO_SELECT")] }] as Field[])),
    ...(type === "CATEGORY_MULTIPLIER" ? ([{ name: "multiplier", label: t("Multiply points by", "مضاعفة النقاط في"), type: "number", value: r.multiplier, required: true }] as Field[]) : []),
    ...(["THRESHOLD_BONUS", "PROMOTION"].includes(type)
      ? ([
          { name: "minInvoiceAmount", label: t("From amount (EGP)", "من مبلغ (جنيه)"), type: "number", value: r.minInvoiceAmount, required: true, half: true },
          { name: "bonusPoints", label: t("Extra points", "نقاط إضافية"), type: "number", value: r.bonusPoints, required: true, half: true },
        ] as Field[])
      : []),
  ];
  const ruleTypes: [string, string][] = [
    ["BASE_RATE", t("Base rate", "المعدل الأساسي")],
    ["CATEGORY_MULTIPLIER", t("Section multiplier", "مضاعف لقسم")],
    ["THRESHOLD_BONUS", t("Bonus for a large invoice", "مكافأة لفاتورة كبيرة")],
  ];

  const rewardFields = (r: any = {}): Field[] => [
    { name: "name", label: t("Name (English)", "الاسم بالإنجليزية"), value: r.name, required: true, half: true },
    { name: "nameAr", label: t("Name (Arabic)", "الاسم بالعربية"), value: r.nameAr, half: true, blank: true },
    { name: "description", label: t("What the customer gets (English)", "ما يحصل عليه العميل بالإنجليزية"), type: "textarea", rows: 2, value: r.description, blank: true },
    { name: "descriptionAr", label: t("What the customer gets (Arabic)", "ما يحصل عليه العميل بالعربية"), type: "textarea", rows: 2, value: r.descriptionAr, blank: true },
    { name: "rewardType", label: t("Kind", "النوع"), type: "select", required: true, half: true, value: r.rewardType ?? "FREE_SERVICE", options: [["FREE_SERVICE", t("Service", "خدمة")], ["DISCOUNT", t("Credit", "رصيد خصم")], ["PARTNER_OFFER", t("Partner offer", "عرض من شريك")]] },
    { name: "pointsRequired", label: t("Points", "النقاط"), type: "number", value: r.pointsRequired, required: true, half: true },
    { name: "valueEgp", label: t("Paid back to the partner (EGP)", "المبلغ المسترد للشريك (جنيه)"), type: "number", value: r.valueEgp, half: true, clears: true },
    { name: "validDays", label: t("Valid for (days)", "مدة الصلاحية (يوم)"), type: "number", value: r.validDays ?? 90, required: true, half: true },
    { name: "stockCount", label: t("How many are left", "العدد المتبقي"), type: "number", value: r.stockCount, clears: true, hint: t("Leave empty for no limit", "اتركه فارغًا بدون حد") },
  ];

  return (
    <Page title={t("Commercial", "المزايا والحسابات")} text={t("Owner Privileges, the First Chapter, partner agreements and what each side owes.", "مزايا الملاك والفصل الأول واتفاقات الشركاء والمستحقات بين الطرفين.")}>
      <Tabs
        value={view}
        onChange={(v) => setTab(v === "privileges" ? null : v)}
        items={[
          ["privileges", t("Owner Privileges", "مزايا الملاك")],
          ["vouchers", t("Vouchers", "القسائم")],
          ["chapter", t("First Chapter", "الفصل الأول")],
          ["agreements", t("Partner agreements", "اتفاقات الشركاء")],
          ["reconciliation", t("Reconciliation", "التسوية الشهرية")],
        ]}
      />

      {view === "privileges" && (
        <Load from={settings}>
          {(s) => (
            <div className="grid gap-4">
              <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
                <div className="max-w-xl">
                  <h2 className="font-semibold">{s.privilegesEnabled ? t("Points are on", "النقاط مفعلة") : t("Points are off", "النقاط متوقفة")}</h2>
                  <p className="mt-1 text-sm text-soft">{t("One point is worth one pound. When off, customers do not see points and cannot earn or use them. Balances are kept.", "النقطة تساوي جنيهًا. عند الإيقاف لا يرى العملاء النقاط ولا يمكن كسبها أو استخدامها. وتبقى الأرصدة محفوظة.")}</p>
                </div>
                <Button
                  look={s.privilegesEnabled ? "line" : "gold"}
                  onClick={() =>
                    ask({
                      title: s.privilegesEnabled ? t("Turn points off?", "إيقاف النقاط؟") : t("Turn points on?", "تفعيل النقاط؟"),
                      text: s.privilegesEnabled ? t("Every customer stops seeing points now. Unused vouchers cannot be used until you turn it on again.", "ستختفي النقاط من كل العملاء الآن. ولن تُستخدم القسائم حتى التفعيل مرة أخرى.") : t("Every customer sees their balance and rewards now.", "سيرى كل العملاء أرصدتهم والمكافآت الآن."),
                      submit: s.privilegesEnabled ? t("Turn off", "إيقاف") : t("Turn on", "تفعيل"),
                      run: () => send("/admin/settings", "PATCH", { privilegesEnabled: !s.privilegesEnabled }),
                    })
                  }
                >
                  {s.privilegesEnabled ? t("Turn off", "إيقاف") : t("Turn on", "تفعيل")}
                </Button>
              </Card>
              <Load from={rules}>
                {({ items }) => (
                  <List
                    rows={items}
                    empty={t("No rules yet.", "لا توجد قواعد بعد.")}
                    filter={
                      <>
                        <h2 className="flex-1 font-semibold">{t("How points are earned", "كيف تُكتسب النقاط")}</h2>
                        {ruleTypes.map(([type, label]) => (
                          <Button key={type} look="text" onClick={() => ask({ title: label, text: type === "BASE_RATE" ? t("It replaces the base rate in use now.", "سيحل محل المعدل الأساسي الحالي.") : undefined, fields: ruleFields(type), submit: t("Add rule", "إضافة القاعدة"), done: t("Rule added.", "تمت إضافة القاعدة."), run: (b) => send("/loyalty/rules", "POST", { ...b, ruleType: type }) })}>
                            {`+ ${label}`}
                          </Button>
                        ))}
                      </>
                    }
                    columns={[
                      { head: t("Rule", "القاعدة"), cell: (r) => r.name },
                      { head: t("What it does", "ما تفعله"), cell: ruleText },
                      { head: t("Status", "الحالة"), cell: (r) => <Chip tone={r.activeStatus ? "good" : "calm"}>{r.activeStatus ? t("In use", "مستخدمة") : t("Off", "متوقفة")}</Chip> },
                      {
                        head: t("Change", "تغيير"),
                        cell: (r) => (
                          <span className="flex gap-3">
                            <Button look="text" onClick={() => ask({ title: t("Edit rule", "تعديل القاعدة"), fields: ruleFields(r.ruleType, r), submit: t("Save", "حفظ"), done: t("Rule saved.", "تم حفظ القاعدة."), run: (b) => send(`/loyalty/rules/${r.id}`, "PATCH", b) })}>
                              {t("Edit", "تعديل")}
                            </Button>
                            <Button look="text" onClick={() => send(`/loyalty/rules/${r.id}`, "PATCH", { activeStatus: !r.activeStatus })}>
                              {r.activeStatus ? t("Turn off", "إيقاف") : t("Use", "تفعيل")}
                            </Button>
                          </span>
                        ),
                      },
                    ]}
                  />
                )}
              </Load>
              <Load from={rewards}>
                {({ items }) => (
                  <List
                    rows={items}
                    empty={t("No rewards yet.", "لا توجد مكافآت بعد.")}
                    filter={
                      <>
                        <h2 className="flex-1 font-semibold">{t("What points buy", "بماذا تُستبدل النقاط")}</h2>
                        <Button look="text" onClick={() => ask({ title: t("Add reward", "إضافة مكافأة"), fields: rewardFields(), submit: t("Add reward", "إضافة المكافأة"), done: t("Reward added.", "تمت إضافة المكافأة."), run: (b) => send("/rewards", "POST", b) })}>
                          {t("Add reward", "إضافة مكافأة")}
                        </Button>
                      </>
                    }
                    columns={[
                      { head: t("Reward", "المكافأة"), cell: (r) => pick(r.name, r.nameAr) },
                      { head: t("Points", "النقاط"), cell: (r) => num(r.pointsRequired) },
                      { head: t("Paid to partner", "يُسترد للشريك"), cell: (r) => (r.valueEgp ? egp(r.valueEgp) : "—") },
                      { head: t("Left", "المتبقي"), cell: (r) => (r.stockCount === null ? t("No limit", "بدون حد") : num(r.stockCount)) },
                      { head: t("Status", "الحالة"), cell: (r) => <Chip tone={r.activeStatus ? "good" : "calm"}>{r.activeStatus ? t("Offered", "متاحة") : t("Hidden", "مخفية")}</Chip> },
                      {
                        head: t("Change", "تغيير"),
                        cell: (r) => (
                          <span className="flex gap-3">
                            <Button look="text" onClick={() => ask({ title: t("Edit reward", "تعديل المكافأة"), fields: rewardFields(r), submit: t("Save", "حفظ"), done: t("Reward saved.", "تم حفظ المكافأة."), run: (b) => send(`/rewards/${r.id}`, "PATCH", b) })}>
                              {t("Edit", "تعديل")}
                            </Button>
                            <Button look="text" onClick={() => send(`/rewards/${r.id}`, "PATCH", { activeStatus: !r.activeStatus })}>
                              {r.activeStatus ? t("Hide", "إخفاء") : t("Offer", "إتاحة")}
                            </Button>
                          </span>
                        ),
                      },
                    ]}
                  />
                )}
              </Load>
            </div>
          )}
        </Load>
      )}

      {view === "vouchers" && (
        <Load from={vouchers}>
          {({ items }) => (
            <List
              rows={items}
              search={(v) => `${v.code} ${v.customerName} ${v.reward.name}`}
              empty={t("No vouchers yet.", "لا توجد قسائم بعد.")}
              columns={[
                { head: t("Customer", "العميل"), cell: (v) => v.customerName },
                { head: t("Reward", "المكافأة"), cell: (v) => v.reward.name },
                { head: t("Points", "النقاط"), cell: (v) => num(v.pointsUsed) },
                { head: t("Used at", "استُخدمت لدى"), cell: (v) => v.partner?.businessName ?? "—" },
                { head: t("Valid until", "صالحة حتى"), cell: (v) => date(v.expiresAt) },
                {
                  head: t("Status", "الحالة"),
                  cell: (v) => (
                    <span className="flex flex-wrap items-center gap-3">
                      <Chip tone={v.status === "PENDING" ? "good" : "calm"}>{{ PENDING: t("Ready to use", "جاهزة"), FULFILLED: t("Used", "مستخدمة"), EXPIRED: t("Expired", "منتهية") }[v.status as string] ?? t("Cancelled", "ملغاة")}</Chip>
                      {v.status === "PENDING" && (
                        <Button look="text" onClick={() => ask({ title: t("Cancel this voucher?", "إلغاء هذه القسيمة؟"), text: t(`${num(v.pointsUsed)} points go back to ${v.customerName}.`, `ستعود ${num(v.pointsUsed)} نقطة إلى ${v.customerName}.`), submit: t("Cancel voucher", "إلغاء القسيمة"), danger: true, run: () => send(`/redemptions/${v.id}/cancel`, "POST") })}>
                          {t("Cancel", "إلغاء")}
                        </Button>
                      )}
                    </span>
                  ),
                },
              ]}
            />
          )}
        </Load>
      )}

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
                  { head: t("Vouchers", "القسائم"), cell: (r) => (r.vouchers ? `${egp(r.vouchersEgp)} (${r.vouchers})` : "—") },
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
