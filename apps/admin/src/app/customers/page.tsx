"use client";

import React, { useEffect, useState } from "react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/api";

interface CustomerItem {
  id: string;
  city?: string | null;
  user: {
    id: string;
    name: string;
    username?: string | null;
    phone?: string | null;
    email?: string | null;
    status: string;
    mustChangePassword: boolean;
    createdAt: string;
  };
  ownerships: Array<{ vehicle: { sterzoId: string; make: string; model: string } }>;
}

const inputClass =
  "rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-3 py-2 text-sm";

function generateTempPassword(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint32Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export default function AdminCustomersPage() {
  const [items, setItems] = useState<CustomerItem[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [issued, setIssued] = useState<{ name: string; username: string; password: string } | null>(null);

  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState(generateTempPassword());
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");

  async function load(q = query) {
    const res = await apiFetch<{ items: CustomerItem[] }>(
      `/admin/customers${q ? `?q=${encodeURIComponent(q)}` : ""}`
    );
    setItems(res.items);
  }

  useEffect(() => {
    load("").catch((e) => setError(e instanceof Error ? e.message : "Failed to load customers"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function createAccount(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const res = await apiFetch<{ username: string }>("/admin/customers", {
        method: "POST",
        body: JSON.stringify({
          name,
          username,
          password,
          ...(phone ? { phone } : {}),
          ...(city ? { city } : {}),
        }),
      });
      setIssued({ name, username: res.username, password });
      setName("");
      setUsername("");
      setPhone("");
      setCity("");
      setPassword(generateTempPassword());
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the account");
    }
  }

  async function resetPassword(c: CustomerItem) {
    const temp = generateTempPassword();
    if (!window.confirm(`Reset the password for ${c.user.name}? They will have to choose a new one at next login.`)) return;
    setError("");
    try {
      await apiFetch(`/admin/users/${c.user.id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ password: temp }),
      });
      setIssued({ name: c.user.name, username: c.user.username ?? c.user.email ?? "", password: temp });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset the password");
    }
  }

  async function toggleStatus(c: CustomerItem) {
    await apiFetch(`/admin/customers/${c.user.id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status: c.user.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" }),
    });
    load();
  }

  return (
    <AdminShell>
      <div className="space-y-8">
        <div>
          <h1 className="text-xl md:text-2xl font-bold">Customer Accounts</h1>
          <p className="text-sm text-[#4F5451] dark:text-champagne-light">
            Issue a username and temporary password to each owner. They must choose their own password the first time
            they sign in to the mobile app.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm">{error}</div>
        )}

        {issued && (
          <div className="rounded-2xl border border-pulse-teal/40 bg-pulse-teal/10 p-5 space-y-2">
            <div className="font-bold text-sm">Login details for {issued.name}</div>
            <div className="font-mono text-sm">
              Username: <span className="text-champagne">{issued.username}</span>
            </div>
            <div className="font-mono text-sm">
              Temporary password: <span className="text-champagne">{issued.password}</span>
            </div>
            <div className="text-xs text-[#4F5451] dark:text-champagne-light">
              Copy these now and share them privately with the customer. The password is not shown again.
            </div>
            <button
              onClick={() =>
                navigator.clipboard?.writeText(`Username: ${issued.username}\nPassword: ${issued.password}`)
              }
              className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-light-outline dark:border-dark-outline hover:border-champagne"
            >
              Copy
            </button>
          </div>
        )}

        <form
          onSubmit={createAccount}
          className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-5 space-y-4"
        >
          <h2 className="font-bold text-base">Create Customer Login</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" required className={inputClass} />
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username (e.g. ahmed.k)"
              pattern="[a-zA-Z0-9._\-]{3,32}"
              title="3-32 letters, numbers, dots, dashes or underscores"
              required
              className={`${inputClass} font-mono`}
            />
            <div className="flex gap-2">
              <input
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Temporary password"
                minLength={6}
                required
                className={`${inputClass} font-mono flex-1 min-w-0`}
              />
              <button
                type="button"
                onClick={() => setPassword(generateTempPassword())}
                className="shrink-0 text-xs font-semibold px-3 rounded-xl border border-light-outline dark:border-dark-outline hover:border-champagne"
              >
                New
              </button>
            </div>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (optional)" className={inputClass} />
            <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="City (optional)" className={inputClass} />
            <button type="submit" className="rounded-xl bg-champagne text-dark-surface font-bold text-sm px-4 py-2 hover:opacity-90">
              Create Account
            </button>
          </div>
        </form>

        <div className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-bold text-base">All Customers ({items.length})</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                load();
              }}
              className="flex gap-2 w-full sm:w-auto"
            >
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, username, phone" className={`${inputClass} min-w-0 flex-1`} />
              <button type="submit" className="text-xs font-semibold px-3 rounded-xl border border-light-outline dark:border-dark-outline hover:border-champagne">
                Search
              </button>
            </form>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-[#4F5451] dark:text-champagne-light">
                  <th className="py-2 pe-3">Name</th>
                  <th className="py-2 pe-3">Username</th>
                  <th className="py-2 pe-3">Phone</th>
                  <th className="py-2 pe-3">Vehicles</th>
                  <th className="py-2 pe-3">Status</th>
                  <th className="py-2"></th>
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id} className="border-t border-light-outline dark:border-dark-outline">
                    <td className="py-2.5 pe-3 font-semibold">{c.user.name}</td>
                    <td className="py-2.5 pe-3 font-mono">{c.user.username ?? <span className="opacity-50">—</span>}</td>
                    <td className="py-2.5 pe-3 font-mono">{c.user.phone ?? ""}</td>
                    <td className="py-2.5 pe-3">{c.ownerships.map((o) => o.vehicle.sterzoId).join(", ")}</td>
                    <td className="py-2.5 pe-3">
                      <span className={c.user.status === "ACTIVE" ? "text-pulse-teal" : "text-red-400"}>{c.user.status}</span>
                      {c.user.mustChangePassword && (
                        <span className="ms-2 text-xs text-amber-500">awaiting first login</span>
                      )}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                      <button onClick={() => resetPassword(c)} className="text-xs font-semibold px-2.5 py-1 rounded-lg border border-light-outline dark:border-dark-outline hover:border-champagne">
                        Reset password
                      </button>
                      <button onClick={() => toggleStatus(c)} className="text-xs font-semibold px-2.5 py-1 rounded-lg border border-light-outline dark:border-dark-outline hover:border-red-400">
                        {c.user.status === "ACTIVE" ? "Suspend" : "Activate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
