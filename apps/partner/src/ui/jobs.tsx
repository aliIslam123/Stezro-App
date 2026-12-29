"use client";

import { ltr, useUi } from "./core";
import { Card, Chip, FileLink, type Tone } from "./kit";

/** Every version of the extra work on one booking, newest first, with who answered and when. */
export function WorkQuotes({ items, action }: { items?: any[]; action?: (q: any) => React.ReactNode }) {
  const { t, egp, dateTime } = useUi();
  if (!items?.length) return null;
  const words: Record<string, [string, Tone]> = {
    PENDING: [t("Awaiting customer", "في انتظار العميل"), "wait"],
    APPROVED: [t("Approved", "وافق العميل"), "good"],
    DECLINED: [t("Declined", "رفض العميل"), "bad"],
    EXPIRED: [t("Expired", "انتهت المدة"), "calm"],
    WITHDRAWN: [t("Withdrawn", "تم سحبه"), "calm"],
    SUPERSEDED: [t("Replaced", "حل محله عرض أحدث"), "calm"],
  };
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">{t("Extra work", "شغل إضافي")}</h3>
      <div className="grid gap-2">
        {items.map((q) => {
          const [label, tone] = words[q.status] ?? [q.status, "calm"];
          return (
            <Card key={q.id} className="space-y-2 p-3.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <Chip tone={tone}>{label}</Chip>
                <span className="font-semibold">+ {egp(q.additionalEgp)}</span>
              </div>
              <p className="leading-relaxed">{q.reason}</p>
              <p className="text-xs text-soft">
                {t("New total", "الإجمالي الجديد")} {egp(q.totalEgp)}
                {q.status === "PENDING" ? ` · ${t("valid until", "ساري حتى")} ${dateTime(q.expiresAt)}` : q.respondedAt ? ` · ${dateTime(q.respondedAt)}` : ""}
              </p>
              {q.consentNote && <p className="text-xs text-soft">{t("How the customer agreed", "كيف وافق العميل")}: {q.consentNote}</p>}
              <FileLink url={q.photoUrl}>{t("Open photo", "فتح الصورة")}</FileLink>
              {action?.(q)}
            </Card>
          );
        })}
      </div>
    </div>
  );
}

/** The words exchanged on one reported issue. */
export function IssueThread({ issue }: { issue: any }) {
  const { t, dateTime } = useUi();
  const line = (key: string, name: string, at: string, text: string, internal?: boolean) => (
    <li key={key} className={`rounded-lg border p-3 text-sm ${internal ? "border-dashed border-gold/50" : "border-line"}`}>
      <p className="text-xs text-faint">
        {ltr(name)} · {dateTime(at)}
        {internal && ` · ${t("staff only", "للموظفين فقط")}`}
      </p>
      <p className="mt-1 whitespace-pre-line leading-relaxed">{text}</p>
    </li>
  );
  return (
    <ul className="grid gap-2">
      {line("first", issue.customer.name, issue.createdAt, issue.description)}
      {issue.updates.filter((u: any) => u.message).map((u: any) => line(u.id, u.authorName, u.createdAt, u.message, u.internal))}
    </ul>
  );
}

export function useIssueWords() {
  const { t } = useUi();
  const status: Record<string, [string, Tone]> = {
    SUBMITTED: [t("New", "جديد"), "bad"],
    IN_REVIEW: [t("In review", "قيد المراجعة"), "wait"],
    AWAITING_INFO: [t("Waiting for the customer", "في انتظار العميل"), "wait"],
    RESOLVED: [t("Resolved", "تم الحل"), "good"],
    CLOSED: [t("Closed", "مغلق"), "calm"],
  };
  const kind: Record<string, string> = {
    QUALITY: t("Quality", "جودة الشغل"),
    PRICE: t("Price", "السعر"),
    DELAY: t("Delay", "التأخير"),
    DAMAGE: t("Damage", "ضرر"),
    BEHAVIOUR: t("Behaviour", "التعامل"),
    OTHER: t("Other", "أخرى"),
  };
  return { status: (s: string) => <Chip tone={(status[s] ?? [s, "calm"])[1]}>{(status[s] ?? [s])[0]}</Chip>, kind: (k: string) => kind[k] ?? k };
}
