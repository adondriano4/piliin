"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, Check, Loader2 } from "lucide-react";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

type PushState =
  | "loading"
  | "unsupported"
  | "denied"
  | "off"
  | "on"
  | "error";

/**
 * Superadmin-only device notifications. Each browser/device opts in once from
 * Settings; new invite requests and suggestion/tip messages then arrive as
 * real phone/laptop notifications even when Piliin is closed.
 */
export default function PushNotifications() {
  const [state, setState] = useState<PushState>("loading");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [vapidKey, setVapidKey] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
      setVapidKey(key || null);
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setState("unsupported");
        return;
      }
      if (Notification.permission === "denied") {
        setState("denied");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      setState(subscription ? "on" : "off");
    } catch {
      setState("error");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function enable() {
    setBusy(true);
    setNote("");
    try {
      if (!vapidKey) {
        setNote("Push isn't configured on the server yet.");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "denied" : "off");
          setNote(
            permission === "denied"
              ? "Notifications are blocked for this site. Allow them in your browser settings, then try again."
              : "Notification permission wasn't granted.",
          );
          return;
        }
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidKey) as BufferSource,
        });
      }
      const res = await fetch("/api/push", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subscription: subscription.toJSON(), userAgent: navigator.userAgent }),
      });
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(payload?.error ?? "Could not enable notifications.");
      setState("on");
      setNote("This device will now get Piliin notifications.");
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Could not enable notifications.");
      void refresh();
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setNote("");
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        const endpoint = subscription.endpoint;
        await subscription.unsubscribe().catch(() => undefined);
        await fetch(`/api/push?endpoint=${encodeURIComponent(endpoint)}`, { method: "DELETE" }).catch(
          () => undefined,
        );
      }
      setState("off");
      setNote("Notifications are off on this device.");
    } catch {
      setNote("Could not turn notifications off here. Try again.");
      void refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Notifications">
      <div>
        <h2 className="inline-flex items-center gap-2 text-lg font-semibold tracking-[-0.01em]">
          <Bell className="size-5" />
          Notifications
        </h2>
        <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted">
          Get a real phone/laptop notification when someone requests an invite code or sends a
          suggestion or tip note. Enable it once on each device you use.
        </p>
      </div>
      <p className="mt-4 text-sm" role="status">
        {state === "loading" && <span className="text-muted">Checking this device…</span>}
        {state === "on" && (
          <span className="inline-flex items-center gap-2 rounded-lg bg-accent-soft px-3.5 py-2.5 font-semibold text-accent-strong">
            <Check className="size-4" /> On for this device
          </span>
        )}
        {state === "off" && <span className="text-muted">Off on this device.</span>}
        {state === "denied" && (
          <span className="text-accent-strong">
            Blocked by the browser. Allow notifications for this site, then reload.
          </span>
        )}
        {state === "unsupported" && (
          <span className="text-muted">
            This browser can&apos;t do push notifications. On iPhone, add Piliin to your Home Screen
            first, then open it from there.
          </span>
        )}
        {state === "error" && <span className="text-accent-strong">Couldn&apos;t check this device.</span>}
      </p>
      {note && <p className="mt-2 max-w-xl text-sm text-muted">{note}</p>}
      <div className="mt-4">
        {state === "on" ? (
          <button type="button" className="btn btn-secondary" onClick={disable} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <BellOff className="size-4" />}
            Turn off on this device
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            onClick={enable}
            disabled={busy || state === "loading" || state === "unsupported" || state === "denied"}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Bell className="size-4" />}
            Enable on this device
          </button>
        )}
      </div>
    </section>
  );
}
