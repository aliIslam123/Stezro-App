"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, setToken } from "@/lib/api";

export default function PartnerLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; mustChangePassword?: boolean }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password, portal: "PARTNER" }),
      });
      setToken(res.token);
      router.push(res.mustChangePassword ? "/account" : "/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-dark-surface text-[#F4F5F2] p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl border border-dark-outline bg-dark-surface-card p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="font-display text-2xl tracking-wider text-champagne">STERZO AUTOMOBILI</div>
          <div className="text-xs font-mono uppercase tracking-[0.25em] text-pulse-teal">
            CERTIFIED PARTNER PORTAL
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-champagne-light mb-1.5">
              Username or Email
            </label>
            <input
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              className="w-full rounded-xl bg-dark-surface border border-dark-outline px-4 py-3 text-base md:text-sm focus:outline-none focus:border-champagne"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-champagne-light mb-1.5">
              Password
            </label>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full rounded-xl bg-dark-surface border border-dark-outline px-4 py-3 text-base md:text-sm focus:outline-none focus:border-champagne"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-champagne text-dark-surface font-bold text-sm tracking-wide hover:opacity-90 transition disabled:opacity-50"
          >
            {loading ? "Signing In..." : "Sign In to Partner Portal"}
          </button>
        </form>
      </div>
    </div>
  );
}
