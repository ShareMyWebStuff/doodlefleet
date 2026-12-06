import { Suspense } from "react";

import { requireAdminPage } from "@/lib/auth/session";
import { listAdminUsers } from "@/lib/auth/admin";

export const metadata = { title: "Administration | DoodleFleet", robots: { index: false, follow: false } };

async function AdminDashboard() {
  const session = await requireAdminPage();
  const users = await listAdminUsers();
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6">
      <p className="mb-3 text-sm font-medium text-primary">Platform administration</p>
      <h1 className="text-3xl font-semibold tracking-tight">DoodleFleet admin</h1>
      <p className="mt-3 text-muted-foreground">Signed in as {session.user.email}.</p>
      <section className="mt-8 rounded-xl border bg-card p-6 text-card-foreground" aria-labelledby="accounts-heading">
        <h2 id="accounts-heading" className="text-xl font-semibold">Platform accounts</h2>
        <p className="mt-2 text-base leading-relaxed text-muted-foreground">This read-only directory shows up to the 50 most recent accounts and is restricted to platform administrators. Seller records remain protected by ownership checks.</p>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">DoodleFleet user accounts, roles, and email verification status</caption>
            <thead>
              <tr className="border-b"><th scope="col" className="py-3 pr-4 font-semibold">Name</th><th scope="col" className="py-3 pr-4 font-semibold">Email</th><th scope="col" className="py-3 pr-4 font-semibold">Role</th><th scope="col" className="py-3 font-semibold">Email verified</th></tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id} className="border-b last:border-0">
                  <td className="py-4 pr-4 align-top break-words">{user.name}</td>
                  <td className="py-4 pr-4 align-top break-all">{user.email}</td>
                  <td className="py-4 pr-4 align-top">{user.role ?? "Unassigned"}</td>
                  <td className="py-4 align-top">{user.emailVerified ? "Yes" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

export default function AdminPage() {
  return <Suspense fallback={<p role="status" className="p-6 text-muted-foreground">Loading administration…</p>}><AdminDashboard /></Suspense>;
}
