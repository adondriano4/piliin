-- PILIIN schema for Supabase Postgres (multi-user, invite-code sign-in)
-- Run this once in the Supabase SQL editor (or as a Supabase migration) before using the app with Supabase.
-- People: each person signs in with a numbers-only invite code (no passwords).
-- Jobs and settings are fully personal per person.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  invite_code text NOT NULL UNIQUE CHECK (invite_code ~ '^[0-9]{4,12}$'),
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('superadmin', 'member', 'guest')),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_activity_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.invite_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  requested_code text NOT NULL CHECK (requested_code ~ '^[0-9]{6}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  approved_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS invite_requests_status_created_idx ON public.invite_requests (status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS invite_requests_pending_code_key ON public.invite_requests (requested_code) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.settings (
  id uuid PRIMARY KEY REFERENCES public.users (id) ON DELETE CASCADE,
  include_keywords text[] NOT NULL DEFAULT '{}',
  exclude_keywords text[] NOT NULL DEFAULT '{}',
  results_per_keyword integer NOT NULL DEFAULT 15 CHECK (results_per_keyword BETWEEN 1 AND 25),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Existing installs: add the per-keyword results limit (default keeps the old top-15 behavior).
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS results_per_keyword integer NOT NULL DEFAULT 15 CHECK (results_per_keyword BETWEEN 1 AND 25);

CREATE TABLE IF NOT EXISTS public.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  job_url text NOT NULL,
  title text NOT NULL,
  salary text,
  employment_type text,
  description_snippet text,
  matched_keyword text NOT NULL,
  is_saved boolean NOT NULL DEFAULT false,
  is_dismissed boolean NOT NULL DEFAULT false,
  is_applied boolean NOT NULL DEFAULT false,
  is_closed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  saved_at timestamptz,
  dismissed_at timestamptz,
  applied_at timestamptz,
  closed_at timestamptz,
  CONSTRAINT jobs_user_url_key UNIQUE (user_id, job_url)
);

-- Existing installs: track when a job was saved/dismissed. Dismissed jobs are
-- permanently deleted 7 days after dismissal, so existing dismissed jobs get a
-- fresh 7-day clock from the migration; existing saved jobs approximate their
-- saved date with the day they first appeared.
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS saved_at timestamptz;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS dismissed_at timestamptz;
UPDATE public.jobs SET dismissed_at = now() WHERE is_dismissed AND dismissed_at IS NULL;
UPDATE public.jobs SET saved_at = created_at WHERE is_saved AND saved_at IS NULL;

-- Existing installs: Applied tracker (jobs the person has applied to).
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS is_applied boolean NOT NULL DEFAULT false;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS applied_at timestamptz;

-- Existing installs: closed-job tracking (posting closed on OnlineJobs.ph).
-- Closed jobs leave the main list; Saved/Applied ones keep a Closed badge.
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS is_closed boolean NOT NULL DEFAULT false;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS closed_at timestamptz;
CREATE INDEX IF NOT EXISTS jobs_closed_idx ON public.jobs (is_closed) WHERE is_closed;

CREATE INDEX IF NOT EXISTS jobs_user_created_idx ON public.jobs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS jobs_created_at_idx ON public.jobs (created_at DESC);
CREATE INDEX IF NOT EXISTS jobs_saved_idx ON public.jobs (is_saved);
CREATE INDEX IF NOT EXISTS jobs_dismissed_idx ON public.jobs (is_dismissed);
CREATE INDEX IF NOT EXISTS jobs_applied_idx ON public.jobs (is_applied);
CREATE INDEX IF NOT EXISTS jobs_dismissed_at_idx ON public.jobs (dismissed_at) WHERE is_dismissed;
CREATE INDEX IF NOT EXISTS jobs_saved_at_idx ON public.jobs (saved_at) WHERE is_saved;

-- Suggestions ("Send to Admin" in Settings) + tip notes (Donate section):
-- one active message per person per kind ('suggestion' | 'tip').
CREATE TABLE IF NOT EXISTS public.suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'suggestion' CHECK (kind IN ('suggestion', 'tip')),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 1000),
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT suggestions_user_kind_key UNIQUE (user_id, kind)
);

-- Existing installs: split the old one-message-per-person rule by kind.
ALTER TABLE public.suggestions
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'suggestion' CHECK (kind IN ('suggestion', 'tip'));
ALTER TABLE public.suggestions DROP CONSTRAINT IF EXISTS suggestions_user_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS suggestions_user_kind_idx ON public.suggestions (user_id, kind);

CREATE INDEX IF NOT EXISTS suggestions_unread_idx ON public.suggestions (is_read, updated_at DESC);

-- Web Push subscriptions: one row per browser/device the superadmin enabled.
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON public.push_subscriptions (user_id);

-- The Next.js server uses the Supabase service-role key, which bypasses RLS.
-- Keep RLS on with no public policies so the publishable/anon key cannot read data.
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invite_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- Seed a placeholder superadmin (invite code 111111 — CHANGE IT immediately
-- after setup, e.g. in the Table Editor or via the app's invite management)
-- and the shared Guest account.
-- Guest (000000) is cache-only in the app: keywords stay in the browser and
-- scan results are temporary. Approved members inactive for 60 days are
-- deleted by User Management / the cron cleanup.
INSERT INTO public.users (name, invite_code, role, last_activity_at)
VALUES ('Superadmin', '111111', 'superadmin', now()), ('Guest', '000000', 'guest', now())
ON CONFLICT (invite_code) DO NOTHING;

-- New accounts get their settings row on first use (see lib/db.ts getSettings).
