"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { CheckCheck, Coffee, Heart, Loader2, MailCheck, X } from "lucide-react";
import type { AppUser, Suggestion } from "@/lib/types";
import { SUGGESTION_MAX_LENGTH } from "@/lib/types";

/**
 * InstaPay (QR Ph) payload decoded from Andrian Dabu's own InstaPay QR
 * image. Regenerating the QR from this string keeps the donate code crisp
 * at any size — phones resolve the same recipient (ANDRIAN DABU).
 */
const INSTAPAY_PAYLOAD =
  "00020101021127590012com.p2pqrpay0111GOTYPHM2XXX02089996440304120169515425855204601653036085802PH5912ANDRIAN DABU6011Dinalupihan6304D8F7";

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
 * "Treat me a coffee" donate section. Approved personal accounts only —
 * Guest feedback would be anonymous, and the superadmin is the recipient.
 * An optional note rides along as a "tip"-marked message in the Admin's
 * suggestion inbox; it never replaces the person's regular suggestion.
 */
export default function DonateBox({ user }: { user: AppUser }) {
  const [tipNote, setTipNote] = useState<Suggestion | null>(null);
  const [qrSrc, setQrSrc] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [thanks, setThanks] = useState(false);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isMember = user.role === "member";

  useEffect(() => {
    if (!isMember) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/suggestions?mine=1&kind=tip", { cache: "no-store" });
        const data = (await res.json()) as { suggestion?: Suggestion | null };
        if (!cancelled) setTipNote(data.suggestion ?? null);
      } catch {
        // The section still works even if the last tip note can't load.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isMember]);

  useEffect(() => {
    if (!open || qrSrc) return;
    let cancelled = false;
    QRCode.toDataURL(INSTAPAY_PAYLOAD, { errorCorrectionLevel: "M", margin: 2, width: 640 })
      .then((url) => {
        if (!cancelled) setQrSrc(url);
      })
      .catch(() => {
        if (!cancelled) setError("The QR code could not be generated. Please try again in a moment.");
      });
    return () => {
      cancelled = true;
    };
  }, [open, qrSrc]);

  if (!isMember) return null;

  async function done() {
    if (sending) return;
    const text = message.trim();
    if (text) {
      setSending(true);
      setError(null);
      try {
        const res = await fetch("/api/suggestions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ message: text, kind: "tip" }),
        });
        const data = (await res.json()) as { suggestion?: Suggestion; error?: string };
        if (!res.ok || !data.suggestion) throw new Error(data.error || "Could not send your note.");
        setTipNote(data.suggestion);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not send your note.");
        setSending(false);
        return;
      }
      setSending(false);
    }
    setMessage("");
    setOpen(false);
    setThanks(true);
  }

  return (
    <section aria-label="Donate" className="mt-10 max-w-3xl border-t border-line pt-8 sm:mt-14 sm:pt-10">
      <div>
        <h2 className="inline-flex items-center gap-2 text-lg font-semibold tracking-[-0.01em]">
          <Coffee className="size-5" />
          Treat me a coffee
        </h2>
        <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted">
          Piliin runs on keyword matching and caffeine. It is free, built and maintained by one person — if it
          helped you find work (or just made the hunt less nakaka-stress), you can treat me,{" "}
          <strong className="font-semibold text-ink">Andrian Dabu</strong>, to a coffee through InstaPay. Totally
          optional — good vibes are also accepted as payment.
        </p>

        <button type="button" className="btn btn-primary mt-4" onClick={() => setOpen(true)}>
          <Heart className="size-4" />
          Donate
        </button>

        {tipNote ? (
          <div className="mt-4 rounded-[10px] border border-line bg-card px-4 py-3 shadow-[var(--shadow-card)]" role="status">
            <p className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-muted">
              Your tip note
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] normal-case tracking-normal ${
                  tipNote.is_read ? "bg-surface text-muted" : "bg-accent-soft text-accent-strong"
                }`}
              >
                {tipNote.is_read ? <CheckCheck className="size-3.5" /> : <MailCheck className="size-3.5" />}
                {tipNote.is_read ? "Read by Admin" : "Not read yet"}
              </span>
            </p>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{tipNote.message}</p>
            <p className="mt-2 text-xs text-faint">Sent {formatDate(tipNote.updated_at)} · sending a new note replaces this one</p>
          </div>
        ) : null}
      </div>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Donate via InstaPay"
          onClick={() => !sending && setOpen(false)}
        >
          <div
            className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-[16px] border border-line bg-card p-5 shadow-[var(--shadow-card)]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h3 className="inline-flex items-center gap-2 text-lg font-semibold tracking-[-0.01em]">
                <Coffee className="size-5" />
                One coffee, coming up
              </h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)} disabled={sending} aria-label="Close">
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-4 rounded-[12px] bg-white p-3">
              {qrSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qrSrc} alt="InstaPay QR code for donating to Andrian Dabu" className="mx-auto aspect-square w-full max-w-64" />
              ) : (
                <div className="mx-auto grid aspect-square w-full max-w-64 place-items-center text-sm text-faint">
                  <Loader2 className="size-6 animate-spin" />
                </div>
              )}
            </div>
            <p className="mt-2 text-center font-mono text-[11px] uppercase tracking-[0.08em] text-muted">InstaPay · QR Ph</p>
            <p className="mt-2 text-center text-sm leading-relaxed text-muted">
              Recipient: <strong className="font-semibold text-ink">Andrian Dabu</strong>
              <br />
              Scan with GCash, Maya, or any QR Ph-ready bank app. Any amount helps — transfer fees may apply.
            </p>

            <label className="mt-4 grid gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">
                Add a note with your tip (optional)
              </span>
              <textarea
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                maxLength={SUGGESTION_MAX_LENGTH}
                rows={3}
                placeholder="e.g. Salamat! Got an interview because of Piliin 🙌"
                className="min-h-20 w-full min-w-0 resize-y rounded-lg border border-line bg-paper px-3.5 py-3 text-sm leading-relaxed"
              />
            </label>
            <div className="mt-1 text-right font-mono text-[11px] text-faint">
              {message.length}/{SUGGESTION_MAX_LENGTH}
            </div>

            {error ? (
              <p className="mt-2 rounded-lg bg-accent-soft px-3.5 py-2.5 text-sm font-medium text-accent-strong" role="alert">{error}</p>
            ) : null}

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)} disabled={sending}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void done()} disabled={sending}>
                {sending ? <Loader2 className="size-4 animate-spin" /> : <Heart className="size-4" />}
                {sending ? "Sending…" : "Done"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {thanks ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Thank you"
          onClick={() => setThanks(false)}
        >
          <div
            className="w-full max-w-sm rounded-[16px] border border-line bg-card p-6 text-center shadow-[var(--shadow-card)]"
            onClick={(event) => event.stopPropagation()}
          >
            <span className="mx-auto grid size-14 place-items-center rounded-full bg-accent-soft text-accent-strong">
              <Heart className="size-7" />
            </span>
            <h3 className="mt-4 text-2xl font-semibold tracking-[-0.01em]">Thank You ❤️</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              You are officially a Piliin fuel sponsor. Salamat — your kindness keeps the scans coming and the
              features brewing. ☕
            </p>
            <button type="button" className="btn btn-primary mt-5 w-full" onClick={() => setThanks(false)}>
              Close
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
