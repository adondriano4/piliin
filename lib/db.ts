import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  AppUser,
  InviteRequest,
  InviteUser,
  Job,
  JobAvailabilityResult,
  Settings,
  Suggestion,
  SuggestionKind,
} from "./types";
import { SUGGESTION_MAX_LENGTH } from "./types";
import {
  DISMISSED_DELETE_DAYS,
  RESULTS_PER_KEYWORD_DEFAULT,
  SAVED_SUGGEST_DAYS,
  normalizeResultsPerKeyword,
} from "./types";
import { containsAnyKeyword, normalizeKeywords, searchableJobText } from "./keywords";

export const GUEST_INVITE_CODE = "000000";
export const INACTIVE_DELETE_DAYS = 60;
const ACTIVITY_TOUCH_MS = 5 * 60 * 1000;

/**
 * Data layer.
 *
 * With Supabase configured (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY) every
 * read/write hits the Supabase Postgres database through PostgREST. The
 * service-role key is server-only and bypasses Row Level Security; the public
 * tables have RLS enabled with no anon policies.
 *
 * Without Supabase env vars the app runs on a seeded in-memory demo store so
 * the UI can be previewed before a database is connected. Demo mode never
 * persists and is reported to the UI via `isDemoMode()`.
 */

export const DEMO_SETTINGS: Settings = {
  include_keywords: ["nextjs", "bookkeeper"],
  exclude_keywords: ["commission", "unpaid"],
  results_per_keyword: RESULTS_PER_KEYWORD_DEFAULT,
  updated_at: null,
};

const DEMO_JOBS: Job[] = [
  {
    id: "demo-1",
    job_url: "https://www.onlinejobs.ph/jobseekers/job/senior-full-stack-developer-for-payment-systems-next-js-and-other-technologies-1711325",
    title: "Senior Full Stack Developer For Payment Systems - Next.js and other technologies",
    salary: "50,000-100,000php / mo with raises",
    employment_type: "Full Time",
    description_snippet:
      "We are looking for a Senior Full-Stack Developer to join our remote team and help design, build, launch, and maintain high-quality web applications. This is a hands-on senior role for someone who can move quickly and write clean, scalable code.",
    matched_keyword: "nextjs",
    is_saved: false,
    is_dismissed: false,
    is_applied: false,
    is_closed: false,
    created_at: new Date(Date.now() - 1000 * 60 * 42).toISOString(),
    saved_at: null,
    dismissed_at: null,
    applied_at: null,
    closed_at: null,
  },
  {
    id: "demo-2",
    job_url: "https://www.onlinejobs.ph/jobseekers/job/full-stack-web-developer-1769221",
    title: "FULL-STACK WEB DEVELOPER",
    salary: null,
    employment_type: "Any",
    description_snippet:
      "US-Based Digital Marketing Agency. Remote | Philippines. Project-Based / Freelance. Competitive Hourly Rate (USD). Must be available for scheduled US Mountain Time coordination.",
    matched_keyword: "nextjs",
    is_saved: true,
    is_dismissed: false,
    is_applied: false,
    is_closed: false,
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 5).toISOString(),
    saved_at: new Date(Date.now() - 1000 * 60 * 60 * 5).toISOString(),
    dismissed_at: null,
    applied_at: null,
    closed_at: null,
  },
  {
    id: "demo-3",
    job_url: "https://www.onlinejobs.ph/jobseekers/job/example-bookkeeper-1769000",
    title: "Bookkeeper for E-commerce Brand (QuickBooks Online)",
    salary: "35,000-55,000php / mo",
    employment_type: "Full Time",
    description_snippet:
      "Daily bank reconciliation, accounts payable/receivable, and month-end close for a growing Shopify brand. QuickBooks Online and spreadsheet experience required.",
    matched_keyword: "bookkeeper",
    is_saved: false,
    is_dismissed: false,
    is_applied: false,
    is_closed: false,
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 9).toISOString(),
    saved_at: null,
    dismissed_at: null,
    applied_at: null,
    closed_at: null,
  },
  {
    id: "demo-4",
    job_url: "https://www.onlinejobs.ph/jobseekers/job/example-virtual-assistant-1768000",
    title: "Virtual Assistant for Online Store (saved a while ago)",
    salary: "30,000-45,000php / mo",
    employment_type: "Full Time",
    description_snippet:
      "Inbox, calendar, and product-listing help for a small e-commerce team. This demo job was saved over a week ago, so the Saved tab suggests tidying it up.",
    matched_keyword: "bookkeeper",
    is_saved: true,
    is_dismissed: false,
    is_applied: false,
    is_closed: false,
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 24 * 9).toISOString(),
    saved_at: new Date(Date.now() - 1000 * 60 * 60 * 24 * 8).toISOString(),
    dismissed_at: null,
    applied_at: null,
    closed_at: null,
  },
  {
    id: "demo-5",
    job_url: "https://www.onlinejobs.ph/jobseekers/job/example-dismissed-old-1767000",
    title: "Dismissed demo job past the 7-day retention",
    salary: null,
    employment_type: "Any",
    description_snippet:
      "This demo job was dismissed over a week ago. It is permanently deleted the next time jobs load.",
    matched_keyword: "nextjs",
    is_saved: false,
    is_dismissed: true,
    is_applied: false,
    is_closed: false,
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 24 * 10).toISOString(),
    saved_at: null,
    dismissed_at: new Date(Date.now() - 1000 * 60 * 60 * 24 * 8).toISOString(),
    applied_at: null,
    closed_at: null,
  },
];

export const DEMO_ADMIN_ID = "demo-admin";
export const DEMO_GUEST_ID = "demo-guest";
type DemoJob = Job & { user_id: string };
type DemoStore = {
  users: InviteUser[];
  settingsByUser: Record<string, Settings>;
  jobs: DemoJob[];
  requests: InviteRequest[];
  suggestions: Suggestion[];
  pushSubscriptions: PushSubscriptionRow[];
};
const g = globalThis as typeof globalThis & { __piliinDemo?: DemoStore };
function demoStore(): DemoStore {
  if (!g.__piliinDemo || !Array.isArray(g.__piliinDemo.users)) {
    const now = new Date().toISOString();
    g.__piliinDemo = {
      users: [
        {
          id: DEMO_ADMIN_ID,
          name: "Superadmin",
          // Demo-mode only sample code (in-memory data, never a real account).
          invite_code: "111111",
          role: "superadmin",
          created_at: now,
          last_activity_at: now,
        },
        {
          id: DEMO_GUEST_ID,
          name: "Guest",
          invite_code: GUEST_INVITE_CODE,
          role: "guest",
          created_at: now,
          last_activity_at: now,
        },
      ],
      settingsByUser: { [DEMO_ADMIN_ID]: structuredClone(DEMO_SETTINGS) },
      jobs: DEMO_JOBS.map((job) => ({ ...structuredClone(job), user_id: DEMO_ADMIN_ID })),
      requests: [],
      suggestions: [],
      pushSubscriptions: [],
    };
  }
  if (!Array.isArray(g.__piliinDemo.requests)) g.__piliinDemo.requests = [];
  if (!Array.isArray(g.__piliinDemo.suggestions)) g.__piliinDemo.suggestions = [];
  if (!Array.isArray(g.__piliinDemo.pushSubscriptions)) g.__piliinDemo.pushSubscriptions = [];
  if (!g.__piliinDemo.users.some((u) => u.role === "guest")) {
    const now = new Date().toISOString();
    g.__piliinDemo.users.push({
      id: DEMO_GUEST_ID,
      name: "Guest",
      invite_code: GUEST_INVITE_CODE,
      role: "guest",
      created_at: now,
      last_activity_at: now,
    });
  }
  return g.__piliinDemo;
}

