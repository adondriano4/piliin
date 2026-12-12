import { NextRequest, NextResponse } from "next/server";
import { getUserByInviteCode, touchUserActivity } from "@/lib/db";
import { setSessionCookie } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sign in with an invite code (numbers only). No passwords. */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { code?: unknown };
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!/^[0-9]+$/.test(code)) {
      return NextResponse.json(
        { error: "Invite codes are numbers only. Check the code and try again." },
        { status: 400 },
      );
    }
    const user = await getUserByInviteCode(code);
    if (!user) {
      return NextResponse.json(
        { error: "That invite code doesn't match anyone. Ask whoever invited you to check it." },
        { status: 401 },
      );
    }
    await touchUserActivity(user);
    const response = NextResponse.json({
      user: { id: user.id, name: user.name, role: user.role },
    });
    setSessionCookie(response, user.id);
    return response;
  } catch (err) {
    console.error("[/api/auth/login]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not sign you in." },
      { status: 500 },
    );
  }
}
