import { NextRequest, NextResponse } from "next/server";
import { updateUserFields } from "@/lib/db";
import { getUserFromRequest } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ user: null }, { status: 401 });
  return NextResponse.json({ user });
}

/** Everyone can change their own display name. */
export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    if (user.role === "guest") {
      return NextResponse.json(
        { error: "Guest is a shared account, so its name can't be changed. Request your own invite code instead." },
        { status: 400 },
      );
    }
    const body = (await request.json()) as { name?: unknown };
    if (typeof body.name !== "string") {
      return NextResponse.json({ error: "A name is required." }, { status: 400 });
    }
    const updated = await updateUserFields(user.id, { name: body.name });
    if (!updated) return NextResponse.json({ error: "User not found." }, { status: 404 });
    return NextResponse.json({ user: updated });
  } catch (err) {
    console.error("[/api/auth/me PATCH]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not save your name." },
      { status: 400 },
    );
  }
}