function demoSettingsFor(userId: string): Settings {
  const store = demoStore();
  if (!store.settingsByUser[userId]) {
    store.settingsByUser[userId] = structuredClone(DEMO_SETTINGS);
  }
  return store.settingsByUser[userId];
}

type SettingsRow = {
  include_keywords: string[] | null;
  exclude_keywords: string[] | null;
  results_per_keyword: number | null;
  updated_at: string | null;
};

type JobInsert = Omit<
  Job,
  | "id"
  | "is_saved"
  | "is_dismissed"
  | "is_applied"
  | "is_closed"
  | "created_at"
  | "saved_at"
  | "dismissed_at"
  | "applied_at"
  | "closed_at"
>;

let supabaseClient: SupabaseClient | null = null;

function hasSupabaseConfig(): boolean {
  return Boolean(process.env.SUPABASE_URL && (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY));
}

export function isDemoMode(): boolean {
  return !hasSupabaseConfig();
}

function supabase(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error("Supabase is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment.");
  }
  if (!supabaseClient) {
    supabaseClient = createClient(url, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return supabaseClient;
}

function fail(error: { message: string } | null, context: string): void {
  if (error) throw new Error(`${context}: ${error.message}`);
}

function mapSettings(row: SettingsRow): Settings {
  return {
    include_keywords: row.include_keywords ?? [],
    exclude_keywords: row.exclude_keywords ?? [],
    results_per_keyword: normalizeResultsPerKeyword(row.results_per_keyword),
    updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

function normalizeJobRow(row: Job): Job {
  const savedAt = (row as { saved_at?: string | null }).saved_at;
  const dismissedAt = (row as { dismissed_at?: string | null }).dismissed_at;
  const appliedAt = (row as { applied_at?: string | null }).applied_at;
  const closedAt = (row as { closed_at?: string | null }).closed_at;
  return {
    ...row,
    id: String(row.id),
    title: row.title,
    salary: row.salary ?? null,
    employment_type: row.employment_type ?? null,
    description_snippet: row.description_snippet ?? null,
    matched_keyword: row.matched_keyword,
    is_saved: Boolean(row.is_saved),
    is_dismissed: Boolean(row.is_dismissed),
    is_applied: Boolean(row.is_applied),
    is_closed: Boolean((row as { is_closed?: boolean }).is_closed),
    created_at: new Date(row.created_at as unknown as string).toISOString(),
    saved_at: savedAt ? new Date(savedAt).toISOString() : null,
    dismissed_at: dismissedAt ? new Date(dismissedAt).toISOString() : null,
    applied_at: appliedAt ? new Date(appliedAt).toISOString() : null,
    closed_at: closedAt ? new Date(closedAt).toISOString() : null,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** When a saved job entered the Saved list (falls back to first-seen for older rows). */
function savedStamp(job: Pick<Job, "saved_at" | "created_at">): number {
  return +new Date(job.saved_at ?? job.created_at);
}

type UserRow = {
  id: string;
  name: string;
  invite_code: string;
  role: "superadmin" | "member" | "guest";
  created_at: string | null;
  last_activity_at: string | null;
};

const USER_SELECT = "id, name, invite_code, role, created_at, last_activity_at";

function mapUser(row: UserRow): AppUser {
  return { id: String(row.id), name: row.name, role: row.role };
}

function mapInvite(row: UserRow): InviteUser {
  return {
    ...mapUser(row),
    invite_code: row.invite_code,
    created_at: row.created_at,
    last_activity_at: row.last_activity_at,
  };
}

export async function getUserByInviteCode(code: string): Promise<InviteUser | null> {
  const clean = code.trim();
  if (!clean) return null;
  if (isDemoMode()) {
    const user = demoStore().users.find((u) => u.invite_code === clean);
    return user ? structuredClone(user) : null;
  }
  const { data, error } = await supabase()
    .from("users")
    .select(USER_SELECT)
    .eq("invite_code", clean)
    .maybeSingle<UserRow>();
  fail(error, "Could not look up invite code");
  return data ? mapInvite(data) : null;
}

export async function getUserById(id: string): Promise<AppUser | null> {
  if (!id) return null;
  if (isDemoMode()) {
    const user = demoStore().users.find((u) => u.id === id);
    return user ? mapUser(user) : null;
  }
  const { data, error } = await supabase()
    .from("users")
    .select(USER_SELECT)
    .eq("id", id)
    .maybeSingle<UserRow>();
  fail(error, "Could not load user");
  return data ? mapUser(data) : null;
}

export async function getSuperadmin(): Promise<AppUser | null> {
  if (isDemoMode()) {
    const user = demoStore().users.find((u) => u.role === "superadmin");
    return user ? mapUser(user) : null;
  }
  const { data, error } = await supabase()
    .from("users")
    .select(USER_SELECT)
    .eq("role", "superadmin")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle<UserRow>();
  fail(error, "Could not load superadmin");
  return data ? mapUser(data) : null;
}

export async function listUsers(): Promise<InviteUser[]> {
  if (isDemoMode()) {
    return demoStore().users.map((u) => structuredClone(u));
  }
  const { data, error } = await supabase()
    .from("users")
    .select(USER_SELECT)
    .order("created_at", { ascending: true })
    .returns<UserRow[]>();
  fail(error, "Could not list users");
  return (data ?? []).map(mapInvite);
}

export async function createUser(input: { name: string; invite_code: string }): Promise<InviteUser> {
  const name = input.name.trim().slice(0, 60);
  const invite_code = input.invite_code.trim();
  if (!name) throw new Error("A name is required.");
  if (!/^[0-9]{4,12}$/.test(invite_code)) {
    throw new Error("Invite codes are numbers only (4-12 digits).");
  }
  if (invite_code === GUEST_INVITE_CODE) {
    throw new Error("000000 is reserved for the shared Guest account.");
  }

  if (isDemoMode()) {
    const store = demoStore();
    if (store.users.some((u) => u.invite_code === invite_code)) {
      throw new Error("That invite code is already in use. Try another one.");
    }
    const user: InviteUser = {
      id: `demo-${Math.random().toString(36).slice(2, 10)}`,
      name,
      invite_code,
      role: "member",
      created_at: new Date().toISOString(),
      last_activity_at: null,
    };
    store.users.push(user);
    store.settingsByUser[user.id] = structuredClone(DEMO_SETTINGS);
    return structuredClone(user);
  }

  const { data, error } = await supabase()
    .from("users")
    .insert({ name, invite_code, role: "member", last_activity_at: null })
    .select(USER_SELECT)
    .single<UserRow>();
  if (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new Error("That invite code is already in use. Try another one.");
    }
    fail(error, "Could not create invite");
  }
  return mapInvite(data as UserRow);
}

export async function updateUserFields(
  id: string,
  fields: { name?: string; invite_code?: string },
): Promise<AppUser | null> {
  const updates: { name?: string; invite_code?: string } = {};
  if (typeof fields.name === "string") {
    const name = fields.name.trim().slice(0, 60);
    if (!name) throw new Error("Name cannot be empty.");
    updates.name = name;
  }
  if (typeof fields.invite_code === "string") {
    const invite_code = fields.invite_code.trim();
    if (!/^[0-9]{4,12}$/.test(invite_code)) {
      throw new Error("Invite codes are numbers only (4-12 digits).");
    }
    updates.invite_code = invite_code;
  }
  if (Object.keys(updates).length === 0) return getUserById(id);

  if (isDemoMode()) {
    const user = demoStore().users.find((u) => u.id === id);
    if (!user) return null;
    if (
      updates.invite_code &&
      demoStore().users.some((u) => u.id !== id && u.invite_code === updates.invite_code)
    ) {
      throw new Error("That invite code is already in use. Try another one.");
    }
    Object.assign(user, updates);
    return mapUser(user);
  }

  const { data, error } = await supabase()
    .from("users")
    .update(updates)
    .eq("id", id)
    .select(USER_SELECT)
    .maybeSingle<UserRow>();
  if (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new Error("That invite code is already in use. Try another one.");
    }
    fail(error, "Could not update user");
  }
  return data ? mapUser(data) : null;
}

export async function deleteUser(id: string): Promise<boolean> {
  if (isDemoMode()) {
    const store = demoStore();
    const target = store.users.find((u) => u.id === id);
    if (!target) return false;
    if (target.role !== "member") {
      throw new Error("Only member accounts can be deleted here.");
    }
    store.users = store.users.filter((u) => u.id !== id);
    store.jobs = store.jobs.filter((j) => j.user_id !== id);
    store.suggestions = store.suggestions.filter((s) => s.user_id !== id);
    store.pushSubscriptions = store.pushSubscriptions.filter((s) => s.user_id !== id);
    delete store.settingsByUser[id];
    return true;
  }

  const db = supabase();
  const { data: target, error: targetError } = await db
    .from("users")
    .select(USER_SELECT)
    .eq("id", id)
    .maybeSingle<UserRow>();
  fail(targetError, "Could not load user to delete");
  if (!target) return false;
  if (target.role !== "member") {
    throw new Error("Only member accounts can be deleted here.");
  }
  // jobs/settings cascade on user delete in the current schema; deleting the
  // settings row explicitly also covers older databases without the FK.
  const { error: settingsError } = await db.from("settings").delete().eq("id", id);
  fail(settingsError, "Could not delete user settings");
  const { data, error } = await db.from("users").delete().eq("id", id).select("id");
  fail(error, "Could not delete user");
  return (data ?? []).length > 0;
}

const activityTouchCache = new Map<string, number>();

/** Record real-user activity at most once every few minutes per server instance. */
export async function touchUserActivity(user: AppUser | null): Promise<void> {
  if (!user || user.role === "guest") return;
  const now = Date.now();
  const previous = activityTouchCache.get(user.id) ?? 0;
  if (now - previous < ACTIVITY_TOUCH_MS) return;
  activityTouchCache.set(user.id, now);

  try {
    if (isDemoMode()) {
      const demoUser = demoStore().users.find((u) => u.id === user.id);
      if (demoUser) demoUser.last_activity_at = new Date().toISOString();
      return;
    }
    const threshold = new Date(now - ACTIVITY_TOUCH_MS).toISOString();
    const { error } = await supabase()
      .from("users")
      .update({ last_activity_at: new Date().toISOString() })
      .eq("id", user.id)
      .or(`last_activity_at.is.null,last_activity_at.lt.${threshold}`);
    if (error) console.error("[activity] Could not touch user activity:", error.message);
  } catch (err) {
    console.error("[activity] Could not touch user activity:", err);
  }
}

/**
 * Delete member accounts whose last activity (or account creation, if they
 * never signed in) is older than the inactivity limit. Guest + superadmin are
 * never cleaned up.
 */
export async function deleteInactiveUsers(days = INACTIVE_DELETE_DAYS): Promise<number> {
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  if (isDemoMode()) {
    const store = demoStore();
    const inactive = store.users.filter((u) => {
      if (u.role !== "member") return false;
      const stamp = u.last_activity_at ?? u.created_at;
      return !stamp || +new Date(stamp) < cutoff;
    });
    for (const user of inactive) {
      store.users = store.users.filter((u) => u.id !== user.id);
      store.jobs = store.jobs.filter((j) => j.user_id !== user.id);
      store.suggestions = store.suggestions.filter((s) => s.user_id !== user.id);
      delete store.settingsByUser[user.id];
    }
    return inactive.length;
  }

  const users = await listUsers();
  const inactive = users.filter((u) => {
    if (u.role !== "member") return false;
    const stamp = u.last_activity_at ?? u.created_at;
    return !stamp || +new Date(stamp) < cutoff;
  });
  let deleted = 0;
  for (const user of inactive) {
    if (await deleteUser(user.id)) deleted++;
  }
  return deleted;
}

type InviteRequestRow = {
  id: string;
  name: string;
  requested_code: string;
  status: InviteRequest["status"];
  created_at: string;
  reviewed_at: string | null;
  approved_user_id: string | null;
};

const REQUEST_SELECT = "id, name, requested_code, status, created_at, reviewed_at, approved_user_id";

function mapInviteRequest(row: InviteRequestRow): InviteRequest {
  return {
    id: String(row.id),
    name: row.name,
    requested_code: row.requested_code,
    status: row.status,
    created_at: new Date(row.created_at).toISOString(),
    reviewed_at: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
    approved_user_id: row.approved_user_id,
  };
}

export type InviteCodeAvailability = {
  available: boolean;
  reason: "available" | "invalid" | "reserved" | "taken" | "pending";
  message: string;
};

/** Personalized request codes are exactly six digits; 000000 stays reserved for Guest. */
export async function checkInviteCodeAvailability(codeInput: string): Promise<InviteCodeAvailability> {
  const code = codeInput.trim();
  if (!/^[0-9]{6}$/.test(code)) {
    return { available: false, reason: "invalid", message: "Use exactly 6 numbers." };
  }
  if (code === GUEST_INVITE_CODE) {
    return { available: false, reason: "reserved", message: "000000 is reserved for Guest mode." };
  }
  const existing = await getUserByInviteCode(code);
  if (existing) {
    return { available: false, reason: "taken", message: "That code is already taken. Try another one." };
  }

  if (isDemoMode()) {
    const pending = demoStore().requests.some((r) => r.requested_code === code && r.status === "pending");
    return pending
      ? { available: false, reason: "pending", message: "That code already has a pending request." }
      : { available: true, reason: "available", message: "That code is available." };
  }

  const { data, error } = await supabase()
    .from("invite_requests")
    .select("id")
    .eq("requested_code", code)
    .eq("status", "pending")
    .limit(1);
  fail(error, "Could not check pending invite requests");
  return data && data.length > 0
    ? { available: false, reason: "pending", message: "That code already has a pending request." }
    : { available: true, reason: "available", message: "That code is available." };
}

export async function createInviteRequest(input: { name: string; requested_code: string }): Promise<InviteRequest> {
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 60);
  const requested_code = input.requested_code.trim();
  if (name.length < 2) throw new Error("Please enter your name.");
  const availability = await checkInviteCodeAvailability(requested_code);
  if (!availability.available) throw new Error(availability.message);

  if (isDemoMode()) {
    const request: InviteRequest = {
      id: `demo-request-${Math.random().toString(36).slice(2, 10)}`,
      name,
      requested_code,
      status: "pending",
      created_at: new Date().toISOString(),
      reviewed_at: null,
      approved_user_id: null,
    };
    demoStore().requests.unshift(request);
    return structuredClone(request);
  }

  const { data, error } = await supabase()
    .from("invite_requests")
    .insert({ name, requested_code })
    .select(REQUEST_SELECT)
    .single<InviteRequestRow>();
  if (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new Error("That code was just taken or requested. Check it again.");
    }
    fail(error, "Could not send invite request");
  }
  return mapInviteRequest(data as InviteRequestRow);
}

export async function getInviteRequestById(id: string): Promise<InviteRequest | null> {
  if (!id) return null;
  if (isDemoMode()) {
    const request = demoStore().requests.find((r) => r.id === id);
    return request ? structuredClone(request) : null;
  }
  const { data, error } = await supabase()
    .from("invite_requests")
    .select(REQUEST_SELECT)
    .eq("id", id)
    .maybeSingle<InviteRequestRow>();
  fail(error, "Could not load invite request");
  return data ? mapInviteRequest(data) : null;
}

/**
 * Find the newest invite request for a requested code. Guests use this to
 * recover a request that was sent on another device/browser (where the local
 * request id is not stored) by entering only the 6-number code they requested.
 */
export async function getInviteRequestByCode(codeInput: string): Promise<InviteRequest | null> {
  const code = codeInput.trim();
  if (!/^[0-9]{6}$/.test(code)) return null;
  if (isDemoMode()) {
    const request = demoStore()
      .requests.filter((r) => r.requested_code === code)
      .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))[0];
    return request ? structuredClone(request) : null;
  }
  const { data, error } = await supabase()
    .from("invite_requests")
    .select(REQUEST_SELECT)
    .eq("requested_code", code)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<InviteRequestRow>();
  fail(error, "Could not load invite request by code");
  return data ? mapInviteRequest(data) : null;
}

