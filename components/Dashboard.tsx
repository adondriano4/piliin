"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookmarkCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Inbox,
  Loader2,
  Radar,
  ScanSearch,
  Settings,
  Trash2,
  XCircle,
} from "lucide-react";
import type { AppUser, Job } from "@/lib/types";
import { JOBS_PER_PAGE } from "@/lib/types";
import JobCard from "./JobCard";

type Tab = "all" | "saved" | "applied" | "dismissed";
type Counts = { all: number; saved: number; applied: number; dismissed: number };
type ScanResult = {
  ok: boolean;
  inserted?: number;
  kept?: number;
  scanned?: number;
  engine?: string;
  jobs?: Job[];
  temporary?: boolean;
  filtered?: { excluded: number; offTarget: number; closed?: number };
  closed?: { filtered: number; marked: number; removed: number; reopened: number };
  error?: string;
};

const GUEST_SETTINGS_KEY = "piliin-guest-settings:v1";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "all", label: "All" },
  { id: "saved", label: "Saved" },
  { id: "applied", label: "Applied" },
  { id: "dismissed", label: "Dismissed" },
];

/** Compact page list: 1 … 4 5 6 … 13 */
function pageItems(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = [...new Set([1, total, current - 1, current, current + 1])]
    .filter((p) => p >= 1 && p <= total)
    .sort((a, b) => a - b);
  const out: Array<number | "ellipsis"> = [];
  for (let i = 0; i < pages.length; i++) {
    if (i > 0 && pages[i] - pages[i - 1] > 1) out.push("ellipsis");
    out.push(pages[i]);
  }
  return out;
}

