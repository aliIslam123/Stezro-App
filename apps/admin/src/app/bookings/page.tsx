"use client";

import React, { useEffect, useState } from "react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch, getRealtimeUrl } from "@/lib/api";

interface BookingItem {
  id: string;
  reference: string;
  status: string;
  preferredDate: string;
  preferredTime: string;
  customer: { user: { name: string; phone: string } };
  vehicle: { make: string; model: string; year: number; sterzoId: string };
  partner: { businessName: string };
  branch: { name: string; city: string };
  service: { name: string };
}

interface PartnerItem {
  id: string;
  businessName: string;
  category: string;
  phone: string;
  email: string;
  status: string;
  isSterzoSelect: boolean;
  branches: Array<{ id: string; name: string; city: string }>;
  _count: { bookings: number; invoices: number };
}

export default function AdminBookingsPartnersPage() {
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [partners, setPartners] = useState<PartnerItem[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [tab, setTab] = useState<"bookings" | "partners">("bookings");
  const [error, setError] = useState("");

  async function load() {
    try {
      const [bk, pt] = await Promise.all([
        apiFetch<{ items: BookingItem[] }>(`/bookings${statusFilter ? `?status=${statusFilter}` : ""}`),
        apiFetch<{ items: PartnerItem[] }>("/admin/partners"),
      ]);
      setBookings(bk.items);
      setPartners(pt.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Load failed");
    }
  }

  useEffect(() => {
    load();
    const es = new EventSource(getRealtimeUrl());
    es.addEventListener("booking.created", load);
    es.addEventListener("booking.updated", load);
    return () => es.close();
  }, [statusFilter]);

  async function updateBookingStatus(id: string, status: string) {
    try {
      await apiFetch(`/bookings/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed");
    }
  }

  async function togglePartnerStatus(p: PartnerItem) {
    await apiFetch(`/admin/partners/${p.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: p.status === "ACTIVE" ? "INACTIVE" : "ACTIVE" }),
    });
    load();
  }

  return (
    <AdminShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl md:text-2xl font-bold">Bookings & Partner Network</h1>
            <p className="text-sm text-[#4F5451] dark:text-champagne-light">
              Monitor live reservations across all certified partners and branches.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setTab("bookings")}
              className={`px-4 py-2 rounded-xl text-sm font-semibold border ${
                tab === "bookings"
                  ? "bg-champagne text-dark-surface border-champagne"
                  : "border-light-outline dark:border-dark-outline"
              }`}
            >
              Bookings ({bookings.length})
            </button>
            <button
              onClick={() => setTab("partners")}
              className={`px-4 py-2 rounded-xl text-sm font-semibold border ${
                tab === "partners"
                  ? "bg-champagne text-dark-surface border-champagne"
                  : "border-light-outline dark:border-dark-outline"
              }`}
            >
              Partners ({partners.length})
            </button>
          </div>
        </div>

        {error && <div className="p-3 rounded-xl bg-red-500/10 text-red-400 text-sm">{error}</div>}

        {tab === "bookings" ? (
          <div className="space-y-4">
            <div className="flex gap-2 flex-wrap">
              {["", "PENDING_PARTNER_CONFIRMATION", "CONFIRMED", "IN_PROGRESS", "COMPLETED", "CANCELLED"].map((s) => (
                <button
                  key={s || "ALL"}
                  onClick={() => setStatusFilter(s)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono border ${
                    statusFilter === s
                      ? "border-champagne text-champagne bg-champagne/10"
                      : "border-light-outline dark:border-dark-outline"
                  }`}
                >
                  {s || "ALL"}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card">
              <table className="w-full text-sm text-start">
                <thead className="border-b border-light-outline dark:border-dark-outline text-xs uppercase text-[#4F5451] dark:text-champagne-light">
                  <tr>
                    <th className="p-4 text-start">Reference</th>
                    <th className="p-4 text-start">Customer & Vehicle</th>
                    <th className="p-4 text-start">Partner & Service</th>
                    <th className="p-4 text-start">Slot</th>
                    <th className="p-4 text-start">Status</th>
                    <th className="p-4 text-start">Admin Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline/50 dark:divide-dark-outline/50">
                  {bookings.map((b) => (
                    <tr key={b.id}>
                      <td className="p-4 font-mono text-xs">{b.reference}</td>
                      <td className="p-4">
                        <div className="font-semibold">{b.customer.user.name}</div>
                        <div className="text-xs text-[#4F5451] dark:text-[#B1B4B0]">
                          {b.vehicle.make} {b.vehicle.model} · <span className="font-mono">{b.vehicle.sterzoId}</span>
                        </div>
                      </td>
                      <td className="p-4">
                        <div className="font-semibold">{b.partner.businessName}</div>
                        <div className="text-xs text-[#4F5451] dark:text-[#B1B4B0]">{b.service.name}</div>
                      </td>
                      <td className="p-4 font-mono text-xs">
                        {b.preferredDate} {b.preferredTime}
                      </td>
                      <td className="p-4">
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-mono bg-champagne/15 text-champagne">
                          {b.status}
                        </span>
                      </td>
                      <td className="p-4 flex gap-2">
                        {b.status === "PENDING_PARTNER_CONFIRMATION" && (
                          <button
                            onClick={() => updateBookingStatus(b.id, "CONFIRMED")}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                          >
                            Confirm
                          </button>
                        )}
                        {!["COMPLETED", "CANCELLED", "REJECTED"].includes(b.status) && (
                          <button
                            onClick={() => updateBookingStatus(b.id, "CANCELLED")}
                            className="px-2.5 py-1 rounded-lg bg-red-600/20 text-red-400 text-xs font-semibold"
                          >
                            Cancel
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {bookings.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-sm text-[#4F5451] dark:text-[#B1B4B0]">
                        No bookings match the selected filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {partners.map((p) => (
              <div
                key={p.id}
                className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-5 space-y-3"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-bold text-base">{p.businessName}</div>
                    <div className="text-xs font-mono text-champagne">{p.category}</div>
                  </div>
                  <button
                    onClick={() => togglePartnerStatus(p)}
                    className={`px-3 py-1 rounded-full text-xs font-mono ${
                      p.status === "ACTIVE" ? "bg-emerald-500/20 text-emerald-400" : "bg-red-500/20 text-red-400"
                    }`}
                  >
                    {p.status}
                  </button>
                </div>
                <div className="text-xs text-[#4F5451] dark:text-[#B1B4B0]">
                  {p.email} · {p.phone}
                </div>
                <div className="text-xs">
                  Branches: {p.branches.map((b) => `${b.name} (${b.city})`).join(", ")}
                </div>
                <div className="text-xs font-mono text-[#4F5451] dark:text-[#B1B4B0]">
                  Bookings: {p._count.bookings} · Invoices: {p._count.invoices}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AdminShell>
  );
}