export async function listInviteRequests(limit = 50): Promise<InviteRequest[]> {
  if (isDemoMode()) {
    return demoStore().requests.slice(0, limit).map((r) => structuredClone(r));
  }
  const { data, error } = await supabase()
    .from("invite_requests")
    .select(REQUEST_SELECT)
    .order("created_at", { ascending: false })
    .limit(limit)
    .returns<InviteRequestRow[]>();
  fail(error, "Could not list invite requests");
  return (data ?? []).map(mapInviteRequest);
}

export async function approveInviteRequest(id: string): Promise<{ request: InviteRequest; user: InviteUser }> {
  const request = await getInviteRequestById(id);
  if (!request) throw new Error("Request not found.");
  if (request.status !== "pending") throw new Error("That request has already been reviewed.");
  const availability = await checkInviteCodeAvailability(request.requested_code);
  // A pending request reserves its code; availability reports "pending" for
  // this very request, so only a real account collision blocks approval.
  if (!availability.available && availability.reason === "taken") {
    throw new Error("That code is already taken by an account. Reject this request or ask for a new code.");
  }
  const user = await createUser({ name: request.name, invite_code: request.requested_code });
  const reviewed_at = new Date().toISOString();

  if (isDemoMode()) {
    const stored = demoStore().requests.find((r) => r.id === id);
    if (stored) {
      stored.status = "approved";
      stored.reviewed_at = reviewed_at;
      stored.approved_user_id = user.id;
    }
    return { request: { ...request, status: "approved", reviewed_at, approved_user_id: user.id }, user };
  }

  const { data, error } = await supabase()
    .from("invite_requests")
    .update({ status: "approved", reviewed_at, approved_user_id: user.id })
    .eq("id", id)
    .eq("status", "pending")
    .select(REQUEST_SELECT)
    .single<InviteRequestRow>();
  fail(error, "Could not approve invite request");
  return { request: mapInviteRequest(data as InviteRequestRow), user };
}

