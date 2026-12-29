"use client";

import { useUi } from "@/ui/core";
import type { Field } from "@/ui/kit";

const day = (v?: string | null) => v?.slice(0, 10);

export function useEventFields() {
  const { t } = useUi();
  return (e: any = {}): Field[] => [
    { name: "title", label: t("Title (English)", "العنوان بالإنجليزية"), value: e.title, required: true, half: true },
    { name: "titleAr", label: t("Title (Arabic)", "العنوان بالعربية"), value: e.titleAr, half: true, clears: true },
    {
      name: "category",
      label: t("Kind", "النوع"),
      type: "select",
      required: true,
      half: true,
      value: e.category ?? "CARE",
      options: [
        ["ATTENTION", t("Attention", "انتباه")],
        ["CARE", t("Care", "العناية")],
        ["COVERAGE", t("Coverage", "التغطية")],
        ["OPPORTUNITY", t("Opportunity", "فرصة")],
        ["OWNERSHIP", t("Ownership", "الملكية")],
      ],
    },
    {
      name: "serviceCategory",
      label: t("Books with", "يُحجز من"),
      type: "select",
      half: true,
      clears: true,
      value: e.serviceCategory ?? "",
      options: [
        ["", t("Nothing to book", "بدون حجز")],
        ["SERVICE_BAY", t("Service Bay", "مركز الخدمة")],
        ["ROAD_READY", t("Road Ready", "جاهز للطريق")],
        ["DETAIL_BAY", t("Detail Bay", "العناية والتلميع")],
        ["PARTS_DESK", t("Parts Desk", "قطع الغيار")],
      ],
    },
    { name: "dueDate", label: t("Due date", "تاريخ الاستحقاق"), type: "date", value: day(e.dueDate), half: true, clears: true },
    { name: "dueMileage", label: t("Due mileage (km)", "العداد عند الاستحقاق (كم)"), type: "number", value: e.dueMileage, half: true, clears: true },
    { name: "description", label: t("Why it matters (English)", "أهميته بالإنجليزية"), type: "textarea", rows: 2, value: e.description, clears: true },
    { name: "descriptionAr", label: t("Why it matters (Arabic)", "أهميته بالعربية"), type: "textarea", rows: 2, value: e.descriptionAr, clears: true },
    { name: "reason", label: t("Where this comes from", "مصدر هذا الحدث"), required: true, value: e.reason, hint: t("The owner sees it. For example: the workshop's advice on the last visit", "يراه المالك. مثال: نصيحة المركز في آخر زيارة") },
  ];
}

export function useCoverageFields() {
  const { t } = useUi();
  return (c: any = {}): Field[] => [
    {
      name: "type",
      label: t("Kind", "النوع"),
      type: "select",
      required: true,
      value: c.type ?? "INSURANCE",
      options: [
        ["INSURANCE", t("Insurance", "التأمين")],
        ["MANUFACTURER_WARRANTY", t("Manufacturer warranty", "ضمان المصنع")],
        ["VEHICLE_LICENSE", t("Vehicle licence", "رخصة السيارة")],
        ["BATTERY", t("Battery warranty", "ضمان البطارية")],
        ["CERAMIC", t("Ceramic warranty", "ضمان السيراميك")],
        ["PPF", t("PPF warranty", "ضمان PPF")],
        ["TYRES", t("Tyre warranty", "ضمان الإطارات")],
        ["OTHER", t("Other", "أخرى")],
      ],
    },
    { name: "title", label: t("Title (English)", "العنوان بالإنجليزية"), value: c.title, required: true, half: true },
    { name: "titleAr", label: t("Title (Arabic)", "العنوان بالعربية"), value: c.titleAr, half: true, clears: true },
    { name: "provider", label: t("Provider", "الجهة"), value: c.provider, half: true, clears: true },
    { name: "policyNumber", label: t("Policy or certificate number", "رقم الوثيقة أو الشهادة"), value: c.policyNumber, latin: true, half: true, clears: true },
    { name: "startDate", label: t("Starts", "تبدأ"), type: "date", value: day(c.startDate), half: true, clears: true },
    { name: "expiryDate", label: t("Expires", "تنتهي"), type: "date", value: day(c.expiryDate), half: true, clears: true },
    { name: "expiryMileage", label: t("Or ends at (km)", "أو تنتهي عند (كم)"), type: "number", value: c.expiryMileage, half: true, clears: true },
    { name: "notes", label: t("Conditions", "الشروط"), type: "textarea", rows: 2, value: c.notes, clears: true },
    { name: "documentPath", label: c.documentUrl ? t("Replace the document", "استبدال المستند") : t("Document", "المستند"), type: "file" },
    { name: "isVerified", label: t("Sterzo checked the document", "ستيرزو راجعت المستند"), type: "check", value: c.isVerified ?? false },
    ...(c.id ? [{ name: "needsUpdate", label: t("Ask the owner for an update", "طلب تحديث من المالك"), type: "check", value: c.needsUpdate } as Field] : []),
  ];
}
