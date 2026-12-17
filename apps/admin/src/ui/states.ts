"use client";

import { useUi } from "./core";
import type { Tone } from "./kit";

type Copy = Record<string, [string, string, Tone]>;

const booking: Copy = {
  PENDING_PARTNER_CONFIRMATION: ["Awaiting partner", "في انتظار الشريك", "wait"],
  PROPOSED: ["Awaiting customer", "في انتظار العميل", "wait"],
  RESCHEDULE_REQUESTED: ["New time requested", "طلب موعد آخر", "wait"],
  CONFIRMED: ["Confirmed", "مؤكد", "good"],
  CHECKED_IN: ["Checked in", "تم الاستلام", "good"],
  IN_PROGRESS: ["In progress", "جارٍ العمل", "good"],
  COMPLETED: ["Completed", "اكتمل", "calm"],
  CANCELLED: ["Cancelled", "ملغي", "calm"],
  REJECTED: ["Declined", "اعتذر الشريك", "bad"],
  NO_SHOW: ["Missed", "لم يحضر", "bad"],
};
const roadside: Copy = {
  QUOTE_REQUESTED: ["Quote needed", "مطلوب عرض سعر", "wait"],
  QUOTED: ["Awaiting customer", "في انتظار العميل", "wait"],
  SUBMITTED: ["Awaiting provider", "في انتظار القبول", "wait"],
  ACCEPTED: ["Ready to assign", "جاهز لتعيين سائق", "wait"],
  ASSIGNED: ["Driver assigned", "تم تعيين السائق", "good"],
  ON_THE_WAY: ["On the way", "في الطريق", "good"],
  ARRIVED: ["Arrived", "وصل", "good"],
  COMPLETED: ["Completed", "اكتمل", "calm"],
  CANCELLED: ["Cancelled", "ملغي", "calm"],
  REJECTED: ["Declined", "اعتذر مقدم الخدمة", "bad"],
};
const product: Copy = {
  REQUESTED: ["Quote needed", "مطلوب عرض سعر", "wait"],
  QUOTED: ["Awaiting customer", "في انتظار العميل", "wait"],
  ACCEPTED: ["Accepted", "تم القبول", "good"],
  READY: ["Ready", "جاهز للاستلام", "good"],
  COMPLETED: ["Completed", "اكتمل", "calm"],
  DECLINED: ["Not available", "غير متوفر", "bad"],
  CANCELLED: ["Cancelled", "ملغي", "calm"],
};
const record: Copy = {
  SUBMITTED: ["Needs review", "يحتاج مراجعة", "wait"],
  UNDER_REVIEW: ["In review", "قيد المراجعة", "wait"],
  VERIFIED: ["Verified", "موثق", "good"],
  NEEDS_UPDATE: ["Sent back", "أُعيد للمالك", "bad"],
  REJECTED: ["Not accepted", "لم يُقبل", "bad"],
};
const invoice: Copy = {
  UPLOADED: ["Needs review", "تحتاج مراجعة", "wait"],
  PENDING_REVIEW: ["Needs review", "تحتاج مراجعة", "wait"],
  UNDER_REVIEW: ["In review", "قيد المراجعة", "wait"],
  VERIFIED: ["Verified", "معتمدة", "good"],
  APPROVED: ["Verified", "معتمدة", "good"],
  NEEDS_INFO: ["Waiting for owner", "في انتظار المالك", "bad"],
  REJECTED: ["Not accepted", "لم تُقبل", "bad"],
};
const coverage: Copy = {
  ACTIVE: ["Active", "سارية", "good"],
  EXPIRING_SOON: ["Expiring soon", "تنتهي قريبًا", "wait"],
  EXPIRED: ["Expired", "منتهية", "calm"],
  NEEDS_UPDATE: ["Needs update", "تحتاج تحديث", "bad"],
  UNKNOWN: ["Unknown", "غير معروفة", "calm"],
};
const states = { booking, roadside, product, record, invoice, coverage };

const categories: Record<string, [string, string]> = {
  SERVICE_BAY: ["Service Bay", "مركز الخدمة"],
  ROAD_READY: ["Road Ready", "جاهز للطريق"],
  DETAIL_BAY: ["Detail Bay", "العناية والتلميع"],
  ROADSIDE: ["Roadside", "المساعدة على الطريق"],
  PARTS_DESK: ["Parts Desk", "قطع الغيار"],
  STERZO_SELECT: ["Sterzo Select", "Sterzo Select"],
};

/** Turns stored codes into words people read. */
export function useStates() {
  const { t } = useUi();
  return {
    state: (kind: keyof typeof states, code: string): { label: string; tone: Tone } => {
      const [en, ar, tone] = states[kind][code] ?? ["In review", "قيد المراجعة", "wait"];
      return { label: t(en, ar), tone };
    },
    category: (code: string) => t(...(categories[code] ?? [code, code])),
    categories: Object.entries(categories).map(([k, v]) => [k, t(...v)] as [string, string]),
  };
}