export async function rejectInviteRequest(id: string): Promise<InviteRequest> {
  const request = await getInviteRequestById(id);
  if (!request) throw new Error("Request not found.");
  if (request.status !== "pending") throw new Error("That request has already been reviewed.");
  const reviewed_at = new Date().toISOString();

  if (isDemoMode()) {
    const stored = demoStore().requests.find((r) => r.id === id);
    if (stored) {
      stored.status = "rejected";
      stored.reviewed_at = reviewed_at;
    }
    return { ...request, status: "rejected", reviewed_at };
  }

  const { data, error } = await supabase()
    .from("invite_requests")
    .update({ status: "rejected", reviewed_at })
    .eq("id", id)
    .eq("status", "pending")
    .select(REQUEST_SELECT)
    .single<InviteRequestRow>();
  fail(error, "Could not reject invite request");
  return mapInviteRequest(data as InviteRequestRow);
}

export async function getSettings(userId: string): Promise<Settings> {
  if (isDemoMode()) return structuredClone(demoSettingsFor(userId));

  const db = supabase();
  const { data, error } = await db
    .from("settings")
    .select("include_keywords, exclude_keywords, results_per_keyword, updated_at")
    .eq("id", userId)
    .maybeSingle<SettingsRow>();
  fail(error, "Could not load settings");

  if (!data) {
    // A fresh account starts personal: no include keywords (they add their
    // own in Settings), but keep the demo exclude list as sensible defaults.
    const { data: seeded, error: seedError } = await db
      .from("settings")
      .upsert(
        {
          id: userId,
          include_keywords: [],
          exclude_keywords: DEMO_SETTINGS.exclude_keywords,
          results_per_keyword: RESULTS_PER_KEYWORD_DEFAULT,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" },
      )
      .select("include_keywords, exclude_keywords, results_per_keyword, updated_at")
      .single<SettingsRow>();
    fail(seedError, "Could not seed settings");
    return mapSettings(seeded as SettingsRow);
  }

  return mapSettings(data);
}

export async function updateSettings(
  userId: string,
  input: {
    include_keywords: unknown;
    exclude_keywords: unknown;
    results_per_keyword?: unknown;
  },
): Promise<Settings> {
  const include = normalizeKeywords(input.include_keywords);
  const exclude = normalizeKeywords(input.exclude_keywords);

  if (isDemoMode()) {
    const current = demoSettingsFor(userId);
    const settings = {
      include_keywords: include,
      exclude_keywords: exclude,
      results_per_keyword:
        input.results_per_keyword === undefined
          ? current.results_per_keyword
          : normalizeResultsPerKeyword(input.results_per_keyword),
      updated_at: new Date().toISOString(),
    };
    demoStore().settingsByUser[userId] = settings;
    return structuredClone(settings);
  }

  // Older clients may omit the field; keep the person's existing choice then.
  const results_per_keyword =
    input.results_per_keyword === undefined
      ? (await getSettings(userId)).results_per_keyword
      : normalizeResultsPerKeyword(input.results_per_keyword);

  const { data, error } = await supabase()
    .from("settings")
    .upsert(
      {
        id: userId,
        include_keywords: include,
        exclude_keywords: exclude,
        results_per_keyword,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    )
    .select("include_keywords, exclude_keywords, results_per_keyword, updated_at")
    .single<SettingsRow>();
  fail(error, "Could not save settings");
  return mapSettings(data as SettingsRow);
}

export type JobFilter = { tab: "all" | "saved" | "applied" | "dismissed"; keyword?: string | null };

/**
 * Apply the exclude list to jobs already stored. Exclusion used to run only
 * during a scan, so jobs saved before a keyword was excluded stayed visible
 * forever. Matching jobs are dismissed (not deleted) so Restore can undo it.
 * Returns how many jobs were newly dismissed.
 */
export async function dismissExcludedJobs(userId: string, excludeKeywords?: string[]): Promise<number> {
  const exclude = excludeKeywords ?? (await getSettings(userId)).exclude_keywords;
  if (exclude.length === 0) return 0;

  if (isDemoMode()) {
    let dismissed = 0;
    for (const job of demoStore().jobs) {
      if (job.user_id !== userId || job.is_dismissed) continue;
      if (containsAnyKeyword(searchableJobText(job), exclude)) {
        job.is_dismissed = true;
        job.dismissed_at = new Date().toISOString();
        dismissed++;
      }
    }
    return dismissed;
  }

  const db = supabase();
  const { data, error } = await db
    .from("jobs")
    .select("*")
    .eq("user_id", userId)
    .eq("is_dismissed", false)
    .order("created_at", { ascending: false })
    .limit(1000)
    .returns<Job[]>();
  fail(error, "Could not load jobs for exclusion cleanup");

  const ids = (data ?? [])
    .filter((job) => containsAnyKeyword(searchableJobText(job), exclude))
    .map((job) => String(job.id));
  if (ids.length === 0) return 0;

  // Update in chunks so a large cleanup stays under PostgREST URL limits.
  for (let i = 0; i < ids.length; i += 100) {
    const { error: updateError } = await db
      .from("jobs")
      .update({ is_dismissed: true, dismissed_at: new Date().toISOString() })
      .in("id", ids.slice(i, i + 100));
    fail(updateError, "Could not dismiss excluded jobs");
  }
  return ids.length;
}

/**
 * Permanently delete jobs that have sat in Dismissed for the retention window
 * (7 days from dismissal). Pass a userId to clean one person, or omit it to
 * clean everyone (used by the daily cron). Returns how many were deleted.
 */
export async function deleteExpiredDismissedJobs(userId?: string): Promise<number> {
  const cutoff = new Date(Date.now() - DISMISSED_DELETE_DAYS * DAY_MS).toISOString();

  if (isDemoMode()) {
    const store = demoStore();
    const before = store.jobs.length;
    store.jobs = store.jobs.filter((job) => {
      if (userId && job.user_id !== userId) return true;
      const expired =
        job.is_dismissed && job.dismissed_at !== null && +new Date(job.dismissed_at) < +new Date(cutoff);
      return !expired;
    });
    return before - store.jobs.length;
  }

  let query = supabase()
    .from("jobs")
    .delete()
    .eq("is_dismissed", true)
    .lt("dismissed_at", cutoff)
    .select("id");
  if (userId) query = query.eq("user_id", userId);
  const { data, error } = await query;
  fail(error, "Could not delete expired dismissed jobs");
  return (data ?? []).length;
}

/** Saved (not dismissed/applied/closed) jobs that have been sitting saved for the suggest window. */
function isOldSaved(
  job: Pick<Job, "is_saved" | "is_dismissed" | "is_applied" | "is_closed" | "saved_at" | "created_at">,
): boolean {
  return (
    job.is_saved &&
    !job.is_dismissed &&
    !job.is_applied &&
    !job.is_closed &&
    savedStamp(job) < Date.now() - SAVED_SUGGEST_DAYS * DAY_MS
  );
}

export async function countOldSavedJobs(userId: string): Promise<number> {
  if (isDemoMode()) {
    return demoStore().jobs.filter((job) => job.user_id === userId && isOldSaved(job)).length;
  }
  const { data, error } = await supabase()
    .from("jobs")
    .select("id, is_saved, is_dismissed, is_applied, is_closed, saved_at, created_at")
    .eq("user_id", userId)
    .eq("is_saved", true)
    .eq("is_dismissed", false)
    .limit(1000)
    .returns<Array<Pick<Job, "id" | "is_saved" | "is_dismissed" | "is_applied" | "is_closed" | "saved_at" | "created_at">>>();
  fail(error, "Could not count old saved jobs");
  return (data ?? []).filter(isOldSaved).length;
}

/** Permanently delete every saved job older than the suggest window. */
export async function deleteOldSavedJobs(userId: string): Promise<number> {
  if (isDemoMode()) {
    const store = demoStore();
    const before = store.jobs.length;
    store.jobs = store.jobs.filter((job) => !(job.user_id === userId && isOldSaved(job)));
    return before - store.jobs.length;
  }

  const db = supabase();
  const { data, error } = await db
    .from("jobs")
    .select("id, is_saved, is_dismissed, is_applied, is_closed, saved_at, created_at")
    .eq("user_id", userId)
    .eq("is_saved", true)
    .eq("is_dismissed", false)
    .limit(1000)
    .returns<Array<Pick<Job, "id" | "is_saved" | "is_dismissed" | "is_applied" | "is_closed" | "saved_at" | "created_at">>>();
  fail(error, "Could not load old saved jobs");
  const ids = (data ?? []).filter(isOldSaved).map((job) => String(job.id));
  for (let i = 0; i < ids.length; i += 100) {
    const { error: deleteError } = await db
      .from("jobs")
      .delete()
      .eq("user_id", userId)
      .in("id", ids.slice(i, i + 100));
    fail(deleteError, "Could not delete old saved jobs");
  }
  return ids.length;
}

/** Permanently delete one of the person's jobs (Saved/Dismissed tidy-up). */
export async function deleteJob(userId: string, id: string): Promise<boolean> {
  if (isDemoMode()) {
    const store = demoStore();
    const before = store.jobs.length;
    store.jobs = store.jobs.filter((job) => !(job.id === id && job.user_id === userId));
    return store.jobs.length < before;
  }
  const { data, error } = await supabase()
    .from("jobs")
    .delete()
    .eq("user_id", userId)
    .eq("id", id)
    .select("id");
  fail(error, "Could not delete job");
  return (data ?? []).length > 0;
}

export async function listJobs(userId: string, filter: JobFilter): Promise<Job[]> {
  if (isDemoMode()) {
    let jobs = demoStore().jobs.filter((j) => j.user_id === userId);
    if (filter.tab === "saved") jobs = jobs.filter((j) => j.is_saved && !j.is_dismissed);
    if (filter.tab === "applied") jobs = jobs.filter((j) => j.is_applied && !j.is_dismissed);
    if (filter.tab === "dismissed") jobs = jobs.filter((j) => j.is_dismissed);
    if (filter.tab === "all") jobs = jobs.filter((j) => !j.is_dismissed && !j.is_applied && !j.is_closed);
    if (filter.keyword) jobs = jobs.filter((j) => j.matched_keyword === filter.keyword);
    return jobs.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  }

  let query = supabase()
    .from("jobs")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1000);

  if (filter.tab === "saved") query = query.eq("is_saved", true).eq("is_dismissed", false);
  if (filter.tab === "applied") query = query.eq("is_applied", true).eq("is_dismissed", false);
  if (filter.tab === "dismissed") query = query.eq("is_dismissed", true);
  // Closed jobs leave the browse list but stay in Saved/Applied with a badge.
  if (filter.tab === "all")
    query = query.eq("is_dismissed", false).eq("is_applied", false).eq("is_closed", false);
  if (filter.keyword) query = query.eq("matched_keyword", filter.keyword);

  const { data, error } = await query.returns<Job[]>();
  fail(error, "Could not load jobs");
  return (data ?? []).map(normalizeJobRow);
}

export async function countJobs(
  userId: string,
): Promise<{ all: number; saved: number; applied: number; dismissed: number }> {
  if (isDemoMode()) {
    const jobs = demoStore().jobs.filter((j) => j.user_id === userId);
    return {
      all: jobs.filter((j) => !j.is_dismissed && !j.is_applied && !j.is_closed).length,
      saved: jobs.filter((j) => j.is_saved && !j.is_dismissed).length,
      applied: jobs.filter((j) => j.is_applied && !j.is_dismissed).length,
      dismissed: jobs.filter((j) => j.is_dismissed).length,
    };
  }

  const db = supabase();
  const allQuery = db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("is_dismissed", false)
    .eq("is_applied", false)
    .eq("is_closed", false);
  const savedQuery = db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("is_saved", true)
    .eq("is_dismissed", false);
  const appliedQuery = db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("is_applied", true)
    .eq("is_dismissed", false);
  const dismissedQuery = db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("is_dismissed", true);

  const [all, saved, applied, dismissed] = await Promise.all([allQuery, savedQuery, appliedQuery, dismissedQuery]);
  fail(all.error, "Could not count jobs");
  fail(saved.error, "Could not count saved jobs");
  fail(applied.error, "Could not count applied jobs");
  fail(dismissed.error, "Could not count dismissed jobs");

  return {
    all: all.count ?? 0,
    saved: saved.count ?? 0,
    applied: applied.count ?? 0,
    dismissed: dismissed.count ?? 0,
  };
}

/**
 * Distinct matched keywords across all of the person's jobs, plus the subset
 * that still has Saved jobs. The dashboard keyword filter is built from
 * these: a keyword removed from Preferred drops out of the filter unless the
 * person still has Saved jobs under it.
 */
export async function listJobKeywords(
  userId: string,
): Promise<{ keywords: string[]; savedKeywords: string[] }> {
  if (isDemoMode()) {
    const jobs = demoStore().jobs.filter((j) => j.user_id === userId);
    return {
      keywords: [...new Set(jobs.map((j) => j.matched_keyword))].sort(),
      savedKeywords: [
        ...new Set(jobs.filter((j) => j.is_saved && !j.is_dismissed).map((j) => j.matched_keyword)),
      ].sort(),
    };
  }
  const { data, error } = await supabase()
    .from("jobs")
    .select("matched_keyword, is_saved, is_dismissed")
    .eq("user_id", userId)
    .limit(5000)
    .returns<Array<{ matched_keyword: string; is_saved: boolean; is_dismissed: boolean }>>();
  fail(error, "Could not load job keywords");
  const rows = data ?? [];
  return {
    keywords: [...new Set(rows.map((r) => r.matched_keyword))].sort(),
    savedKeywords: [
      ...new Set(rows.filter((r) => r.is_saved && !r.is_dismissed).map((r) => r.matched_keyword)),
    ].sort(),
  };
}

export async function setJobFlags(
  userId: string,
  id: string,
  flags: { is_saved?: boolean; is_dismissed?: boolean; is_applied?: boolean },
): Promise<Job | null> {
  if (isDemoMode()) {
    const job = demoStore().jobs.find((j) => j.id === id && j.user_id === userId);
    if (!job) return null;
    if (typeof flags.is_saved === "boolean") {
      job.is_saved = flags.is_saved;
      job.saved_at = flags.is_saved ? new Date().toISOString() : null;
    }
    if (typeof flags.is_dismissed === "boolean") {
      job.is_dismissed = flags.is_dismissed;
      // The 7-day permanent-delete clock starts at dismissal, and stops on restore.
      job.dismissed_at = flags.is_dismissed ? new Date().toISOString() : null;
    }
    if (typeof flags.is_applied === "boolean") {
      job.is_applied = flags.is_applied;
      job.applied_at = flags.is_applied ? new Date().toISOString() : null;
    }
    return structuredClone(job);
  }

  const updates: Partial<Pick<Job, "is_saved" | "is_dismissed" | "is_applied" | "saved_at" | "dismissed_at" | "applied_at">> =
    {};
  if (typeof flags.is_saved === "boolean") {
    updates.is_saved = flags.is_saved;
    updates.saved_at = flags.is_saved ? new Date().toISOString() : null;
  }
  if (typeof flags.is_dismissed === "boolean") {
    updates.is_dismissed = flags.is_dismissed;
    updates.dismissed_at = flags.is_dismissed ? new Date().toISOString() : null;
  }
  if (typeof flags.is_applied === "boolean") {
    updates.is_applied = flags.is_applied;
    updates.applied_at = flags.is_applied ? new Date().toISOString() : null;
  }

  const { data, error } = await supabase()
    .from("jobs")
    .update(updates)
    .eq("id", id)
    .eq("user_id", userId)
    .select("*")
    .maybeSingle<Job>();
  fail(error, "Could not update job");
  return data ? normalizeJobRow(data) : null;
}

/** Upsert scraped jobs by job_url. Returns how many rows were newly inserted. */
export async function upsertJobs(userId: string, jobs: JobInsert[]): Promise<number> {
  if (jobs.length === 0) return 0;

  if (isDemoMode()) {
    const store = demoStore();
    let inserted = 0;
    for (const job of jobs) {
      if (store.jobs.some((j) => j.job_url === job.job_url && j.user_id === userId)) continue;
      store.jobs.unshift({
        ...job,
        user_id: userId,
        id: `demo-${Math.random().toString(36).slice(2, 10)}`,
        is_saved: false,
        is_dismissed: false,
        is_applied: false,
        is_closed: false,
        created_at: new Date().toISOString(),
        saved_at: null,
        dismissed_at: null,
        applied_at: null,
        closed_at: null,
      });
      inserted++;
    }
    return inserted;
  }

  const db = supabase();
  const urls = [...new Set(jobs.map((job) => job.job_url))];
  const { data: existingRows, error: existingError } = await db
    .from("jobs")
    .select("job_url")
    .eq("user_id", userId)
    .in("job_url", urls)
    .returns<Array<{ job_url: string }>>();
  fail(existingError, "Could not check existing jobs");

  const existing = new Set((existingRows ?? []).map((row) => row.job_url));
  const fresh = jobs.filter((job) => !existing.has(job.job_url));
  const seenAgain = jobs.filter((job) => existing.has(job.job_url));

  if (fresh.length > 0) {
    const { error } = await db.from("jobs").insert(fresh.map((job) => ({ ...job, user_id: userId })));
    fail(error, "Could not insert jobs");
  }

  // Refresh mutable listing fields for jobs we have seen before, while
  // preserving the user's is_saved/is_dismissed flags and first matched keyword.
  // A closed job we see again in the results is still closed (it only ever
  // reappears in the deck when the user saved/applied to it), so the closed
  // state is only ever cleared by the sweep proving the posting is open.
  await Promise.all(
    seenAgain.map(async (job) => {
      const { error } = await db
        .from("jobs")
        .update({
          title: job.title,
          salary: job.salary,
          employment_type: job.employment_type,
          description_snippet: job.description_snippet,
        })
        .eq("job_url", job.job_url)
        .eq("user_id", userId)
        .eq("is_closed", false);
      fail(error, "Could not refresh existing job");
    }),
  );

  return fresh.length;
}

/* ------------------------------------------------------------------ */
/* Closed-job sweep                                                    */
/* The scraper checks every scanned and stored job, drops the ones     */
/* OnlineJobs.ph says are gone, and flags the ones the user has        */
/* already saved/applied to so they stay visible with a Closed badge.  */
/* ------------------------------------------------------------------ */

export type StoredJobRef = {
  id: string;
  job_url: string;
  is_saved: boolean;
  is_dismissed: boolean;
  is_applied: boolean;
};

/** Stored jobs still worth re-checking (not already known closed). */
export async function listJobsNeedingAvailabilityCheck(
  userId: string,
  limit = 250,
): Promise<StoredJobRef[]> {
  if (isDemoMode()) {
    return demoStore()
      .jobs.filter((j) => j.user_id === userId && !j.is_closed)
      .slice(0, limit)
      .map((j) => ({
        id: j.id,
        job_url: j.job_url,
        is_saved: j.is_saved,
        is_dismissed: j.is_dismissed,
        is_applied: j.is_applied,
      }));
  }

  const { data, error } = await supabase()
    .from("jobs")
    .select("id, job_url, is_saved, is_dismissed, is_applied")
    .eq("user_id", userId)
    .eq("is_closed", false)
    .limit(limit)
    .returns<Array<{ id: string; job_url: string; is_saved: boolean; is_dismissed: boolean; is_applied: boolean }>>();
  fail(error, "Could not load jobs for availability check");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    job_url: row.job_url,
    is_saved: Boolean(row.is_saved),
    is_dismissed: Boolean(row.is_dismissed),
    is_applied: Boolean(row.is_applied),
  }));
}

