import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import {
  applyJobAvailability,
  deleteExpiredDismissedJobs,
  deleteInactiveUsers,
  dismissExcludedJobs,
  getSettings,
  getSuperadmin,
  isDemoMode,
  listJobsNeedingAvailabilityCheck,
  listUsers,
  upsertJobs,
} from "@/lib/db";
import { getUserFromRequest } from "@/lib/auth";
import { checkJobUrls, scrapeKeywords } from "@/lib/scraper";
import { containsAnyKeyword, normalizeKeywords, searchableJobText, textMatchesKeyword } from "@/lib/keywords";
import type { Job, Settings } from "@/lib/types";
import { normalizeResultsPerKeyword } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function cronSecret(): string | undefined {
  return process.env["CRON_" + "SECRET"];
}

function bearerMatches(request: NextRequest): boolean {
  const secret = cronSecret();
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function runScrape(userId: string, overrideSettings?: Partial<Settings>, temporary = false) {
  const started = Date.now();
  const settings: Settings = overrideSettings
    ? {
        include_keywords: normalizeKeywords(overrideSettings.include_keywords),
        exclude_keywords: normalizeKeywords(overrideSettings.exclude_keywords),
        results_per_keyword: normalizeResultsPerKeyword(overrideSettings.results_per_keyword),
        updated_at: overrideSettings.updated_at ?? null,
      }
    : await getSettings(userId);
  const include = settings.include_keywords;
  if (include.length === 0) {
    return NextResponse.json(
      {
        ok: false,
        error: "No preferred keywords configured. Add at least one keyword in Settings first.",
        demo: isDemoMode(),
      },
      { status: 400 },
    );
  }

  const { jobs, engine, perKeyword } = await scrapeKeywords(include, settings.results_per_keyword);

  let excludedCount = 0;
  let offTargetCount = 0;
  const seen = new Set<string>();
  const kept = [];
  for (const job of jobs) {
    if (seen.has(job.job_url)) continue;
    seen.add(job.job_url);
    const text = searchableJobText(job);
    // Drop anything that mentions an excluded keyword (case-insensitive).
    if (containsAnyKeyword(text, settings.exclude_keywords)) {
      excludedCount++;
      continue;
    }
    // OnlineJobs.ph search is fuzzy — keep only jobs that actually mention the keyword.
    if (
      !textMatchesKeyword(text, job.matched_keyword) &&
      !textMatchesKeyword(job.job_url.replace(/-/g, " "), job.matched_keyword)
    ) {
      offTargetCount++;
      continue;
    }
    kept.push({
      job_url: job.job_url,
      title: job.title,
      salary: job.salary,
      employment_type: job.employment_type,
      description_snippet: job.description_snippet,
      matched_keyword: job.matched_keyword,
    });
  }

  // Every candidate gets its posting opened once before it can be shown: a
  // job OnlineJobs.ph says is closed ("This job has been closed." / 404 / 410)
  // never lands in the list. Inconclusive checks are kept (never delete on a
  // network hiccup).
  const availability = await checkJobUrls(kept.map((job) => job.job_url));
  const closedUrls = new Set(
    availability.filter((r) => r.status === "closed").map((r) => r.job_url),
  );
  const openKept = kept.filter((job) => !closedUrls.has(job.job_url));
  const closedFound = kept.length - openKept.length;

  if (temporary) {
    const now = Date.now();
    const tempJobs: Job[] = openKept.map((job, index) => ({
      ...job,
      id: `guest-${index}-${Buffer.from(job.job_url).toString("base64url").slice(0, 18)}`,
      is_saved: false,
      is_dismissed: false,
      is_applied: false,
      is_closed: false,
      created_at: new Date(now - index * 1000).toISOString(),
      saved_at: null,
      dismissed_at: null,
      applied_at: null,
      closed_at: null,
    }));
    return NextResponse.json({
      ok: true,
      engine,
      demo: isDemoMode(),
      keywords: include,
      resultsPerKeyword: settings.results_per_keyword,
      perKeyword,
      scanned: jobs.length,
      kept: openKept.length,
      inserted: tempJobs.length,
      jobs: tempJobs,
      temporary: true,
      filtered: { excluded: excludedCount, offTarget: offTargetCount, excludedExisting: 0, closed: closedFound },
      durationMs: Date.now() - started,
    });
  }

  const inserted = await upsertJobs(userId, openKept);

  // Candidates the scan just proved closed: flag/remove any stored copies.
  let closedMarked = 0;
  let closedRemoved = closedFound;
  if (availability.length > 0) {
    const applied = await applyJobAvailability(userId, availability);
    closedMarked = applied.markedClosed;
    closedRemoved = applied.removedClosed;
  }

  // Jobs stored before a keyword was excluded are cleaned up here too.
  const excludedExisting = await dismissExcludedJobs(userId, settings.exclude_keywords);
  // And dismissed jobs past the 7-day retention are permanently deleted.
  const deletedDismissed = await deleteExpiredDismissedJobs(userId);

  // Sweep already-stored jobs too: ones that closed since they were saved are
  // removed (or badged Closed when Saved/Applied), and re-opened ones return.
  let sweep = { markedClosed: 0, removedClosed: 0, markedOpen: 0 };
  try {
    const stored = await listJobsNeedingAvailabilityCheck(userId);
    if (stored.length > 0) {
      const storedResults = await checkJobUrls(stored.map((job) => job.job_url));
      sweep = await applyJobAvailability(userId, storedResults);
    }
  } catch (err) {
    console.warn("[/api/scrape] closed-job sweep failed:", err);
  }

  return NextResponse.json({
    ok: true,
    engine,
    demo: isDemoMode(),
    keywords: include,
    resultsPerKeyword: settings.results_per_keyword,
    perKeyword,
    scanned: jobs.length,
    kept: openKept.length,
    inserted,
    deletedDismissed,
    closed: {
      filtered: closedFound,
      marked: closedMarked + sweep.markedClosed,
      removed: closedRemoved + sweep.removedClosed,
      reopened: sweep.markedOpen,
    },
    filtered: { excluded: excludedCount, offTarget: offTargetCount, excludedExisting, closed: closedFound },
    durationMs: Date.now() - started,
  });
}

function errorResponse(err: unknown) {
  console.error("[/api/scrape]", err);
  return NextResponse.json(
    { ok: false, error: err instanceof Error ? err.message : "Scan failed. Please try again." },
    { status: 500 },
  );
}

/** Scan Now button. Scans for the signed-in person's own keywords. */
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  try {
    if (user.role === "guest") {
      // Guest keywords are cached only in the browser, so the client sends
      // them with the scan. Results return to the page and are not stored.
      const body = (await request.json().catch(() => ({}))) as Partial<Settings>;
      return await runScrape(user.id, body, true);
    }
    return await runScrape(user.id);
  } catch (err) {
    return errorResponse(err);
  }
}

