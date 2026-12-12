export type Job = {
  id: string;
  job_url: string;
  title: string;
  salary: string | null;
  employment_type: string | null;
  description_snippet: string | null;
  matched_keyword: string;
  is_saved: boolean;
  is_dismissed: boolean;
  is_applied: boolean;
  /** The posting closed/was removed on OnlineJobs.ph. Closed jobs leave the
   * main list; Saved/Applied ones stay visible with a "Closed" badge. */
  is_closed: boolean;
  created_at: string;
  saved_at: string | null;
  dismissed_at: string | null;
  applied_at: string | null;
  closed_at: string | null;
};

/** Result of opening a job posting to see whether it is still live. */
export type JobAvailability = "open" | "closed" | "unknown";

export type JobAvailabilityResult = {
  job_url: string;
  status: JobAvailability;
};

/** Jobs are shown 12 at a time so long lists never become endless scrolling. */
export const JOBS_PER_PAGE = 12;
/** Dismissed jobs are permanently deleted this many days after dismissal. */
export const DISMISSED_DELETE_DAYS = 7;
/** Saved jobs at least this old trigger the "tidy up?" suggestion banner. */
export const SAVED_SUGGEST_DAYS = 7;

export type Settings = {
  include_keywords: string[];
  exclude_keywords: string[];
  results_per_keyword: number;
  updated_at: string | null;
};

export const RESULTS_PER_KEYWORD_DEFAULT = 15;
export const RESULTS_PER_KEYWORD_MIN = 1;
export const RESULTS_PER_KEYWORD_MAX = 25;

/** One results-per-keyword limit (1–25) shared by every preferred keyword. */
export function normalizeResultsPerKeyword(value: unknown): number {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(parsed)) return RESULTS_PER_KEYWORD_DEFAULT;
  return Math.min(RESULTS_PER_KEYWORD_MAX, Math.max(RESULTS_PER_KEYWORD_MIN, Math.round(parsed)));
}

export type ScrapedJob = {
  job_url: string;
  title: string;
  salary: string | null;
  employment_type: string | null;
  description_snippet: string | null;
  matched_keyword: string;
  posted_at: string | null;
};

export type UserRole = "superadmin" | "member" | "guest";

/** What the client is allowed to see about the signed-in person. */
export type AppUser = {
  id: string;
  name: string;
  role: UserRole;
};

/** Admin-only view from User Management (includes the code + activity). */
export type InviteUser = AppUser & {
  invite_code: string;
  created_at: string | null;
  last_activity_at: string | null;
};

export type InviteRequestStatus = "pending" | "approved" | "rejected";

export type InviteRequest = {
  id: string;
  name: string;
  requested_code: string;
  status: InviteRequestStatus;
  created_at: string;
  reviewed_at: string | null;
  approved_user_id: string | null;
};

/** Suggestions and tip notes share one inbox; the kind is the mark. */
export type SuggestionKind = "suggestion" | "tip";

/** One active message per person per kind (a new send replaces the previous one). */
export type Suggestion = {
  id: string;
  user_id: string;
  user_name: string;
  kind: SuggestionKind;
  message: string;
  is_read: boolean;
  created_at: string;
  updated_at: string;
};

export const SUGGESTION_MAX_LENGTH = 1000;

export type UserManagementData = {
  users: InviteUser[];
  requests: InviteRequest[];
  suggestions: Suggestion[];
  inactiveDeleteDays: number;
  deletedInactive: number;
};
