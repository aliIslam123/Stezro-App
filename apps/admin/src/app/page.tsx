"use client";

import React, { useEffect, useState } from "react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch, getRealtimeUrl } from "@/lib/api";

interface OverviewData {
  kpis: {
    totalCustomers: number;
    totalVehicles: number;
    activeVehicles: number;
    totalPartners: number;
    totalBookings: number;
    pendingBookings: number;
    pendingInvoices: number;
    pendingLogbook: number;
    openRoadside: number;
    totalPointsIssued: number;
  };
}

interface ReportData {
  bookingsByStatus: Array<{ status: string; _count: { id: number } }>;
  invoicesByStatus: Array<{ verificationStatus: string; _count: { id: number }; _sum: { amountEgp: number | null } }>;
}

export default function AdminOverviewPage() {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [reports, setReports] = useState<ReportData | null>(null);
  const [error, setError] = useState("");

  async function load() {
    try {
      const [ov, rep] = await Promise.all([
        apiFetch<OverviewData>("/admin/overview"),
        apiFetch<ReportData>("/admin/reports"),
      ]);
      setOverview(ov);
      setReports(rep);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load overview");
    }
  }

  useEffect(() => {
    load();
    const es = new EventSource(getRealtimeUrl());
    const onChange = () => load();
    es.addEventListener("booking.created", onChange);
    es.addEventListener("booking.updated", onChange);
    es.addEventListener("invoice.submitted", onChange);
    es.addEventListener("invoice.reviewed", onChange);
    es.addEventListener("roadside.updated", onChange);
    return () => es.close();
  }, []);

  const k = overview?.kpis;

  return (
    <AdminShell>
      <div className="space-y-8">
        <div>
          <h1 className="text-xl md:text-2xl font-bold tracking-tight">Executive Overview</h1>
          <p className="text-sm text-[#4F5451] dark:text-champagne-light mt-1">
            Live telemetry from the centralized STERZO AUTOMOBILI ecosystem.
          </p>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            { label: "Total Customers", value: k?.totalCustomers ?? "—" },
            { label: "Active Vehicles", value: k ? `${k.activeVehicles} / ${k.totalVehicles}` : "—" },
            { label: "Pending Bookings", value: k?.pendingBookings ?? "—", accent: "text-champagne" },
            { label: "Pending Invoices", value: k?.pendingInvoices ?? "—", accent: "text-amber-400" },
            { label: "Points Issued", value: k?.totalPointsIssued?.toLocaleString() ?? "—", accent: "text-pulse-teal" },
          ].map((card) => (
            <div
              key={card.label}
              className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-5"
            >
              <div className="text-xs font-semibold uppercase tracking-wider text-[#4F5451] dark:text-[#B1B4B0]">
                {card.label}
              </div>
              <div className={`text-2xl font-bold font-mono mt-2 ${card.accent ?? ""}`}>
                {card.value}
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-6 space-y-4">
            <h2 className="text-base font-bold">Bookings by Status</h2>
            <div className="space-y-2.5">
              {(reports?.bookingsByStatus ?? []).length === 0 ? (
                <div className="text-sm text-[#4F5451] dark:text-[#B1B4B0]">No bookings recorded yet.</div>
              ) : (
                reports?.bookingsByStatus.map((row) => (
                  <div key={row.status} className="flex items-center justify-between py-2 border-b border-light-outline/50 dark:border-dark-outline/50 text-sm">
                    <span className="font-mono text-xs">{row.status}</span>
                    <span className="font-bold font-mono">{row._count.id}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-6 space-y-4">
            <h2 className="text-base font-bold">Operational Queues</h2>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div className="p-4 rounded-xl bg-light-surface-secondary dark:bg-dark-surface-secondary">
                <div className="text-xs text-[#4F5451] dark:text-[#B1B4B0]">Active Partners</div>
                <div className="text-xl font-bold font-mono mt-1">{k?.totalPartners ?? 0}</div>
              </div>
              <div className="p-4 rounded-xl bg-light-surface-secondary dark:bg-dark-surface-secondary">
                <div className="text-xs text-[#4F5451] dark:text-[#B1B4B0]">Logbook Pending</div>
                <div className="text-xl font-bold font-mono mt-1">{k?.pendingLogbook ?? 0}</div>
              </div>
              <div className="p-4 rounded-xl bg-light-surface-secondary dark:bg-dark-surface-secondary">
                <div className="text-xs text-[#4F5451] dark:text-[#B1B4B0]">Open Roadside</div>
                <div className="text-xl font-bold font-mono mt-1 text-red-400">{k?.openRoadside ?? 0}</div>
              </div>
              <div className="p-4 rounded-xl bg-light-surface-secondary dark:bg-dark-surface-secondary">
                <div className="text-xs text-[#4F5451] dark:text-[#B1B4B0]">Total Bookings</div>
                <div className="text-xl font-bold font-mono mt-1">{k?.totalBookings ?? 0}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
