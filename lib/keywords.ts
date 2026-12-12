/** Normalize a keyword list: trim, collapse spaces, drop empties, dedupe case-insensitively. */
export function normalizeKeywords(input: unknown, max = 30): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== "string") continue;
    const kw = raw.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!kw) continue;
    const key = kw.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(kw);
    if (out.length >= max) break;
  }
  return out;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * Loose keyword match that treats "nextjs", "next.js" and "Next JS" as the same term.
 * OnlineJobs.ph search is fuzzy, so results are re-checked locally before they are kept.
 */
export function textMatchesKeyword(text: string, keyword: string): boolean {
  const hay = text.toLowerCase();
  const needle = keyword.toLowerCase().trim();
  if (!needle) return false;
  if (hay.includes(needle)) return true;
  const sqHay = squash(hay);
  const sqNeedle = squash(needle);
  return sqNeedle.length > 2 && sqHay.includes(sqNeedle);
}

/**
 * Everything exclusion (and matching) is allowed to look at for a job:
 * title, snippet, salary, employment type and the URL slug. The employment
 * type matters — "part-time" often appears only there, never in the title.
 */
export function searchableJobText(job: {
  title: string;
  description_snippet?: string | null;
  salary?: string | null;
  employment_type?: string | null;
  job_url: string;
}): string {
  return [
    job.title,
    job.description_snippet ?? "",
    job.salary ?? "",
    job.employment_type ?? "",
    job.job_url.replace(/-/g, " "),
  ].join("\n");
}

export function containsAnyKeyword(text: string, keywords: string[]): string | null {
  for (const kw of keywords) {
    if (textMatchesKeyword(text, kw)) return kw;
  }
  return null;
}
