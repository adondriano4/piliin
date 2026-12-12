# Piliin — OnlineJobs.ph Job Radar

Piliin is a quiet job radar for [OnlineJobs.ph](https://www.onlinejobs.ph). It scans the site for **your** preferred keywords, drops any listing that mentions your excluded keywords, and keeps the matches in one newest-first list with a direct **“Apply on OnlineJobs.ph”** button on every card.

Matching is **pure keyword matching — no LLM or AI API anywhere**. A scan also runs automatically every day via Vercel Cron, so fresh jobs are waiting each morning.

Built with Next.js (App Router) + TypeScript + Tailwind CSS, a `puppeteer-core` + `@sparticuz/chromium-min` scraper sized for Vercel serverless, and Supabase Postgres for storage.

---

## Features

- **Dashboard (`/`)** — job cards (title, matched-keyword badge, salary, employment type, description snippet, “Apply on OnlineJobs.ph” in a new tab), sorted newest first
- **Filter tabs** — All / Saved / Applied / Dismissed, plus a keyword filter dropdown. The filter lists your current Preferred Keywords, plus any removed keyword you still have Saved jobs under (so those stay reachable); removing a keyword from Preferred otherwise retires it from the filter. Lists are paged **12 jobs at a time** with Previous/Next + page numbers, so even 150+ jobs never become endless scrolling; changing pages smooth-scrolls back to the top of the list
- **Save / Applied / Dismiss** on every card. Applied is your application tracker: marked jobs move out of All into the Applied tab (a job can stay both Saved and Applied). Dismissed jobs move to their own tab and can be restored within 7 days — after that they are permanently deleted. Saved and dismissed cards also get a **Delete permanently** button, and when saved jobs have been sitting for 7+ days the Saved tab shows a tidy-up banner offering to delete them all at once
- **Suggestions** — personal accounts get a Suggestions section in Settings with a **Send to Admin** button (one active message per person; sending again replaces it). In the superadmin's User Management, senders with unread messages float to the top of Approved users and glow until read, and each message can be deleted after reading
- **Donate** — personal accounts also get a "Treat me a coffee" section in Settings: **Donate** opens the maker's InstaPay (QR Ph) code (regenerated in-browser from the QR payload), with an optional note that lands in the same admin inbox marked ☕ **Tip**, followed by a Thank You popup. The footer credits the maker, **Andrian Dabu**
- **Closed-job cleanup** — every scan opens each candidate posting before it is stored, and a sweep re-checks already-stored jobs (daily on cron): postings OnlineJobs.ph reports as closed (`This job has been closed.` / `Job Unavailable` / 404 / 410) are removed — unless you Saved or Applied to them, in which case they stay put with a **Closed** badge. Inconclusive checks never remove a job
- **Push notifications (superadmin)** — Settings has a **Notifications** section: enable once per device and new invite requests, suggestions, and tip notes arrive as real Web Push notifications, even when Piliin is closed (iPhone needs Piliin added to the Home Screen first)
- **Scan Now** button — runs `/api/scrape`, shows a spinner, then refreshes the list with a summary of what was found, kept, and filtered out
- **Settings (`/settings`)** — add/remove **Preferred Keywords** (e.g. `nextjs`, `bookkeeper`) and **Excluded Keywords** (e.g. `commission`, `unpaid`) as tag chips, plus choose **Results per keyword** (1–25, default 15) — one limit that applies to every preferred keyword, saved to the database
- **Guest mode (`000000`)** — a shared try-it account: keywords are cached only in the browser, scans run live, and results disappear on refresh
- **Invite requests + User Management** — Guests request a personal exactly-6-digit code; the superadmin approves/rejects requests in Settings, sees last activity, and member accounts inactive for 60 days are auto-deleted
- **Dark mode** — sun/moon toggle in the header; follows your OS preference on first visit, then remembers your choice (`piliin-theme` in localStorage, applied before first paint so there's no flash)
- **Daily cron** — Vercel Cron calls `GET /api/scrape` at `0 8 * * *` (08:00 UTC), secured with a Bearer token

## How a scan works

1. Keywords are read from the `settings` table in Supabase.
2. For each preferred keyword, headless Chromium (via `@sparticuz/chromium-min`) opens `https://www.onlinejobs.ph/jobseekers/jobsearch?jobkeyword=<keyword>` and extracts the **newest listings up to the person's Results per keyword setting** (1–25, default 15): title, job URL (`https://www.onlinejobs.ph/jobseekers/job/…`), salary, employment type, and description snippet. The results page is server-rendered, so `domcontentloaded` is enough.
3. A job is **dropped** if its title or description contains any excluded keyword (case-insensitive).
4. Because OnlineJobs.ph search is fuzzy, a job is also only kept if it actually mentions the keyword it matched (`nextjs` also matches “Next.js” / “Next JS”).
5. Each candidate's posting is opened and checked: a closed/unavailable posting (site banner or 404/410) is dropped before it is ever stored, and stored jobs get the same sweep — unflagged closed jobs are deleted, Saved/Applied ones keep a **Closed** badge, and re-opened postings come back.
6. Jobs are **upserted by `job_url`** — duplicates are ignored, and your Save/Dismiss choices are never overwritten.

> Local fallback: if Chromium cannot start (for example, no browser binary on your machine), the scraper fetches the same server-rendered page over HTTP and parses it with the same rules. The scan response reports which `engine` ran (`chromium` or `http-fallback`).

---

## Tech stack

| Piece | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router) + TypeScript |
| Styling | Tailwind CSS 4, IBM Plex Sans/Mono |
| Scraper | `puppeteer-core` + `@sparticuz/chromium-min` (binary fetched at runtime, so the bundle stays far under Vercel's 250 MB limit) |
| Database | Supabase Postgres via `@supabase/supabase-js` (PostgREST, service-role key server-only) |
| Hosting | Vercel (serverless functions + Vercel Cron) |

Key files:

```
app/
  page.tsx                 Dashboard (/)
  settings/page.tsx        Settings (/settings)
  api/scrape/route.ts      POST = Scan Now · GET = Vercel Cron (Bearer CRON_SECRET)
  api/jobs/route.ts        GET list/filter · PATCH save/dismiss · DELETE one job or old saved jobs
  api/settings/route.ts    GET/PUT keywords (Guest is cache-only)
  api/invite-requests/     Guest code availability check + request submission/status
  api/user-management/     Superadmin requests, approvals, activity, deletion
  api/push/route.ts        Superadmin Web Push subscribe/unsubscribe per device
components/                Dashboard, JobCard, SettingsManager, GuestInviteRequest, UserManagement, SiteHeader
lib/
  scraper.ts               Puppeteer + chromium-min scraper (HTTP fallback parser included)
  push.ts                  Web Push sender (VAPID) for invite/suggestion/tip alerts
  db.ts                    Supabase data layer (demo fallback when unconfigured)
  keywords.ts              Keyword normalization + loose matching
schema.sql                 Supabase Postgres schema (run once in the SQL editor / migration)
vercel.json                Daily cron + 60s scrape function config
```

---

## Environment variables

Copy `.env.example` to `.env.local` for local development, and set the same variables in Vercel (Project → Settings → Environment Variables):

| Variable | Required | What it is |
| --- | --- | --- |
| `SUPABASE_URL` | For persistence | Your Supabase project URL, e.g. `https://<project-ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | For persistence | Supabase service-role (or secret) key. **Server-only — never expose it client-side.** It bypasses RLS, which is why the tables keep RLS on with no public policies. (`SUPABASE_SECRET_KEY` is also accepted as a fallback name.) |
| `CRON_SECRET` | For cron | Any long random string. Vercel Cron automatically sends it as `Authorization: Bearer <CRON_SECRET>` to `GET /api/scrape`; the endpoint rejects anything else. |
| `CHROMIUM_REMOTE_EXEC_PATH` | On Vercel | `@sparticuz/chromium-min` ships **without** the browser binary. Point this at the official pack tarball: `https://github.com/Sparticuz/chromium/releases/download/v153.0.0/chromium-v153.0.0-pack.x64.tar` |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | For push | Web Push keys (generate with `node -e "console.log(require('web-push').generateVAPIDKeys())"`). Public key is browser-safe; private key is server-only. `VAPID_SUBJECT` defaults to a `mailto:` contact. |
| `CHROMIUM_LOCAL_EXEC_PATH` | Local only (optional) | Path to a local Chrome/Chromium for development, e.g. `/usr/bin/google-chrome`. Takes precedence when set. |

**Demo mode:** with no Supabase env vars, Piliin runs on seeded in-memory demo data so you can preview the UI immediately. A banner says so, and nothing persists. Connect Supabase to make it real.

---

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY etc. — or skip and use demo mode
npm run dev                  # http://localhost:3000
```

Then open **Settings**, add your keywords, and press **Scan Now**.

Useful checks:

```bash
npm run typecheck
npm run build
# Cron endpoint (replace with your CRON_SECRET):
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/scrape
```

---

## Deploy to Vercel (step by step)

### 1. Create the Supabase database (2 minutes)

1. Go to [supabase.com](https://supabase.com) and create a project (pick a region near you).
2. Open the SQL Editor and run `schema.sql` — this creates the `users`, `settings`, `jobs`, and `invite_requests` tables (RLS on, no public policies), seeds a placeholder superadmin (invite code `111111` — **change it immediately** in the Table Editor to your own private code) and the shared Guest account, and tracks each user's last activity. If a settings row is ever missing, the app re-seeds it on first use.
3. From Project Settings → API, note your project URL (`SUPABASE_URL`) and the service-role key (`SUPABASE_SERVICE_ROLE_KEY`). Keep the service-role key server-only.

### 2. Import the project into Vercel

- **From Git (recommended):** push this folder to GitHub/GitLab/Bitbucket, then in Vercel choose **Add New → Project → Import** and select the repo. Framework preset: **Next.js** (auto-detected).
- **From the CLI:** run `npx vercel` in this folder and follow the prompts, then `npx vercel --prod` for production.

### 3. Set environment variables

In Vercel → Project → **Settings → Environment Variables**, add for **Production** (and Preview if you want it):

- `SUPABASE_URL` — your Supabase project URL from step 1
- `SUPABASE_SERVICE_ROLE_KEY` — your Supabase service-role key from step 1 (server-only)
- `CRON_SECRET` — a long random string, e.g. the output of `openssl rand -hex 32`
- `CHROMIUM_REMOTE_EXEC_PATH` — `https://github.com/Sparticuz/chromium/releases/download/v153.0.0/chromium-v153.0.0-pack.x64.tar`
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` — Web Push keys so the superadmin can enable per-device notifications in Settings

### 4. Deploy

Redeploy (Deployments → ⋯ → Redeploy) so the new variables apply. `vercel.json` already declares:

- the daily cron `0 8 * * *` → `/api/scrape` (valid on the Hobby plan), and
- a 60-second, 1024 MB function for the scrape route — enough for a Chromium cold start plus a few keyword searches.

### 5. Verify

1. Open your deployment URL → **Settings** → set your keywords → **Save keywords**.
2. Back on the dashboard, press **Scan Now**. You should see real OnlineJobs.ph listings with working Apply links.
3. Test the cron path manually:

   ```bash
   curl -H "Authorization: Bearer <your CRON_SECRET>" https://<your-app>.vercel.app/api/scrape
   ```

   Expect JSON like `{"ok":true,"engine":"chromium","scanned":30,"kept":23,"inserted":22,...}`. Without the header (or with a wrong one) you should get `401`.

That's it — the cron will keep the list fresh every day at 08:00 UTC.

---

## Live deployment (already on Vercel)

This project is already deployed: **https://piliin.vercel.app** (Vercel project `piliin`, Hobby plan).

Current state of that deployment:

- ✅ App, dashboard, settings, and `/api/scrape` all work — scans run on real headless Chromium (`engine: "chromium"`, verified live).
- ✅ **Invite-code multi-user + PWA are live:** sign-in by numbers-only invite code, per-person keywords/scans/Saved/Dismissed, superadmin-only invite management in Settings, installable PWA with an Install option in Settings (verified live against Supabase).
- ✅ **Supabase is connected and persistence is verified end-to-end (2026-11-24):** `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` are set on the Vercel project, `/api/jobs` and `/api/settings` return `demo: false`, a live Scan Now inserted 23 real jobs into Supabase, and Save/Dismiss were verified against the live API (then restored). The database is Supabase project `piliin` (ref `gdtyjxbmdhyjjjlatjjs`, `us-east-1`); tables `public.users` / `public.settings` / `public.jobs` have RLS enabled with no public policies, so only the server-side service-role key can read/write them.
- ✅ `CHROMIUM_REMOTE_EXEC_PATH` and a generated `CRON_SECRET` are set in the project's environment variables (Production/Preview/Development). The cron endpoint itself was verified live: no/wrong token → `401`, correct token → `200`.
- ⚠️ **Daily cron schedule** registers only when `vercel.json` reaches Vercel intact — i.e. via a Git-connected deployment or `npx vercel --prod` from this folder. The publishes so far used Vercel's file-upload API through a connector that alters raw JSON file contents, so the schedule could not be attached there; the endpoint it calls is live and token-verified. Until then, use **Scan Now** (or call the cron endpoint with the Bearer token) to refresh jobs.

> **About `setup.mjs`:** the connector used for the publishes converts JSON-looking file contents into objects, which broke `package.json`, `tsconfig.json`, and `vercel.json`. `setup.mjs` rewrites those three files from JS objects during install (the project’s Install Command is `node setup.mjs && npm install` and Build Command `next build`). The script is in this repo and is a harmless overwrite on normal Git/CLI deployments, where the real files already exist. If you connect Git to the existing `piliin` project, everything keeps working as-is; on a fresh Git import elsewhere you can delete `setup.mjs` and clear those two command overrides.

Next step (optional): connect Git (or run `npx vercel --prod` from this folder) once so the daily cron schedule in `vercel.json` registers. Everything else is live: open the app → Settings → set your keywords → **Scan Now**.

---

## Sharing with friends (invite codes) & installing the app

Piliin is multi-user, but there are **no passwords**:

- Everyone signs in at `/login` with a **6-box PIN-style invite code**. Digits are masked, and entering the last digit signs in automatically. That device then stays signed in for 30 days (signed, httpOnly cookie).
- **Guest mode:** anyone can enter `000000` to try Piliin as the shared Guest. Guest keywords are stored only in that browser's local cache, scans use those cached keywords, and scan results are temporary (a refresh clears them). Nothing about Guest settings/results is saved to Supabase.
- **Requesting a personal code:** in Guest Settings, **Request your own invite code** checks a wanted exactly-6-number code before sending it — taken/reserved/pending codes are rejected immediately, and the server checks again on submit. The request stays pending until the superadmin reviews it. Guests can later use **Check request status** in the same Settings section and enter only the 6-number code they requested to see whether it is pending, approved, or not approved — useful on another phone/browser where the original request isn't remembered locally.
- **Superadmin User Management:** Settings shows direct invite creation, pending Guest requests with **Approve / Reject**, approved users with their code, **last activity**, inactive days, and the 60-day auto-delete date. Loading User Management (and the cron endpoint, when cron is registered) deletes member accounts inactive for **60 days**. Superadmin and Guest are never auto-deleted.
- Each approved person gets a **fully personal account**: their own preferred/excluded keywords, their own scans, and their own Saved/Dismissed lists. Their dashboard greets them with **“Welcome {name}”**; the superadmin keeps the original headline. Anyone with a personal account can change their own name in **Settings → Your name**.
- New personal accounts start with an empty preferred-keyword list (plus the sensible default excludes `commission, unpaid`) — friends add their own keywords in Settings before their first scan.

**Mobile & PWA:** the layout is responsive down to small phones, and Piliin ships a web app manifest + service worker (icons are rendered at runtime by `lib/icon-png.ts`, mirroring `app/icon.svg`). **Settings → Install Piliin** shows an **Install app** button: on Android/desktop Chrome it triggers the native install prompt; on iPhone it explains the Share → “Add to Home Screen” steps. Once installed, Piliin opens full-screen from the home screen; the service worker caches only the app shell/icons (never job data), so lists are always fresh when online.

Note: the daily Vercel Cron scan refreshes the **superadmin's** list; invited friends press **Scan Now** for their own keywords whenever they like.

## Notes & limits

- **Scraping courtesy:** scans are small (at most 25 listings per keyword, per the person's Results per keyword setting) and user-triggered or once daily. Job content belongs to its posters; Piliin only links back to OnlineJobs.ph.
- **Cold starts:** the first scan on a fresh Vercel instance downloads the ~70 MB Chromium pack to `/tmp`; later warm invocations reuse it. Expect the first scan to take longer.
- **Free tiers:** keep preferred keywords modest (each keyword is one page load) to stay comfortably inside Hobby function limits.
- Listings open in a new tab (`target="_blank"`) so your shortlist stays put.
