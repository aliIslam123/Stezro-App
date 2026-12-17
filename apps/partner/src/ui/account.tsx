"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { APP } from "@/config";
import { api, ApiError, setToken } from "./api";
import { ltr, refreshAll, useData, useUi } from "./core";
import { Button, Card, Facts, Form, Load, Note, Page } from "./kit";
import { Switches, Wordmark } from "./shell";

export function LoginPage() {
  const { t } = useUi();
  const router = useRouter();
  const [view, setView] = useState<"signIn" | "recover" | "sent">("signIn");
  return (
    <div className="flex min-h-screen flex-col">
      <div className="flex justify-end p-3">
        <Switches />
      </div>
      <div className="grid flex-1 place-items-center p-4 pb-24">
        <div className="w-full max-w-sm">
          <Wordmark className="mb-8 w-44" />
          <h1 className="text-2xl font-semibold">{view === "signIn" ? t("Sign in", "تسجيل الدخول") : t("Recover access", "استرجاع الدخول")}</h1>
          <p className="mb-6 mt-1 text-sm text-soft">{t(...APP.name)}</p>
          {view === "signIn" && <SignIn onDone={(mustChange) => router.replace(mustChange ? "/account" : "/")} />}
          {view === "recover" && (
            <Form
              fields={[{ name: "username", label: t("Username", "اسم المستخدم"), required: true, latin: true }]}
              submit={t("Send request", "إرسال الطلب")}
              onSubmit={async (v) => {
                await api("/auth/recovery", "POST", v);
                setView("sent");
              }}
            />
          )}
          {view === "sent" && <Note>{t("If this account exists, Sterzo has received the request and will contact you.", "لو الحساب موجود، وصل الطلب إلى ستيرزو وسيتم التواصل معك.")}</Note>}
          <Button look="text" className="mt-3" onClick={() => setView(view === "signIn" ? "recover" : "signIn")}>
            {view === "signIn" ? t("Forgot your password?", "نسيت كلمة المرور؟") : t("Back to sign in", "الرجوع لتسجيل الدخول")}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Plain inputs, so the browser's password manager can fill them. */
function SignIn({ onDone }: { onDone: (mustChange: boolean) => void }) {
  const { t } = useUi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = "mt-1.5 h-11 w-full rounded-lg border border-line bg-field px-3 text-base text-ink sm:text-sm";

  async function signIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const res = await api("/auth/login", "POST", { username: form.get("username"), password: form.get("password"), portal: APP.portal });
      setToken(res.token);
      onDone(res.mustChangePassword);
    } catch (err) {
      setError(err instanceof ApiError ? t(err.message, err.messageAr) : t("Something went wrong. Try again.", "حدث خطأ. حاول مرة أخرى."));
      setBusy(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={signIn}>
      <label className="block text-sm text-soft">
        {t("Username", "اسم المستخدم")}
        <input name="username" autoComplete="username" autoCapitalize="none" required dir="ltr" className={box} />
      </label>
      <label className="block text-sm text-soft">
        {t("Password", "كلمة المرور")}
        <input name="password" type="password" autoComplete="current-password" required dir="ltr" className={box} />
      </label>
      {error && (
        <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-3.5 py-3 text-sm text-bad">
          {error}
        </p>
      )}
      <Button type="submit" busy={busy} className="w-full">
        {t("Sign in", "تسجيل الدخول")}
      </Button>
    </form>
  );
}

export function AccountPage() {
  const { t, toast } = useUi();
  const router = useRouter();
  const me = useData("/auth/me", 300);
  const [round, setRound] = useState(0);
  return (
    <Page title={t("Account", "حسابي")}>
      <Load from={me}>
        {(user) => (
          <div className="grid max-w-4xl items-start gap-4 md:grid-cols-2">
            <Card className="p-5">
              <h2 className="mb-2 font-semibold">{t("Your details", "بياناتك")}</h2>
              <Facts
                rows={[
                  [t("Name", "الاسم"), user.name],
                  [t("Username", "اسم المستخدم"), ltr(user.username)],
                  [t("Email", "البريد الإلكتروني"), ltr(user.email)],
                  [t("Phone", "الهاتف"), ltr(user.phone)],
                ]}
              />
            </Card>
            <Card className="p-5">
              <h2 className="mb-4 font-semibold">{t("Change password", "تغيير كلمة المرور")}</h2>
              {user.mustChangePassword && (
                <div className="mb-4">
                  <Note>{t("You are using a temporary password. Choose your own to continue.", "أنت تستخدم كلمة مرور مؤقتة. اختر كلمة مرور خاصة بك للمتابعة.")}</Note>
                </div>
              )}
              <Form
                key={round}
                fields={[
                  { name: "currentPassword", label: t("Current password", "كلمة المرور الحالية"), type: "password", required: true },
                  { name: "newPassword", label: t("New password", "كلمة المرور الجديدة"), type: "password", required: true, hint: t("At least 8 characters", "8 أحرف على الأقل") },
                  { name: "again", label: t("New password again", "كلمة المرور الجديدة مرة أخرى"), type: "password", required: true },
                ]}
                submit={t("Save password", "حفظ كلمة المرور")}
                onSubmit={async ({ again, ...body }) => {
                  if (again !== body.newPassword) throw new ApiError("MISMATCH", "The two new passwords are different.", "كلمتا المرور الجديدتان غير متطابقتين.");
                  const res = await api("/auth/change-password", "POST", body);
                  if (res.token) setToken(res.token);
                  toast(t("Password saved.", "تم حفظ كلمة المرور."));
                  if (user.mustChangePassword) {
                    // A full load, so every part of the page sees the account as ready.
                    window.location.href = `${APP.basePath}/`;
                    return;
                  }
                  setRound(round + 1);
                  refreshAll();
                }}
              />
            </Card>
          </div>
        )}
      </Load>
    </Page>
  );
}