export default function Dashboard({ user }: { user: AppUser }) {
  const isGuest = user.role === "guest";
  const [tab, setTab] = useState<Tab>("all");
  const [keyword, setKeyword] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  // Guest results live only in this mounted page state. A refresh (or a new
  // visit after closing the page) starts Guest with an empty list again.
  const [tempJobs, setTempJobs] = useState<Job[]>([]);
  const [counts, setCounts] = useState<Counts>({ all: 0, saved: 0, applied: 0, dismissed: 0 });
  const [keywords, setKeywords] = useState<string[]>([]);
  const [demo, setDemo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [oldSavedCount, setOldSavedCount] = useState(0);
  const [hideOldSavedPrompt, setHideOldSavedPrompt] = useState(false);
  const [cleaningSaved, setCleaningSaved] = useState(false);
  const requestSeq = useRef(0);
  const resultsRef = useRef<HTMLElement | null>(null);

  // Smooth-scroll back to the top of the job list (medium speed, ~0.5s).
  const scrollToResults = useCallback(() => {
    const el = resultsRef.current;
    if (!el) return;
    const target = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 84);
    const start = window.scrollY;
    const distance = target - start;
    if (Math.abs(distance) < 4) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      window.scrollTo(0, target);
      return;
    }
    const duration = 520;
    const startedAt = performance.now();
    const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const step = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      window.scrollTo(0, start + distance * easeInOut(progress));
      if (progress < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, []);

  const goToPage = useCallback(
    (nextPage: number) => {
      setPage(nextPage);
      scrollToResults();
    },
    [scrollToResults],
  );

  const loadJobs = useCallback(
    async (nextTab: Tab, nextKeyword: string) => {
      const seq = ++requestSeq.current;
      setLoading(true);
      if (isGuest) {
        const guestCounts = {
          all: tempJobs.filter((j) => !j.is_dismissed && !j.is_applied).length,
          saved: tempJobs.filter((j) => j.is_saved && !j.is_dismissed).length,
          applied: tempJobs.filter((j) => j.is_applied && !j.is_dismissed).length,
          dismissed: tempJobs.filter((j) => j.is_dismissed).length,
        };
        let filtered = tempJobs;
        if (nextTab === "all") filtered = filtered.filter((j) => !j.is_dismissed && !j.is_applied);
        if (nextTab === "saved") filtered = filtered.filter((j) => j.is_saved && !j.is_dismissed);
        if (nextTab === "applied") filtered = filtered.filter((j) => j.is_applied && !j.is_dismissed);
        if (nextTab === "dismissed") filtered = filtered.filter((j) => j.is_dismissed);
        if (nextKeyword) filtered = filtered.filter((j) => j.matched_keyword === nextKeyword);
        setJobs(filtered);
        setCounts(guestCounts);
        // Same rule as the server list: a keyword removed from Preferred
        // leaves the filter unless Guest still has Saved jobs under it.
        let guestPreferred = new Set<string>();
        try {
          const raw = window.localStorage.getItem(GUEST_SETTINGS_KEY);
          const parsed = raw ? (JSON.parse(raw) as { include_keywords?: unknown }) : null;
          if (Array.isArray(parsed?.include_keywords)) {
            guestPreferred = new Set(
              parsed.include_keywords
                .filter((x): x is string => typeof x === "string")
                .map((x) => x.toLowerCase()),
            );
          }
        } catch {
          guestPreferred = new Set();
        }
        const guestSaved = new Set(
          tempJobs.filter((j) => j.is_saved && !j.is_dismissed).map((j) => j.matched_keyword.toLowerCase()),
        );
        setKeywords(
          [...new Set(tempJobs.map((j) => j.matched_keyword))]
            .filter((k) => guestPreferred.has(k.toLowerCase()) || guestSaved.has(k.toLowerCase()))
            .sort(),
        );
        setOldSavedCount(0);
        setDemo(false);
        setError(null);
        if (seq === requestSeq.current) setLoading(false);
        return;
      }
      try {
      const params = new URLSearchParams({ tab: nextTab });
      if (nextKeyword) params.set("keyword", nextKeyword);
      const res = await fetch(`/api/jobs?${params.toString()}`, { cache: "no-store" });
      const data = (await res.json()) as {
        jobs?: Job[];
        counts?: Counts;
        keywords?: string[];
        demo?: boolean;
        oldSavedCount?: number;
        error?: string;
      };
      if (seq !== requestSeq.current) return;
      if (!res.ok) throw new Error(data.error || "Could not load jobs.");
      setJobs(data.jobs ?? []);
      setOldSavedCount(data.oldSavedCount ?? 0);
      if (data.counts) setCounts(data.counts);
      // The server sends the authoritative filter list (current Preferred
      // keywords, plus removed ones that still have Saved jobs), so replace
      // rather than merge — merging would resurrect keywords the person
      // removed in Settings.
      setKeywords(data.keywords ?? []);
      setDemo(Boolean(data.demo));
      setError(null);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(err instanceof Error ? err.message : "Could not load jobs.");
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    },
    [isGuest, tempJobs],
  );

  useEffect(() => {
    void loadJobs(tab, keyword);
  }, [loadJobs, tab, keyword]);

  // A new tab/filter always starts on the first page of results.
  useEffect(() => {
    setPage(1);
  }, [tab, keyword]);

  const patchJob = useCallback(
    async (job: Job, flags: { is_saved?: boolean; is_dismissed?: boolean; is_applied?: boolean }) => {
      setBusyId(job.id);
      if (isGuest) {
        const now = new Date().toISOString();
        setTempJobs((current) =>
          current.map((j) =>
            j.id === job.id
              ? {
                  ...j,
                  ...flags,
                  saved_at: flags.is_saved === undefined ? j.saved_at : flags.is_saved ? now : null,
                  dismissed_at:
                    flags.is_dismissed === undefined ? j.dismissed_at : flags.is_dismissed ? now : null,
                  applied_at:
                    flags.is_applied === undefined ? j.applied_at : flags.is_applied ? now : null,
                }
              : j,
          ),
        );
        setBusyId(null);
        return;
      }
      const previous = jobs;
      setJobs((current) =>
        current
          .map((j) => (j.id === job.id ? { ...j, ...flags } : j))
          .filter((j) => {
            if (tab === "all") return !j.is_dismissed && !j.is_applied;
            if (tab === "saved") return j.is_saved && !j.is_dismissed;
            if (tab === "applied") return j.is_applied && !j.is_dismissed;
            return j.is_dismissed;
          }),
      );
      try {
        const res = await fetch("/api/jobs", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: job.id, ...flags }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || "Could not update the job.");
        // Refresh counts quietly in the background.
        const params = new URLSearchParams({ tab });
        if (keyword) params.set("keyword", keyword);
        const fresh = await fetch(`/api/jobs?${params.toString()}`, { cache: "no-store" });
        const freshData = (await fresh.json()) as { counts?: Counts; jobs?: Job[] };
        if (freshData.counts) setCounts(freshData.counts);
        if (freshData.jobs) setJobs(freshData.jobs);
      } catch (err) {
        setJobs(previous);
        setError(err instanceof Error ? err.message : "Could not update the job.");
      } finally {
        setBusyId(null);
      }
    },
    [isGuest, jobs, keyword, tab],
  );

  const deleteJob = useCallback(
    async (job: Job) => {
      if (!window.confirm(`Delete "${job.title}" permanently? This cannot be undone.`)) return;
      setBusyId(job.id);
      if (isGuest) {
        setTempJobs((current) => current.filter((j) => j.id !== job.id));
        setBusyId(null);
        return;
      }
      const previous = jobs;
      setJobs((current) => current.filter((j) => j.id !== job.id));
      try {
        const res = await fetch(`/api/jobs?id=${encodeURIComponent(job.id)}`, { method: "DELETE" });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || "Could not delete the job.");
        setNotice("Job deleted permanently.");
        await loadJobs(tab, keyword);
      } catch (err) {
        setJobs(previous);
        setError(err instanceof Error ? err.message : "Could not delete the job.");
      } finally {
        setBusyId(null);
      }
    },
    [isGuest, jobs, keyword, loadJobs, tab],
  );

  const deleteOldSaved = useCallback(async () => {
    if (oldSavedCount === 0) return;
    if (
      !window.confirm(
        `Delete ${oldSavedCount} saved ${oldSavedCount === 1 ? "job" : "jobs"} that have been saved for 7+ days? This cannot be undone.`,
      )
    )
      return;
    setCleaningSaved(true);
    setError(null);
    try {
      const res = await fetch("/api/jobs?oldSaved=1", { method: "DELETE" });
      const data = (await res.json()) as { deleted?: number; error?: string };
      if (!res.ok) throw new Error(data.error || "Could not delete old saved jobs.");
      setNotice(
        `Deleted ${data.deleted ?? 0} old saved ${data.deleted === 1 ? "job" : "jobs"}. Saved is tidier now.`,
      );
      setHideOldSavedPrompt(true);
      await loadJobs(tab, keyword);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete old saved jobs.");
    } finally {
      setCleaningSaved(false);
    }
  }, [keyword, loadJobs, oldSavedCount, tab]);

  const scanNow = useCallback(async () => {
    setScanning(true);
    setError(null);
    setNotice(null);
    try {
      let guestSettings: {
        include_keywords: string[];
        exclude_keywords: string[];
        results_per_keyword?: number;
      } | null = null;
      if (isGuest) {
        try {
          const raw = window.localStorage.getItem(GUEST_SETTINGS_KEY);
          guestSettings = raw
            ? (JSON.parse(raw) as {
                include_keywords: string[];
                exclude_keywords: string[];
                results_per_keyword?: number;
              })
            : null;
        } catch {
          guestSettings = null;
        }
        if (!guestSettings || guestSettings.include_keywords.length === 0) {
          throw new Error("Guest mode needs keywords first. Add at least one preferred keyword in Settings — it will be cached on this device.");
        }
      }
      const res = await fetch("/api/scrape", {
        method: "POST",
        ...(isGuest
          ? {
              headers: { "content-type": "application/json" },
              body: JSON.stringify(guestSettings),
            }
          : {}),
      });
      const data = (await res.json()) as ScanResult;
      if (!res.ok || !data.ok) throw new Error(data.error || "Scan failed. Please try again.");
      const filtered = data.filtered ? data.filtered.excluded + data.filtered.offTarget : 0;
      const closedFiltered = data.filtered?.closed ?? 0;
      if (isGuest) {
        const found = data.jobs ?? [];
        setTempJobs(found);
        setNotice(
          `Guest scan complete — ${found.length} ${found.length === 1 ? "job" : "jobs"} found for this session only` +
            ` (${data.scanned ?? 0} scanned${filtered ? `, ${filtered} filtered out` : ""}${closedFiltered ? `, ${closedFiltered} already closed` : ""}). Refreshing clears these results.`,
        );
        return;
      }
      const closedCleaned = (data.closed?.removed ?? 0) + (data.closed?.marked ?? 0);
      setNotice(
        `Scan complete — ${data.inserted ?? 0} new ${data.inserted === 1 ? "job" : "jobs"} added` +
          ` (${data.kept ?? 0} kept from ${data.scanned ?? 0} scanned${filtered ? `, ${filtered} filtered out` : ""}` +
          `${closedFiltered ? `, ${closedFiltered} already closed` : ""}` +
          `${closedCleaned ? `, ${closedCleaned} stored closed job${closedCleaned === 1 ? "" : "s"} cleaned up` : ""}` +
          `${data.engine === "http-fallback" ? ", HTTP fallback" : ""}).`,
      );
      await loadJobs(tab, keyword);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan failed. Please try again.");
    } finally {
      setScanning(false);
    }
  }, [isGuest, keyword, loadJobs, tab]);

  const emptyCopy = useMemo(() => {
    if (tab === "saved")
      return {
        icon: BookmarkCheck,
        title: "Nothing saved yet",
        body: "Save a job and it will wait for you here, even after new scans arrive.",
      };
    if (tab === "applied")
      return {
        icon: ClipboardCheck,
        title: "No applications tracked yet",
        body: "Tap Applied on a job once you've sent your application and it moves here — your personal tracker of everywhere you've applied.",
      };
    if (tab === "dismissed")
      return {
        icon: XCircle,
        title: "No dismissed jobs",
        body: "Dismissed jobs move here so the main list stays focused. Restore within 7 days — after that they are permanently deleted.",
      };
    return {
      icon: Inbox,
      title: "No matching jobs yet",
      body: isGuest
        ? "Guest scans are temporary. Add keywords in Settings (cached on this device), then run a scan here — refreshing clears the results."
        : "Run a scan to pull the newest OnlineJobs.ph listings for your keywords, or widen your keywords in Settings.",
    };
  }, [isGuest, tab]);
  const EmptyIcon = emptyCopy.icon;

  const totalPages = Math.max(1, Math.ceil(jobs.length / JOBS_PER_PAGE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * JOBS_PER_PAGE;
  const pageJobs = jobs.slice(pageStart, pageStart + JOBS_PER_PAGE);

  return (
    <div className="min-w-0 max-w-full">
      {/* Hero / controls */}
      <section className="animate-enter">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <p className="font-mono text-[13px] font-medium uppercase tracking-[0.08em] text-accent-strong">
              Job radar
            </p>
            <h1 className="mt-3 break-words text-[clamp(32px,9vw,64px)] font-medium leading-[1.05] tracking-[-0.035em] sm:leading-[1.02]">
              {user.role === "superadmin" ? "Apply lang ng apply pre, matatanggap ka rin!" : `Welcome ${user.name}`}
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
              Piliin scans for your preferred keywords, drops anything on your exclude list, and keeps
              direct apply links in one quiet list. No AI — just your keywords.
            </p>
          </div>
          <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:items-end">
            <button type="button" className="btn btn-primary w-full px-6 sm:w-auto" onClick={scanNow} disabled={scanning}>
              {scanning ? <Loader2 className="size-5 animate-spin" /> : <ScanSearch className="size-5" />}
              {scanning ? "Scanning OnlineJobs.ph…" : "Scan Now"}
            </button>
            <p className="text-center text-xs text-faint sm:text-right">
              Newest per keyword — you set how many in Settings · daily 08:00 UTC
            </p>
          </div>
        </div>

        <dl className="mt-10 grid grid-cols-4 overflow-hidden rounded-[12px] border border-line bg-card shadow-[var(--shadow-card)]">
          {[
            { label: "Active jobs", value: counts.all },
            { label: "Saved", value: counts.saved },
            { label: "Applied", value: counts.applied },
            { label: "Dismissed", value: counts.dismissed },
          ].map((stat, i) => (
            <div key={stat.label} className={`px-2.5 py-3.5 sm:px-5 sm:py-4 ${i > 0 ? "border-l border-line" : ""}`}>
              <dd className="text-[clamp(24px,6.5vw,38px)] font-medium leading-none tracking-[-0.02em]">
                {stat.value}
              </dd>
              <dt className="mt-2 font-mono text-[10px] uppercase tracking-[0.06em] text-muted sm:text-[11px] sm:tracking-[0.08em]">{stat.label}</dt>
            </div>
          ))}
        </dl>
      </section>

      {isGuest ? (
        <div className="mt-6 flex gap-3 rounded-[12px] border border-warn-line bg-warn-bg px-4 py-3 text-sm leading-relaxed text-warn-ink" role="status">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" />
          <p>
            <strong className="font-semibold">Guest mode.</strong> Your keywords are cached only on this device,
            and scan results disappear when you refresh. To save everything, open Settings and request your own
            invite code.
          </p>
        </div>
      ) : null}

      {demo ? (
        <div className="mt-6 flex gap-3 rounded-[12px] border border-warn-line bg-warn-bg px-4 py-3 text-sm leading-relaxed text-warn-ink" role="status">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" />
          <p>
            <strong className="font-semibold">Demo data.</strong> Supabase is not configured on the server, so Piliin is showing sample jobs from memory. Add the Supabase env vars (see the README) to store real
            scans, then press <strong className="font-semibold">Scan Now</strong>.
          </p>
        </div>
      ) : null}

      {error ? (
        <div className="mt-6 flex items-start justify-between gap-3 rounded-[12px] border border-accent/30 bg-accent-soft px-4 py-3 text-sm text-accent-strong" role="alert">
          <p>{error}</p>
          <button type="button" className="link-underline shrink-0 font-semibold" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      {notice ? (
        <div className="mt-6 flex items-start justify-between gap-3 rounded-[12px] border border-line bg-card px-4 py-3 text-sm" role="status">
          <p>{notice}</p>
          <button type="button" className="link-underline shrink-0 font-semibold" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Filters */}
      <section className="mt-10" aria-label="Job filters">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="grid grid-cols-4 rounded-[10px] border border-line bg-card p-1 sm:inline-flex" role="tablist" aria-label="Job lists">
            {TABS.map((item) => {
              const active = tab === item.id;
              const count =
                item.id === "all"
                  ? counts.all
                  : item.id === "saved"
                    ? counts.saved
                    : item.id === "applied"
                      ? counts.applied
                      : counts.dismissed;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(item.id)}
                  className={`inline-flex min-h-10 items-center justify-center gap-1 rounded-lg px-1 text-[13px] font-semibold transition-colors sm:min-h-9 sm:gap-2 sm:px-3.5 sm:text-sm ${
                    active ? "bg-ink text-paper" : "text-muted hover:text-ink"
                  }`}
                >
                  {item.label}
                  <span className={`font-mono text-[11px] ${active ? "text-paper/70" : "text-faint"}`}>{count}</span>
                </button>
              );
            })}
          </div>

          <label className="relative inline-flex w-full items-center sm:w-auto">
            <span className="sr-only">Filter by keyword</span>
            <select
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              className="min-h-11 w-full cursor-pointer appearance-none rounded-lg border border-line bg-card pl-4 pr-10 text-sm font-semibold shadow-[var(--shadow-card)] sm:w-auto"
            >
              <option value="">All keywords</option>
              {keywords.map((kw) => (
                <option key={kw} value={kw}>
                  {kw}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 size-4 text-muted" />
          </label>
        </div>
      </section>

      {tab === "saved" && !isGuest && oldSavedCount > 0 && !hideOldSavedPrompt ? (
        <div className="mt-6 flex flex-col gap-3 rounded-[12px] border border-warn-line bg-warn-bg px-4 py-3 text-sm leading-relaxed text-warn-ink sm:flex-row sm:items-center" role="status">
          <AlertTriangle className="size-5 shrink-0" />
          <p className="min-w-0 flex-1">
            <strong className="font-semibold">Saved is getting old.</strong> You have {oldSavedCount}{" "}
            saved {oldSavedCount === 1 ? "job" : "jobs"} that have been sitting there for 7+ days. Delete
            them, or keep them if you still want them.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void deleteOldSaved()} disabled={cleaningSaved}>
              {cleaningSaved ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              {cleaningSaved ? "Deleting…" : "Delete old saved jobs"}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setHideOldSavedPrompt(true)} disabled={cleaningSaved}>
              Keep them
            </button>
          </div>
        </div>
      ) : null}

      {tab === "dismissed" && !isGuest ? (
        <p className="mt-6 text-sm text-muted" role="note">
          Dismissed jobs are kept for <strong className="font-semibold text-ink">7 days</strong>, then
          permanently deleted. Restore a job before then if you want to keep it.
        </p>
      ) : null}

      {/* Results */}
      <section ref={resultsRef} className="mt-5 pb-4" aria-label="Jobs" aria-live="polite">
        {!loading && jobs.length > 0 ? (
          <p className="mb-4 text-sm text-muted" aria-label="Result range">
            Showing <strong className="font-semibold text-ink">{pageStart + 1}–{pageStart + pageJobs.length}</strong>{" "}
            of <strong className="font-semibold text-ink">{jobs.length}</strong> {jobs.length === 1 ? "job" : "jobs"}
            {totalPages > 1 ? (
              <>
                {" "}· Page <strong className="font-semibold text-ink">{currentPage}</strong> of{" "}
                <strong className="font-semibold text-ink">{totalPages}</strong>
              </>
            ) : null}
          </p>
        ) : null}
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Loading jobs">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-64 animate-pulse rounded-[12px] border border-line bg-surface/70" />
            ))}
          </div>
        ) : jobs.length === 0 ? (
          <div className="rounded-[20px] border border-dashed border-line bg-card px-6 py-16 text-center">
            <span className="mx-auto grid size-12 place-items-center rounded-full bg-surface text-muted">
              <EmptyIcon className="size-6" />
            </span>
            <h2 className="mt-4 text-2xl font-medium tracking-[-0.02em]">{emptyCopy.title}</h2>
            <p className="mx-auto mt-2 max-w-md text-[15px] leading-relaxed text-muted">{emptyCopy.body}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <button type="button" className="btn btn-primary" onClick={scanNow} disabled={scanning}>
                {scanning ? <Loader2 className="size-5 animate-spin" /> : <Radar className="size-5" />}
                {scanning ? "Scanning…" : "Scan Now"}
              </button>
              <Link href="/settings" className="btn btn-secondary">
                <Settings className="size-4" />
                Edit keywords
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {pageJobs.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  busy={busyId === job.id}
                  onToggleSave={(j) => void patchJob(j, { is_saved: !j.is_saved })}
                  onToggleDismiss={(j) => void patchJob(j, { is_dismissed: !j.is_dismissed })}
                  onToggleApply={(j) => void patchJob(j, { is_applied: !j.is_applied })}
                  onDelete={(j) => void deleteJob(j)}
                />
              ))}
            </div>

            {totalPages > 1 ? (
              <nav className="mt-8 flex flex-wrap items-center justify-center gap-2" aria-label="Job pages">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => goToPage(currentPage - 1)}
                  disabled={currentPage <= 1}
                >
                  <ChevronLeft className="size-4" />
                  Previous
                </button>
                {pageItems(currentPage, totalPages).map((item, index) =>
                  item === "ellipsis" ? (
                    <span key={`ellipsis-${index}`} className="px-1 text-muted" aria-hidden="true">
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      onClick={() => goToPage(item)}
                      aria-current={item === currentPage ? "page" : undefined}
                      className={`inline-flex min-h-9 min-w-10 items-center justify-center rounded-full px-3 font-mono text-[13px] transition-colors ${
                        item === currentPage ? "bg-ink text-paper" : "bg-card text-ink shadow-[var(--shadow-card)] hover:bg-surface"
                      }`}
                    >
                      {item}
                    </button>
                  ),
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => goToPage(currentPage + 1)}
                  disabled={currentPage >= totalPages}
                >
                  Next
                  <ChevronRight className="size-4" />
                </button>
              </nav>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
