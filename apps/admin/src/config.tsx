"use client";

import { Activity, Bell, BookCheck, CarFront, Coins, Handshake, Images, LayoutDashboard, LifeBuoy, Receipt, ReceiptText, Settings, Users } from "lucide-react";
import { useData, useUi } from "@/ui/core";

export const APP = {
  portal: "ADMIN",
  title: "Sterzo Admin",
  name: ["Admin dashboard", "لوحة الإدارة"] as [string, string],
  tokenKey: "sterzo_admin_token",
  basePath: "",
  /** Pages that open without signing in. */
  open: ["/login", "/download"],
};

export function useNavigation() {
  const { t } = useUi();
  const overview = useData("/admin/overview", 60);
  const tasks = (overview.data?.tasks ?? []) as { kind: string }[];
  const count = (...kinds: string[]) => tasks.filter((x) => kinds.includes(x.kind)).length;
  return [
    {
      title: t("Operations", "التشغيل"),
      items: [
        { href: "/", label: t("Overview", "نظرة عامة"), icon: LayoutDashboard },
        { href: "/vehicles", label: t("Vehicles & Collection", "السيارات والمعروض"), icon: CarFront },
        { href: "/customers", label: t("Customers & Ownership", "العملاء والملكية"), icon: Users, count: count("SUPPORT") },
        { href: "/access", label: t("Access Operations", "طلبات الخدمات"), icon: LifeBuoy, count: count("ROADSIDE", "PRODUCT", "BOOKING") },
        { href: "/partners", label: t("Partners", "الشركاء"), icon: Handshake },
      ],
    },
    {
      title: t("Ownership data", "بيانات الملكية"),
      items: [
        { href: "/logbook", label: t("Logbook Review", "مراجعة السجل"), icon: BookCheck, count: count("RECORD", "MILEAGE") },
        { href: "/pulse", label: t("Pulse & Coverage", "النبض والتغطية"), icon: Activity },
        { href: "/content", label: t("Media & Content", "الصور والمحتوى"), icon: Images },
      ],
    },
    {
      title: t("Business", "الأعمال"),
      items: [
        { href: "/transactions", label: t("Transactions", "البيع والشراء"), icon: ReceiptText },
        { href: "/invoices", label: t("Invoices", "الفواتير"), icon: Receipt, count: count("INVOICE") },
        { href: "/commercial", label: t("Commercial", "المزايا والحسابات"), icon: Coins },
      ],
    },
    {
      title: t("System", "النظام"),
      items: [
        { href: "/notifications", label: t("Notifications", "الإشعارات"), icon: Bell },
        { href: "/settings", label: t("Settings", "الإعدادات"), icon: Settings },
      ],
    },
  ] as { title: string; items: { href: string; label: string; icon: typeof Bell; count?: number }[] }[];
}
