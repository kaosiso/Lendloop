"use client";

import { SignInButton, Show, UserButton } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { api } from "../../convex/_generated/api";

export const CATEGORIES = ["power tools", "hand tools", "garden", "kitchen", "camping", "cleaning", "other"];
export const CONDITIONS = ["new", "good", "fair", "worn"];

// Creates/refreshes the signed-in user's Convex record once per session.
export function useStoreUser() {
  const { isAuthenticated } = useConvexAuth();
  const store = useMutation(api.users.store);
  const me = useQuery(api.users.me);
  useEffect(() => {
    if (isAuthenticated) store().catch(() => {});
  }, [isAuthenticated, store]);
  return { ready: isAuthenticated && me != null, me };
}

export function Header() {
  const me = useQuery(api.users.me);
  return (
    <header className="border-b border-stone-200 bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          Lend<span className="text-emerald-700">Loop</span>
        </Link>
        <nav className="flex items-center gap-4 text-sm">
          <Show when="signed-in">
            <Link href="/app" className="hover:underline">Dashboard</Link>
            {me?.role === "admin" && <Link href="/admin" className="hover:underline">Admin</Link>}
            <UserButton />
          </Show>
          <Show when="signed-out">
            <SignInButton mode="modal">
              <button className="rounded-md bg-emerald-700 px-3 py-1.5 font-medium text-white hover:bg-emerald-800">
                Sign in
              </button>
            </SignInButton>
          </Show>
        </nav>
      </div>
    </header>
  );
}

export function Badge({ tone = "stone", children }: { tone?: "stone" | "green" | "amber" | "red" | "blue"; children: ReactNode }) {
  const tones = {
    stone: "bg-stone-100 text-stone-700",
    green: "bg-emerald-100 text-emerald-800",
    amber: "bg-amber-100 text-amber-800",
    red: "bg-red-100 text-red-800",
    blue: "bg-sky-100 text-sky-800",
  };
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

const STATUS_TONE = { pending: "amber", approved: "green", declined: "red", cancelled: "stone", returned: "blue" } as const;
export function StatusBadge({ status, overdue }: { status: keyof typeof STATUS_TONE; overdue?: boolean }) {
  if (overdue) return <Badge tone="red">overdue</Badge>;
  return <Badge tone={STATUS_TONE[status]}>{status}</Badge>;
}

export function timeAgo(ms: number) {
  const s = Math.floor((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

export function AutomationNote({ a }: { a: { kind: string; status: string; at: number; detail: string | null } | null }) {
  if (!a) return null;
  const what = a.kind === "overdue_reminder" ? "Reminder" : "Notification";
  const verb = a.status === "sent" ? "sent" : a.status === "retrying" ? "retrying" : "failed";
  return (
    <p className={`text-xs ${a.status === "failed" ? "text-red-700" : "text-stone-500"}`} title={a.detail ?? undefined}>
      {what} {verb} {timeAgo(a.at)}
    </p>
  );
}

export function errorMessage(e: unknown) {
  const data = (e as { data?: unknown })?.data;
  if (typeof data === "string") return data;
  return "Something went wrong. Please try again.";
}
