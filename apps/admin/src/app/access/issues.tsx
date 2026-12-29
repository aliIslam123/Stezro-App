"use client";

import Link from "next/link";
import { ltr, useData, useParam, useUi } from "@/ui/core";
import { IssueThread, useIssueWords } from "@/ui/jobs";
import { Actions, Button, Facts, List, Load, Panel, Photos, send, Split, useAsk } from "@/ui/kit";

/** A job key such as "booking:abc" names the page that shows the job. */
const jobLink = (key: string) => {
  const [kind, id] = key.split(":");
  return `/access?${kind === "roadside" ? "tab=roadside&" : kind === "product" ? "tab=products&" : ""}id=${id}`;
};

export function Issues() {
  const { t, pick, dateTime } = useUi();
  const words = useIssueWords();
  const [id, setId] = useParam("id");
  const issues = useData<{ items: any[] }>("/issues");
  const staff = useData<{ items: any[] }>("/admin/staff", 300);
  const [dialog, ask] = useAsk();
  const change = (i: any, body: unknown) => send(`/admin/issues/${i.id}`, "PATCH", body);

  return (
    <Load from={issues}>
      {({ items }) => {
        const i = items.find((x) => x.id === id);
        const closed = i && ["RESOLVED", "CLOSED"].includes(i.status);
        const note = (title: string, extra: object, text: string) =>
          ask({
            title,
            text,
            fields: [{ name: "message", label: t("Message", "الرسالة"), type: "textarea", required: true }],
            submit: title,
            run: (v) => change(i, { ...v, ...extra }),
          });
        return (
          <Split
            panel={
              i && (
                <Panel title={words.kind(i.category)} text={ltr(i.reference)} onClose={() => setId(null)}>
                  {words.status(i.status)}
                  <Facts
                    rows={[
                      [t("Job", "الخدمة"), pick(i.jobLabel, i.jobLabelAr)],
                      [t("Customer", "العميل"), i.customer.name],
                      [t("Phone", "الهاتف"), i.customer.phone && <a href={`tel:${i.customer.phone}`} className="text-gold hover:underline">{ltr(i.customer.phone)}</a>],
                      [t("Partner", "الشريك"), i.partner && pick(i.partner.businessName, i.partner.businessNameAr)],
                      [t("Followed by", "يتابعه"), staff.data?.items.find((s) => s.id === i.assignedToId)?.name],
                      [t("Partner sees it", "ظاهر للشريك"), i.partner && (i.sharedWithPartner ? t("Yes", "نعم") : t("No", "لا"))],
                    ]}
                  />
                  <Photos urls={i.photos} />
                  <IssueThread issue={i} />
                  <Actions>
                    {!closed && (
                      <>
                        <Button onClick={() => note(t("Reply to the customer", "الرد على العميل"), i.status === "SUBMITTED" ? { status: "IN_REVIEW" } : {}, t("The customer is told now.", "سيصل إشعار للعميل الآن."))}>{t("Reply to the customer", "الرد على العميل")}</Button>
                        <Button look="line" onClick={() => note(t("Mark as resolved", "تم حل المشكلة"), { status: "RESOLVED" }, t("Write what was done. The customer sees it.", "اكتب ما تم عمله. سيراه العميل."))}>{t("Mark as resolved", "تم حل المشكلة")}</Button>
                        <Button look="line" onClick={() => note(t("Ask for details", "طلب تفاصيل"), { status: "AWAITING_INFO" }, t("The customer is asked to answer.", "سيُطلب من العميل الرد."))}>{t("Ask for details", "طلب تفاصيل")}</Button>
                        {i.partner && !i.sharedWithPartner && (
                          <Button look="line" onClick={() => ask({ title: t("Ask the partner to answer?", "طلب رد الشريك؟"), text: t("The partner sees the description, the photos and the replies.", "سيرى الشريك الوصف والصور والردود."), submit: t("Share with the partner", "مشاركة مع الشريك"), run: () => change(i, { sharedWithPartner: true }) })}>
                            {t("Share with the partner", "مشاركة مع الشريك")}
                          </Button>
                        )}
                        {staff.data && <Button
                          look="line"
                          onClick={() =>
                            ask({
                              title: t("Who follows this?", "من يتابع البلاغ؟"),
                              fields: [{ name: "assignedToId", label: t("Staff", "الموظف"), type: "select", required: true, value: i.assignedToId, options: staff.data!.items.filter((s) => s.status === "ACTIVE").map((s) => [s.id, s.name]) }],
                              submit: t("Save", "حفظ"),
                              run: (v) => change(i, v),
                            })
                          }
                        >
                          {t("Assign", "تعيين متابع")}
                        </Button>}
                      </>
                    )}
                    <Button look="text" onClick={() => note(t("Add a staff note", "ملاحظة داخلية"), { internal: true }, t("Only staff see it.", "يراها الموظفون فقط."))}>{t("Add a staff note", "ملاحظة داخلية")}</Button>
                    {i.status === "RESOLVED" && <Button look="line" onClick={() => note(t("Close", "إغلاق البلاغ"), { status: "CLOSED" }, t("Write the last word to the customer.", "اكتب الرد الأخير للعميل."))}>{t("Close", "إغلاق البلاغ")}</Button>}
                  </Actions>
                  <Link href={jobLink(i.jobKey)} className="inline-flex min-h-11 items-center text-sm font-semibold text-gold hover:underline">{t("Open the job", "فتح الطلب")}</Link>
                </Panel>
              )
            }
          >
            <List
              rows={items}
              selected={id}
              onSelect={setId}
              search={(x) => `${x.reference} ${x.customer.name} ${x.jobLabel} ${x.partner?.businessName ?? ""}`}
              empty={t("No issues reported.", "لا توجد بلاغات.")}
              columns={[
                { head: t("Issue", "المشكلة"), cell: (x) => words.kind(x.category) },
                { head: t("Job", "الخدمة"), cell: (x) => pick(x.jobLabel, x.jobLabelAr) },
                { head: t("Customer", "العميل"), cell: (x) => x.customer.name },
                { head: t("Received", "وصل في"), cell: (x) => dateTime(x.createdAt) },
                { head: t("Status", "الحالة"), cell: (x) => words.status(x.status) },
              ]}
            />
            {dialog}
          </Split>
        );
      }}
    </Load>
  );
}

export function Feedback() {
  const { t, date } = useUi();
  const data = useData<{ items: any[] }>("/admin/feedback");
  return (
    <Load from={data}>
      {({ items }) => (
        <List
          rows={items}
          search={(x) => `${x.customerName} ${x.partner?.businessName ?? ""}`}
          empty={t("No feedback yet.", "لا توجد تقييمات بعد.")}
          columns={[
            { head: t("Rating", "التقييم"), cell: (x) => <span className={x.rating <= 2 ? "text-bad" : "text-gold"} aria-label={`${x.rating}/5`}>{"★".repeat(x.rating)}<span className="text-faint">{"★".repeat(5 - x.rating)}</span></span> },
            { head: t("Partner", "الشريك"), cell: (x) => x.partner?.businessName },
            { head: t("Customer", "العميل"), cell: (x) => x.customerName },
            { head: t("Comment", "التعليق"), cell: (x) => x.comment },
            { head: t("Date", "التاريخ"), cell: (x) => date(x.updatedAt) },
            { head: t("Job", "الخدمة"), cell: (x) => <Link href={jobLink(x.jobKey)} className="font-semibold text-gold hover:underline">{t("Open", "فتح")}</Link> },
          ]}
        />
      )}
    </Load>
  );
}
