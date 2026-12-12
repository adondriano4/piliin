import { NextResponse } from "next/server";
import { deletePushSubscription, upsertPushSubscription } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { pushConfigured } from "@/lib/push";

export const runtime = "nodejs";

/** Superadmin-only: register/unregister this device for Web Push. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (user.role !== "superadmin") {
    return NextResponse.json({ error: "Only the superadmin gets push notifications." }, { status: 403 });
  }
  return NextResponse.json({ configured: pushConfigured() });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (user.role !== "superadmin") {
    return NextResponse.json({ error: "Only the superadmin gets push notifications." }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as {
    subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    userAgent?: string;
  } | null;
  const subscription = body?.subscription;
  if (!subscription?.endpoint || !subscription.keys?.p256dh || !subscription.keys.auth) {
    return NextResponse.json({ error: "Incomplete push subscription." }, { status: 400 });
  }
  try {
    const saved = await upsertPushSubscription(user.id, {
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      userAgent: body?.userAgent ?? request.headers.get("user-agent") ?? null,
    });
    return NextResponse.json({ subscription: { id: saved.id, endpoint: saved.endpoint } });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not save subscription." },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (user.role !== "superadmin") {
    return NextResponse.json({ error: "Only the superadmin gets push notifications." }, { status: 403 });
  }
  const url = new URL(request.url);
  const endpoint = url.searchParams.get("endpoint")?.trim();
  if (!endpoint) return NextResponse.json({ error: "endpoint is required." }, { status: 400 });
  const removed = await deletePushSubscription(user.id, endpoint);
  return NextResponse.json({ removed });
}
