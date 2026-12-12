"use client";

import React, { useEffect, useState } from "react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch, getRealtimeUrl } from "@/lib/api";

interface InvoiceItem {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  amountEgp: number;
  serviceCategory: string;
  providerName: string;
  filePath: string;
  verificationStatus: string;
  isDuplicateSuspect: boolean;
  customer: { id: string; user: { name: string; phone: string } };
  vehicle: { make: string; model: string; sterzoId: string };
}

interface LoyaltyRuleItem {
  id: string;
  name: string;
  ruleType: string;
  serviceCategory?: string;
  minInvoiceAmount: number;
  pointsPer100Egp: number;
  multiplier: number;
  bonusPoints: number;
  activeStatus: boolean;
}

export default function AdminInvoicesLoyaltyPage() {
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [rules, setRules] = useState<LoyaltyRuleItem[]>([]);
  const [selected, setSelected] = useState<InvoiceItem | null>(null);
  const [notes, setNotes] = useState("");
  const [reason, setReason] = useState("");
  const [feedback, setFeedback] = useState("");

  async function load() {
    const [inv, rl] = await Promise.all([
      apiFetch<{ items: InvoiceItem[] }>("/invoices"),
      apiFetch<{ items: LoyaltyRuleItem[] }>("/loyalty/rules"),
    ]);
    setInvoices(inv.items);
    setRules(rl.items);
    if (!selected && inv.items.length > 0) setSelected(inv.items[0]);
  }

  useEffect(() => {
    load();
    const es = new EventSource(getRealtimeUrl());
    es.addEventListener("invoice.submitted", load);
    es.addEventListener("invoice.reviewed", load);
    return () => es.close();
  }, []);

  async function handleReview(decision: "VERIFIED" | "REJECTED" | "NEEDS_INFO") {
    if (!selected) return;
    setFeedback("");
    try {
      const res = await apiFetch<{ ledgerEntry?: { points: number } }>(`/invoices/${selected.id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision, notes, reason }),
      });
      setFeedback(
        decision === "VERIFIED"
          ? `Invoice verified! Credited ${res.ledgerEntry?.points ?? 0} points.`
          : `Invoice marked as ${decision}.`
      );
      setNotes("");
      setReason("");
      load();
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : "Review failed");
    }
  }

  async function toggleRule(rule: LoyaltyRuleItem) {
    await apiFetch(`/loyalty/rules/${rule.id}`, {
      method: "PATCH",
      body: JSON.stringify({ activeStatus: !rule.activeStatus }),
    });
    load();
  }

  return (
    <AdminShell>
      <div className="space-y-8">
        <div>
          <h1 className="text-xl md:text-2xl font-bold">Invoice Verification & Loyalty Engine</h1>
          <p className="text-sm text-[#4F5451] dark:text-champagne-light">
            Points are calculated and credited to the immutable ledger only after Admin approval.
          </p>
        </div>

        {feedback && (
          <div className="p-3.5 rounded-xl border border-pulse-teal/40 bg-pulse-teal/10 text-sm text-pulse-teal">
            {feedback}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Queue */}
          <div className="lg:col-span-5 rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card divide-y divide-light-outline/50 dark:divide-dark-outline/50">
            <div className="p-4 font-bold text-sm">Verification Queue ({invoices.length})</div>
            {invoices.map((inv) => (
              <button
                key={inv.id}
                onClick={() => setSelected(inv)}
                className={`w-full text-start p-4 transition-colors ${
                  selected?.id === inv.id ? "bg-champagne/10" : "hover:bg-white/5"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold">{inv.invoiceNumber}</span>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-champagne/15 text-champagne">
                    {inv.verificationStatus}
                  </span>
                </div>
                <div className="text-sm font-semibold mt-1">{inv.providerName}</div>
                <div className="flex items-center justify-between text-xs text-[#4F5451] dark:text-[#B1B4B0] mt-1">
                  <span>{inv.customer.user.name} · {inv.vehicle.sterzoId}</span>
                  <span className="font-mono font-bold">{inv.amountEgp.toLocaleString()} EGP</span>
                </div>
                {inv.isDuplicateSuspect && (
                  <div className="mt-1.5 text-[11px] font-mono text-amber-400">
                    SUSPECTED DUPLICATE — MANUAL CHECK REQUIRED
                  </div>
                )}
              </button>
            ))}
            {invoices.length === 0 && (
              <div className="p-6 text-sm text-[#4F5451] dark:text-[#B1B4B0]">No invoices submitted yet.</div>
            )}
          </div>

          {/* Right Split-Pane Inspector */}
          <div className="lg:col-span-7 rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-6 space-y-5">
            {selected ? (
              <>
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-xs font-mono text-champagne">{selected.invoiceNumber}</div>
                    <h2 className="text-xl font-bold mt-0.5">{selected.providerName}</h2>
                    <div className="text-xs text-[#4F5451] dark:text-[#B1B4B0] mt-1">
                      {selected.customer.user.name} · {selected.vehicle.make} {selected.vehicle.model} ({selected.vehicle.sterzoId})
                    </div>
                  </div>
                  <div className="text-end">
                    <div className="text-2xl font-bold font-mono text-champagne">
                      {selected.amountEgp.toLocaleString()} EGP
                    </div>
                    <div className="text-xs font-mono text-[#4F5451] dark:text-[#B1B4B0]">
                      {selected.serviceCategory}
                    </div>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-light-surface-secondary dark:bg-dark-surface-secondary border border-light-outline dark:border-dark-outline text-xs font-mono">
                  Document Reference: {selected.filePath}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1">Internal Reviewer Notes</label>
                    <input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Verification details..."
                      className="w-full rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Rejection / Info Reason</label>
                    <input
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Required if rejecting..."
                      className="w-full rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                {selected.verificationStatus !== "VERIFIED" && (
                  <div className="flex flex-wrap gap-3 pt-2">
                    <button
                      onClick={() => handleReview("VERIFIED")}
                      className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:opacity-90"
                    >
                      Approve & Credit Points
                    </button>
                    <button
                      onClick={() => handleReview("NEEDS_INFO")}
                      className="px-4 py-2.5 rounded-xl border border-amber-500/50 text-amber-400 text-sm font-semibold"
                    >
                      Request Additional Info
                    </button>
                    <button
                      onClick={() => handleReview("REJECTED")}
                      className="px-4 py-2.5 rounded-xl bg-red-600/20 text-red-400 text-sm font-semibold"
                    >
                      Reject Invoice
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="text-sm text-[#4F5451] dark:text-[#B1B4B0]">Select an invoice from the queue to inspect.</div>
            )}
          </div>
        </div>

        {/* Configurable Loyalty Rules */}
        <div className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-6 space-y-4">
          <h2 className="text-base font-bold">Configurable Loyalty Rules</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {rules.map((r) => (
              <div key={r.id} className="p-4 rounded-xl border border-light-outline dark:border-dark-outline space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">{r.name}</span>
                  <button
                    onClick={() => toggleRule(r)}
                    className={`px-2 py-0.5 rounded-full text-[11px] font-mono ${
                      r.activeStatus ? "bg-pulse-teal/20 text-pulse-teal" : "bg-white/10 text-[#B1B4B0]"
                    }`}
                  >
                    {r.activeStatus ? "ACTIVE" : "PAUSED"}
                  </button>
                </div>
                <div className="text-xs font-mono text-[#4F5451] dark:text-champagne-light">
                  {r.ruleType} · {r.pointsPer100Egp} pts/100 EGP · x{r.multiplier} · +{r.bonusPoints} bonus
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
