"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Search, Shield, UserCheck, UserX } from "lucide-react";
import { ConfirmDialog } from "@/components/design-system";
import { adminApi, type AdminUserRow } from "@/lib/admin-api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

export default function AdminUsersPage() {
  const { token, user: currentUser } = useSession();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [pendingAction, setPendingAction] = useState<{
    target: AdminUserRow;
    payload: { is_active?: boolean; is_staff?: boolean };
    title: string;
    message: string;
    confirmLabel: string;
  } | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const list = await adminApi.listUsers(token, {
        q: query.trim() || undefined,
        role: roleFilter || undefined,
        status: statusFilter || undefined
      });
      setUsers(list);
    } catch {
      setFeedback({ tone: "error", text: "Could not load users." });
    } finally {
      setLoading(false);
    }
  }, [token, query, roleFilter, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirmUpdate() {
    if (!token || !pendingAction) return;
    const action = pendingAction;
    setPendingAction(null);
    try {
      const updated = await adminApi.updateUser(action.target.id, action.payload, token);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setFeedback({ tone: "success", text: `Updated account ${updated.username}.` });
    } catch {
      setFeedback({ tone: "error", text: "Action denied or failed. Check your permissions." });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">Access Governance</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">Users &amp; Roles</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage active status and admin privileges. Only superusers can grant or revoke staff access.
        </p>
      </div>

      {feedback ? (
        <div
          className={cn(
            "rounded-2xl border px-4 py-3 text-sm",
            feedback.tone === "error"
              ? "border-rose-200 bg-rose-50 text-rose-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          )}
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search username, email, or name..."
            className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm focus:border-claro-blue focus:outline-none"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700"
        >
          <option value="">All roles</option>
          <option value="staff">Admin / Staff</option>
          <option value="user">Regular users</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700"
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Suspended</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Loading accounts...
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Profile</th>
                  <th className="px-4 py-3">Docs</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const isSelf = u.id === currentUser?.id;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-claro-ink">{u.full_name}</p>
                        <p className="text-xs text-slate-500">@{u.username} · {u.email || "No email"}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                            u.is_superuser
                              ? "bg-indigo-100 text-indigo-800"
                              : u.is_staff
                                ? "bg-blue-50 text-claro-blue"
                                : "bg-slate-100 text-slate-600"
                          )}
                        >
                          {u.is_staff ? <Shield className="h-3 w-3" aria-hidden /> : null}
                          {u.is_superuser ? "Superuser" : u.is_staff ? "Staff" : "User"}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                            u.is_active ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                          )}
                        >
                          {u.is_active ? "Active" : "Suspended"}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600">{u.profile_completion}%</td>
                      <td className="px-4 py-3.5 text-xs text-slate-600">{u.document_count}</td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {currentUser?.is_superuser && !isSelf && !u.is_superuser ? (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingAction({
                                  target: u,
                                  payload: { is_staff: !u.is_staff },
                                  title: u.is_staff ? "Revoke staff access?" : "Grant staff access?",
                                  message: u.is_staff
                                    ? `Remove admin console access from @${u.username}?`
                                    : `Allow @${u.username} to access the MedClaro Admin Console?`,
                                  confirmLabel: u.is_staff ? "Revoke" : "Grant staff"
                                })
                              }
                              className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              {u.is_staff ? "Remove staff" : "Make staff"}
                            </button>
                          ) : null}
                          {!isSelf && (!u.is_superuser || currentUser?.is_superuser) ? (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingAction({
                                  target: u,
                                  payload: { is_active: !u.is_active },
                                  title: u.is_active ? "Suspend account?" : "Reactivate account?",
                                  message: u.is_active
                                    ? `Temporarily block @${u.username} from signing in? Their records stay preserved.`
                                    : `Restore sign-in access for @${u.username}?`,
                                  confirmLabel: u.is_active ? "Suspend" : "Reactivate"
                                })
                              }
                              className={cn(
                                "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold",
                                u.is_active
                                  ? "border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
                                  : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              )}
                            >
                              {u.is_active ? <UserX className="h-3.5 w-3.5" aria-hidden /> : <UserCheck className="h-3.5 w-3.5" aria-hidden />}
                              {u.is_active ? "Suspend" : "Reactivate"}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={pendingAction?.title ?? ""}
        message={pendingAction?.message ?? ""}
        confirmLabel={pendingAction?.confirmLabel ?? "Confirm"}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => void confirmUpdate()}
      />
    </div>
  );
}
