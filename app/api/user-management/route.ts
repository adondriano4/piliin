import { NextRequest, NextResponse } from "next/server";
import {
  INACTIVE_DELETE_DAYS,
  approveInviteRequest,
  deleteInactiveUsers,
  deleteUser,
  listInviteRequests,
  listSuggestions,
  listUsers,
  rejectInviteRequest,
} from "@/lib/db";
import { getUserFromRequest } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireAdmin(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return { admin: null, response: NextResponse.json({ error: "Not signed in." }, { status: 401 }) };
  }
  if (user.role !== "superadmin") {
    return {
      admin: null,
      response: NextResponse.json({ error: "Only the superadmin can manage users." }, { status: 403 }),
    };
  }
  return { admin: user, response: null };
}

export async function GET(request: NextRequest) {
  try {
    const { admin, response } = await requireAdmin(request);
    if (!admin) return response;
    // Opening User Management also performs the 60-day inactivity cleanup.
    const deletedInactive = await deleteInactiveUsers(INACTIVE_DELETE_DAYS);
    const [users, requests, suggestions] = await Promise.all([
      listUsers(),
      listInviteRequests(50),
      listSuggestions(),
    ]);
    return NextResponse.json({
      users,
      requests,
      suggestions,
      inactiveDeleteDays: INACTIVE_DELETE_DAYS,
      deletedInactive,
    });
  } catch (err) {
    console.error("[/api/user-management GET]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not load user management." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { admin, response } = await requireAdmin(request);
    if (!admin) return response;
    const body = (await request.json()) as { action?: unknown; requestId?: unknown; id?: unknown };
    const requestId =
      typeof body.requestId === "string" ? body.requestId : typeof body.id === "string" ? body.id : "";
    if (!requestId) return NextResponse.json({ error: "A request id is required." }, { status: 400 });

    if (body.action === "approve") {
      const result = await approveInviteRequest(requestId);
      return NextResponse.json(result);
    }
    if (body.action === "reject") {
      const inviteRequest = await rejectInviteRequest(requestId);
      return NextResponse.json({ request: inviteRequest });
    }
    return NextResponse.json({ error: "Action must be approve or reject." }, { status: 400 });
  } catch (err) {
    console.error("[/api/user-management PATCH]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not review that request." },
      { status: 400 },
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { admin, response } = await requireAdmin(request);
    if (!admin) return response;
    const id = request.nextUrl.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "A user id is required." }, { status: 400 });
    if (id === admin.id) {
      return NextResponse.json({ error: "You can't delete your own superadmin account." }, { status: 400 });
    }
    const deleted = await deleteUser(id);
    if (!deleted) return NextResponse.json({ error: "User not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[/api/user-management DELETE]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not delete that user." },
      { status: 400 },
    );
  }
}
