"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  AutomationNote,
  Badge,
  CATEGORIES,
  CONDITIONS,
  Header,
  StatusBadge,
  errorMessage,
  useStoreUser,
} from "../../components/ui";

const TABS = ["All tools", "My listings", "My requests", "Incoming requests"] as const;
type Tab = (typeof TABS)[number];

export default function Dashboard() {
  const { ready, me } = useStoreUser();
  const [tab, setTab] = useState<Tab>("All tools");

  return (
    <>
      <Header />
      <main className="mx-auto max-w-5xl px-4 py-8">
        <h1 className="text-2xl font-semibold">Hi {me?.name?.split(" ")[0] ?? "there"}</h1>
        <div className="mt-4 flex flex-wrap gap-2 border-b border-stone-200" role="tablist">
          {TABS.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === t ? "border-emerald-700 font-medium text-emerald-800" : "border-transparent text-stone-600 hover:text-stone-900"}`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="mt-6">
          {!ready ? (
            <p className="text-stone-500">Loading…</p>
          ) : tab === "All tools" ? (
            <AllTools />
          ) : tab === "My listings" ? (
            <MyListings />
          ) : tab === "My requests" ? (
            <MyRequests />
          ) : (
            <Incoming />
          )}
        </div>
      </main>
    </>
  );
}

function AllTools() {
  const [category, setCategory] = useState("");
  const tools = useQuery(api.tools.listForUser, { category: category || undefined });
  const [borrowing, setBorrowing] = useState<Id<"tools"> | null>(null);

  return (
    <div>
      <label className="text-sm">
        Category{" "}
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="ml-1 rounded border border-stone-300 bg-white px-2 py-1">
          <option value="">All</option>
          {CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      {tools === undefined ? (
        <p className="mt-4 text-stone-500">Loading…</p>
      ) : tools.length === 0 ? (
        <p className="mt-4 text-stone-500">No tools in this category yet.</p>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {tools.map((t) => (
            <li key={t._id} className="rounded-lg border border-stone-200 bg-white p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{t.name}</p>
                  <p className="text-sm text-stone-600">
                    {t.ownerName} {t.ownerTrusted && <Badge tone="green">Trusted lender</Badge>}
                  </p>
                </div>
                {t.available ? <Badge tone="green">available</Badge> : <Badge tone="amber">on loan until {t.until}</Badge>}
              </div>
              <p className="mt-2 text-sm text-stone-700">{t.description || <span className="text-stone-400">No description</span>}</p>
              <div className="mt-2 flex gap-2">
                <Badge>{t.category}</Badge>
                <Badge>{t.condition}</Badge>
              </div>
              {!t.isMine &&
                (borrowing === t._id ? (
                  <BorrowForm toolId={t._id} onDone={() => setBorrowing(null)} />
                ) : (
                  <button onClick={() => setBorrowing(t._id)} className="mt-3 text-sm font-medium text-emerald-700 hover:underline">
                    Request to borrow
                  </button>
                ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function BorrowForm({ toolId, onDone }: { toolId: Id<"tools">; onDone: () => void }) {
  const request = useMutation(api.loans.request);
  const today = new Date().toISOString().slice(0, 10);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="mt-3 space-y-2 rounded-md bg-stone-50 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await request({ toolId, startDate: start, endDate: end });
          onDone();
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex flex-wrap gap-3 text-sm">
        <label>
          From <input type="date" min={today} value={start} onChange={(e) => setStart(e.target.value)} className="rounded border border-stone-300 px-2 py-1" required />
        </label>
        <label>
          To <input type="date" min={start} value={end} onChange={(e) => setEnd(e.target.value)} className="rounded border border-stone-300 px-2 py-1" required />
        </label>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className="rounded bg-emerald-700 px-3 py-1 text-sm text-white disabled:opacity-50">Send request</button>
        <button type="button" onClick={onDone} className="text-sm text-stone-600">Cancel</button>
      </div>
    </form>
  );
}

type ToolFields = { name: string; category: string; condition: string; description: string };
const EMPTY: ToolFields = { name: "", category: CATEGORIES[0], condition: "good", description: "" };

function ToolForm({ initial, submitLabel, onSubmit, onCancel }: { initial: ToolFields; submitLabel: string; onSubmit: (f: ToolFields) => Promise<unknown>; onCancel?: () => void }) {
  const [f, setF] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = "w-full rounded border border-stone-300 bg-white px-2 py-1";
  return (
    <form
      className="grid gap-2 rounded-lg border border-stone-200 bg-white p-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await onSubmit(f);
          if (!onCancel) setF(EMPTY);
          onCancel?.();
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="text-sm sm:col-span-2">Name<input className={input} value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} required /></label>
      <label className="text-sm">Category
        <select className={input} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
      </label>
      <label className="text-sm">Condition
        <select className={input} value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })}>{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select>
      </label>
      <label className="text-sm sm:col-span-2">Short description<textarea className={input} rows={2} maxLength={500} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
      {error && <p className="text-sm text-red-700 sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button disabled={busy} className="rounded bg-emerald-700 px-3 py-1.5 text-sm text-white disabled:opacity-50">{submitLabel}</button>
        {onCancel && <button type="button" onClick={onCancel} className="text-sm text-stone-600">Cancel</button>}
      </div>
    </form>
  );
}

function MyListings() {
  const tools = useQuery(api.tools.myListings);
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const [editing, setEditing] = useState<Id<"tools"> | null>(null);

  return (
    <div className="space-y-6">
      <section>
        <h2 className="mb-2 font-medium">List a tool</h2>
        <ToolForm initial={EMPTY} submitLabel="Add listing" onSubmit={(f) => create(f)} />
      </section>
      <section>
        <h2 className="mb-2 font-medium">Your listings</h2>
        {tools === undefined ? (
          <p className="text-stone-500">Loading…</p>
        ) : tools.length === 0 ? (
          <p className="text-stone-500">You haven&apos;t listed anything yet.</p>
        ) : (
          <ul className="space-y-3">
            {tools.map((t) =>
              editing === t._id ? (
                <li key={t._id}>
                  <ToolForm initial={t} submitLabel="Save" onSubmit={(f) => update({ toolId: t._id, ...f })} onCancel={() => setEditing(null)} />
                </li>
              ) : (
                <li key={t._id} className="flex items-center justify-between rounded-lg border border-stone-200 bg-white p-4">
                  <div>
                    <p className="font-medium">{t.name}</p>
                    <div className="mt-1 flex gap-2"><Badge>{t.category}</Badge><Badge>{t.condition}</Badge>{t.available ? <Badge tone="green">available</Badge> : <Badge tone="amber">on loan until {t.until}</Badge>}</div>
                  </div>
                  <div className="flex gap-3 text-sm">
                    <button onClick={() => setEditing(t._id)} className="text-emerald-700 hover:underline">Edit</button>
                    <button
                      onClick={() => {
                        if (confirm(`Remove "${t.name}"? Pending requests will be cancelled.`)) remove({ toolId: t._id }).catch((e) => alert(errorMessage(e)));
                      }}
                      className="text-red-700 hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ),
            )}
          </ul>
        )}
      </section>
    </div>
  );
}

type LoanRow = NonNullable<ReturnType<typeof useQuery<typeof api.loans.myRequests>>>[number];

function LoanList({ loans, empty, actions }: { loans: LoanRow[] | undefined; empty: string; actions: (l: LoanRow) => React.ReactNode }) {
  if (loans === undefined) return <p className="text-stone-500">Loading…</p>;
  if (loans.length === 0) return <p className="text-stone-500">{empty}</p>;
  return (
    <ul className="space-y-3">
      {loans.map((l) => (
        <li key={l._id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-stone-200 bg-white p-4">
          <div>
            <p className="font-medium">
              {l.toolName} <StatusBadge status={l.status} overdue={l.overdue} />
            </p>
            <p className="text-sm text-stone-600">
              {l.startDate} → {l.endDate} · owner {l.ownerName} · borrower {l.borrowerName}
            </p>
            <AutomationNote a={l.lastAutomation} />
          </div>
          <div className="flex gap-3 text-sm">{actions(l)}</div>
        </li>
      ))}
    </ul>
  );
}

function useAction<A>(fn: (a: A) => Promise<unknown>) {
  return (a: A) => fn(a).catch((e) => alert(errorMessage(e)));
}

function MyRequests() {
  const loans = useQuery(api.loans.myRequests);
  const cancel = useAction(useMutation(api.loans.cancel));
  return (
    <LoanList
      loans={loans}
      empty="You haven't requested anything yet."
      actions={(l) => l.status === "pending" && <button onClick={() => cancel({ loanId: l._id })} className="text-stone-700 hover:underline">Cancel request</button>}
    />
  );
}

function Incoming() {
  const loans = useQuery(api.loans.incoming);
  const approve = useAction(useMutation(api.loans.approve));
  const decline = useAction(useMutation(api.loans.decline));
  const returned = useAction(useMutation(api.loans.markReturned));
  return (
    <LoanList
      loans={loans}
      empty="No one has asked to borrow your tools yet."
      actions={(l) => (
        <>
          {l.status === "pending" && (
            <>
              <button onClick={() => approve({ loanId: l._id })} className="font-medium text-emerald-700 hover:underline">Approve</button>
              <button onClick={() => decline({ loanId: l._id })} className="text-red-700 hover:underline">Decline</button>
            </>
          )}
          {l.status === "approved" && (
            <button onClick={() => returned({ loanId: l._id })} className="text-emerald-700 hover:underline">Mark returned</button>
          )}
        </>
      )}
    />
  );
}
