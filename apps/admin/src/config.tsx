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
  const role = useData("/auth/me", 300).data?.staffRole ?? "FULL";
  const tasks = (overview.data?.tasks ?? []) as { kind: string }[];
  const count = (...kinds: string[]) => tasks.filter((x) => kinds.includes(x.kind)).length;
  // Each role sees only the pages it may use. The server refuses the rest anyway.
  const mine = (href: string) => (role === "CONTENT" ? ["/", "/content"].includes(href) : role === "OPERATIONS" ? !["/commercial", "/settings"].includes(href) : true);
  const sections = [
    {
      title: t("Operations", "التشغيل"),
      items: [
        { href: "/", label: t("Overview", "نظرة عامة"), icon: LayoutDashboard },
        { href: "/vehicles", label: t("Vehicles", "السيارات والمعروض"), icon: CarFront },
        { href: "/customers", label: t("Customers", "العملاء والملكية"), icon: Users, count: count("SUPPORT") },
        { href: "/access", label: t("Service requests", "طلبات الخدمات"), icon: LifeBuoy, count: count("ROADSIDE", "PRODUCT", "BOOKING", "ISSUE") },
        { href: "/partners", label: t("Partners", "الشركاء"), icon: Handshake },
      ],
    },
    {
      title: t("Ownership data", "بيانات الملكية"),
      items: [
        { href: "/logbook", label: t("Logbook Review", "مراجعة السجل"), icon: BookCheck, count: count("RECORD", "MILEAGE") },
        { href: "/pulse", label: t("Pulse & Coverage", "النبض والتغطية"), icon: Activity },
        { href: "/content", label: t("Media & Content", "الصور والمحتوى"), icon: Images, count: count("ARTICLE") },
      ],
    },
    {
      title: t("Business", "الأعمال"),
      items: [
        { href: "/transactions", label: t("Transactions", "البيع والشراء"), icon: ReceiptText },
        { href: "/invoices", label: t("Invoices", "الفواتير"), icon: Receipt, count: count("INVOICE") },
        { href: "/commercial", label: t("Partner accounts", "حسابات الشركاء"), icon: Coins },
      ],
    },
    {
      title: t("System", "النظام"),
      items: [
        { href: "/notifications", label: t("Notifications", "الإشعارات"), icon: Bell, count: count("SCHEDULE") },
        { href: "/settings", label: t("Settings", "الإعدادات"), icon: Settings },
      ],
    },
  ] as { title: string; items: { href: string; label: string; icon: typeof Bell; count?: number }[] }[];
  return sections.map((s) => ({ ...s, items: s.items.filter((i) => mine(i.href)) })).filter((s) => s.items.length > 0);
}
