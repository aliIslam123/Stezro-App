"use client";

import { useUi } from "@/ui/core";
import { Button, Dialog, Facts, Note } from "@/ui/kit";

/** Easy to read out on the phone: no 0/O or 1/l. */
export function temporaryPassword() {
  const letters = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => letters[b % letters.length]).join("");
}

export type Credentials = { name: string; username: string; password: string };

/** Shown once, right after the account is made. Only a hash is stored. */
export function CredentialsDialog({ value, onClose }: { value: Credentials; onClose: () => void }) {
  const { t, toast } = useUi();
  return (
    <Dialog title={t("Sign-in details", "بيانات الدخول")} text={value.name} onClose={onClose}>
      <div className="space-y-4">
        <Facts
          rows={[
            [t("Username", "اسم المستخدم"), <span key="u" dir="ltr">{value.username}</span>],
            [t("Temporary password", "كلمة المرور المؤقتة"), <span key="p" dir="ltr" className="font-mono text-base">{value.password}</span>],
          ]}
        />
        <Note>{t("Copy them now. The password cannot be shown again, and it must be changed at the first sign-in.", "انسخها الآن. لا يمكن عرض كلمة المرور مرة أخرى، ويجب تغييرها عند أول دخول.")}</Note>
        <div className="grid gap-2">
          <Button
            onClick={async () => {
              await navigator.clipboard.writeText(`${t("Username", "اسم المستخدم")}: ${value.username}\n${t("Temporary password", "كلمة المرور المؤقتة")}: ${value.password}`);
              toast(t("Copied.", "تم النسخ."));
            }}
          >
            {t("Copy details", "نسخ البيانات")}
          </Button>
          <Button look="line" onClick={onClose}>
            {t("Done", "تم")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
