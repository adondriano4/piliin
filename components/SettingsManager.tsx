"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock3,
  Loader2,
  Plus,
  Save,
  ShieldBan,
  Tags,
  X,
} from "lucide-react";
import type { AppUser, Settings } from "@/lib/types";
import {
  RESULTS_PER_KEYWORD_DEFAULT,
  RESULTS_PER_KEYWORD_MAX,
  RESULTS_PER_KEYWORD_MIN,
  normalizeResultsPerKeyword,
} from "@/lib/types";

const GUEST_SETTINGS_KEY = "piliin-guest-settings:v1";
const GUEST_DEFAULT_SETTINGS: Settings = {
  include_keywords: [],
  exclude_keywords: ["commission", "unpaid"],
  results_per_keyword: RESULTS_PER_KEYWORD_DEFAULT,
  updated_at: null,
};

const RESULTS_PRESETS = [5, 10, 15, 20, 25];

function readGuestSettings(): Settings {
  try {
    const raw = window.localStorage.getItem(GUEST_SETTINGS_KEY);
    if (!raw) return structuredClone(GUEST_DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      include_keywords: Array.isArray(parsed.include_keywords) ? parsed.include_keywords.filter((x): x is string => typeof x === "string") : [],
      exclude_keywords: Array.isArray(parsed.exclude_keywords) ? parsed.exclude_keywords.filter((x): x is string => typeof x === "string") : [...GUEST_DEFAULT_SETTINGS.exclude_keywords],
      results_per_keyword: normalizeResultsPerKeyword(parsed.results_per_keyword),
      updated_at: typeof parsed.updated_at === "string" ? parsed.updated_at : null,
    };
  } catch {
    return structuredClone(GUEST_DEFAULT_SETTINGS);
  }
}