export type ClosedApplyOptions = {
  /** Remove unflagged closed jobs instead of marking them (default true). */
  deleteUnflagged?: boolean;
};

/**
 * Apply availability results to stored jobs: unflagged closed jobs go away,
 * Saved/Applied ones get the Closed badge, and anything proven open again
 * gets un-flagged. Results that say "unknown" change nothing.
 */
export async function applyJobAvailability(
  userId: string,
  results: JobAvailabilityResult[],
  options: ClosedApplyOptions = {},
): Promise<{ markedClosed: number; removedClosed: number; markedOpen: number }> {
  const { deleteUnflagged = true } = options;
  const closed = results.filter((r) => r.status === "closed");
  const open = results.filter((r) => r.status === "open");
  const urls = closed.map((r) => r.job_url);
  const openUrls = open.map((r) => r.job_url);
  const now = new Date().toISOString();

  if (isDemoMode()) {
    const store = demoStore();
    let markedClosed = 0;
    let markedOpen = 0;
    const urlSet = new Set(urls);
    const openSet = new Set(openUrls);
    const kept: DemoJob[] = [];
    for (const job of store.jobs) {
      if (job.user_id === userId && urlSet.has(job.job_url)) {
        if (job.is_saved || job.is_applied) {
          if (!job.is_closed) {
            job.is_closed = true;
            job.closed_at = now;
            markedClosed++;
          }
          kept.push(job);
        } else if (!deleteUnflagged) {
          if (!job.is_closed) {
            job.is_closed = true;
            job.closed_at = now;
            markedClosed++;
          }
          kept.push(job);
        }
        // Unflagged + deleteUnflagged: skip keeping it = deleted.
        continue;
      }
      if (job.user_id === userId && openSet.has(job.job_url) && job.is_closed) {
        job.is_closed = false;
        job.closed_at = null;
        markedOpen++;
      }
      kept.push(job);
    }
    const removedClosed = store.jobs.length - kept.length;
    store.jobs = kept;
    return { markedClosed, removedClosed, markedOpen };
  }

  const db = supabase();
  let markedClosed = 0;
  let removedClosed = 0;
  let markedOpen = 0;

  // Proven open again (e.g. an employer re-opened the posting): clear the flag.
  if (openUrls.length > 0) {
    const { data, error } = await db
      .from("jobs")
      .update({ is_closed: false, closed_at: null })
      .eq("user_id", userId)
      .in("job_url", openUrls)
      .eq("is_closed", true)
      .select("id");
    fail(error, "Could not un-flag reopened jobs");
    markedOpen = (data ?? []).length;
  }

  if (urls.length > 0) {
    if (deleteUnflagged) {
      const { data, error } = await db
        .from("jobs")
        .delete()
        .eq("user_id", userId)
        .in("job_url", urls)
        .eq("is_closed", false)
        .eq("is_saved", false)
        .eq("is_applied", false)
        .select("id");
      fail(error, "Could not remove closed jobs");
      removedClosed = (data ?? []).length;
    }

    if (deleteUnflagged) {
      // Saved/Applied closed jobs stay, flagged with when it happened.
      const { data, error } = await db
        .from("jobs")
        .update({ is_closed: true, closed_at: now })
        .eq("user_id", userId)
        .in("job_url", urls)
        .eq("is_closed", false)
        .or("is_saved.eq.true,is_applied.eq.true")
        .select("id");
      fail(error, "Could not flag closed jobs");
      markedClosed = (data ?? []).length;
    } else {
      const { data, error } = await db
        .from("jobs")
        .update({ is_closed: true, closed_at: now })
        .eq("user_id", userId)
        .in("job_url", urls)
        .eq("is_closed", false)
        .select("id");
      fail(error, "Could not flag closed jobs");
      markedClosed = (data ?? []).length;
    }
    // Dismissed closed jobs keep their flag but are removed by the dismissed
    // retention window like any other dismissed job, so nothing to do there.
  }

  return { markedClosed, removedClosed, markedOpen };
}

