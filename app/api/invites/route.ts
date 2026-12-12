import { randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createUser, deleteUser, getUserByInviteCode, listUsers, updateUserFields } from "@/lib/db";
import { getUserFromRequest } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Invite management — superadmin only. An invite IS the account: a name plus
 * a numbers-only code the person signs in with. No passwords anywhere.
 */
async function requireAdmin(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return { admin: null, response: NextResponse.json({ error: "Not signed in." }, { status: 401 }) };
  if (user.role !== "superadmin") {
    return { admin: null, response: NextResponse.json({ error: "Only the superadmin can manage invites." }, { status: 403 }) };
  }
  return { admin: user, response: null };
}

async function generateUniqueCode(): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    if (!(await getUserByInviteCode(code))) return code;
  }
  throw new Error("Could not generate a unique code. Type one in manually.");
}

export async function GET(request: NextRequest) {
  try {
    const { admin, response } = await requireAdmin(request);
    if (!admin) return response;
    const users = await listUsers();
    return NextResponse.json({ users, user: admin });
  } catch (err) {
    console.error("[/api/invites GET]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not load invites." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { admin, response } = await requireAdmin(request);
    if (!admin) return response;
    const body = (await request.json()) as { name?: unknown; code?: unknown };
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) return NextResponse.json({ error: "Put the person's name first." }, { status: 400 });

    let code = typeof body.code === "string" ? body.code.trim() : "";
    if (code && !/^[0-9]{4,12}$/.test(code)) {
      return NextResponse.json(
        { error: "Invite codes are numbers only (4-12 digits)." },
        { status: 400 },
      );
    }
    if (!code) code = await generateUniqueCode();

    const invited = await createUser({ name, invite_code: code });
    return NextResponse.json({ invited }, { status: 201 });
  } catch (err) {
    console.error("[/api/invites POST]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not create the invite." },
      { status: 400 },
    );
  }
}

/** Rename a person or reset their code. */
export async function PATCH(request: NextRequest) {
  try {
    const { admin, response } = await requireAdmin(request);
    if (!admin) return response;
    const body = (await request.json()) as { id?: unknown; name?: unknown; code?: unknown };
    if (typeof body.id !== "string" || !body.id) {
      return NextResponse.json({ error: "A user id is required." }, { status: 400 });
    }
    const fields: { name?: string; invite_code?: string } = {};
    if (typeof body.name === "string") fields.name = body.name;
    if (typeof body.code === "string" && body.code.trim()) fields.invite_code = body.code.trim();
    const updated = await updateUserFields(body.id, fields);
    if (!updated) return NextResponse.json({ error: "User not found." }, { status: 404 });
    return NextResponse.json({ user: updated });
  } catch (err) {
    console.error("[/api/invites PATCH]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not update that invite." },
      { status: 400 },
    );
  }
}

/** Revoke an invite: deletes the person and their jobs/settings. */
export async function DELETE(request: NextRequest) {
  try {
    const { admin, response } = await requireAdmin(request);
    if (!admin) return response;
    const id = request.nextUrl.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "A user id is required." }, { status: 400 });
    if (id === admin.id) {
      return NextResponse.json({ error: "You can't revoke your own superadmin account." }, { status: 400 });
    }
    const target = (await listUsers()).find((u) => u.id === id);
    if (!target) return NextResponse.json({ error: "User not found." }, { status: 404 });
    if (target.role === "superadmin") {
      return NextResponse.json({ error: "Superadmin accounts can't be revoked here." }, { status: 400 });
    }
    await deleteUser(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[/api/invites DELETE]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not revoke that invite." },
      { status: 500 },
    );
  }
}
