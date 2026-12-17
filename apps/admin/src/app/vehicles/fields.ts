"use client";

import { useUi } from "@/ui/core";
import type { Field, Tone } from "@/ui/kit";

export type Vehicle = {
  id: string;
  sterzoId: string;
  vin: string;
  make: string;
  model: string;
  year: number;
  color: string | null;
  plateNumber: string | null;
  mileage: number;
  listingStatus: string;
  listPriceEgp: number | null;
  owner: { customerId: string; name: string } | null;
  heroUrl: string | null;
};

export function useListing() {
  const { t } = useUi();
  const all: Record<string, [string, Tone]> = {
    NONE: [t("Not listed", "غير معروضة"), "calm"],
    DRAFT: [t("Draft", "مسودة"), "wait"],
    AVAILABLE: [t("Available", "متاحة"), "good"],
    RESERVED: [t("Reserved", "محجوزة"), "wait"],
    SOLD: [t("Sold", "مباعة"), "calm"],
  };
  return { listing: (s: string) => all[s] ?? all.NONE, options: Object.entries(all).map(([k, v]) => [k, v[0]] as [string, string]) };
}

export function useVehicleFields() {
  const { t } = useUi();
  const { options } = useListing();
  return (v?: Partial<Vehicle>): Field[] => [
    ...(v ? [] : [{ name: "sterzoId", label: t("STERZO ID", "STERZO ID"), required: true, latin: true, half: true, hint: "STZ-000000" } as Field]),
    { name: "vin", label: t("VIN (17 characters)", "رقم الشاسيه (17 خانة)"), value: v?.vin, required: true, latin: true, half: !v },
    { name: "make", label: t("Make", "الماركة"), value: v?.make, required: true, half: true },
    { name: "model", label: t("Model", "الموديل"), value: v?.model, required: true, half: true },
    { name: "year", label: t("Year", "السنة"), type: "number", value: v?.year, required: true, half: true },
    { name: "color", label: t("Colour", "اللون"), value: v?.color, half: true },
    { name: "plateNumber", label: t("Plate", "رقم اللوحة"), value: v?.plateNumber, half: true },
    ...(v ? [] : [{ name: "mileage", label: t("Mileage (km)", "قراءة العداد (كم)"), type: "number", required: true, half: true } as Field]),
    { name: "listingStatus", label: t("Collection", "المعروض للبيع"), type: "select", options, value: v?.listingStatus ?? "NONE", required: true, half: true },
    { name: "listPriceEgp", label: t("Price (EGP)", "السعر (جنيه)"), type: "number", value: v?.listPriceEgp, clears: true, half: true },
  ];
}
