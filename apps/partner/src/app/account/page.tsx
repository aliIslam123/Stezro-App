"use client";

import React, { useEffect, useState } from "react";
import { KeyRound, CheckCircle2, Eye, EyeOff } from "lucide-react";
import { PartnerShell } from "@/components/PartnerShell";
import { apiFetch } from "@/lib/api";

type Me = { username: string | null; name: string; email: string | null };

const inputClass =
  "w-full rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline px-4 py-3 text-base md:text-sm focus:outline-none focus:border-champagne";
const labelClass = "block text-xs font-semibold uppercase tracking-wider text-[#4F5451] dark:text-champagne-light mb-1.5";

export default function AccountPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiFetch<Me>("/auth/me")
      .then((data) => {
        setMe(data);
        setNewUsername(data.username ?? "");
      })
      .catch(() => {});
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess("");
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    setLoading(true);
    try {
      const body: Record<string, string> = { currentPassword, newPassword };
      const trimmed = newUsername.trim();
      if (trimmed && trimmed !== me?.username) body.newUsername = trimmed;
      const res = await apiFetch<{ username: string }>("/auth/change-password", {
        method: "POST",
        body: JSON.stringify(body),
      });
      setMe((prev) => (prev ? { ...prev, username: res.username } : prev));
      setNewUsername(res.username ?? "");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccess("Password updated successfully. Use the new password next time you sign in.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update password");
    } finally {
      setLoading(false);
    }
  }

  return (
    <PartnerShell>
      <div className="max-w-xl mx-auto space-y-6">
        <div>
          <h1 className="text-xl md:text-2xl font-bold flex items-center gap-2">
            <KeyRound className="w-6 h-6 text-champagne" /> Change Password
          </h1>
          <p className="text-sm text-[#4F5451] dark:text-champagne-light mt-1">
            {me ? (
              <>
                Signed in as <span className="font-mono font-semibold">{me.username ?? me.email}</span>
              </>
            ) : (
              "Update your sign-in credentials."
            )}
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 dark:text-red-400 text-sm">
            {error}
          </div>
        )}
        {success && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-sm flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-card dark:bg-dark-surface-card p-4 md:p-6 space-y-4"
        >
          <div>
            <label className={labelClass}>Username</label>
            <input
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              className={`${inputClass} font-mono`}
            />
            <p className="text-xs text-[#4F5451] dark:text-[#B1B4B0] mt-1">Optional: change it to rename your login.</p>
          </div>
          <div>
            <label className={labelClass}>Current Password</label>
            <input
              type={show ? "text" : "password"}
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>New Password</label>
            <input
              type={show ? "text" : "password"}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={8}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Confirm New Password</label>
            <input
              type={show ? "text" : "password"}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              minLength={8}
              className={inputClass}
            />
          </div>
          <button
            type="button"
            onClick={() => setShow(!show)}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#4F5451] dark:text-champagne-light"
          >
            {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            {show ? "Hide passwords" : "Show passwords"}
          </button>
          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-champagne text-dark-surface font-bold text-sm tracking-wide hover:opacity-90 transition disabled:opacity-50"
          >
            {loading ? "Saving..." : "Update Password"}
          </button>
        </form>
      </div>
    </PartnerShell>
  );
}
