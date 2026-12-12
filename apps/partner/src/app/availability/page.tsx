"use client";

import React, { useEffect, useState } from "react";
import { PartnerShell } from "@/components/PartnerShell";
import { apiFetch } from "@/lib/api";

interface Rule {
  id: string;
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  slotDurationMinutes: number;
  dailyCapacity: number;
  breakStart: string | null;
  breakEnd: string | null;
  isOpen: boolean;
}

interface Slot {
  id: string;
  slotDate: string;
  startTime: string;
  endTime: string;
  capacity: number;
  reservedCount: number;
  status: string;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function PartnerAvailabilityPage() {
  const [branchId, setBranchId] = useState("");
  const [rules, setRules] = useState<Rule[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [startDate, setStartDate] = useState(() => new Date(Date.now() + 86400 * 1000).toISOString().slice(0, 10));
  const [blockDate, setBlockDate] = useState("");
  const [feedback, setFeedback] = useState("");

  async function load() {
    const profile = await apiFetch<{ branches: Array<{ id: string }> }>("/partner/profile");
    const bId = profile.branches[0]?.id ?? "";
    setBranchId(bId);
    const av = await apiFetch<{ rules: Rule[]; slots: Slot[] }>(`/partner/availability?branchId=${bId}`);
    setRules(av.rules);
    setSlots(av.slots);
  }

  useEffect(() => {
    load();
  }, []);

  async function saveRules() {
    await apiFetch("/partner/availability/rules", {
      method: "PUT",
      body: JSON.stringify({ branchId, rules }),
    });
    setFeedback("Availability rules saved.");
    load();
  }

  async function generateSlots() {
    const res = await apiFetch<{ generatedSlots: number }>("/partner/availability/generate-slots", {
      method: "POST",
      body: JSON.stringify({ branchId, startDate, days: 7 }),
    });
    setFeedback(`Published ${res.generatedSlots} appointment slots starting ${startDate}.`);
    load();
  }

  async function handleBlockDate(e: React.FormEvent) {
    e.preventDefault();
    if (!blockDate) return;
    await apiFetch("/partner/availability/block-date", {
      method: "POST",
      body: JSON.stringify({ branchId, blockedDate: blockDate, reason: "Partner Holiday / Maintenance" }),
    });
    setFeedback(`Blocked ${blockDate}.`);
    setBlockDate("");
    load();
  }

  return (
    <PartnerShell>
      <div className="space-y-8">
        <div>
          <h1 className="text-xl md:text-2xl font-bold">Calendar & Availability Engine</h1>
          <p className="text-sm text-[#4F5451] dark:text-champagne-light">
            Customers can only request slots published from your branch rules.
          </p>
        </div>

        {feedback && (
          <div className="p-3 rounded-xl border border-pulse-teal/40 bg-pulse-teal/10 text-sm text-pulse-teal">
            {feedback}
          </div>
        )}

        {/* Weekly Rules */}
        <div className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Weekly Working Rules</h2>
            <button
              onClick={saveRules}
              className="px-4 py-2 rounded-xl bg-champagne text-dark-surface text-xs font-bold"
            >
              Save Rules
            </button>
          </div>

          <div className="space-y-2">
            {rules.map((r, idx) => (
              <div
                key={r.dayOfWeek}
                className="grid grid-cols-2 sm:grid-cols-6 gap-3 items-center p-3 rounded-xl bg-light-surface-secondary dark:bg-dark-surface-secondary text-xs"
              >
                <div className="font-bold">{DAYS[r.dayOfWeek]}</div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={r.isOpen}
                    onChange={(e) => {
                      const next = [...rules];
                      next[idx] = { ...r, isOpen: e.target.checked };
                      setRules(next);
                    }}
                  />
                  <span>Open</span>
                </label>
                <input
                  value={r.openTime}
                  onChange={(e) => {
                    const next = [...rules];
                    next[idx] = { ...r, openTime: e.target.value };
                    setRules(next);
                  }}
                  className="rounded-lg bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-2 py-1 font-mono"
                />
                <input
                  value={r.closeTime}
                  onChange={(e) => {
                    const next = [...rules];
                    next[idx] = { ...r, closeTime: e.target.value };
                    setRules(next);
                  }}
                  className="rounded-lg bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-2 py-1 font-mono"
                />
                <input
                  type="number"
                  value={r.dailyCapacity}
                  onChange={(e) => {
                    const next = [...rules];
                    next[idx] = { ...r, dailyCapacity: Number(e.target.value) };
                    setRules(next);
                  }}
                  className="rounded-lg bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-2 py-1 font-mono"
                />
                <div className="font-mono text-[#4F5451] dark:text-[#B1B4B0]">{r.slotDurationMinutes}m slots</div>
              </div>
            ))}
          </div>
        </div>

        {/* Publish Slots & Block Dates */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-6 space-y-3">
            <h2 className="text-base font-bold">Publish 7-Day Appointment Slots</h2>
            <div className="flex gap-3">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="flex-1 rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-3 py-2 text-sm font-mono"
              />
              <button
                onClick={generateSlots}
                className="px-4 py-2 rounded-xl bg-pulse-teal text-dark-surface text-xs font-bold"
              >
                Publish Slots
              </button>
            </div>
          </div>

          <form
            onSubmit={handleBlockDate}
            className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-6 space-y-3"
          >
            <h2 className="text-base font-bold">Block Holiday / Closed Date</h2>
            <div className="flex gap-3">
              <input
                type="date"
                value={blockDate}
                onChange={(e) => setBlockDate(e.target.value)}
                required
                className="flex-1 rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-3 py-2 text-sm font-mono"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-red-600/20 text-red-400 text-xs font-bold"
              >
                Block Date
              </button>
            </div>
          </form>
        </div>

        {/* Published Slots Preview */}
        <div className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-6 space-y-4">
          <h2 className="text-base font-bold">Published Slots ({slots.length})</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
            {slots.slice(0, 24).map((s) => (
              <div
                key={s.id}
                className={`p-2.5 rounded-xl border text-xs font-mono ${
                  s.status === "AVAILABLE"
                    ? "border-pulse-teal/30 bg-pulse-teal/5"
                    : "border-light-outline dark:border-dark-outline opacity-50"
                }`}
              >
                <div>{s.slotDate}</div>
                <div className="font-bold">{s.startTime} - {s.endTime}</div>
                <div className="text-[11px]">Cap: {s.reservedCount}/{s.capacity}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </PartnerShell>
  );
}
