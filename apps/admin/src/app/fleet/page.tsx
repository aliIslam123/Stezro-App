"use client";

import React, { useEffect, useState } from "react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch, getRealtimeUrl } from "@/lib/api";

interface VehicleItem {
  id: string;
  sterzoId: string;
  vin: string;
  make: string;
  model: string;
  year: number;
  mileage: number;
  status: string;
  ownerships: Array<{ customer: { user: { name: string; phone: string } } }>;
}

interface LogbookItem {
  id: string;
  recordType: string;
  providerName: string;
  mileage: number;
  verificationStatus: string;
  vehicle: { sterzoId: string; make: string; model: string };
  customer?: { user: { name: string } };
}

interface RoadsideItem {
  id: string;
  reference: string;
  assistanceType: string;
  status: string;
  addressText?: string;
  vehicle: { sterzoId: string; make: string; model: string };
  partner: { businessName: string };
  customer: { user: { name: string; phone: string } };
}

export default function AdminFleetOperationsPage() {
  const [vehicles, setVehicles] = useState<VehicleItem[]>([]);
  const [logbook, setLogbook] = useState<LogbookItem[]>([]);
  const [roadside, setRoadside] = useState<RoadsideItem[]>([]);
  const [qrResult, setQrResult] = useState<{ sterzoId: string; rawToken: string; qrDataUrl: string } | null>(null);

  // Create vehicle form
  const [sterzoId, setSterzoId] = useState("");
  const [vin, setVin] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [year, setYear] = useState(2025);

  async function load() {
    const [v, l, r] = await Promise.all([
      apiFetch<{ items: VehicleItem[] }>("/admin/vehicles"),
      apiFetch<{ items: LogbookItem[] }>("/admin/logbook"),
      apiFetch<{ items: RoadsideItem[] }>("/roadside"),
    ]);
    setVehicles(v.items);
    setLogbook(l.items);
    setRoadside(r.items);
  }

  useEffect(() => {
    load();
    const es = new EventSource(getRealtimeUrl());
    es.addEventListener("logbook.updated", load);
    es.addEventListener("roadside.updated", load);
    return () => es.close();
  }, []);

  async function createVehicle(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch("/admin/vehicles", {
      method: "POST",
      body: JSON.stringify({ sterzoId, vin, make, model, year: Number(year) }),
    });
    setSterzoId("");
    setVin("");
    setMake("");
    setModel("");
    load();
  }

  async function generateQr(vehicleId: string) {
    const res = await apiFetch<{ sterzoId: string; rawToken: string; qrDataUrl: string }>(
      "/vehicle-activation/admin/qr/generate",
      {
        method: "POST",
        body: JSON.stringify({ vehicleId, expiresInDays: 30 }),
      }
    );
    setQrResult(res);
  }

  async function reviewLogbook(id: string, verificationStatus: "VERIFIED" | "REJECTED") {
    await apiFetch(`/admin/logbook/${id}/review`, {
      method: "PATCH",
      body: JSON.stringify({ verificationStatus }),
    });
    load();
  }

  return (
    <AdminShell>
      <div className="space-y-8">
        <div>
          <h1 className="text-xl md:text-2xl font-bold">Fleet, QR Activation, Logbook & Roadside</h1>
          <p className="text-sm text-[#4F5451] dark:text-champagne-light">
            Manage vehicle identities, generate single-use activation QR codes, and verify logbook entries.
          </p>
        </div>

        {/* Create Vehicle & QR Modal/Card */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={createVehicle}
            className="lg:col-span-7 rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-5 space-y-4"
          >
            <h2 className="font-bold text-base">Register New Sterzo Vehicle</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <input
                value={sterzoId}
                onChange={(e) => setSterzoId(e.target.value)}
                placeholder="Sterzo ID (STZ-000101)"
                required
                className="rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-3 py-2 text-sm font-mono"
              />
              <input
                value={vin}
                onChange={(e) => setVin(e.target.value)}
                placeholder="VIN"
                required
                className="rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-3 py-2 text-sm font-mono"
              />
              <input
                value={make}
                onChange={(e) => setMake(e.target.value)}
                placeholder="Make (e.g. Porsche)"
                required
                className="rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-3 py-2 text-sm"
              />
              <input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Model (e.g. Cayenne)"
                required
                className="rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-3 py-2 text-sm"
              />
              <input
                type="number"
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                required
                className="rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-3 py-2 text-sm font-mono"
              />
              <button
                type="submit"
                className="rounded-xl bg-champagne text-dark-surface font-bold text-sm px-4 py-2 hover:opacity-90"
              >
                Create Vehicle
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-5 flex items-center gap-4">
            {qrResult ? (
              <>
                <img src={qrResult.qrDataUrl} alt="QR Code" className="w-28 h-28 rounded-xl bg-white p-1" />
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-mono text-champagne">{qrResult.sterzoId}</div>
                  <div className="text-xs font-bold">Single-Use Activation Token</div>
                  <div className="text-xs font-mono break-all text-pulse-teal">{qrResult.rawToken}</div>
                </div>
              </>
            ) : (
              <div className="text-xs text-[#4F5451] dark:text-[#B1B4B0]">
                Click &ldquo;Generate QR&rdquo; on any vehicle below to issue a cryptographically random activation QR code.
              </div>
            )}
          </div>
        </div>

        {/* Vehicles Table */}
        <div className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card overflow-x-auto">
          <table className="w-full text-sm text-start">
            <thead className="border-b border-light-outline dark:border-dark-outline text-xs uppercase text-[#4F5451] dark:text-champagne-light">
              <tr>
                <th className="p-4 text-start">Sterzo ID</th>
                <th className="p-4 text-start">Vehicle</th>
                <th className="p-4 text-start">Owner</th>
                <th className="p-4 text-start">Status</th>
                <th className="p-4 text-start">QR Activation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline/50 dark:divide-dark-outline/50">
              {vehicles.map((v) => (
                <tr key={v.id}>
                  <td className="p-4 font-mono text-xs text-champagne">{v.sterzoId}</td>
                  <td className="p-4 font-semibold">
                    {v.make} {v.model} ({v.year})
                    <div className="text-xs font-mono text-[#4F5451] dark:text-[#B1B4B0]">{v.vin}</div>
                  </td>
                  <td className="p-4 text-xs">
                    {v.ownerships[0]?.customer.user.name ?? "Unassigned"}
                  </td>
                  <td className="p-4">
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-mono bg-white/10">{v.status}</span>
                  </td>
                  <td className="p-4">
                    <button
                      onClick={() => generateQr(v.id)}
                      className="px-3 py-1.5 rounded-lg border border-champagne/40 text-champagne text-xs font-semibold hover:bg-champagne/10"
                    >
                      Generate QR
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Logbook Queue & Roadside Monitor */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-5 space-y-3">
            <h2 className="font-bold text-base">Logbook Verification Queue</h2>
            {logbook.map((item) => (
              <div key={item.id} className="p-3 rounded-xl bg-light-surface-secondary dark:bg-dark-surface-secondary flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-sm">{item.recordType} — {item.vehicle.sterzoId}</div>
                  <div className="text-xs text-[#4F5451] dark:text-[#B1B4B0]">
                    {item.providerName} · {item.mileage.toLocaleString()} km · {item.verificationStatus}
                  </div>
                </div>
                {item.verificationStatus === "SUBMITTED" && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => reviewLogbook(item.id, "VERIFIED")}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                    >
                      Verify
                    </button>
                    <button
                      onClick={() => reviewLogbook(item.id, "REJECTED")}
                      className="px-2.5 py-1 rounded-lg bg-red-600/20 text-red-400 text-xs font-semibold"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-5 space-y-3">
            <h2 className="font-bold text-base">Roadside Dispatch Monitor</h2>
            {roadside.length === 0 ? (
              <div className="text-sm text-[#4F5451] dark:text-[#B1B4B0]">No active roadside requests.</div>
            ) : (
              roadside.map((r) => (
                <div key={r.id} className="p-3 rounded-xl bg-light-surface-secondary dark:bg-dark-surface-secondary">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-red-400">{r.reference} · {r.assistanceType}</span>
                    <span className="font-mono text-xs">{r.status}</span>
                  </div>
                  <div className="text-sm font-semibold mt-1">{r.vehicle.make} {r.vehicle.model} ({r.customer.user.name})</div>
                  <div className="text-xs text-[#4F5451] dark:text-[#B1B4B0]">Partner: {r.partner.businessName}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
