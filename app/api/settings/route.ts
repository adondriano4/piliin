import { NextRequest, NextResponse } from "next/server";
import { DEMO_SETTINGS, dismissExcludedJobs, getSettings, isDemoMode, updateSettings } from "@/lib/db";
import { getUserFromRequest } from "@/lib/auth";
import { normalizeKeywords } from "@/lib/keywords";
import type { Settings } from "@/lib/types";
import { RESULTS_PER_KEYWORD_DEFAULT, normalizeResultsPerKeyword } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function guestSettings(): Settings {
  return {
    include_keywords: [],
    exclude_keywords: [...DEMO_SETTINGS.exclude_keywords],
    results_per_keyword: RESULTS_PER_KEYWORD_DEFAULT,
    updated_at: null,
  };
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    if (user.role === "guest") {
      // Guest settings live in the browser cache (localStorage). The server
      // only hands back defaults and never stores a Guest settings row.
      return NextResponse.json({ settings: guestSettings(), demo: isDemoMode(), cacheOnly: true, guest: true });
    }
    const settings = await getSettings(user.id);
    return NextResponse.json({ settings, demo: isDemoMode() });
  } catch (err) {
    console.error("[/api/settings GET]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not load settings." },
      { status: 500 },
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      include_keywords?: unknown;
      exclude_keywords?: unknown;
      results_per_keyword?: unknown;
    };
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    if (user.role === "guest") {
      const settings: Settings = {
        include_keywords: normalizeKeywords(body.include_keywords),
        exclude_keywords: normalizeKeywords(body.exclude_keywords),
        results_per_keyword: normalizeResultsPerKeyword(body.results_per_keyword),
        updated_at: new Date().toISOString(),
      };
      return NextResponse.json({ settings, demo: isDemoMode(), cacheOnly: true, guest: true, excludedDismissed: 0 });
    }
    const settings = await updateSettings(user.id, {
      include_keywords: body.include_keywords,
      exclude_keywords: body.exclude_keywords,
      results_per_keyword: body.results_per_keyword,
    });
    // Newly excluded keywords apply to jobs already in the list, not just
    // future scans. Dismissed (reversible), never deleted.
    const excludedDismissed = await dismissExcludedJobs(user.id, settings.exclude_keywords);
    return NextResponse.json({ settings, demo: isDemoMode(), excludedDismissed });
  } catch (err) {
    console.error("[/api/settings PUT]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not save settings." },
      { status: 500 },
    );
  }
}
