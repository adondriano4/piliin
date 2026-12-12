"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Clock3,
  Coffee,
  Copy,
  Dices,
  Loader2,
  Mail,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { AppUser, InviteRequest, InviteUser, Suggestion, UserManagementData } from "@/lib/types";

const DAY_MS = 24 * 60 * 60 * 1000;

function formatDate(value: string | null): string {
  if (!value) return "No activity yet";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function effectiveActivity(user: InviteUser): string | null {
  return user.last_activity_at ?? user.created_at;
}

export default function UserManagement({ currentUser }: { currentUser: AppUser }) {
  const [users, setUsers] = useState<InviteUser[]>([]);
  const [requests, setRequests] = useState<InviteRequest[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [expandedSuggestionUserId, setExpandedSuggestionUserId] = useState<string | null>(null);
  const [inactiveDeleteDays, setInactiveDeleteDays] = useState(60);
  const [deletedInactive, setDeletedInactive] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [friendName, setFriendName] = useState("");
  const [friendCode, setFriendCode] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/user-management", { cache: "no-store" });
      const data = (await res.json()) as UserManagementData & { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not load user management.");
      setUsers(data.users ?? []);
      setRequests(data.requests ?? []);
      setSuggestions(data.suggestions ?? []);
      setInactiveDeleteDays(data.inactiveDeleteDays ?? 60);
      setDeletedInactive(data.deletedInactive ?? 0);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load user management.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const pendingRequests = useMemo(() => requests.filter((r) => r.status === "pending"), [requests]);
  const reviewedRequests = useMemo(() => requests.filter((r) => r.status !== "pending").slice(0, 8), [requests]);
  // A person can have two inbox messages at once: a suggestion and a
  // tip note from the Donate section. Both are shown under their row.
  const messagesByUser = useMemo(() => {
    const map = new Map<string, Suggestion[]>();
    for (const s of suggestions) {
      const list = map.get(s.user_id) ?? [];
      list.push(s);
      map.set(s.user_id, list);
    }
    return map;
  }, [suggestions]);
  const managedUsers = useMemo(() => {
    const members = users.filter((u) => u.id !== currentUser.id && u.role === "member");
    // Users with an unread message float to the very top, then users with a
    // message you've read, then everyone else in their usual order.
    const rank = (u: InviteUser) => {
      const msgs = messagesByUser.get(u.id) ?? [];
      if (msgs.some((s) => !s.is_read)) return 0;
      if (msgs.length > 0) return 1;
      return 2;
    };
    return members
      .map((user, index) => ({ user, index }))
      .sort((a, b) => rank(a.user) - rank(b.user) || a.index - b.index)
      .map(({ user }) => user);
  }, [currentUser.id, messagesByUser, users]);
  const selfUser = useMemo(() => users.find((u) => u.id === currentUser.id), [currentUser.id, users]);
  const guestUser = useMemo(() => users.find((u) => u.role === "guest"), [users]);

  async function review(request: InviteRequest, action: "approve" | "reject") {
    setBusyId(request.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/user-management", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, requestId: request.id }),
      });
      const data = (await res.json()) as { error?: string; user?: InviteUser };
      if (!res.ok) throw new Error(data.error || "Could not review that request.");
      setNotice(
        action === "approve"
          ? `${request.name} approved — they can now sign in with ${request.requested_code}.`
          : `${request.name}'s request was rejected.`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not review that request.");
    } finally {
      setBusyId(null);
    }
  }

  function generateCode() {
    setFriendCode(String(Math.floor(100000 + Math.random() * 900000)));
  }

  async function createInvite(event: React.FormEvent) {
    event.preventDefault();
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/invites", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: friendName, code: friendCode }),
      });
      const data = (await res.json()) as { invited?: InviteUser; error?: string };
      if (!res.ok || !data.invited) throw new Error(data.error || "Could not create the invite.");
      setFriendName("");
      setFriendCode("");
      setNotice(`${data.invited.name} added — share code ${data.invited.invite_code} privately.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the invite.");
    } finally {
      setCreating(false);
    }
  }

  async function copyCode(user: InviteUser) {
    try {
      await navigator.clipboard.writeText(user.invite_code);
      setCopiedId(user.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === user.id ? null : cur)), 1600);
    } catch {
      setError("Copy failed — long-press the code to copy it manually.");
    }
  }

  async function deleteManagedUser(user: InviteUser) {
    if (!window.confirm(`Delete ${user.name}'s account? Their jobs and settings will be deleted too.`)) return;
    setBusyId(user.id);
    setError(null);
    try {
      const res = await fetch(`/api/user-management?id=${encodeURIComponent(user.id)}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not delete that user.");
      setNotice(`${user.name}'s account was deleted.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete that user.");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleSuggestion(user: InviteUser) {
    const msgs = messagesByUser.get(user.id) ?? [];
    if (msgs.length === 0) return;
    if (expandedSuggestionUserId === user.id) {
      setExpandedSuggestionUserId(null);
      return;
    }
    setExpandedSuggestionUserId(user.id);
    const unread = msgs.filter((s) => !s.is_read);
    if (unread.length > 0) {
      // Opening the messages reads them: the glow goes away immediately.
      const unreadIds = new Set(unread.map((s) => s.id));
      setSuggestions((current) =>
        current.map((s) => (unreadIds.has(s.id) ? { ...s, is_read: true } : s)),
      );
      try {
        await Promise.all(
          unread.map((s) =>
            fetch("/api/suggestions", {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ id: s.id }),
            }),
          ),
        );
      } catch {
        // Non-fatal: the next Refresh re-syncs the read state.
      }
    }
  }

  async function deleteSuggestionMessage(suggestion: Suggestion, userName: string) {
    const label = suggestion.kind === "tip" ? "tip note" : "suggestion";
    if (!window.confirm(`Delete ${userName}'s ${label}? They can send a new one afterwards.`)) return;
    setBusyId(suggestion.id);
    setError(null);
    try {
      const res = await fetch(`/api/suggestions?id=${encodeURIComponent(suggestion.id)}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not delete that message.");
      setSuggestions((current) => current.filter((s) => s.id !== suggestion.id));
      setNotice(`${userName}'s ${label} was deleted.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete that message.");
    } finally {
      setBusyId(null);
    }
  }

  function activityCopy(user: InviteUser) {
    const stamp = effectiveActivity(user);
    if (!stamp) return { label: "No activity yet", detail: "Deletion clock starts at account creation." };
    const inactiveDays = Math.max(0, Math.floor((Date.now() - +new Date(stamp)) / DAY_MS));
    const deleteDate = new Date(+new Date(stamp) + inactiveDeleteDays * DAY_MS);
    return {
      label: user.last_activity_at ? `Last active ${formatDate(user.last_activity_at)}` : `Created ${formatDate(user.created_at)} · no sign-in yet`,
      detail: `${inactiveDays} day${inactiveDays === 1 ? "" : "s"} inactive · auto-delete after ${formatDate(deleteDate.toISOString())}`,
    };
  }

  return (
    <section aria-label="User Management" className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="inline-flex items-center gap-2 text-lg font-semibold tracking-[-0.01em]">
            <Users className="size-5" />
            User Management
          </h2>
          <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted">
            Approve Guest invite-code requests, see each approved user's last activity, and remove accounts.
            Members with a new suggestion or tip ☕ note float to the top and glow until you open their messages.
            Member accounts inactive for {inactiveDeleteDays} days are deleted automatically when this page loads
            (and by the daily scan when cron is enabled).
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={load} disabled={loading}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          Refresh
        </button>
      </div>

      {deletedInactive > 0 ? (
        <p className="mt-3 rounded-lg bg-warn-bg px-3.5 py-2.5 text-sm font-medium text-warn-ink" role="status">
          Cleaned up {deletedInactive} inactive account{deletedInactive === 1 ? "" : "s"} during this check.
        </p>
      ) : null}
      {error ? (
        <p className="mt-3 rounded-lg bg-accent-soft px-3.5 py-2.5 text-sm font-medium text-accent-strong" role="alert">{error}</p>
      ) : null}
      {notice ? (
        <p className="mt-3 rounded-lg bg-surface px-3.5 py-2.5 text-sm font-medium" role="status">{notice}</p>
      ) : null}

      {/* Direct invite */}
      <form onSubmit={createInvite} className="mt-4 grid gap-3 rounded-[12px] border border-line bg-card p-3 shadow-[var(--shadow-card)] sm:grid-cols-[1fr_auto_auto_auto] sm:items-end sm:gap-2">
        <label className="grid min-w-0 gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Add user directly</span>
          <input
            value={friendName}
            onChange={(event) => setFriendName(event.target.value)}
            placeholder="Friend's name"
            maxLength={60}
            className="min-h-11 min-w-0 rounded-lg border border-line bg-paper px-3.5 text-sm"
          />
        </label>
        <label className="grid min-w-0 gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Invite code</span>
          <input
            value={friendCode}
            onChange={(event) => setFriendCode(event.target.value.replace(/[^0-9]/g, "").slice(0, 12))}
            inputMode="numeric"
            placeholder="Generate or type"
            className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-paper px-3.5 font-mono text-sm tracking-[0.15em] sm:w-40"
          />
        </label>
        <button type="button" className="btn btn-secondary" onClick={generateCode}>
          <Dices className="size-4" />
          Generate
        </button>
        <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={creating || !friendName.trim()}>
          {creating ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
          Create invite
        </button>
      </form>

      {/* Pending requests */}
      <h3 className="mt-6 text-sm font-semibold uppercase tracking-[0.06em] text-muted">Invite requests</h3>
      {loading ? (
        <p className="mt-3 inline-flex items-center gap-2 text-sm text-faint"><Loader2 className="size-4 animate-spin" /> Loading requests…</p>
      ) : pendingRequests.length === 0 ? (
        <p className="mt-3 text-sm text-faint">No pending requests.</p>
      ) : (
        <ul className="mt-3 grid gap-2" aria-label="Pending invite requests">
          {pendingRequests.map((request) => (
            <li key={request.id} className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-2 rounded-[12px] border border-line bg-card px-3 py-3 sm:px-4">
              <span className="min-w-0 w-full flex-none sm:w-auto sm:flex-1">
                <span className="block truncate text-sm font-semibold">{request.name}</span>
                <span className="mt-0.5 block text-xs text-faint">Requested {formatDate(request.created_at)}</span>
              </span>
              <code className="rounded-md bg-surface px-2.5 py-1.5 font-mono text-sm tracking-[0.2em]">{request.requested_code}</code>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => review(request, "approve")} disabled={busyId === request.id}>
                {busyId === request.id ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                Approve
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => review(request, "reject")} disabled={busyId === request.id}>
                <X className="size-4" />
                Reject
              </button>
            </li>
          ))}
        </ul>
      )}

      {reviewedRequests.length > 0 ? (
        <ul className="mt-3 grid gap-2" aria-label="Recent reviewed requests">
          {reviewedRequests.map((request) => (
            <li key={request.id} className="flex min-w-0 flex-col gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-1 rounded-[12px] border border-line bg-paper px-3 py-2.5 text-sm">
              <span className="min-w-0 w-full flex-none truncate font-medium sm:w-auto sm:flex-1">{request.name}</span>
              <code className="font-mono text-xs tracking-[0.18em] text-muted">{request.requested_code}</code>
              <span className={request.status === "approved" ? "font-semibold text-good" : "font-semibold text-accent-strong"}>
                {request.status}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {/* Approved users + activity */}
      <h3 className="mt-6 text-sm font-semibold uppercase tracking-[0.06em] text-muted">Approved users</h3>
      <ul className="mt-3 grid gap-2" aria-label="Approved users">
        {selfUser ? (
          <li className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-2 rounded-[12px] border border-line bg-card px-3 py-3 sm:px-4">
            <span className="min-w-0 w-full flex-none sm:w-auto sm:flex-1">
              <span className="block truncate text-sm font-semibold">{selfUser.name} <span className="ml-1 font-mono text-[11px] uppercase text-faint">You · Superadmin</span></span>
              <span className="mt-0.5 block text-xs text-faint">Never auto-deleted.</span>
            </span>
            <code className="rounded-md bg-surface px-2.5 py-1.5 font-mono text-sm tracking-[0.2em]">{selfUser.invite_code}</code>
          </li>
        ) : null}

        {managedUsers.map((managed) => {
          const activity = activityCopy(managed);
          const msgs = messagesByUser.get(managed.id) ?? [];
          const unread = msgs.some((s) => !s.is_read);
          const expanded = expandedSuggestionUserId === managed.id;
          return (
            <li
              key={managed.id}
              className={`flex min-w-0 flex-col gap-2 rounded-[12px] border bg-card px-3 py-3 sm:px-4 ${
                unread
                  ? "border-accent shadow-[0_0_0_1px_var(--color-accent),0_0_24px_rgba(219,39,119,0.45)]"
                  : "border-line"
              }`}
            >
              <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-2">
                <span className="min-w-0 w-full flex-none sm:w-auto sm:flex-1">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    <span className="truncate">{managed.name}</span>
                    {msgs.map((s) =>
                      s.kind === "tip" ? (
                        <span
                          key={s.id}
                          className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.06em] ${
                            s.is_read ? "bg-surface text-muted" : "bg-warn-bg text-warn-ink"
                          }`}
                        >
                          <Coffee className="size-3" />
                          {s.is_read ? "Tip read" : "New tip"}
                        </span>
                      ) : (
                        <span
                          key={s.id}
                          className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.06em] ${
                            s.is_read ? "bg-surface text-muted" : "bg-accent text-white"
                          }`}
                        >
                          {s.is_read ? <Mail className="size-3" /> : <span className="size-1.5 animate-pulse rounded-full bg-white" aria-hidden="true" />}
                          {s.is_read ? "Suggestion read" : "New suggestion"}
                        </span>
                      ),
                    )}
                  </span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-xs text-faint">
                    <Clock3 className="size-3.5 shrink-0" />
                    <span>{activity.label}</span>
                  </span>
                  <span className="mt-0.5 block text-xs text-faint">{activity.detail}</span>
                </span>
                <code className="rounded-md bg-surface px-2.5 py-1.5 font-mono text-sm tracking-[0.2em]">{managed.invite_code}</code>
                {msgs.length > 0 ? (
                  <button
                    type="button"
                    className={unread ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm"}
                    onClick={() => void toggleSuggestion(managed)}
                    aria-expanded={expanded}
                  >
                    <MessageSquare className="size-4" />
                    {expanded ? "Hide messages" : "Read messages"}
                  </button>
                ) : null}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyCode(managed)} aria-label={`Copy ${managed.name}'s code`}>
                  {copiedId === managed.id ? <Check className="size-4" /> : <Copy className="size-4" />}
                  {copiedId === managed.id ? "Copied" : "Copy"}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => deleteManagedUser(managed)} disabled={busyId === managed.id} aria-label={`Delete ${managed.name}'s account`}>
                  {busyId === managed.id ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                  Delete
                </button>
              </div>

              {expanded
                ? msgs.map((s) => (
                    <div key={s.id} className="rounded-[10px] border border-line bg-paper px-4 py-3">
                      <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-muted">
                        {s.kind === "tip" ? <Coffee className="size-3.5" /> : <MessageSquare className="size-3.5" />}
                        {s.kind === "tip" ? "Tip note" : "Suggestion"} from {managed.name}
                      </p>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{s.message}</p>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-faint">
                          Sent {formatDate(s.updated_at)} · {s.is_read ? "Read" : "Unread"}
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm text-accent-strong"
                          onClick={() => void deleteSuggestionMessage(s, managed.name)}
                          disabled={busyId === s.id}
                        >
                          {busyId === s.id ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                          Delete message
                        </button>
                      </div>
                    </div>
                  ))
                : null}
            </li>
          );
        })}

        {guestUser ? (
          <li className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-2 rounded-[12px] border border-dashed border-line bg-paper px-3 py-3 sm:px-4">
            <span className="min-w-0 w-full flex-none sm:w-auto sm:flex-1">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold"><ShieldCheck className="size-4" /> Guest (shared)</span>
              <span className="mt-0.5 block text-xs text-faint">Settings cached per device · scan results temporary · never auto-deleted.</span>
            </span>
            <code className="rounded-md bg-surface px-2.5 py-1.5 font-mono text-sm tracking-[0.2em]">{guestUser.invite_code}</code>
          </li>
        ) : null}

        {!loading && managedUsers.length === 0 ? <li className="text-sm text-faint">No approved member accounts yet.</li> : null}
      </ul>
    </section>
  );
}
