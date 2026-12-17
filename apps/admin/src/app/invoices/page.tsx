"use client";

import { carName, ltr, useData, useParam, useUi } from "@/ui/core";
import { Actions, Button, Chip, Facts, FileLink, List, Load, Note, Page, Panel, send, Split, Tabs, useAsk } from "@/ui/kit";
import { useStates } from "@/ui/states";

const WAITING = ["UPLOADED", "PENDING_REVIEW", "UNDER_REVIEW"];
const VERIFIED = ["VERIFIED", "APPROVED"];

export default function InvoicesPage() {
  const { t, date, egp, num, toast } = useUi();
  const { state, category } = useStates();
  const [tab, setTab] = useParam("tab");
  const [id, setId] = useParam("id");
  const invoices = useData<{ items: any[] }>("/invoices");
  const [dialog, ask] = useAsk();
  const view = tab ?? "review";

  const decline = (i: any, decision: string, title: string, text: string) =>
    ask({
      title,
      text,
      fields: [{ name: "reason", label: t("Reason for the owner", "السبب الذي سيراه المالك"), type: "textarea", required: true }],
      submit: title,
      danger: decision === "REJECTED",
      run: (b) => send(`/invoices/${i.id}/review`, "POST", { ...b, decision }),
    });

  return (
    <Page title={t("Invoices", "الفواتير")} text={t("Check each invoice once. Points are credited only after you verify it.", "راجع كل فاتورة مرة واحدة. تُضاف النقاط بعد اعتمادك فقط.")}>
      <Load from={invoices}>
        {({ items }) => {
          const groups: Record<string, any[]> = {
            review: items.filter((i) => WAITING.includes(i.verificationStatus)),
            verified: items.filter((i) => VERIFIED.includes(i.verificationStatus)),
            returned: items.filter((i) => ["NEEDS_INFO", "REJECTED"].includes(i.verificationStatus)),
          };
          const i = items.find((x) => x.id === id);
          return (
            <>
              <Tabs
                value={view}
                onChange={(v) => setTab(v === "review" ? null : v, { id: null })}
                items={[
                  ["review", t("Needs review", "تحتاج مراجعة"), groups.review.length],
                  ["verified", t("Verified", "معتمدة")],
                  ["returned", t("Sent back", "أُعيدت")],
                ]}
              />
              <Split
                panel={
                  i && (
                    <Panel title={i.providerName} text={ltr(i.invoiceNumber)} onClose={() => setId(null)}>
                      <Chip tone={state("invoice", i.verificationStatus).tone}>{state("invoice", i.verificationStatus).label}</Chip>
                      <Facts
                        rows={[
                          [t("Customer", "العميل"), i.customer.name],
                          [t("Customer phone", "هاتف العميل"), i.customer.phone && <a href={`tel:${i.customer.phone}`} className="text-gold hover:underline">{ltr(i.customer.phone)}</a>],
                          [t("Vehicle", "السيارة"), `${carName(i.vehicle)} · ${ltr(i.vehicle.sterzoId)}`],
                          [t("Amount", "المبلغ"), egp(i.amountEgp)],
                          [t("Invoice date", "تاريخ الفاتورة"), date(i.invoiceDate)],
                          [t("Section", "القسم"), i.serviceCategory && category(i.serviceCategory)],
                          [t("Sterzo partner", "شريك ستيرزو"), i.partner?.businessName ?? t("No, outside Sterzo", "لا، من خارج ستيرزو")],
                          [VERIFIED.includes(i.verificationStatus) ? t("Points credited", "النقاط المضافة") : t("Points if verified", "النقاط عند الاعتماد"), num(i.points)],
                        ]}
                      />
                      {i.fileUrl ? <FileLink url={i.fileUrl}>{t("Open invoice", "فتح الفاتورة")}</FileLink> : <Note>{t("No file is attached. Call the partner before you verify it.", "لا يوجد ملف مرفق. اتصل بالشريك قبل الاعتماد.")}</Note>}
                      {i.reviews?.map((r: any) => (
                        <p key={r.id} className="text-sm text-soft">
                          {date(r.createdAt)}: {r.reason ?? r.notes ?? state("invoice", r.decision).label}
                        </p>
                      ))}
                      {WAITING.includes(i.verificationStatus) && (
                        <Actions>
                          <Button
                            onClick={async () => {
                              const res = await send(`/invoices/${i.id}/review`, "POST", { decision: "VERIFIED" });
                              toast(res.points > 0 ? t(`Verified. ${num(res.points)} points credited.`, `تم الاعتماد وإضافة ${num(res.points)} نقطة.`) : t("Invoice verified.", "تم اعتماد الفاتورة."));
                              setId(null);
                            }}
                          >
                            {t("Verify invoice", "اعتماد الفاتورة")}
                          </Button>
                          <Button look="line" onClick={() => decline(i, "NEEDS_INFO", t("Ask for details", "طلب بيانات"), t("The owner can add what is missing.", "يمكن للمالك إضافة الناقص."))}>
                            {t("Ask for details", "طلب بيانات")}
                          </Button>
                          <Button look="bad" onClick={() => decline(i, "REJECTED", t("Do not accept", "رفض الفاتورة"), t("No points are credited.", "لن تُضاف نقاط."))}>
                            {t("Do not accept", "رفض الفاتورة")}
                          </Button>
                        </Actions>
                      )}
                    </Panel>
                  )
                }
              >
                <List
                  key={view}
                  rows={groups[view] ?? groups.review}
                  selected={id}
                  onSelect={setId}
                  search={(x) => `${x.invoiceNumber} ${x.providerName} ${x.customer.name} ${x.vehicle.make} ${x.vehicle.model} ${x.vehicle.sterzoId}`}
                  empty={view === "review" ? t("No invoices are waiting.", "لا توجد فواتير في الانتظار.") : t("Nothing here.", "لا يوجد شيء هنا.")}
                  columns={[
                    { head: t("Provider", "الجهة"), cell: (x) => x.providerName },
                    { head: t("Customer", "العميل"), cell: (x) => x.customer.name },
                    { head: t("Amount", "المبلغ"), cell: (x) => egp(x.amountEgp) },
                    { head: t("Points", "النقاط"), cell: (x) => num(x.points) },
                    { head: t("Date", "التاريخ"), cell: (x) => date(x.invoiceDate) },
                    { head: t("Status", "الحالة"), cell: (x) => <Chip tone={state("invoice", x.verificationStatus).tone}>{state("invoice", x.verificationStatus).label}</Chip> },
                  ]}
                />
              </Split>
            </>
          );
        }}
      </Load>
      {dialog}
    </Page>
  );
}
