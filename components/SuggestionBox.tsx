"use client";

import { useEffect, useState } from "react";
import { CheckCheck, Loader2, MailCheck, MessageSquareHeart, Send } from "lucide-react";
import type { AppUser, Suggestion } from "@/lib/types";
import { SUGGESTION_MAX_LENGTH } from "@/lib/types";

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

/**
 * "Send to Admin" suggestion box. Only personal accounts see it — Guest
 * feedback would be anonymous, and the superadmin is the reader, not a sender.
 * One active message per person: sending again replaces the previous one.
 */
export default function SuggestionBox({ user }: { user: AppUser }) {
  const [message, setMessage] = useState("");
  const [current, setCurrent] = useState<Suggestion | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const isMember = user.role === "member";

  useEffect(() => {
    if (!isMember) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/suggestions?mine=1", { cache: "no-store" });
        const data = (await res.json()) as { suggestion?: Suggestion | null };
        if (!cancelled) setCurrent(data.suggestion ?? null);
      } catch {
        // The box still works for sending even if the current message can't load.
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isMember]);

  if (!isMember) return null;

  async function send(event: React.FormEvent) {
    event.preventDefault();
    const text = message.trim();
    if (!text || sending) return;
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/suggestions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      const data = (await res.json()) as { suggestion?: Suggestion; error?: string };
      if (!res.ok || !data.suggestion) throw new Error(data.error || "Could not send your suggestion.");
      setCurrent(data.suggestion);
      setMessage("");
      setNotice("Sent to Admin — thank you! The Admin will see it in User Management.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send your suggestion.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section aria-label="Suggestions" className="mt-10 max-w-3xl border-t border-line pt-8 sm:mt-14 sm:pt-10">
      <div>
        <h2 className="inline-flex items-center gap-2 text-lg font-semibold tracking-[-0.01em]">
          <MessageSquareHeart className="size-5" />
          Suggestions
        </h2>
        <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted">
          Tell the Admin what you think about Piliin — what's good, what's missing, what's annoying. You keep
          one active message: sending a new one replaces the previous, and it stays until the Admin reads and
          deletes it.
        </p>

        {current ? (
          <div className="mt-4 rounded-[10px] border border-line bg-card px-4 py-3 shadow-[var(--shadow-card)]" role="status">
            <p className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-muted">
              Your current message
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] normal-case tracking-normal ${
                  current.is_read ? "bg-surface text-muted" : "bg-accent-soft text-accent-strong"
                }`}
              >
                {current.is_read ? <CheckCheck className="size-3.5" /> : <MailCheck className="size-3.5" />}
                {current.is_read ? "Read by Admin" : "Not read yet"}
              </span>
            </p>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{current.message}</p>
            <p className="mt-2 text-xs text-faint">Sent {formatDate(current.updated_at)}</p>
          </div>
        ) : null}

        <form onSubmit={send} className="mt-4">
          <label className="grid gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">
              {current ? "Send a new message (replaces the one above)" : "Your suggestion"}
            </span>
            <textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={SUGGESTION_MAX_LENGTH}
              rows={4}
              placeholder="e.g. I love the keyword filters! Could we get…"
              className="min-h-24 w-full min-w-0 resize-y rounded-lg border border-line bg-card px-3.5 py-3 text-sm leading-relaxed shadow-[var(--shadow-card)]"
            />
          </label>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <span className="font-mono text-[11px] text-faint">
              {message.length}/{SUGGESTION_MAX_LENGTH}
            </span>
            <button type="submit" className="btn btn-primary" disabled={sending || !message.trim()}>
              {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              {sending ? "Sending…" : "Send to Admin"}
            </button>
          </div>
        </form>

        {loading ? <p className="mt-3 text-sm text-faint">Loading your current message…</p> : null}
        {error ? (
          <p className="mt-3 rounded-lg bg-accent-soft px-3.5 py-2.5 text-sm font-medium text-accent-strong" role="alert">{error}</p>
        ) : null}
        {notice ? (
          <p className="mt-3 rounded-lg bg-surface px-3.5 py-2.5 text-sm font-medium" role="status">{notice}</p>
        ) : null}
      </div>
    </section>
  );
}
