import puppeteer, { type Browser, type Page } from "puppeteer-core";
import chromium from "@sparticuz/chromium-min";
import type { JobAvailabilityResult, ScrapedJob } from "./types";
import { RESULTS_PER_KEYWORD_DEFAULT, RESULTS_PER_KEYWORD_MAX, normalizeResultsPerKeyword } from "./types";

/**
 * OnlineJobs.ph scraper.
 *
 * Primary engine: puppeteer-core driving @sparticuz/chromium-min. The -min
 * package ships no binary, so on Vercel the Chromium pack is downloaded at
 * runtime from CHROMIUM_REMOTE_EXEC_PATH (see .env.example). For local dev
 * you can instead point CHROMIUM_LOCAL_EXEC_PATH at a system Chrome.
 *
 * Fallback engine: the search results are server-rendered, so if the browser
 * cannot start (e.g. no Chromium available in a sandbox) the same page is
 * fetched over HTTP and parsed with the same field rules.
 */

const SEARCH_URL = "https://www.onlinejobs.ph/jobseekers/jobsearch";
const ORIGIN = "https://www.onlinejobs.ph";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
export const DEFAULT_JOBS_PER_KEYWORD = RESULTS_PER_KEYWORD_DEFAULT;
export const MAX_JOBS_PER_KEYWORD = RESULTS_PER_KEYWORD_MAX;

type RawJob = Omit<ScrapedJob, "matched_keyword">;

const clean = (s: string | null | undefined) =>
  (s ?? "").replace(/\s+/g, " ").trim() || null;

/** Runs inside the page. Mirrors parseSearchHtml() below — keep the two in sync. */
function extractJobsInPage(): RawJob[] {
  const origin = window.location.origin;
  const seen = new Set<string>();
  const out: RawJob[] = [];
  // Note: the search markup nests an inner "See More" anchor inside the card
  // anchor, so browsers split the outer anchor and the card div ends up with
  // no anchor ancestor. The job URL therefore comes from the in-card link
  // (falling back to a wrapping anchor when one survives parsing).
  const cards = document.querySelectorAll("div.jobpost-cat-box");
  cards.forEach((card) => {
    const wrapping = card.closest('a[href^="/jobseekers/job/"]');
    const inner = card.querySelector<HTMLAnchorElement>('a[href^="/jobseekers/job/"]');
    const href = wrapping?.getAttribute("href") ?? inner?.getAttribute("href") ?? "";
    if (!href || seen.has(href)) return;
    seen.add(href);

    const heading = card.querySelector("h4");
    const badge = heading?.querySelector("span.badge");
    const employment = badge?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    const title = (heading?.textContent ?? "")
      .replace(badge?.textContent ?? "", "")
      .replace(/\s+/g, " ")
      .trim();
    if (!title) return;

    const salaryEl = card.querySelector("dl dd.col");
    const salary = salaryEl?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    const descEl = card.querySelector("div.desc");
    const snippet = (descEl?.textContent ?? "")
      .replace(/See More\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
    const posted = card.querySelector("p[data-temp]")?.getAttribute("data-temp") ?? null;

    out.push({
      job_url: `${origin}${href}`,
      title,
      salary: salary || null,
      employment_type: employment || null,
      description_snippet: snippet ? snippet.slice(0, 420) : null,
      posted_at: posted,
    });
  });
  return out;
}

const decodeEntities = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");

const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, " "));

/** HTTP fallback parser for the server-rendered search page. */
export function parseSearchHtml(html: string): RawJob[] {
  const out: RawJob[] = [];
  const seen = new Set<string>();
  const cardRe =
    /<a href="(\/jobseekers\/job\/[^"]+)"[^>]*>\s*<div[^>]*class="jobpost-cat-box[\s\S]*?(?=<a href="\/jobseekers\/job\/|<\/main|<footer|$)/g;
  let match: RegExpExecArray | null;
  while ((match = cardRe.exec(html)) !== null) {
    const href = match[1];
    if (seen.has(href)) continue;
    seen.add(href);
    const block = match[0];

    const heading = /<h4[^>]*>([\s\S]*?)<\/h4>/.exec(block)?.[1] ?? "";
    const badge = /<span class="badge[^"]*"[^>]*>([\s\S]*?)<\/span>/.exec(heading)?.[1] ?? "";
    const employment = clean(stripTags(badge));
    const title = clean(stripTags(heading.replace(/<span class="badge[\s\S]*?<\/span>/, "")));
    if (!title) continue;

    const salaryBlock = /<dd class="col">([\s\S]*?)<\/dd>/.exec(block)?.[1] ?? "";
    const salary = clean(stripTags(salaryBlock));
    const descBlock = /<div class="desc[^"]*">([\s\S]*?)(?:<a href="\/jobseekers\/job\/|<\/div>|$)/.exec(block)?.[1] ?? "";
    const snippet = clean(stripTags(descBlock).replace(/See More\s*$/i, ""));
    const posted = /data-temp="([^"]+)"/.exec(block)?.[1] ?? null;

    out.push({
      job_url: `${ORIGIN}${href}`,
      title,
      salary,
      employment_type: employment,
      description_snippet: snippet ? snippet.slice(0, 420) : null,
      posted_at: posted,
    });
  }
  return out;
}

async function launchBrowser(): Promise<Browser> {
  const localPath =
    process.env.CHROMIUM_LOCAL_EXEC_PATH || process.env.PUPPETEER_EXECUTABLE_PATH;
  if (localPath) {
    return puppeteer.launch({
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
      executablePath: localPath,
      headless: true,
    });
  }

  chromium.setGraphicsMode = false;
  const remote = process.env.CHROMIUM_REMOTE_EXEC_PATH;
  const executablePath = remote
    ? await chromium.executablePath(remote)
    : await chromium.executablePath();
  return puppeteer.launch({
    args: await puppeteer.defaultArgs({ args: chromium.args, headless: "shell" }),
    defaultViewport: { width: 1280, height: 900 },
    executablePath,
    headless: "shell",
  });
}

