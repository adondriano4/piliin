import webpush from "web-push";
import { deletePushSubscriptionByEndpoint, listPushSubscriptions, listUsers } from "./db";

/**
 * Web Push notifications for the superadmin.
 *
 * One row per browser/device (see push_subscriptions). Sending is best-effort:
 * a dead endpoint is pruned, and misconfigured VAPID keys simply skip without
 * breaking whatever flow (invite request, suggestion, tip) triggered the ping.
 */

let configured: boolean | null = null;

function configure(): boolean {
  if (configured !== null) return configured;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:admindrin14@example.com";
  if (!publicKey || !privateKey) {
    configured = false;
    return configured;
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);
  configured = true;
  return configured;
}

export function pushConfigured(): boolean {
  return configure();
}

async function sendToUserDevices(
  userId: string,
  payload: { title: string; body: string; url: string },
): Promise<{ sent: number; failed: number }> {
  if (!configure()) return { sent: 0, failed: 0 };
  let subscriptions;
  try {
    subscriptions = await listPushSubscriptions(userId);
  } catch (error) {
    console.warn("[push] Could not load subscriptions:", error);
    return { sent: 0, failed: 0 };
  }
  if (subscriptions.length === 0) return { sent: 0, failed: 0 };

  const body = JSON.stringify(payload);
  let sent = 0;
  let failed = 0;
  await Promise.all(
    subscriptions.map(async (subscription) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          body,
          { TTL: 60 * 60 },
        );
        sent++;
      } catch (error) {
        failed++;
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          // Endpoint is gone (uninstalled / expired): forget it quietly.
          await deletePushSubscriptionByEndpoint(subscription.endpoint).catch(() => undefined);
        } else {
          console.warn("[push] send failed:", status ?? error);
        }
      }
    }),
  );
  return { sent, failed };
}

/** Pushed for new invite requests and new suggestion/tip messages. */
export async function notifyAdmin(input: {
  title: string;
  body: string;
  url?: string;
}): Promise<void> {
  try {
    const users = await listUsers();
    const superadmin = users.find((u) => u.role === "superadmin");
    if (!superadmin) return;
    await sendToUserDevices(superadmin.id, {
      title: input.title,
      body: input.body,
      url: input.url ?? "/settings",
    });
  } catch (error) {
    console.warn("[push] notifyAdmin failed:", error);
  }
}
