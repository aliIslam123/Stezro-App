"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useData, useParam, useUi } from "@/ui/core";
import { Card, Chip, Empty, Load, Page, Tabs } from "@/ui/kit";

type Task = { kind: string; id: string; title: string; titleAr: string; about: string; href: string; createdAt: string };
type Count = number | null;
type Overview = { customers: Count; vehicles: Count; partners: Count; openCases: Count; openRoadside: Count; pendingInvoices: Count; tasks: Task[] };

const URGENT = ["ROADSIDE", "SUPPORT", "BOOKING", "ISSUE", "SCHEDULE"];

export default function OverviewPage() {
  const { t, pick, dateTime, num } = useUi();
  const overview = useData<Overview>("/admin/overview");
  const [tab, setTab] = useParam("tab");
  const view = tab ?? "action";

  return (
    <Page title={t("Overview", "نظرة عامة")} text={t("What needs a decision from Sterzo now.", "ما يحتاج قرارًا من ستيرزو الآن.")}>
      <Load from={overview}>
        {(data) => {
          const today = new Date().toDateString();
          const tasks = data.tasks.filter((x) => (view === "action" ? URGENT.includes(x.kind) : view === "today" ? new Date(x.createdAt).toDateString() === today : true));
          const facts = ([
            [t("Customers", "العملاء"), data.customers, "/customers"],
            [t("Vehicles", "السيارات"), data.vehicles, "/vehicles"],
            [t("Active partners", "الشركاء النشطون"), data.partners, "/partners"],
            [t("Open cases", "حالات مفتوحة"), data.openCases, "/transactions"],
            [t("Open roadside", "طلبات طريق مفتوحة"), data.openRoadside, "/access?tab=roadside"],
            [t("Invoices to review", "فواتير للمراجعة"), data.pendingInvoices, "/invoices"],
          ] as [string, number | null, string][]).filter(([, n]) => n !== null);
          return (
            <>
              <Tabs
                value={view}
                onChange={(v) => setTab(v === "action" ? null : v)}
                items={[
                  ["action", t("Needs action", "يحتاج إجراء"), data.tasks.filter((x) => URGENT.includes(x.kind)).length],
                  ["today", t("Today", "اليوم")],
                  ["all", t("All", "الكل"), data.tasks.length],
                ]}
              />
              <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
                <Card>
                  {tasks.length === 0 ? (
                    <Empty title={t("Nothing is waiting here.", "لا يوجد شيء في الانتظار.")} />
                  ) : (
                    <ul>
                      {tasks.map((task) => (
                        <li key={task.kind + task.id} className="border-t border-line first:border-0">
                          <Link href={task.href} className="flex items-center gap-4 px-4 py-3.5 hover:bg-gold/5">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold">{pick(task.title, task.titleAr)}</p>
                              <p className="mt-0.5 truncate text-sm text-soft">{task.about}</p>
                            </div>
                            {task.kind === "ROADSIDE" && <Chip tone="wait">{t("Roadside", "على الطريق")}</Chip>}
                            <span className="hidden whitespace-nowrap text-xs text-faint sm:block">{dateTime(task.createdAt)}</span>
                            <ChevronRight className="h-4 w-4 shrink-0 text-gold rtl:rotate-180" aria-hidden />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
                {facts.length > 0 && <Card>
                  <h2 className="px-4 pb-2 pt-4 text-sm font-semibold">{t("At a glance", "أرقام سريعة")}</h2>
                  <ul className="pb-2">
                    {facts.map(([label, value, href]) => (
                      <li key={label}>
                        <Link href={href} className="flex min-h-11 items-center justify-between px-4 text-sm hover:bg-gold/5">
                          <span className="text-soft">{label}</span>
                          <span className="font-semibold">{num(value)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Card>}
              </div>
            </>
          );
        }}
      </Load>
    </Page>
  );
}