async function scrapeKeywordWithBrowser(browser: Browser, keyword: string): Promise<RawJob[]> {
  const page: Page = await browser.newPage();
  try {
    await page.setUserAgent(USER_AGENT);
    const url = `${SEARCH_URL}?jobkeyword=${encodeURIComponent(keyword)}&isFromJobsearchForm=1`;
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await page.waitForSelector("div.jobpost-cat-box", { timeout: 15_000 }).catch(() => null);
    return await page.evaluate(extractJobsInPage);
  } finally {
    await page.close().catch(() => undefined);
  }
}

async function scrapeKeywordWithFetch(keyword: string): Promise<RawJob[]> {
  const url = `${SEARCH_URL}?jobkeyword=${encodeURIComponent(keyword)}&isFromJobsearchForm=1`;
  const res = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "text/html" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`OnlineJobs.ph returned HTTP ${res.status}`);
  return parseSearchHtml(await res.text());
}

/* ------------------------------------------------------------------ */
/* Closed-job detection                                                */
/*                                                                     */
/* Search results keep listing postings that have since closed, and    */
/* stored jobs close over time. Opening the posting tells the truth:   */
/* OnlineJobs.ph answers 404/410 for gone jobs, and live-but-closed    */
/* postings carry a "This job has been closed." / "Job Unavailable"    */
/* banner. Anything inconclusive (403, timeout, network error) is      */
/* "unknown" and never removes a job.                                  */
/* ------------------------------------------------------------------ */

const CLOSED_PAGE_PATTERNS = [
  /this job has been closed\.?/i,
  /\bjob unavailable\b/i,
  /this job is no longer available/i,
  /this job posting (?:has been )?closed/i,
];

/** Visible-text view of a job page (scripts/styles stripped) for banner matching. */
export function jobPageVisibleText(html: string): string {
  return stripTags(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " "),
  );
}

/** True when a fetched job page definitively says the posting is gone. */
export function jobPageLooksClosed(html: string, status: number): boolean {
  if (status === 404 || status === 410) return true;
  if (status < 200 || status >= 300) return false;
  const text = jobPageVisibleText(html);
  return CLOSED_PAGE_PATTERNS.some((pattern) => pattern.test(text));
}

async function checkOneJobUrl(job_url: string): Promise<JobAvailabilityResult> {
  try {
    const res = await fetch(job_url, {
      headers: { "user-agent": USER_AGENT, accept: "text/html" },
      signal: AbortSignal.timeout(10_000),
      redirect: "follow",
    });
    if (res.status === 404 || res.status === 410) return { job_url, status: "closed" };
    if (!res.ok) return { job_url, status: "unknown" };
    const html = await res.text();
    return { job_url, status: jobPageLooksClosed(html, res.status) ? "closed" : "open" };
  } catch {
    return { job_url, status: "unknown" };
  }
}

/** Check many job URLs with a small worker pool so scans stay fast. */
export async function checkJobUrls(
  urls: string[],
  concurrency = 6,
): Promise<JobAvailabilityResult[]> {
  const unique = [...new Set(urls)];
  const results: JobAvailabilityResult[] = [];
  let index = 0;
  async function worker() {
    while (index < unique.length) {
      const url = unique[index++];
      results.push(await checkOneJobUrl(url));
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, () => worker()));
  return results;
}

export type ScrapeOutcome = {
  jobs: ScrapedJob[];
  engine: "chromium" | "http-fallback";
  perKeyword: Record<string, number>;
};

/** Scrape every keyword, newest first, capped at the caller's per-keyword limit (1–25). */
export async function scrapeKeywords(
  keywords: string[],
  resultsPerKeyword: unknown = DEFAULT_JOBS_PER_KEYWORD,
): Promise<ScrapeOutcome> {
  const limit = normalizeResultsPerKeyword(resultsPerKeyword);
  const perKeyword: Record<string, number> = {};
  const collected: ScrapedJob[] = [];
  let engine: ScrapeOutcome["engine"] = "chromium";
  let browser: Browser | null = null;

  try {
    browser = await launchBrowser();
  } catch (err) {
    console.error("[scrape] Chromium launch failed, using HTTP fallback:", err);
    engine = "http-fallback";
  }

  try {
    for (const keyword of keywords) {
      let raw: RawJob[] = [];
      if (browser) {
        try {
          raw = await scrapeKeywordWithBrowser(browser, keyword);
        } catch (err) {
          console.error(`[scrape] Browser scrape failed for "${keyword}", using HTTP fallback:`, err);
          engine = "http-fallback";
          raw = await scrapeKeywordWithFetch(keyword);
        }
      } else {
        raw = await scrapeKeywordWithFetch(keyword);
      }
      const jobs = raw.slice(0, limit).map((job) => ({ ...job, matched_keyword: keyword }));
      perKeyword[keyword] = jobs.length;
      collected.push(...jobs);
    }
  } finally {
    if (browser) await browser.close().catch(() => undefined);
  }

  // Newest first when the site gave us a posted timestamp.
  collected.sort((a, b) => {
    const ta = a.posted_at ? +new Date(a.posted_at.replace(" ", "T")) : 0;
    const tb = b.posted_at ? +new Date(b.posted_at.replace(" ", "T")) : 0;
    return tb - ta;
  });

  return { jobs: collected, engine, perKeyword };
}