/* ------------------------------------------------------------------ */
/* Suggestions ("Send to Admin" from Settings)                         */
/* One active message per person: sending again replaces the old one   */
/* and marks it unread again. The superadmin reads/deletes them from   */
/* User Management, where senders with unread messages float to top.   */
/* ------------------------------------------------------------------ */

type SuggestionRow = {
  id: string;
  user_id: string;
  kind: string;
  message: string;
  is_read: boolean;
  created_at: string;
  updated_at: string;
};

const SUGGESTION_SELECT = "id, user_id, kind, message, is_read, created_at, updated_at";

function mapSuggestion(row: SuggestionRow, userName: string): Suggestion {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    user_name: userName,
    kind: row.kind === "tip" ? "tip" : "suggestion",
    message: row.message,
    is_read: Boolean(row.is_read),
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

function cleanSuggestionMessage(input: string): string {
  const message = input.replace(/\s+\n/g, "\n").trim().slice(0, SUGGESTION_MAX_LENGTH);
  if (!message) throw new Error("Write a suggestion first — even one sentence helps.");
  return message;
}

/** Send (or replace) the person's one active message of this kind. Always lands unread. */
export async function upsertSuggestion(
  userId: string,
  messageInput: string,
  kind: SuggestionKind = "suggestion",
): Promise<Suggestion> {
  const message = cleanSuggestionMessage(messageInput);
  const now = new Date().toISOString();

  if (isDemoMode()) {
    const store = demoStore();
    const user = store.users.find((u) => u.id === userId);
    const existing = store.suggestions.find((s) => s.user_id === userId && s.kind === kind);
    if (existing) {
      existing.message = message;
      existing.is_read = false;
      existing.updated_at = now;
      return structuredClone(existing);
    }
    const suggestion: Suggestion = {
      id: `demo-suggestion-${Math.random().toString(36).slice(2, 10)}`,
      user_id: userId,
      user_name: user?.name ?? "Unknown",
      kind,
      message,
      is_read: false,
      created_at: now,
      updated_at: now,
    };
    store.suggestions.push(suggestion);
    return structuredClone(suggestion);
  }

  const { data, error } = await supabase()
    .from("suggestions")
    .upsert(
      { user_id: userId, kind, message, is_read: false, updated_at: now },
      { onConflict: "user_id,kind" },
    )
    .select(SUGGESTION_SELECT)
    .single<SuggestionRow>();
  fail(error, "Could not send suggestion");
  const sender = await getUserById(userId);
  return mapSuggestion(data as SuggestionRow, sender?.name ?? "Unknown");
}

/** The person's own current message of this kind (shown back to them in Settings). */
export async function getSuggestion(userId: string, kind: SuggestionKind = "suggestion"): Promise<Suggestion | null> {
  if (isDemoMode()) {
    const suggestion = demoStore().suggestions.find((s) => s.user_id === userId && s.kind === kind);
    return suggestion ? structuredClone(suggestion) : null;
  }
  const { data, error } = await supabase()
    .from("suggestions")
    .select(SUGGESTION_SELECT)
    .eq("user_id", userId)
    .eq("kind", kind)
    .maybeSingle<SuggestionRow>();
  fail(error, "Could not load your suggestion");
  if (!data) return null;
  const sender = await getUserById(userId);
  return mapSuggestion(data, sender?.name ?? "Unknown");
}

/** Every suggestion for the superadmin inbox: unread first, then newest. */
export async function listSuggestions(): Promise<Suggestion[]> {
  if (isDemoMode()) {
    return demoStore()
      .suggestions.map((s) => structuredClone(s))
      .sort((a, b) => Number(a.is_read) - Number(b.is_read) || +new Date(b.updated_at) - +new Date(a.updated_at));
  }
  const { data, error } = await supabase()
    .from("suggestions")
    .select(SUGGESTION_SELECT)
    .order("is_read", { ascending: true })
    .order("updated_at", { ascending: false })
    .returns<SuggestionRow[]>();
  fail(error, "Could not load suggestions");
  const names = new Map((await listUsers()).map((u) => [u.id, u.name]));
  return (data ?? []).map((row) => mapSuggestion(row, names.get(String(row.user_id)) ?? "Unknown"));
}

export async function markSuggestionRead(id: string): Promise<boolean> {
  if (isDemoMode()) {
    const suggestion = demoStore().suggestions.find((s) => s.id === id);
    if (!suggestion) return false;
    suggestion.is_read = true;
    return true;
  }
  const { data, error } = await supabase()
    .from("suggestions")
    .update({ is_read: true })
    .eq("id", id)
    .select("id");
  fail(error, "Could not mark suggestion as read");
  return (data ?? []).length > 0;
}

export async function deleteSuggestion(id: string): Promise<boolean> {
  if (isDemoMode()) {
    const store = demoStore();
    const before = store.suggestions.length;
    store.suggestions = store.suggestions.filter((s) => s.id !== id);
    return store.suggestions.length < before;
  }
  const { data, error } = await supabase().from("suggestions").delete().eq("id", id).select("id");
  fail(error, "Could not delete suggestion");
  return (data ?? []).length > 0;
}

/* ------------------------------------------------------------------ */
/* Web Push subscriptions (superadmin notifications per device)        */
/* The Settings screen registers each device once; a row per browser.  */
/* ------------------------------------------------------------------ */

export type PushSubscriptionRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  created_at: string;
  updated_at: string;
};