/** Vercel Cron entry point. Requires the cron Authorization header. */
export async function GET(request: NextRequest) {
  if (!cronSecret()) {
    return NextResponse.json(
      { ok: false, error: "CRON_SECRET is not configured on the server." },
      { status: 500 },
    );
  }
  if (!bearerMatches(request)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    await deleteInactiveUsers();
    // Everyone's expired dismissed jobs are cleaned up on the daily run too.
    await deleteExpiredDismissedJobs();
    // Daily closed-job sweep for every member (the superadmin's list is also
    // swept inside runScrape below).
    try {
      const users = await listUsers();
      for (const member of users) {
        if (member.role === "guest") continue;
        const stored = await listJobsNeedingAvailabilityCheck(member.id);
        if (stored.length === 0) continue;
        const results = await checkJobUrls(stored.map((job) => job.job_url));
        await applyJobAvailability(member.id, results);
      }
    } catch (err) {
      console.warn("[/api/scrape cron] closed-job sweep failed:", err);
    }
    // The daily cron keeps the superadmin's list fresh (legacy behaviour).
    const admin = await getSuperadmin();
    if (!admin) {
      return NextResponse.json({ ok: false, error: "No superadmin account exists yet." }, { status: 500 });
    }
    return await runScrape(admin.id);
  } catch (err) {
    return errorResponse(err);
  }
}
