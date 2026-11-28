"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { AutomationNote, Badge, Header, StatusBadge, errorMessage, useStoreUser } from "../../components/ui";

// The UI hides this page from non-admins, but every query and mutation below is also
// rejected by Convex unless the caller's stored role is "admin".
export default function Admin() {
  const { ready, me } = useStoreUser();

  return (
    <>
      <Header />
      <main className="mx-auto max-w-5xl space-y-10 px-4 py-8">
        <h1 className="text-2xl font-semibold">Admin</h1>
        {!ready ? (
          <p className="text-stone-500">Loading…</p>
        ) : me?.role !== "admin" ? (
          <p className="text-stone-600">This page is for admins.</p>
        ) : (
          <>
            <Listings />
            <Loans />
            <Users />
          </>
        )}
      </main>
    </>
  );
}

function Listings() {
  const tools = useQuery(api.tools.listForUser, {});
  const remove = useMutation(api.tools.adminRemove);
  return (
    <section>
      <h2 className="mb-2 font-medium">All listings</h2>
      <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
        {tools?.map((t) => (
          <li key={t._id} className="flex items-center justify-between px-4 py-2 text-sm">
            <span>
              {t.name} <span className="text-stone-500">· {t.ownerName}</span> <Badge>{t.category}</Badge>
            </span>
            <button
              onClick={() => confirm(`Remove "${t.name}"?`) && remove({ toolId: t._id }).catch((e) => alert(errorMessage(e)))}
              className="text-red-700 hover:underline"
            >
              Remove
            </button>
          </li>
        ))}
        {tools?.length === 0 && <li className="px-4 py-2 text-sm text-stone-500">No listings.</li>}
      </ul>
    </section>
  );
}

function Loans() {
  const loans = useQuery(api.loans.allForAdmin);
  return (
    <section>
      <h2 className="mb-2 font-medium">All loans</h2>
      <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-stone-50 text-stone-600">
            <tr><th className="px-3 py-2">Tool</th><th className="px-3 py-2">Owner</th><th className="px-3 py-2">Borrower</th><th className="px-3 py-2">Dates</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Automation</th></tr>
          </thead>
          <tbody>
            {loans?.map((l) => (
              <tr key={l._id} className="border-t border-stone-100">
                <td className="px-3 py-2">{l.toolName}</td>
                <td className="px-3 py-2">{l.ownerName}</td>
                <td className="px-3 py-2">{l.borrowerName}</td>
                <td className="px-3 py-2 whitespace-nowrap">{l.startDate} → {l.endDate}</td>
                <td className="px-3 py-2"><StatusBadge status={l.status} overdue={l.overdue} /></td>
                <td className="px-3 py-2"><AutomationNote a={l.lastAutomation} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {loans?.length === 0 && <p className="px-3 py-2 text-sm text-stone-500">No loans yet.</p>}
      </div>
    </section>
  );
}

function Users() {
  const users = useQuery(api.users.listForAdmin);
  const setTrusted = useMutation(api.users.setTrustedLender);
  return (
    <section>
      <h2 className="mb-2 font-medium">Members</h2>
      <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
        {users?.map((u) => (
          <li key={u._id} className="flex items-center justify-between px-4 py-2 text-sm">
            <span>
              {u.name} <span className="text-stone-500">{u.email}</span> {u.role === "admin" && <Badge tone="blue">admin</Badge>}{" "}
              {u.trustedLender && <Badge tone="green">Trusted lender</Badge>}
            </span>
            <button
              onClick={() => setTrusted({ userId: u._id, trusted: !u.trustedLender }).catch((e) => alert(errorMessage(e)))}
              className="text-emerald-700 hover:underline"
            >
              {u.trustedLender ? "Remove trusted" : "Mark trusted lender"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
