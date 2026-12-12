import { NextRequest, NextResponse } from "next/server";
import {
  countJobs,
  countOldSavedJobs,
  deleteExpiredDismissedJobs,
  deleteJob,
  deleteOldSavedJobs,
  getSettings,
  isDemoMode,
  listJobKeywords,
  listJobs,
  setJobFlags,
  type JobFilter,
} from "@/lib/db";
import { getUserFromRequest } from "@/lib/auth";
import { DISMISSED_DELETE_DAYS, SAVED_SUGGEST_DAYS } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TABS = new Set(["all", "saved", "applied", "dismissed"]);

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    if (user.role === "guest") {
      // Guest scan results are temporary browser-session state, never stored.
      return NextResponse.json({
        jobs: [],
        counts: { all: 0, saved: 0, applied: 0, dismissed: 0 },
        keywords: [],
        demo: isDemoMode(),
        user,
        guest: true,
        oldSavedCount: 0,
        savedSuggestDays: SAVED_SUGGEST_DAYS,
        dismissedDeleteDays: DISMISSED_DELETE_DAYS,
        deletedDismissed: 0,
      });
    }
    const params = request.nextUrl.searchParams;
    const tabParam = params.get("tab") ?? "all";
    const tab = (TABS.has(tabParam) ? tabParam : "all") as JobFilter["tab"];
    const keyword = params.get("keyword");
    // Dismissed jobs are permanently deleted once they pass the retention window.
    const deletedDismissed = await deleteExpiredDismissedJobs(user.id);
    const [jobs, counts, oldSavedCount, settings, keywordInfo] = await Promise.all([
      listJobs(user.id, { tab, keyword: keyword || null }),
      countJobs(user.id),
      countOldSavedJobs(user.id),
      getSettings(user.id),
      listJobKeywords(user.id),
    ]);
    // Keyword filter options: the person's current preferred keywords (that
    // have jobs), plus any removed keyword they still have Saved jobs under.
    // Removing a keyword in Settings therefore retires it from the filter
    // without hiding Saved jobs found under it earlier.
    const preferred = new Set(settings.include_keywords.map((k) => k.toLowerCase()));
    const savedKeywords = new Set(keywordInfo.savedKeywords.map((k) => k.toLowerCase()));
    const keywords = keywordInfo.keywords.filter(
      (k) => preferred.has(k.toLowerCase()) || savedKeywords.has(k.toLowerCase()),
    );
    return NextResponse.json({
      jobs,
      counts,
      keywords,
      demo: isDemoMode(),
      user,
      oldSavedCount,
      savedSuggestDays: SAVED_SUGGEST_DAYS,
      dismissedDeleteDays: DISMISSED_DELETE_DAYS,
      deletedDismissed,
    });
  } catch (err) {
    console.error("[/api/jobs GET]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not load jobs." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    if (user.role === "guest") {
      return NextResponse.json(
        { error: "Guest Save/Dismiss changes last only until you refresh." },
        { status: 400 },
      );
    }
    const body = (await request.json()) as {
      id?: unknown;
      is_saved?: unknown;
      is_dismissed?: unknown;
      is_applied?: unknown;
    };
    if (typeof body.id !== "string" || !body.id) {
      return NextResponse.json({ error: "A job id is required." }, { status: 400 });
    }
    const flags: { is_saved?: boolean; is_dismissed?: boolean; is_applied?: boolean } = {};
    if (typeof body.is_saved === "boolean") flags.is_saved = body.is_saved;
    if (typeof body.is_dismissed === "boolean") flags.is_dismissed = body.is_dismissed;
    if (typeof body.is_applied === "boolean") flags.is_applied = body.is_applied;
    if (Object.keys(flags).length === 0) {
      return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
    }
    const job = await setJobFlags(user.id, body.id, flags);
    if (!job) return NextResponse.json({ error: "Job not found." }, { status: 404 });
    return NextResponse.json({ job });
  } catch (err) {
    console.error("[/api/jobs PATCH]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not update the job." },
      { status: 500 },
    );
  }
}

/** Permanent delete: ?id=<jobId> for one job, or ?oldSaved=1 for the 7+ day saved tidy-up. */
export async function DELETE(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    if (user.role === "guest") {
      return NextResponse.json(
        { error: "Guest jobs are temporary and disappear when you refresh." },
        { status: 400 },
      );
    }
    const params = request.nextUrl.searchParams;
    if (params.get("oldSaved") === "1") {
      const deleted = await deleteOldSavedJobs(user.id);
      return NextResponse.json({ deleted, oldSaved: true });
    }
    const id = params.get("id");
    if (!id) return NextResponse.json({ error: "A job id is required." }, { status: 400 });
    const deleted = await deleteJob(user.id, id);
    if (!deleted) return NextResponse.json({ error: "Job not found." }, { status: 404 });
    return NextResponse.json({ deleted: 1, id });
  } catch (err) {
    console.error("[/api/jobs DELETE]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not delete the job." },
      { status: 500 },
    );
  }
}
