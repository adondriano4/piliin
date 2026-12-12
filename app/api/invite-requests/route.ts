import { after, NextRequest, NextResponse } from "next/server";
import { checkInviteCodeAvailability, createInviteRequest, getInviteRequestByCode, getInviteRequestById } from "@/lib/db";
import { getUserFromRequest } from "@/lib/auth";
import { notifyAdmin } from "@/lib/push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Guest invite-code requests.
 * GET ?code=123456 checks availability before the guest submits.
 * GET ?id=<request-id> lets the guest see whether their request was reviewed.
 * GET ?statusCode=123456 finds the newest request for that code, so a guest can
 * check pending/approved/rejected from another device with only the requested code.
 * POST creates a pending request for superadmin approval.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

    const id = request.nextUrl.searchParams.get("id");
    if (id) {
      const inviteRequest = await getInviteRequestById(id);
      if (!inviteRequest) return NextResponse.json({ error: "Request not found." }, { status: 404 });
      return NextResponse.json({ request: inviteRequest });
    }

    const statusCode = request.nextUrl.searchParams.get("statusCode");
    if (statusCode !== null) {
      if (user.role !== "guest") {
        return NextResponse.json(
          { error: "Invite-request status checks are only for the shared Guest account." },
          { status: 403 },
        );
      }
      const cleanStatusCode = statusCode.trim();
      if (!/^[0-9]{6}$/.test(cleanStatusCode)) {
        return NextResponse.json({ error: "Use exactly 6 numbers." }, { status: 400 });
      }
      const inviteRequest = await getInviteRequestByCode(cleanStatusCode);
      return NextResponse.json({
        code: cleanStatusCode,
        found: Boolean(inviteRequest),
        status: inviteRequest?.status ?? "not_found",
        request: inviteRequest,
      });
    }

    const code = request.nextUrl.searchParams.get("code");
    if (code !== null) {
      const availability = await checkInviteCodeAvailability(code);
      return NextResponse.json({ code: code.trim(), ...availability });
    }

    return NextResponse.json(
      { error: "Pass a code to check availability, a statusCode to check a request, or an id to load a request." },
      { status: 400 },
    );
  } catch (err) {
    console.error("[/api/invite-requests GET]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not check that code." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    if (user.role !== "guest") {
      return NextResponse.json(
        { error: "Invite-code requests are only for the shared Guest account." },
        { status: 403 },
      );
    }
    const body = (await request.json()) as { name?: unknown; requested_code?: unknown; code?: unknown };
    const name = typeof body.name === "string" ? body.name : "";
    const requested_code =
      typeof body.requested_code === "string"
        ? body.requested_code
        : typeof body.code === "string"
          ? body.code
          : "";
    const inviteRequest = await createInviteRequest({ name, requested_code });
    // Ping the superadmin's devices (best-effort, runs after the response).
    after(async () => {
      await notifyAdmin({
        title: "New invite request",
        body: `${name.trim()} asked for code ${inviteRequest.requested_code}. Open Settings → User Management to review.`,
        url: "/settings",
      });
    });
    return NextResponse.json({ request: inviteRequest }, { status: 201 });
  } catch (err) {
    console.error("[/api/invite-requests POST]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not send that request." },
      { status: 400 },
    );
  }
}