const PUSH_SELECT = "id, user_id, endpoint, p256dh, auth, user_agent, created_at, updated_at";

function mapPushSubscription(row: PushSubscriptionRow): PushSubscriptionRow {
  return {
    ...row,
    id: String(row.id),
    user_id: String(row.user_id),
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

export async function upsertPushSubscription(
  userId: string,
  subscription: { endpoint: string; p256dh: string; auth: string; userAgent?: string | null },
): Promise<PushSubscriptionRow> {
  const endpoint = subscription.endpoint.trim();
  const p256dh = subscription.p256dh.trim();
  const auth = subscription.auth.trim();
  if (!endpoint || !p256dh || !auth) throw new Error("Incomplete push subscription.");
  const now = new Date().toISOString();

  if (isDemoMode()) {
    const store = demoStore();
    const existing = store.pushSubscriptions.find((s) => s.endpoint === endpoint);
    if (existing) {
      existing.user_id = userId;
      existing.p256dh = p256dh;
      existing.auth = auth;
      existing.user_agent = subscription.userAgent ?? null;
      existing.updated_at = now;
      return existing;
    }
    const row: PushSubscriptionRow = {
      id: `push-${Math.random().toString(36).slice(2, 10)}`,
      user_id: userId,
      endpoint,
      p256dh,
      auth,
      user_agent: subscription.userAgent ?? null,
      created_at: now,
      updated_at: now,
    };
    store.pushSubscriptions.unshift(row);
    return row;
  }

  const { data, error } = await supabase()
    .from("push_subscriptions")
    .upsert(
      {
        user_id: userId,
        endpoint,
        p256dh,
        auth,
        user_agent: subscription.userAgent ?? null,
        updated_at: now,
      },
      { onConflict: "endpoint" },
    )
    .select(PUSH_SELECT)
    .single<PushSubscriptionRow>();
  fail(error, "Could not save push subscription");
  return mapPushSubscription(data as PushSubscriptionRow);
}

export async function listPushSubscriptions(userId: string): Promise<PushSubscriptionRow[]> {
  if (isDemoMode()) {
    return demoStore().pushSubscriptions.filter((s) => s.user_id === userId);
  }
  const { data, error } = await supabase()
    .from("push_subscriptions")
    .select(PUSH_SELECT)
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .returns<PushSubscriptionRow[]>();
  fail(error, "Could not load push subscriptions");
  return (data ?? []).map(mapPushSubscription);
}

export async function deletePushSubscription(userId: string, endpoint: string): Promise<boolean> {
  if (isDemoMode()) {
    const store = demoStore();
    const before = store.pushSubscriptions.length;
    store.pushSubscriptions = store.pushSubscriptions.filter(
      (s) => !(s.user_id === userId && s.endpoint === endpoint),
    );
    return store.pushSubscriptions.length < before;
  }
  const { data, error } = await supabase()
    .from("push_subscriptions")
    .delete()
    .eq("user_id", userId)
    .eq("endpoint", endpoint)
    .select("id");
  fail(error, "Could not delete push subscription");
  return (data ?? []).length > 0;
}

export async function deletePushSubscriptionByEndpoint(endpoint: string): Promise<void> {
  if (isDemoMode()) {
    const store = demoStore();
    store.pushSubscriptions = store.pushSubscriptions.filter((s) => s.endpoint !== endpoint);
    return;
  }
  await supabase().from("push_subscriptions").delete().eq("endpoint", endpoint);
}
