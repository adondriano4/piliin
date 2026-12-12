"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Clock3, KeyRound, Loader2, Search, Send, X } from "lucide-react";
import type { InviteRequest } from "@/lib/types";

const REQUEST_KEY = "piliin-invite-request:v1";

type Availability = {
  available: boolean;
  reason?: string;
  message: string;
} | null;

type StoredRequest = Pick<InviteRequest, "id" | "name" | "requested_code" | "status" | "created_at">;

type StatusLookup = {
  code: string;
  found: boolean;
  status: InviteRequest["status"] | "not_found";
  request: InviteRequest | null;
};

function loadStoredRequest(): StoredRequest | null {
  try {
    const raw = window.localStorage.getItem(REQUEST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredRequest;
    if (!parsed.id || !parsed.requested_code) return null;
    return parsed;
  } catch {
    return null;
  }
}

function formatRequestDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(+date)) return null;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export default function GuestInviteRequest() {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [availability, setAvailability] = useState<Availability>(null);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [request, setRequest] = useState<StoredRequest | null>(null);
  const [lookupCode, setLookupCode] = useState("");
  const [lookupResult, setLookupResult] = useState<StatusLookup | null>(null);
  const [lookupChecking, setLookupChecking] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const rememberRequest = useCallback((inviteRequest: InviteRequest): StoredRequest => {
    const next: StoredRequest = {
      id: inviteRequest.id,
      name: inviteRequest.name,
      requested_code: inviteRequest.requested_code,
      status: inviteRequest.status,
      created_at: inviteRequest.created_at,
    };
    setRequest(next);
    window.localStorage.setItem(REQUEST_KEY, JSON.stringify(next));
    return next;
  }, []);

  const refreshRequest = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/invite-requests?id=${encodeURIComponent(id)}`, { cache: "no-store" });
      const data = (await res.json()) as { request?: InviteRequest; error?: string };
      if (!res.ok || !data.request) throw new Error(data.error || "Could not load your request.");
      return rememberRequest(data.request);
    },
    [rememberRequest],
  );

  useEffect(() => {
    const stored = loadStoredRequest();
    if (!stored) return;
    setRequest(stored);
    setName(stored.name);
    setCode(stored.requested_code);
    setLookupCode(stored.requested_code);
    refreshRequest(stored.id).catch(() => undefined);
  }, [refreshRequest]);

  const checkCode = useCallback(async (value: string): Promise<Availability> => {
    if (!/^[0-9]{6}$/.test(value)) {
      return value.length === 0
        ? null
        : { available: false, reason: "invalid", message: "Use exactly 6 numbers." };
    }
    if (value === "000000") {
      return { available: false, reason: "reserved", message: "000000 is reserved for Guest mode." };
    }
    setChecking(true);
    try {
      const res = await fetch(`/api/invite-requests?code=${encodeURIComponent(value)}`, { cache: "no-store" });
      const data = (await res.json()) as Availability & { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not check that code.");
      return data;
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (request?.status === "pending" || request?.status === "approved") return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      checkCode(code)
        .then((result) => {
          if (!cancelled) setAvailability(result);
        })
        .catch((err) => {
          if (!cancelled) {
            setAvailability({
              available: false,
              message: err instanceof Error ? err.message : "Could not check that code.",
            });
          }
        });
    }, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [checkCode, code, request?.status]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      // Always re-check immediately before sending: another guest may have
      // requested the same code while this form was open.
      const latest = await checkCode(code);
      setAvailability(latest);
      if (!latest?.available) {
        throw new Error(latest?.message || "That code is not available.");
      }
      const res = await fetch("/api/invite-requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, requested_code: code }),
      });
      const data = (await res.json()) as { request?: InviteRequest; error?: string };
      if (!res.ok || !data.request) throw new Error(data.error || "Could not send that request.");
      rememberRequest(data.request);
      setLookupCode(data.request.requested_code);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send that request.");
    } finally {
      setSubmitting(false);
    }
  }

  async function checkRequestStatus(event: React.FormEvent) {
    event.preventDefault();
    const clean = lookupCode.trim();
    setLookupError(null);
    setLookupResult(null);
    if (!/^[0-9]{6}$/.test(clean)) {
      setLookupError("Use exactly 6 numbers.");
      return;
    }
    setLookupChecking(true);
    try {
      const res = await fetch(`/api/invite-requests?statusCode=${encodeURIComponent(clean)}`, { cache: "no-store" });
      const data = (await res.json()) as StatusLookup & { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not check that request.");
      setLookupResult(data);
      if (data.request) {
        // Remember it on this device too, so the request card above stays in
        // sync even when the request was originally sent somewhere else.
        rememberRequest(data.request);
        setName(data.request.name);
        setCode(data.request.requested_code);
      }
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : "Could not check that request.");
    } finally {
      setLookupChecking(false);
    }
  }

  function startNewRequest() {
    window.localStorage.removeItem(REQUEST_KEY);
    setRequest(null);
    setCode("");
    setAvailability(null);
    setError(null);
    setLookupResult(null);
    setLookupError(null);
  }

  const lookupRequest = lookupResult?.request ?? null;
  const lookupSubmitted = formatRequestDate(lookupRequest?.created_at);
  const lookupReviewed = formatRequestDate(lookupRequest?.reviewed_at);

  return (
    <section aria-label="Request your own invite code" className="min-w-0">
      <div>
        <h2 className="inline-flex items-center gap-2 text-lg font-semibold tracking-[-0.01em]">
          <KeyRound className="size-5" />
          Request your own invite code
        </h2>
        <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted">
          You're in the shared Guest account. Pick your name and a personal 6-number code. We check whether
          the code is free before sending it to the superadmin for approval.
        </p>
      </div>

      {request && request.status !== "rejected" ? (
        <div className="mt-4 max-w-xl rounded-[12px] border border-line bg-card p-4 shadow-[var(--shadow-card)]">
          {request.status === "approved" ? (
            <>
              <p className="inline-flex items-center gap-2 text-sm font-semibold text-good">
                <Check className="size-4" /> Approved
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Your account is ready. Sign out, then sign back in with code{" "}
                <strong className="font-mono tracking-[0.18em] text-ink">{request.requested_code}</strong> to use
                your own saved Piliin list.
              </p>
            </>
          ) : (
            <>
              <p className="inline-flex items-center gap-2 text-sm font-semibold">
                <Loader2 className="size-4" /> Request pending
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                {request.name} · <span className="font-mono tracking-[0.18em]">{request.requested_code}</span> — waiting
                for superadmin approval. This device remembers the request; check back here later.
              </p>
              <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={() => refreshRequest(request.id)}>
                Check status
              </button>
            </>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="mt-4 grid max-w-xl gap-3 rounded-[12px] border border-line bg-card p-3 shadow-[var(--shadow-card)] sm:grid-cols-[1fr_auto] sm:items-end">
          {request?.status === "rejected" ? (
            <p className="text-sm font-medium text-accent-strong sm:col-span-2" role="status">
              Your last request was not approved. You can send a new one below.
            </p>
          ) : null}
          <label className="grid min-w-0 gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Your name</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Juan"
              maxLength={60}
              className="min-h-11 min-w-0 rounded-lg border border-line bg-paper px-3.5 text-sm"
              autoComplete="name"
            />
          </label>
          <label className="grid min-w-0 gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Wanted code (6 numbers)</span>
            <input
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
              inputMode="numeric"
              placeholder="123456"
              className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-paper px-3.5 font-mono text-sm tracking-[0.2em] sm:w-40"
              aria-describedby="requested-code-status"
            />
          </label>
          <div className="sm:col-span-2">
            <p id="requested-code-status" className="min-h-5 text-sm" role="status">
              {checking ? (
                <span className="inline-flex items-center gap-2 text-faint"><Loader2 className="size-4 animate-spin" /> Checking code…</span>
              ) : availability ? (
                <span className={availability.available ? "font-medium text-good" : "font-medium text-accent-strong"}>
                  {availability.message}
                </span>
              ) : (
                <span className="text-faint">Type 6 numbers and we'll check if it's free.</span>
              )}
            </p>
            {error ? <p className="mt-1 text-sm font-medium text-accent-strong" role="alert">{error}</p> : null}
            <button
              type="submit"
              className="btn btn-primary mt-2 w-full sm:w-auto"
              disabled={submitting || name.trim().length < 2 || !availability?.available}
            >
              {submitting ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              Send request
            </button>
            {request?.status === "rejected" ? (
              <button type="button" className="btn btn-ghost btn-sm ml-1" onClick={startNewRequest}>
                Clear old request
              </button>
            ) : null}
          </div>
        </form>
      )}

      <section
        aria-label="Check invite request status"
        className="mt-5 max-w-xl rounded-[12px] border border-line bg-card p-4 shadow-[var(--shadow-card)]"
      >
        <h3 className="inline-flex items-center gap-2 text-base font-semibold tracking-[-0.01em]">
          <Search className="size-5" />
          Check request status
        </h3>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          Already sent a request — maybe on another phone or browser? Enter only the 6-number code you
          requested and we'll look up whether it's pending, approved, or not approved.
        </p>

        <form onSubmit={checkRequestStatus} className="mt-3 flex flex-col gap-2 sm:flex-row">
          <label className="sr-only" htmlFor="invite-request-status-code">
            Requested invite code
          </label>
          <input
            id="invite-request-status-code"
            value={lookupCode}
            onChange={(event) => {
              setLookupCode(event.target.value.replace(/[^0-9]/g, "").slice(0, 6));
              setLookupResult(null);
              setLookupError(null);
            }}
            inputMode="numeric"
            autoComplete="off"
            placeholder="6-number code"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-paper px-3.5 font-mono text-sm tracking-[0.2em]"
            aria-describedby="invite-request-status-result"
          />
          <button type="submit" className="btn btn-secondary w-full sm:w-auto" disabled={lookupChecking}>
            {lookupChecking ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
            Check status
          </button>
        </form>

        <div id="invite-request-status-result" aria-live="polite">
          {lookupError ? (
            <p className="mt-3 text-sm font-medium text-accent-strong" role="alert">
              {lookupError}
            </p>
          ) : null}

          {lookupResult ? (
            <div
              className={`mt-3 rounded-lg border px-3.5 py-3 text-sm leading-relaxed ${
                lookupResult.status === "pending"
                  ? "border-warn-line bg-warn-bg text-warn-ink"
                  : lookupResult.status === "approved"
                    ? "border-line bg-paper text-muted"
                    : "border-accent/30 bg-accent-soft text-accent-strong"
              }`}
              role="status"
            >
              {lookupResult.status === "approved" ? (
                <>
                  <p className="inline-flex items-center gap-2 font-semibold text-good">
                    <Check className="size-4" /> Approved — account ready
                  </p>
                  <p className="mt-1">
                    {lookupRequest?.name ? `${lookupRequest.name}'s account is ready. ` : "Your account is ready. "}
                    Sign out, then sign back in with code{" "}
                    <strong className="font-mono tracking-[0.18em] text-ink">{lookupResult.code}</strong> to use your
                    own saved Piliin list.
                  </p>
                </>
              ) : lookupResult.status === "pending" ? (
                <>
                  <p className="inline-flex items-center gap-2 font-semibold">
                    <Clock3 className="size-4" /> Still pending
                  </p>
                  <p className="mt-1">
                    {lookupRequest?.name ? `${lookupRequest.name} · ` : null}
                    <span className="font-mono tracking-[0.18em]">{lookupResult.code}</span>
                    {lookupSubmitted ? ` · requested ${lookupSubmitted}` : null} — waiting for superadmin approval.
                    This device now remembers it, so you can check again here later.
                  </p>
                </>
              ) : lookupResult.status === "rejected" ? (
                <>
                  <p className="inline-flex items-center gap-2 font-semibold">
                    <X className="size-4" /> Not approved
                  </p>
                  <p className="mt-1">
                    The request for code <span className="font-mono tracking-[0.18em]">{lookupResult.code}</span>
                    {lookupReviewed ? ` was reviewed ${lookupReviewed} and ` : " "}
                    was not approved. You can send a new request above.
                  </p>
                </>
              ) : (
                <>
                  <p className="inline-flex items-center gap-2 font-semibold">
                    <Search className="size-4" /> No request found
                  </p>
                  <p className="mt-1">
                    No invite request was sent with code{" "}
                    <span className="font-mono tracking-[0.18em]">{lookupResult.code}</span>. Check the 6 numbers, or
                    send a new request above.
                  </p>
                </>
              )}
            </div>
          ) : null}
        </div>
      </section>
    </section>
  );
}