function KeywordEditor({
  id,
  label,
  hint,
  keywords,
  placeholder,
  tone,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  keywords: string[];
  placeholder: string;
  tone: "accent" | "ink";
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  const add = useCallback(
    (value: string) => {
      const parts = value.split(",").map((p) => p.trim()).filter(Boolean);
      if (parts.length === 0) return;
      const next = [...keywords];
      for (const part of parts) {
        if (part.length > 40) continue;
        if (!next.some((k) => k.toLowerCase() === part.toLowerCase()) && next.length < 30) {
          next.push(part);
        }
      }
      onChange(next);
      setDraft("");
    },
    [keywords, onChange],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      add(draft);
    } else if (event.key === "Backspace" && draft === "" && keywords.length > 0) {
      onChange(keywords.slice(0, -1));
    }
  };

  return (
    <fieldset className="min-w-0 max-w-full">
      <label htmlFor={id} className="text-lg font-semibold tracking-[-0.01em]">
        {label}
      </label>
      <p className="mt-1 text-sm leading-relaxed text-muted">{hint}</p>

      <div className="mt-4 rounded-[12px] border border-line bg-card p-3 shadow-[var(--shadow-card)] focus-within:border-ink">
        <ul className="flex flex-wrap gap-2" aria-label={`${label} list`}>
          {keywords.map((kw) => (
            <li
              key={kw}
              className={`inline-flex items-center gap-1.5 rounded-full py-1.5 pl-3 pr-1.5 font-mono text-[13px] ${
                tone === "accent" ? "bg-accent-soft text-accent-strong" : "bg-surface text-ink"
              }`}
            >
              {kw}
              <button
                type="button"
                onClick={() => onChange(keywords.filter((k) => k !== kw))}
                className="grid size-6 place-items-center rounded-full transition-colors hover:bg-black/10 dark:hover:bg-white/15"
                aria-label={`Remove ${kw}`}
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
          {keywords.length === 0 ? <li className="px-1 py-1.5 text-sm text-faint">No keywords yet.</li> : null}
        </ul>
        <div className="mt-3 flex gap-2 border-t border-line pt-3">
          <input
            id={id}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            onBlur={() => add(draft)}
            placeholder={placeholder}
            maxLength={40}
            autoComplete="off"
            className="chip-input min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-paper px-3.5 text-sm"
          />
          <button type="button" className="btn btn-secondary btn-sm shrink-0" onClick={() => add(draft)}>
            <Plus className="size-4" />
            Add
          </button>
        </div>
      </div>
      <p className="mt-2 text-xs text-faint">Type a keyword and press Enter. Up to 30 keywords, 40 characters each.</p>
    </fieldset>
  );
}

export default function SettingsManager({ user }: { user: AppUser }) {
  const isGuest = user.role === "guest";
  const [include, setInclude] = useState<string[]>([]);
  const [exclude, setExclude] = useState<string[]>([]);
  const [resultsPerKeyword, setResultsPerKeyword] = useState(String(RESULTS_PER_KEYWORD_DEFAULT));
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (isGuest) {
        const cached = readGuestSettings();
        if (!cancelled) {
          setInclude(cached.include_keywords);
          setExclude(cached.exclude_keywords);
          setResultsPerKeyword(String(cached.results_per_keyword));
          setUpdatedAt(cached.updated_at);
          setDemo(false);
          setLoading(false);
        }
        return;
      }
      try {
        const res = await fetch("/api/settings", { cache: "no-store" });
        const data = (await res.json()) as { settings?: Settings; demo?: boolean; error?: string };
        if (cancelled) return;
        if (!res.ok || !data.settings) throw new Error(data.error || "Could not load settings.");
        setInclude(data.settings.include_keywords);
        setExclude(data.settings.exclude_keywords);
        setResultsPerKeyword(String(data.settings.results_per_keyword));
        setUpdatedAt(data.settings.updated_at);
        setDemo(Boolean(data.demo));
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load settings.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isGuest]);

  const touch = (fn: (next: string[]) => void) => (next: string[]) => {
    fn(next);
    setDirty(true);
    setSaved(false);
  };

  const changeResultsPerKeyword = (value: string) => {
    setResultsPerKeyword(value);
    setDirty(true);
    setSaved(false);
  };

  const save = async () => {
    if (include.length === 0) {
      setError("Add at least one preferred keyword before saving — scans need something to search for.");
      return;
    }
    const parsedResults = Number(resultsPerKeyword);
    if (
      !Number.isInteger(parsedResults) ||
      parsedResults < RESULTS_PER_KEYWORD_MIN ||
      parsedResults > RESULTS_PER_KEYWORD_MAX
    ) {
      setError(
        `Choose how many results per keyword: a whole number from ${RESULTS_PER_KEYWORD_MIN} to ${RESULTS_PER_KEYWORD_MAX}.`,
      );
      return;
    }
    setSaving(true);
    setError(null);
    if (isGuest) {
      try {
        const cached: Settings = {
          include_keywords: include,
          exclude_keywords: exclude,
          results_per_keyword: parsedResults,
          updated_at: new Date().toISOString(),
        };
        window.localStorage.setItem(GUEST_SETTINGS_KEY, JSON.stringify(cached));
        setUpdatedAt(cached.updated_at);
        setDirty(false);
        setSaved(true);
      } catch {
        setError("Could not cache settings in this browser. Check that browser storage is allowed.");
      } finally {
        setSaving(false);
      }
      return;
    }
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          include_keywords: include,
          exclude_keywords: exclude,
          results_per_keyword: parsedResults,
        }),
      });
      const data = (await res.json()) as { settings?: Settings; error?: string };
      if (!res.ok || !data.settings) throw new Error(data.error || "Could not save settings.");
      setInclude(data.settings.include_keywords);
      setExclude(data.settings.exclude_keywords);
      setResultsPerKeyword(String(data.settings.results_per_keyword));
      setUpdatedAt(data.settings.updated_at);
      setDirty(false);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <section className="animate-enter max-w-3xl">
        <Link href="/" className="link-underline inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
          <ArrowLeft className="size-4" />
          Back to jobs
        </Link>
        <h1 className="mt-5 text-[clamp(32px,9vw,64px)] font-medium leading-[1.05] tracking-[-0.035em] sm:leading-[1.02]">
          Your keywords decide what gets in.
        </h1>
        <p className="mt-4 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
          Preferred keywords are searched on OnlineJobs.ph. Excluded keywords quietly remove listings whose
          title or description mentions them. Matching is plain keyword matching — case-insensitive, no AI.
        </p>
        {updatedAt ? (
          <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-faint">
            <Clock3 className="size-4" />
            Last saved {new Date(updatedAt).toLocaleString()}
          </p>
        ) : null}
      </section>

      {demo ? (
        <div className="mt-8 flex max-w-3xl gap-3 rounded-[12px] border border-warn-line bg-warn-bg px-4 py-3 text-sm leading-relaxed text-warn-ink" role="status">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" />
          <p>
            <strong className="font-semibold">Demo mode.</strong> Supabase is not configured on the server, so changes are kept only in memory for this preview. Add the Supabase env vars to persist them (see the README).
          </p>
        </div>
      ) : null}

      {isGuest ? (
        <div className="mt-8 flex max-w-3xl gap-3 rounded-[12px] border border-warn-line bg-warn-bg px-4 py-3 text-sm leading-relaxed text-warn-ink" role="status">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" />
          <p>
            <strong className="font-semibold">Guest mode.</strong> These keywords are cached only in this browser —
            they are not saved to the server and won't follow you to another device. Scan results are temporary too.
          </p>
        </div>
      ) : null}

      {error ? (
        <div className="mt-8 flex max-w-3xl items-start justify-between gap-3 rounded-[12px] border border-accent/30 bg-accent-soft px-4 py-3 text-sm text-accent-strong" role="alert">
          <p>{error}</p>
          <button type="button" className="link-underline shrink-0 font-semibold" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="mt-10 grid max-w-3xl grid-cols-1 gap-10" aria-label="Loading settings">
          <div className="h-44 animate-pulse rounded-[12px] bg-surface/70" />
          <div className="h-44 animate-pulse rounded-[12px] bg-surface/70" />
        </div>
      ) : (
        <div className="mt-10 grid max-w-3xl grid-cols-1 gap-10">
          <KeywordEditor
            id="include-keywords"
            label="Preferred Keywords"
            hint="Each keyword runs its own OnlineJobs.ph search and keeps the newest listings — you choose how many below. Try single, specific terms."
            keywords={include}
            placeholder="e.g. nextjs, bookkeeper, virtual assistant"
            tone="accent"
            onChange={touch(setInclude)}
          />
          <KeywordEditor
            id="exclude-keywords"
            label="Excluded Keywords"
            hint="A job is dropped when its title or description contains any of these words. Matching ignores case and punctuation."
            keywords={exclude}
            placeholder="e.g. commission, unpaid, on-site"
            tone="ink"
            onChange={touch(setExclude)}
          />

          <section aria-label="Results per keyword" className="min-w-0 max-w-full">
            <label htmlFor="results-per-keyword" className="text-lg font-semibold tracking-[-0.01em]">
              Results per keyword
            </label>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              How many newest listings to keep from each preferred keyword's search. One number applies to
              all your preferred keywords.
            </p>
            <div className="mt-4 rounded-[12px] border border-line bg-card p-3 shadow-[var(--shadow-card)]">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex min-w-0 items-center gap-2">
                  <input
                    id="results-per-keyword"
                    type="number"
                    inputMode="numeric"
                    min={RESULTS_PER_KEYWORD_MIN}
                    max={RESULTS_PER_KEYWORD_MAX}
                    step={1}
                    value={resultsPerKeyword}
                    onChange={(event) => changeResultsPerKeyword(event.target.value)}
                    className="min-h-11 w-24 min-w-0 rounded-lg border border-line bg-paper px-3.5 text-center font-mono text-sm"
                    aria-describedby="results-per-keyword-hint"
                  />
                  <span className="text-sm text-muted">
                    per keyword ({RESULTS_PER_KEYWORD_MIN}–{RESULTS_PER_KEYWORD_MAX})
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 sm:ml-auto" aria-label="Quick choices">
                  {RESULTS_PRESETS.map((preset) => {
                    const active = Number(resultsPerKeyword) === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => changeResultsPerKeyword(String(preset))}
                        aria-pressed={active}
                        className={`inline-flex min-h-9 min-w-11 items-center justify-center rounded-full px-3 font-mono text-[13px] transition-colors ${
                          active ? "bg-ink text-paper" : "bg-surface text-ink hover:bg-line"
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <p id="results-per-keyword-hint" className="mt-2 text-xs text-faint">
              Default is {RESULTS_PER_KEYWORD_DEFAULT}. Higher means more listings to review and slightly
              longer scans; lower keeps the list tighter.
            </p>
          </section>

          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-6">
            <button type="button" className="btn btn-primary px-6" onClick={save} disabled={saving || !dirty}>
              {saving ? <Loader2 className="size-5 animate-spin" /> : saved && !dirty ? <Check className="size-5" /> : <Save className="size-5" />}
              {saving ? "Saving…" : saved && !dirty ? "Saved" : "Save settings"}
            </button>
            <Link href="/" className="btn btn-secondary">
              Back to jobs
            </Link>
            {saved && !dirty ? <p className="text-sm font-medium text-good">{isGuest ? "Cached on this device. Run a scan to use them." : "Settings saved. Run a scan to use them."}</p> : null}
          </div>

          <aside className="grid grid-cols-1 gap-4 rounded-[20px] bg-ink p-5 text-paper sm:grid-cols-2 sm:p-6">
            <div>
              <h2 className="inline-flex items-center gap-2 text-lg font-semibold">
                <Tags className="size-5" />
                How matching works
              </h2>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-paper/75">
                <li>One search per preferred keyword, keeping up to your chosen results per keyword.</li>
                <li>“nextjs” also matches “Next.js” and “Next JS”.</li>
                <li>Duplicates are ignored by job URL.</li>
              </ul>
            </div>
            <div>
              <h2 className="inline-flex items-center gap-2 text-lg font-semibold">
                <ShieldBan className="size-5" />
                Automatic scans
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-paper/75">
                Vercel Cron calls the scrape endpoint every day at 08:00 UTC with your saved keywords, so fresh
                jobs are waiting each morning — no tab left open.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
