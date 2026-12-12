"use client";

import React, { useEffect, useState } from "react";
import { PartnerShell } from "@/components/PartnerShell";
import { apiFetch, getRealtimeUrl } from "@/lib/api";

interface PartnerOverview {
  kpis: {
    pendingCount: number;
    confirmedTodayCount: number;
    inProgressCount: number;
    completedCount: number;
    roadsideOpenCount: number;
  };
  recentBookings: Array<{
    id: string;
    reference: string;
    status: string;
    preferredDate: string;
    preferredTime: string;
    notes?: string;
    customer: { user: { name: string; phone: string } };
    vehicle: { make: string; model: string; year: number; sterzoId: string };
    branch: { name: string };
    service: { name: string };
  }>;
}

export default function PartnerOverviewPage() {
  const [data, setData] = useState<PartnerOverview | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [error, setError] = useState("");

  async function load() {
    try {
      const res = await apiFetch<PartnerOverview>("/partner/overview");
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load overview");
    }
  }

  useEffect(() => {
    load();
    const es = new EventSource(getRealtimeUrl());
    es.addEventListener("booking.created", load);
    es.addEventListener("booking.updated", load);
    return () => es.close();
  }, []);

  async function actOnBooking(id: string, status: "CONFIRMED" | "REJECTED" | "RESCHEDULE_REQUESTED", extra?: Record<string, string>) {
    setError("");
    try {
      await apiFetch(`/bookings/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status, ...extra }),
      });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed");
    }
  }

  const k = data?.kpis;

  return (
    <PartnerShell>
      <div className="space-y-8">
        <div>
          <h1 className="text-xl md:text-2xl font-bold">Partner Operations & Incoming Requests</h1>
          <p className="text-sm text-[#4F5451] dark:text-champagne-light mt-1">
            Confirm or reschedule customer service requests in real time.
          </p>
        </div>

        {error && <div className="p-3 rounded-xl bg-red-500/10 text-red-400 text-sm">{error}</div>}

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            { label: "Pending Requests", value: k?.pendingCount ?? "—", accent: "text-champagne" },
            { label: "Confirmed Today", value: k?.confirmedTodayCount ?? "—", accent: "text-pulse-teal" },
            { label: "In Progress", value: k?.inProgressCount ?? "—" },
            { label: "Completed", value: k?.completedCount ?? "—" },
            { label: "Roadside Open", value: k?.roadsideOpenCount ?? "—", accent: "text-red-400" },
          ].map((c) => (
            <div key={c.label} className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-5">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#4F5451] dark:text-[#B1B4B0]">{c.label}</div>
              <div className={`text-2xl font-bold font-mono mt-2 ${c.accent ?? ""}`}>{c.value}</div>
            </div>
          ))}
        </div>

        <div className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold">Booking Requests Queue</h2>
            <input
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Optional rejection reason..."
              className="rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-3 py-1.5 text-xs w-64"
            />
          </div>

          <div className="space-y-3">
            {(data?.recentBookings ?? []).map((b) => (
              <div
                key={b.id}
                className="p-4 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface-secondary dark:bg-dark-surface-secondary flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-champagne">{b.reference}</span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-white/10">{b.status}</span>
                  </div>
                  <div className="font-bold text-sm">
                    {b.vehicle.make} {b.vehicle.model} ({b.vehicle.year}) · {b.service.name}
                  </div>
                  <div className="text-xs text-[#4F5451] dark:text-[#B1B4B0]">
                    {b.customer.user.name} ({b.customer.user.phone}) · {b.branch.name} ·{" "}
                    <span className="font-mono">{b.preferredDate} {b.preferredTime}</span>
                  </div>
                </div>

                {b.status === "PENDING_PARTNER_CONFIRMATION" && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => actOnBooking(b.id, "CONFIRMED")}
                      className="px-4 py-2 rounded-xl bg-champagne text-dark-surface text-xs font-bold hover:opacity-90"
                    >
                      Confirm Slot
                    </button>
                    <button
                      onClick={() =>
                        actOnBooking(b.id, "RESCHEDULE_REQUESTED", {
                          suggestedDate: b.preferredDate,
                          suggestedTime: "15:00",
                          reason: "Suggested alternate bay window",
                        })
                      }
                      className="px-3 py-2 rounded-xl border border-light-outline dark:border-dark-outline text-xs font-semibold"
                    >
                      Suggest 15:00
                    </button>
                    <button
                      onClick={() =>
                        actOnBooking(b.id, "REJECTED", {
                          reason: rejectReason || "Bay capacity full for requested service",
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-red-600/20 text-red-400 text-xs font-semibold"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
            {(data?.recentBookings ?? []).length === 0 && (
              <div className="text-sm text-[#4F5451] dark:text-[#B1B4B0]">No incoming booking requests yet.</div>
            )}
          </div>
        </div>
      </div>
    </PartnerShell>
  );
}
