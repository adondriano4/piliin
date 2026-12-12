"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { KeyRound, Loader2, Radar } from "lucide-react";

const PIN_LENGTH = 6;

export default function LoginForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [longCode, setLongCode] = useState("");
  const [useLongCode, setUseLongCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Start highlighted: after a refresh or sign-out, browsers do not always
  // fire a fresh focus event even when autofocus lands in the input.
  const [focused, setFocused] = useState(true);
  const [shakeKey, setShakeKey] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);

  const focusPin = useCallback(() => {
    setFocused(true);
    window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 30);
  }, []);

  useEffect(() => {
    if (useLongCode) return;
    focusPin();
    const onPageShow = () => focusPin();
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [focusPin, useLongCode]);

  async function submit(value: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: value.trim() }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not sign you in.");
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign you in.");
      // Wrong code: clear the boxes and let them try again immediately.
      setCode("");
      setShakeKey((k) => k + 1);
      busyRef.current = false;
      setBusy(false);
      focusPin();
    }
  }

  function onPinChange(event: React.ChangeEvent<HTMLInputElement>) {
    const digits = event.target.value.replace(/[^0-9]/g, "").slice(0, PIN_LENGTH);
    setCode(digits);
    setError(null);
    // Filled the last box -> sign in automatically, no button tap needed.
    if (digits.length === PIN_LENGTH) void submit(digits);
  }

  return (
    <div className="mx-auto w-full max-w-md animate-enter">
      <div className="rounded-[20px] border border-line bg-card p-5 shadow-[var(--shadow-card)] sm:p-8">
        <span className="grid size-12 place-items-center rounded-[12px] bg-ink text-paper">
          <Radar className="size-6" strokeWidth={2.2} />
        </span>
        <h1 className="mt-5 text-[28px] font-medium leading-tight tracking-[-0.03em] sm:text-3xl">
          Welcome to Piliin
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted">
          Enter the invite code you were given. No password — the code is your key, and this
          device stays signed in.
        </p>

        {!useLongCode ? (
          <div className="mt-7">
            <span id="pin-label" className="text-sm font-semibold">
              Invite code
            </span>
            {/* Boxed PIN: the real input sits invisibly on top of the boxes so
                typing, paste and autofill all land in one place while every
                digit stays masked as a dot. */}
            <div
              key={shakeKey}
              className={`relative mt-3 ${shakeKey > 0 ? "pin-shake" : ""}`}
              onPointerDown={focusPin}
              onClick={focusPin}
            >
              <div className="flex justify-between gap-2" aria-hidden="true">
                {Array.from({ length: PIN_LENGTH }).map((_, i) => {
                  const filled = i < code.length;
                  const active = focused && !busy && i === code.length;
                  return (
                    <span
                      key={i}
                      className={`grid size-11 flex-1 place-items-center rounded-xl border bg-paper transition-colors sm:size-12 ${
                        active
                          ? "border-accent ring-2 ring-accent/35"
                          : filled
                            ? "border-ink/40"
                            : "border-line"
                      }`}
                    >
                      {filled ? <span className="size-2.5 rounded-full bg-ink" /> : null}
                    </span>
                  );
                })}
              </div>
              <input
                ref={inputRef}
                value={code}
                onChange={onPinChange}
                onFocus={() => setFocused(true)}
                onFocusCapture={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                aria-labelledby="pin-label"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "login-error" : undefined}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </div>
            <p className="mt-3 flex min-h-5 items-center gap-2 text-sm text-faint" role="status">
              {busy ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Checking your code…
                </>
              ) : (
                "Tap the boxes and type — it signs you in on the last digit."
              )}
            </p>
            <button
              type="button"
              className="link-underline mt-1 text-sm font-semibold text-muted hover:text-ink"
              onClick={() => {
                setUseLongCode(true);
                setError(null);
              }}
            >
              My code isn't 6 digits
            </button>
          </div>
        ) : (
          <form
            className="mt-6 grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void submit(longCode);
            }}
          >
            <label htmlFor="long-code" className="text-sm font-semibold">
              Invite code
            </label>
            <input
              id="long-code"
              value={longCode}
              onChange={(event) => setLongCode(event.target.value.replace(/[^0-9]/g, "").slice(0, 12))}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              placeholder="Your invite code"
              className="min-h-12 rounded-lg border border-line bg-paper px-4 font-mono text-lg tracking-[0.2em]"
              aria-describedby={error ? "login-error" : undefined}
            />
            <button
              type="submit"
              className="btn btn-primary mt-1 w-full"
              disabled={busy || longCode.length < 4}
            >
              {busy ? <Loader2 className="size-5 animate-spin" /> : <KeyRound className="size-5" />}
              {busy ? "Checking your code…" : "Sign in"}
            </button>
            <button
              type="button"
              className="link-underline justify-self-start text-sm font-semibold text-muted hover:text-ink"
              onClick={() => {
                setUseLongCode(false);
                setError(null);
                focusPin();
              }}
            >
              Back to the 6-digit boxes
            </button>
          </form>
        )}

        {error ? (
          <p id="login-error" role="alert" className="mt-4 text-sm font-medium text-accent-strong">
            {error}
          </p>
        ) : null}

        <p className="mt-6 text-sm leading-relaxed text-faint">
          No code yet? Enter <strong className="font-semibold text-muted">000000</strong> to try Guest
          mode — your keywords stay cached on this device, then request your own code in Settings.
        </p>
      </div>
    </div>
  );
}
