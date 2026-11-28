"use client";

import { SignInButton, Show } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import Link from "next/link";
import { api } from "../../convex/_generated/api";
import { Badge, Header } from "../components/ui";

export default function Home() {
  const tools = useQuery(api.tools.listPublic);

  return (
    <>
      <Header />
      <main className="mx-auto max-w-5xl px-4 py-12">
        <section className="mb-10">
          <h1 className="text-4xl font-bold tracking-tight">LendLoop</h1>
          <p className="mt-2 text-lg text-stone-600">Borrow what you need. Lend what you don&apos;t.</p>
          <div className="mt-6">
            <Show when="signed-out">
              <SignInButton mode="modal">
                <button className="rounded-md bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800">
                  Sign in to lend or borrow
                </button>
              </SignInButton>
            </Show>
            <Show when="signed-in">
              <Link href="/app" className="rounded-md bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800">
                Go to your dashboard
              </Link>
            </Show>
          </div>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-stone-500">Tools in the neighborhood</h2>
          {tools === undefined ? (
            <p className="text-stone-500">Loading…</p>
          ) : tools.length === 0 ? (
            <p className="text-stone-500">No tools listed yet. Be the first to lend one.</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {tools.map((t) => (
                <li key={t._id} className="rounded-lg border border-stone-200 bg-white p-4">
                  <p className="font-medium">{t.name}</p>
                  <div className="mt-2">
                    <Badge>{t.category}</Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}
