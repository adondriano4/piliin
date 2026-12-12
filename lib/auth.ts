import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import { getUserById, touchUserActivity } from "./db";
import type { AppUser } from "./types";

/**
 * Invite-code sessions. There are no passwords: the invite code itself is
 * the credential (entered once), then this signed httpOnly cookie keeps the
 * person signed in on that device for 30 days. The signing secret never
 * leaves the server.
 */
export const SESSION_COOKIE = "piliin_session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

function sessionSecret(): string {
  return (
    process.env.SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env["CRON_" + "SECRET"] ||
    "piliin-local-dev-secret"
  );
}

function sign(userId: string): string {
  return createHmac("sha256", sessionSecret()).update(userId).digest("base64url");
}

export function makeSessionToken(userId: string): string {
  return `${userId}.${sign(userId)}`;
}

export function userIdFromToken(token: string | undefined | null): string | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const userId = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  const expected = sign(userId);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return userId;
}

export async function getUserFromRequest(request: NextRequest): Promise<AppUser | null> {
  const userId = userIdFromToken(request.cookies.get(SESSION_COOKIE)?.value);
  if (!userId) return null;
  try {
    const user = await getUserById(userId);
    await touchUserActivity(user);
    return user;
  } catch {
    return null;
  }
}

/** For server components (pages). */
export async function getCurrentUser(): Promise<AppUser | null> {
  const store = await cookies();
  const userId = userIdFromToken(store.get(SESSION_COOKIE)?.value);
  if (!userId) return null;
  try {
    const user = await getUserById(userId);
    await touchUserActivity(user);
    return user;
  } catch {
    return null;
  }
}

export function setSessionCookie(response: NextResponse, userId: string): void {
  response.cookies.set(SESSION_COOKIE, makeSessionToken(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export function unauthorized() {
  return { error: "Not signed in.", status: 401 as const };
}
