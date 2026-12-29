"use client";

import { CalendarCheck, Clock, MessageSquareWarning, Package, Settings, Sun, Truck, Wrench } from "lucide-react";
import { useData, useUi } from "@/ui/core";

export const APP = {
  portal: "PARTNER",
  title: "Sterzo Partner",
  name: ["Partner workspace", "مساحة الشريك"] as [string, string],
  tokenKey: "sterzo_partner_token",
  basePath: process.env.NEXT_PUBLIC_BASE_PATH ?? "/partner",
  /** Pages that open without signing in. The driver page has its own one-job link. */
  open: ["/login", "/job"],
};

/** A roadside company does not need workshop pages, and a workshop does not need dispatch. */
export function useWork() {
  const profile = useData("/partner/profile", 300);
  const services = useData<{ items: { service: { category: string } }[] }>("/partner/services", 300);
  const category = profile.data?.category as string | undefined;
  const offers = services.data?.items.map((s) => s.service.category) ?? [];
  return {
    roadside: category === "ROADSIDE" || offers.includes("ROADSIDE"),
    workshop: category !== "ROADSIDE" || offers.some((c) => c !== "ROADSIDE"),
    parts: category !== "ROADSIDE",
  };
}

export function useNavigation() {
  const { t } = useUi();
  const overview = useData("/partner/overview", 30);
  const work = useWork();
  const o = overview.data;
  return [
    {
      title: t("Workspace", "العمل"),
      items: [
        { href: "/", label: t("Today", "اليوم"), icon: Sun },
        ...(work.workshop ? [{ href: "/requests", label: t("Requests & Bookings", "الطلبات والحجوزات"), icon: CalendarCheck, count: o?.requests }] : []),
        ...(work.roadside ? [{ href: "/roadside", label: t("Roadside", "المساعدة على الطريق"), icon: Truck, count: o?.roadside }] : []),
        ...(work.parts ? [{ href: "/products", label: t("Product Requests", "طلبات المنتجات"), icon: Package, count: o?.products }] : []),
        ...(o?.issues || o?.issuesTotal ? [{ href: "/issues", label: t("Customer issues", "مشكلات العملاء"), icon: MessageSquareWarning, count: o.issues }] : []),
      ],
    },
    {
      title: t("Configuration", "الإعداد"),
      items: [
        ...(work.workshop ? [{ href: "/availability", label: t("Availability", "مواعيد العمل"), icon: Clock }] : []),
        { href: "/services", label: t("Services & Pricing", "الخدمات والأسعار"), icon: Wrench },
        { href: "/settings", label: t("Settings", "الإعدادات"), icon: Settings },
      ],
    },
  ] as { title: string; items: { href: string; label: string; icon: typeof Sun; count?: number }[] }[];
}
