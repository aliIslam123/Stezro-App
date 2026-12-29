"use client";

import { ltr, useData, useParam, useUi } from "@/ui/core";
import { IssueThread, useIssueWords } from "@/ui/jobs";
import { Actions, Button, Facts, List, Load, Page, Panel, Photos, send, Split, useAsk } from "@/ui/kit";

/** Only the issues that Sterzo shared with this partner. */
export default function IssuesPage() {
  const { t, pick, dateTime } = useUi();
  const words = useIssueWords();
  const [id, setId] = useParam("id");
  const issues = useData<{ items: any[] }>("/issues");
  const [dialog, ask] = useAsk();
  return (
    <Page title={t("Customer issues", "مشكلات العملاء")} text={t("Sterzo asked for your answer on these jobs.", "طلبت ستيرزو ردك على هذه الأعمال.")}>
      <Load from={issues}>
        {({ items }) => {
          const i = items.find((x) => x.id === id);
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
                      ]}
                    />
                    <Photos urls={i.photos} />
                    <IssueThread issue={i} />
                    <Actions>
                      {!["RESOLVED", "CLOSED"].includes(i.status) && (
                        <Button
                          onClick={() =>
                            ask({
                              title: t("Write your answer", "كتابة ردك"),
                              text: t("Sterzo and the customer see it.", "تراه ستيرزو والعميل."),
                              fields: [{ name: "message", label: t("Answer", "الرد"), type: "textarea", required: true }],
                              submit: t("Send answer", "إرسال الرد"),
                              done: t("Answer sent.", "تم إرسال الرد."),
                              run: (v) => send(`/issues/${i.id}/messages`, "POST", v),
                            })
                          }
                        >
                          {t("Write your answer", "كتابة ردك")}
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
                search={(x) => `${x.reference} ${x.customer.name} ${x.jobLabel}`}
                empty={t("No issues.", "لا توجد مشكلات.")}
                columns={[
                  { head: t("Issue", "المشكلة"), cell: (x) => words.kind(x.category) },
                  { head: t("Job", "الخدمة"), cell: (x) => pick(x.jobLabel, x.jobLabelAr) },
                  { head: t("Customer", "العميل"), cell: (x) => x.customer.name },
                  { head: t("Received", "وصلت في"), cell: (x) => dateTime(x.createdAt) },
                  { head: t("Status", "الحالة"), cell: (x) => words.status(x.status) },
                ]}
              />
            </Split>
          );
        }}
      </Load>
      {dialog}
    </Page>
  );
}
