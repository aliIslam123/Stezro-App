"use client";

import React, { useEffect, useState } from "react";
import { PartnerShell } from "@/components/PartnerShell";
import { apiFetch, getRealtimeUrl } from "@/lib/api";

interface BookingItem {
  id: string;
  reference: string;
  status: string;
  serviceStage: string;
  preferredDate: string;
  preferredTime: string;
  vehicle: { id: string; sterzoId: string; make: string; model: string; year: number };
  customer: { id: string; user: { name: string } };
  service: { name: string; category: string };
  quotation?: { amountEgp: number; status: string } | null;
}

export default function PartnerServicesPage() {
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [quoteAmount, setQuoteAmount] = useState("");
  const [quoteDesc, setQuoteDesc] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceAmount, setInvoiceAmount] = useState("");
  const [feedback, setFeedback] = useState("");

  async function load() {
    const res = await apiFetch<{ items: BookingItem[] }>("/bookings");
    setBookings(res.items.filter((b) => ["CONFIRMED", "IN_PROGRESS", "COMPLETED"].includes(b.status)));
  }

  useEffect(() => {
    load();
    const es = new EventSource(getRealtimeUrl());
    es.addEventListener("booking.updated", load);
    es.addEventListener("quotation.updated", load);
    return () => es.close();
  }, []);

  async function updateStage(id: string, serviceStage: string) {
    await apiFetch(`/bookings/${id}/service-stage`, {
      method: "PATCH",
      body: JSON.stringify({ serviceStage }),
    });
    setFeedback(`Service stage updated to ${serviceStage}.`);
    load();
  }

  async function submitQuotation(id: string) {
    if (!quoteAmount) return;
    await apiFetch(`/bookings/${id}/quotation`, {
      method: "POST",
      body: JSON.stringify({
        amountEgp: Number(quoteAmount),
        description: quoteDesc || "Post-inspection service quotation",
      }),
    });
    setFeedback("Quotation sent to customer for approval.");
    setQuoteAmount("");
    setQuoteDesc("");
    load();
  }

  async function uploadInvoice(b: BookingItem) {
    if (!invoiceNumber || !invoiceAmount) return;
    await apiFetch("/invoices", {
      method: "POST",
      body: JSON.stringify({
        customerId: b.customer.id,
        vehicleId: b.vehicle.id,
        bookingId: b.id,
        providerName: "Bavarian Auto Care",
        invoiceNumber,
        invoiceDate: new Date().toISOString().slice(0, 10),
        amountEgp: Number(invoiceAmount),
        serviceCategory: b.service.category,
        filePath: `private/partner-${invoiceNumber}.pdf`,
      }),
    });
    setFeedback("Invoice submitted to Admin Verification Queue (Partners cannot self-approve).");
    setInvoiceNumber("");
    setInvoiceAmount("");
    load();
  }

  return (
    <PartnerShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-xl md:text-2xl font-bold">Active Services, Quotations & Invoice Upload</h1>
          <p className="text-sm text-[#4F5451] dark:text-champagne-light">
            Update bay progress, issue post-inspection quotations, and upload completed invoices for Admin verification.
          </p>
        </div>

        {feedback && (
          <div className="p-3 rounded-xl border border-pulse-teal/40 bg-pulse-teal/10 text-sm text-pulse-teal">
            {feedback}
          </div>
        )}

        <div className="space-y-4">
          {bookings.map((b) => (
            <div
              key={b.id}
              className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="font-mono text-xs text-champagne">
                    {b.reference} · {b.status} · Stage: {b.serviceStage}
                  </div>
                  <div className="text-lg font-bold mt-0.5">
                    {b.vehicle.make} {b.vehicle.model} ({b.vehicle.sterzoId})
                  </div>
                  <div className="text-xs text-[#4F5451] dark:text-[#B1B4B0]">
                    {b.customer.user.name} · {b.service.name}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {["CUSTOMER_ARRIVED", "IN_PROGRESS", "AWAITING_CUSTOMER_APPROVAL", "COMPLETED"].map((stage) => (
                    <button
                      key={stage}
                      onClick={() => updateStage(b.id, stage)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono border ${
                        b.serviceStage === stage
                          ? "bg-pulse-teal text-dark-surface border-pulse-teal font-bold"
                          : "border-light-outline dark:border-dark-outline"
                      }`}
                    >
                      {stage}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-light-outline/50 dark:border-dark-outline/50">
                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-champagne-light">
                    Post-Inspection Quotation {b.quotation ? `(${b.quotation.amountEgp} EGP · ${b.quotation.status})` : ""}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      placeholder="Amount EGP"
                      value={quoteAmount}
                      onChange={(e) => setQuoteAmount(e.target.value)}
                      className="w-32 rounded-lg bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-2.5 py-1.5 text-xs font-mono"
                    />
                    <input
                      placeholder="Scope description"
                      value={quoteDesc}
                      onChange={(e) => setQuoteDesc(e.target.value)}
                      className="flex-1 rounded-lg bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-2.5 py-1.5 text-xs"
                    />
                    <button
                      onClick={() => submitQuotation(b.id)}
                      className="px-3 py-1.5 rounded-lg bg-champagne text-dark-surface text-xs font-bold"
                    >
                      Send Quote
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-champagne-light">
                    Submit Completed Invoice (Admin Verification)
                  </div>
                  <div className="flex gap-2">
                    <input
                      placeholder="Invoice #"
                      value={invoiceNumber}
                      onChange={(e) => setInvoiceNumber(e.target.value)}
                      className="w-32 rounded-lg bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-2.5 py-1.5 text-xs font-mono"
                    />
                    <input
                      type="number"
                      placeholder="Total EGP"
                      value={invoiceAmount}
                      onChange={(e) => setInvoiceAmount(e.target.value)}
                      className="w-32 rounded-lg bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-2.5 py-1.5 text-xs font-mono"
                    />
                    <button
                      onClick={() => uploadInvoice(b)}
                      className="px-3 py-1.5 rounded-lg bg-pulse-teal text-dark-surface text-xs font-bold"
                    >
                      Submit Invoice
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
          {bookings.length === 0 && (
            <div className="text-sm text-[#4F5451] dark:text-[#B1B4B0]">
              No confirmed or active services yet. Confirm an incoming request on the Overview page.
            </div>
          )}
        </div>
      </div>
    </PartnerShell>
  );
}
