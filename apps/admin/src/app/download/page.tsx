"use client";

import { Download } from "lucide-react";
import { useUi } from "@/ui/core";
import { Switches, Wordmark } from "@/ui/shell";

const APK_URL = process.env.NEXT_PUBLIC_APK_URL ?? "https://github.com/aliIslam123/Stezro-App/releases/latest/download/sterzo.apk";

/** Public: where customers get the Android app. */
export default function DownloadPage() {
  const { t } = useUi();
  const steps = [
    t("Download the file and open it.", "حمّل الملف وافتحه."),
    t("If Android asks, allow installs from this source.", "لو الموبايل طلب، اسمح بالتثبيت من هذا المصدر."),
    t("Sign in with the username and password Sterzo gave you, then choose your own password.", "ادخل باسم المستخدم وكلمة المرور اللي استلمتهم من ستيرزو، ثم اختر كلمة مرور خاصة بك."),
  ];
  return (
    <div className="flex min-h-screen flex-col">
      <div className="flex justify-end p-3">
        <Switches />
      </div>
      <main className="grid flex-1 place-items-center p-6 pb-24">
        <div className="w-full max-w-sm">
          <Wordmark className="mb-8 w-48" />
          <h1 className="text-2xl font-semibold">{t("The Sterzo app for Android", "تطبيق ستيرزو للأندرويد")}</h1>
          <p className="mt-2 text-sm leading-relaxed text-soft">{t("Your Garage, Logbook, Pulse and Access in one place.", "الجراج والسجل والنبض والخدمات في مكان واحد.")}</p>
          <a href={APK_URL} className="mt-6 flex min-h-12 items-center justify-center gap-2 rounded-lg bg-gold px-4 text-sm font-semibold text-on-gold hover:opacity-90">
            <Download className="h-4 w-4" aria-hidden />
            {t("Download the app", "تحميل التطبيق")}
          </a>
          <ol className="mt-8 list-decimal space-y-2 ps-5 text-sm leading-relaxed text-soft">
            {steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
      </main>
    </div>
  );
}
