import { after, NextRequest, NextResponse } from "next/server";
import {
  deleteSuggestion,
  getSuggestion,
  listSuggestions,
  markSuggestionRead,
  upsertSuggestion,
} from "@/lib/db";
import { getUserFromRequest } from "@/lib/auth";
import { notifyAdmin } from "@/lib/push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Suggestions ("Send to Admin" in Settings).
 * - Members send one active message; sending again replaces it (unread again).
 * - The superadmin lists them in User Management, marks read, and deletes.
 * - Guest (shared 000000) cannot send — feedback stays tied to a real person.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    if (request.nextUrl.searchParams.get("mine") === "1") {
      const kind = request.nextUrl.searchParams.get("kind") === "tip" ? "tip" : "suggestion";
      const suggestion = user.role === "guest" ? null : await getSuggestion(user.id, kind);
      return NextResponse.json({ suggestion });
    }
    if (user.role !== "superadmin") {
      return NextResponse.json({ error: "Only the superadmin can read suggestions." }, { status: 403 });
    }
    return NextResponse.json({ suggestions: await listSuggestions() });
  } catch (err) {
    console.error("[/api/suggestions GET]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not load suggestions." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    if (user.role === "guest") {
      return NextResponse.json(
        { error: "Guest mode can't send suggestions. Request your own invite code first so the Admin knows who it's from." },
        { status: 400 },
      );
    }
    if (user.role === "superadmin") {
      return NextResponse.json(
        { error: "You're the Admin — suggestions from members appear in User Management." },
        { status: 400 },
      );
    }
    const body = (await request.json().catch(() => ({}))) as { message?: unknown; kind?: unknown };
    if (typeof body.message !== "string") {
      return NextResponse.json({ error: "Write a message first — even one sentence helps." }, { status: 400 });
    }
    // "tip" marks a note sent with a donation from the Donate section; it
    // lives beside (never replaces) the person's regular suggestion.
    const kind = body.kind === "tip" ? "tip" : "suggestion";
    const suggestion = await upsertSuggestion(user.id, body.message, kind);
    // Ping the superadmin's devices (best-effort, runs after the response).
    after(async () => {
      const preview =
        suggestion.message.length > 90 ? `${suggestion.message.slice(0, 90)}…` : suggestion.message;
      await notifyAdmin({
        title: kind === "tip" ? "New tip note ☕" : "New suggestion",
        body: `${user.name}: ${preview}`,
        url: "/settings",
      });
    });
    return NextResponse.json({ suggestion });
  } catch (err) {
    console.error("[/api/suggestions POST]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not send your suggestion." },
      { status: 400 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    if (user.role !== "superadmin") {
      return NextResponse.json({ error: "Only the superadmin can manage suggestions." }, { status: 403 });
    }
    const body = (await request.json().catch(() => ({}))) as { id?: unknown };
    if (typeof body.id !== "string" || !body.id) {
      return NextResponse.json({ error: "A suggestion id is required." }, { status: 400 });
    }
    const marked = await markSuggestionRead(body.id);
    if (!marked) return NextResponse.json({ error: "Suggestion not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[/api/suggestions PATCH]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not mark that as read." },
      { status: 500 },
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    if (user.role !== "superadmin") {
      return NextResponse.json({ error: "Only the superadmin can manage suggestions." }, { status: 403 });
    }
    const id = request.nextUrl.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "A suggestion id is required." }, { status: 400 });
    const deleted = await deleteSuggestion(id);
    if (!deleted) return NextResponse.json({ error: "Suggestion not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[/api/suggestions DELETE]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not delete that suggestion." },
      { status: 500 },
    );
  }
}
