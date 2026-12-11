import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Download the STERZO app",
  description: "Download the STERZO AUTOMOBILI owner app for Android",
};

const APK_URL =
  process.env.NEXT_PUBLIC_APK_URL ??
  "https://github.com/aliIslam123/Stezro-App/releases/latest/download/sterzo.apk";

export default function DownloadPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-dark-surface text-[#F4F5F2] p-6">
      <div className="w-full max-w-md rounded-2xl border border-dark-outline bg-dark-surface-card p-8 space-y-6 text-center">
        <div className="space-y-2">
          <div className="font-display text-2xl tracking-wider text-champagne">STERZO AUTOMOBILI</div>
          <div className="text-xs font-mono uppercase tracking-[0.25em] text-champagne-light">Owner App · Android</div>
        </div>
        <a
          href={APK_URL}
          className="block w-full py-3 rounded-xl bg-champagne text-dark-surface font-bold text-sm tracking-wide hover:opacity-90 transition"
        >
          Download for Android (APK)
        </a>
        <div dir="rtl" className="text-sm text-champagne-light space-y-1">
          <p>حمّل التطبيق، وافتح الملف، ولو الموبايل طلب، اسمح بالتثبيت من المصدر ده.</p>
          <p>ادخل باليوزر والباسورد اللي استلمتهم من STERZO، وبعدها هتغيّر الباسورد بنفسك.</p>
        </div>
        <ol className="text-left text-xs text-[#B1B4B0] space-y-1 list-decimal list-inside">
          <li>Download the APK and open it.</li>
          <li>If Android asks, allow installs from this source.</li>
          <li>Sign in with the username and password STERZO gave you, then set your own password.</li>
        </ol>
      </div>
    </div>
  );
}
