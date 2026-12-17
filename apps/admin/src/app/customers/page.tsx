"use client";

import Link from "next/link";
import { useState } from "react";
import { carName, ltr, useData, useParam, useUi } from "@/ui/core";
import { CredentialsDialog, temporaryPassword, type Credentials } from "@/credentials";
import { Actions, Button, Chip, Facts, FileLink, List, Load, Note, Page, Panel, send, Split, Tabs, useAsk, type Tone } from "@/ui/kit";

type Customer = {
  id: string;
  city: string | null;
  pointsBalance: number;
  user: { id: string; name: string; username: string | null; phone: string | null; email: string | null; status: string; mustChangePassword: boolean; createdAt: string };
  ownerships: { vehicle: { id: string; sterzoId: string; make: string; model: string } }[];
  _count: { bookings: number; invoices: number };
};

export default function CustomersPage() {
  const { t, date, num, km } = useUi();
  const [tab, setTab] = useParam("tab");
  const [id, setId] = useParam("id");
  const customers = useData<{ items: Customer[] }>("/admin/customers");
  const support = useData<{ items: any[] }>("/admin/support");
  const vehicles = useData<{ items: any[] }>("/admin/vehicles", 120);
  const [dialog, ask] = useAsk();
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const view = tab ?? "customers";

  const free = (vehicles.data?.items ?? []).filter((v) => !v.owner);
  const create = () =>
    ask({
      title: t("Create account", "إنشاء حساب"),
      text: t("Only Sterzo creates customer accounts. The customer sets a private password at the first sign-in.", "حسابات العملاء تنشئها ستيرزو فقط. ويضع العميل كلمة مرور خاصة به عند أول دخول."),
      fields: [
        { name: "name", label: t("Full name", "الاسم بالكامل"), required: true },
        { name: "username", label: t("Username", "اسم المستخدم"), required: true, latin: true, half: true },
        { name: "password", label: t("Temporary password", "كلمة مرور مؤقتة"), value: temporaryPassword(), required: true, latin: true, half: true },
        { name: "phone", label: t("Phone", "الهاتف"), latin: true, half: true },
        { name: "email", label: t("Email", "البريد الإلكتروني"), latin: true, half: true },
        { name: "city", label: t("City", "المدينة"), half: true },
        {
          name: "vehicleId",
          label: t("First vehicle", "السيارة الأولى"),
          type: "select",
          half: true,
          options: [["", t("Link later", "ربط لاحقًا")], ...free.map((v) => [v.id, `${v.make} ${v.model} · ${v.sterzoId}`] as [string, string])],
        },
      ],
      submit: t("Create account", "إنشاء الحساب"),
      run: async (body) => {
        await send("/admin/customers", "POST", body);
        setCredentials({ name: body.name, username: body.username.toLowerCase(), password: body.password });
      },
    });

  const reset = (u: Customer["user"]) =>
    ask({
      title: t("Reset password", "إعادة تعيين كلمة المرور"),
      text: t(`${u.name} is signed out everywhere and gets a new temporary password.`, `سيتم تسجيل خروج ${u.name} من كل الأجهزة وإعطاؤه كلمة مرور مؤقتة جديدة.`),
      fields: [{ name: "password", label: t("Temporary password", "كلمة مرور مؤقتة"), value: temporaryPassword(), required: true, latin: true }],
      submit: t("Reset password", "إعادة التعيين"),
      run: async (body) => {
        await send(`/admin/users/${u.id}/reset-password`, "POST", body);
        setCredentials({ name: u.name, username: u.username ?? u.phone ?? "", password: body.password });
      },
    });

  const access = (u: Customer["user"]): [string, Tone] =>
    u.status !== "ACTIVE" ? [t("Suspended", "موقوف"), "bad"] : u.mustChangePassword ? [t("Not activated", "لم يُفعّل"), "wait"] : [t("Active", "نشط"), "good"];
  const kinds: Record<string, string> = {
    SUPPORT: t("Support", "دعم"),
    CLOSURE: t("Account closure", "إغلاق حساب"),
    DELETION: t("Data deletion", "حذف بيانات"),
    RECOVERY: t("Sign-in recovery", "استرجاع الدخول"),
    COVERAGE_UPDATE: t("Coverage update", "تحديث تغطية"),
  };

  return (
    <Page
      title={t("Customers & Ownership", "العملاء والملكية")}
      text={t("Accounts, activation and what customers ask for.", "الحسابات والتفعيل وطلبات العملاء.")}
      action={<Button onClick={create}>{t("Create account", "إنشاء حساب")}</Button>}
    >
      <Load from={customers}>
        {({ items }) => {
          const requests = support.data?.items ?? [];
          const open = requests.filter((r) => r.status === "OPEN");
          const closing = requests.filter((r) => ["CLOSURE", "DELETION"].includes(r.type));
          const waiting = items.filter((c) => c.user.mustChangePassword || c.ownerships.length === 0);
          const showsRequests = view === "requests" || view === "closure";
          const customer = !showsRequests && items.find((c) => c.id === id);
          const request = showsRequests && requests.find((r) => r.id === id);
          return (
            <>
              <Tabs
                value={view}
                onChange={(v) => setTab(v === "customers" ? null : v, { id: null })}
                items={[
                  ["customers", t("Customers", "العملاء"), items.length],
                  ["activation", t("Activation", "التفعيل"), waiting.length],
                  ["requests", t("Requests", "الطلبات"), open.length],
                  ["closure", t("Closure requests", "طلبات الإغلاق"), closing.filter((r) => r.status === "OPEN").length],
                ]}
              />
              <Split
                panel={
                  customer ? (
                    <Panel title={customer.user.name} text={access(customer.user)[0]} onClose={() => setId(null)}>
                      <Facts
                        rows={[
                          [t("Username", "اسم المستخدم"), ltr(customer.user.username)],
                          [t("Phone", "الهاتف"), ltr(customer.user.phone)],
                          [t("Email", "البريد الإلكتروني"), ltr(customer.user.email)],
                          [t("City", "المدينة"), customer.city],
                          [t("Since", "منذ"), date(customer.user.createdAt)],
                          [t("Bookings and invoices", "الحجوزات والفواتير"), `${customer._count.bookings} · ${customer._count.invoices}`],
                          [t("Points", "النقاط"), num(customer.pointsBalance)],
                        ]}
                      />
                      <div>
                        <h3 className="mb-2 text-sm font-semibold">{t("Activation", "التفعيل")}</h3>
                        <ul className="space-y-2 text-sm">
                          {(
                            [
                              [t("Account created", "تم إنشاء الحساب"), true],
                              [t("Vehicle linked", "تم ربط سيارة"), customer.ownerships.length > 0],
                              [t("Signed in and set a password", "دخل واختار كلمة مرور"), !customer.user.mustChangePassword],
                            ] as [string, boolean][]
                          ).map(([label, done]) => (
                            <li key={label} className="flex items-center justify-between gap-3">
                              <span className={done ? "" : "text-soft"}>{label}</span>
                              <Chip tone={done ? "good" : "wait"}>{done ? t("Done", "تم") : t("Waiting", "في الانتظار")}</Chip>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <h3 className="mb-1 text-sm font-semibold">{t("Vehicles", "السيارات")}</h3>
                        {customer.ownerships.length === 0 ? (
                          <p className="text-sm text-soft">{t("None yet. Open the vehicle and link this customer.", "لا توجد بعد. افتح السيارة واربطها بالعميل.")}</p>
                        ) : (
                          customer.ownerships.map(({ vehicle }) => (
                            <Link key={vehicle.id} href={`/vehicles?id=${vehicle.id}`} className="flex min-h-10 items-center text-sm font-semibold text-gold hover:underline">
                              {carName(vehicle)} · {ltr(vehicle.sterzoId)}
                            </Link>
                          ))
                        )}
                      </div>
                      <Actions>
                        <Button
                          onClick={() =>
                            ask({
                              title: t("Edit customer", "تعديل العميل"),
                              fields: [
                                { name: "name", label: t("Full name", "الاسم بالكامل"), value: customer.user.name, required: true },
                                { name: "phone", label: t("Phone", "الهاتف"), value: customer.user.phone, latin: true },
                                { name: "email", label: t("Email", "البريد الإلكتروني"), value: customer.user.email, latin: true },
                              ],
                              submit: t("Save", "حفظ"),
                              done: t("Customer saved.", "تم حفظ العميل."),
                              run: (b) => send(`/admin/users/${customer.user.id}`, "PATCH", b),
                            })
                          }
                        >
                          {t("Edit customer", "تعديل العميل")}
                        </Button>
                        <Button look="line" onClick={() => reset(customer.user)}>{t("Reset password", "إعادة تعيين كلمة المرور")}</Button>
                        <Button
                          look="line"
                          onClick={() =>
                            ask({
                              title: t("Adjust points", "تعديل النقاط"),
                              text: t(`Balance now: ${num(customer.pointsBalance)}`, `الرصيد الحالي: ${num(customer.pointsBalance)}`),
                              fields: [
                                { name: "points", label: t("Points to add (use - to remove)", "النقاط المضافة (استخدم - للخصم)"), type: "number", required: true },
                                { name: "reason", label: t("Reason", "السبب"), required: true },
                              ],
                              submit: t("Save adjustment", "حفظ التعديل"),
                              done: t("Points adjusted.", "تم تعديل النقاط."),
                              run: (b) => send("/loyalty/adjust", "POST", { ...b, customerId: customer.id }),
                            })
                          }
                        >
                          {t("Adjust points", "تعديل النقاط")}
                        </Button>
                        <SuspendButton user={customer.user} ask={ask} />
                      </Actions>
                    </Panel>
                  ) : request ? (
                    <Panel title={kinds[request.type] ?? request.type} text={ltr(request.reference)} onClose={() => setId(null)}>
                      <Facts
                        rows={[
                          [t("From", "من"), request.user?.name ?? ltr(request.username)],
                          [t("Phone", "الهاتف"), ltr(request.user?.phone)],
                          [t("Received", "وصل في"), date(request.createdAt)],
                          [t("Message", "الرسالة"), request.message],
                          [t("Closed", "أُغلق في"), date(request.resolvedAt)],
                          [t("Reply", "الرد"), request.adminNote],
                        ]}
                      />
                      <FileLink url={request.fileUrl}>{t("Open attachment", "فتح المرفق")}</FileLink>
                      {request.status === "OPEN" && (
                        <>
                          {request.type === "RECOVERY" && <Note>{t("Call the customer on the number you have on file before you reset the password.", "اتصل بالعميل على الرقم المسجل لديك قبل إعادة تعيين كلمة المرور.")}</Note>}
                          {["CLOSURE", "DELETION"].includes(request.type) && (
                            <Note>{t("Check open requests, ownership and records that must be kept. Then suspend the account from its page and reply here.", "راجع الطلبات المفتوحة والملكية والسجلات الواجب حفظها. ثم أوقف الحساب من صفحته واكتب الرد هنا.")}</Note>
                          )}
                          <Button
                            className="w-full"
                            onClick={() =>
                              ask({
                                title: t("Close this request", "إغلاق الطلب"),
                                fields: [{ name: "adminNote", label: t("Reply to the customer", "الرد على العميل"), type: "textarea" }],
                                submit: t("Reply and close", "إرسال الرد والإغلاق"),
                                done: t("Request closed.", "تم إغلاق الطلب."),
                                run: (b) => send(`/admin/support/${request.id}`, "PATCH", b),
                              })
                            }
                          >
                            {t("Reply and close", "الرد والإغلاق")}
                          </Button>
                        </>
                      )}
                    </Panel>
                  ) : null
                }
              >
                {showsRequests ? (
                  <Load from={support}>
                    {() => (
                      <List
                        key={view}
                        rows={view === "closure" ? closing : [...requests].sort((a, b) => Number(b.status === "OPEN") - Number(a.status === "OPEN"))}
                        selected={id}
                        onSelect={setId}
                        search={(r) => `${r.user?.name ?? ""} ${r.username ?? ""} ${r.reference} ${r.message ?? ""}`}
                        empty={t("No requests.", "لا توجد طلبات.")}
                        columns={[
                          { head: t("From", "من"), cell: (r) => r.user?.name ?? ltr(r.username) },
                          { head: t("Request", "الطلب"), cell: (r) => kinds[r.type] ?? r.type },
                          { head: t("Received", "وصل في"), cell: (r) => date(r.createdAt) },
                          { head: t("Status", "الحالة"), cell: (r) => <Chip tone={r.status === "OPEN" ? "wait" : "calm"}>{r.status === "OPEN" ? t("Open", "مفتوح") : t("Closed", "مغلق")}</Chip> },
                        ]}
                      />
                    )}
                  </Load>
                ) : (
                  <List
                    key={view}
                    rows={view === "activation" ? waiting : items}
                    selected={id}
                    onSelect={setId}
                    search={(c) => `${c.user.name} ${c.user.username ?? ""} ${c.user.phone ?? ""} ${c.user.email ?? ""} ${c.ownerships.map((o) => `${o.vehicle.sterzoId} ${o.vehicle.make} ${o.vehicle.model}`).join(" ")}`}
                    empty={view === "activation" ? t("Every customer is active.", "كل العملاء نشطون.") : t("No customers yet.", "لا يوجد عملاء بعد.")}
                    columns={[
                      { head: t("Customer", "العميل"), cell: (c) => c.user.name },
                      { head: t("Vehicles", "السيارات"), cell: (c) => c.ownerships.map((o) => carName(o.vehicle)).join(t(", ", "، ")) || t("None yet", "لا توجد بعد") },
                      { head: t("Phone", "الهاتف"), cell: (c) => ltr(c.user.phone) },
                      { head: t("Points", "النقاط"), cell: (c) => num(c.pointsBalance) },
                      { head: t("Access", "الدخول"), cell: (c) => <Chip tone={access(c.user)[1]}>{access(c.user)[0]}</Chip> },
                    ]}
                  />
                )}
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

function SuspendButton({ user, ask }: { user: Customer["user"]; ask: ReturnType<typeof useAsk>[1] }) {
  const { t } = useUi();
  const active = user.status === "ACTIVE";
  return (
    <Button
      look={active ? "bad" : "line"}
      onClick={() =>
        ask({
          title: active ? t("Suspend this account?", "إيقاف هذا الحساب؟") : t("Reactivate this account?", "إعادة تفعيل الحساب؟"),
          text: active
            ? t(`${user.name} is signed out and cannot sign in. Vehicle history is kept.`, `سيتم تسجيل خروج ${user.name} ولن يستطيع الدخول. ويبقى سجل السيارات محفوظًا.`)
            : t(`${user.name} can sign in again.`, `سيتمكن ${user.name} من الدخول مرة أخرى.`),
          submit: active ? t("Suspend account", "إيقاف الحساب") : t("Reactivate account", "إعادة التفعيل"),
          danger: active,
          run: () => send(`/admin/users/${user.id}`, "PATCH", { status: active ? "SUSPENDED" : "ACTIVE" }),
        })
      }
    >
      {active ? t("Suspend account", "إيقاف الحساب") : t("Reactivate account", "إعادة تفعيل الحساب")}
    </Button>
  );
}
