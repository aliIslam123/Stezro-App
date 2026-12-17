"use client";

import { useUi } from "@/ui/core";
import { send, type Ask } from "@/ui/kit";

/** One form for a finished job. It fills the owner's Logbook, invoice, Warranty Wallet and Pulse. */
export function useCompletion() {
  const { t, egp } = useUi();
  return (path: string, job: { agreed?: number | null; mileage?: number | null; workshop: boolean }): Ask => ({
    title: t("Complete service", "إنهاء الخدمة"),
    text: job.workshop
      ? t("The owner gets the record in the Logbook. Sterzo checks the invoice before any points.", "يصل السجل إلى المالك. وتراجع ستيرزو الفاتورة قبل إضافة أي نقاط.")
      : t("The owner is told the job is done.", "سيصل للمالك أن المهمة انتهت."),
    fields: [
      {
        name: "finalAmountEgp",
        label: t("Total paid (EGP)", "إجمالي المدفوع (جنيه)"),
        type: "number",
        required: true,
        value: job.agreed ?? "",
        hint: job.agreed ? t(`The customer agreed to ${egp(job.agreed)}. A higher total needs a new approval first.`, `وافق العميل على ${egp(job.agreed)}. أي مبلغ أعلى يحتاج موافقة جديدة أولًا.`) : undefined,
      },
      { name: "summary", label: t("What was done", "ما تم عمله"), type: "textarea", required: job.workshop, rows: 3 },
      ...(job.workshop
        ? ([
            { name: "mileage", label: t("Mileage (km)", "قراءة العداد (كم)"), type: "number", required: true, value: "", hint: job.mileage ? t(`Last reading: ${job.mileage.toLocaleString("en")}`, `آخر قراءة: ${job.mileage.toLocaleString("en")}`) : undefined },
          ] as Ask["fields"])!
        : []),
      { name: "invoiceNumber", label: t("Invoice number", "رقم الفاتورة"), latin: true, half: true },
      { name: "invoicePath", label: t("Invoice photo or PDF", "صورة الفاتورة أو PDF"), type: "file", half: true },
      ...(job.workshop
        ? ([
            { name: "hasWarranty", label: t("This work has a warranty", "يوجد ضمان على هذا العمل"), type: "check" },
            {
              name: "warrantyType",
              label: t("Warranty on", "الضمان على"),
              type: "select",
              required: true,
              value: "OTHER",
              show: (v: any) => v.hasWarranty,
              options: [
                ["BATTERY", t("Battery", "البطارية")],
                ["CERAMIC", t("Ceramic coating", "السيراميك")],
                ["PPF", t("Protection film", "فيلم الحماية")],
                ["TYRES", t("Tyres", "الإطارات")],
                ["OTHER", t("Other work or part", "عمل أو قطعة أخرى")],
              ],
            },
            { name: "warrantyTitle", label: t("Warranty name", "اسم الضمان"), required: true, half: true, show: (v: any) => v.hasWarranty },
            { name: "warrantyMonths", label: t("Months", "عدد الشهور"), type: "number", required: true, half: true, show: (v: any) => v.hasWarranty },
            { name: "nextServiceKm", label: t("Next service after (km)", "الخدمة التالية بعد (كم)"), type: "number", half: true },
            { name: "nextServiceMonths", label: t("Or after (months)", "أو بعد (شهور)"), type: "number", half: true },
          ] as Ask["fields"])!
        : []),
    ],
    submit: t("Complete service", "إنهاء الخدمة"),
    done: t("Service completed.", "تم إنهاء الخدمة."),
    run: ({ hasWarranty, warrantyType, warrantyTitle, warrantyMonths, ...body }) =>
      send(path, "POST", { ...body, ...(hasWarranty ? { warranty: { type: warrantyType, title: warrantyTitle, months: warrantyMonths } } : {}) }),
  });
}
