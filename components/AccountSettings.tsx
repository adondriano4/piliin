"use client";

import { useEffect, useState } from "react";
import { Check, Download, Loader2, Save, ShieldCheck, Smartphone, UserRound } from "lucide-react";
import type { AppUser } from "@/lib/types";
import GuestInviteRequest from "./GuestInviteRequest";
import UserManagement from "./UserManagement";
import PushNotifications from "./PushNotifications";

type InstallPrompt = {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};

declare global {
  interface Window {
    __piliinDeferredPrompt?: InstallPrompt | null;
  }
}

function SectionTitle({ icon: Icon, title, body }: { icon: typeof UserRound; title: string; body: string }) {
  return (
    <div>
      <h2 className="inline-flex items-center gap-2 text-lg font-semibold tracking-[-0.01em]">
        <Icon className="size-5" />
        {title}
      </h2>
      <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted">{body}</p>
    </div>
  );
}

export default function AccountSettings({ initialUser }: { initialUser: AppUser }) {
  const [user, setUser] = useState(initialUser);
  const [name, setName] = useState(initialUser.name);
  const [savingName, setSavingName] = useState(false);
  const [nameSaved, setNameSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // PWA install
  const [installPrompt, setInstallPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);

  const isAdmin = user.role === "superadmin";
  const isGuest = user.role === "guest";

  useEffect(() => {
    setInstalled(window.matchMedia("(display-mode: standalone)").matches);
    if (window.__piliinDeferredPrompt) setInstallPrompt(window.__piliinDeferredPrompt);
    const onReady = () => setInstallPrompt(window.__piliinDeferredPrompt ?? null);
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
    };
    window.addEventListener("piliin:installready", onReady);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("piliin:installready", onReady);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function saveName() {
    setSavingName(true);
    setError(null);
    setNameSaved(false);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = (await res.json()) as { user?: AppUser; error?: string };
      if (!res.ok || !data.user) throw new Error(data.error || "Could not save your name.");
      setUser(data.user);
      setName(data.user.name);
      setNameSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your name.");
    } finally {
      setSavingName(false);
    }
  }

  async function installApp() {
    if (!installPrompt) {
      setShowInstallHelp(true);
      return;
    }
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") setInstalled(true);
    window.__piliinDeferredPrompt = null;
    setInstallPrompt(null);
  }

  return (
    <div className="mt-10 grid max-w-3xl gap-10 border-t border-line pt-8 sm:mt-14 sm:gap-12 sm:pt-10">
      {error ? (
        <div className="flex items-start justify-between gap-3 rounded-[12px] border border-accent/30 bg-accent-soft px-4 py-3 text-sm text-accent-strong" role="alert">
          <p>{error}</p>
          <button type="button" className="link-underline shrink-0 font-semibold" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Profile */}
      <section aria-label="Your profile">
        <SectionTitle
          icon={UserRound}
          title="Your name"
          body={
            isGuest
              ? "You're using the shared Guest account (000000). Its name stays Guest — request your own invite code below to get a personal saved account."
              : isAdmin
                ? "This is the label on your account. (Your dashboard keeps its original headline — invited friends see “Welcome {name}”.)"
                : "This name greets you on your dashboard as “Welcome {name}”. Change it anytime."
          }
        />
        {!isGuest ? (
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <input
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setNameSaved(false);
              }}
              maxLength={60}
              className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-3.5 text-sm sm:w-auto sm:flex-none sm:basis-72"
              aria-label="Your display name"
            />
            <button type="button" className="btn btn-secondary w-full sm:w-auto" onClick={saveName} disabled={savingName || name.trim() === user.name}>
              {savingName ? <Loader2 className="size-4 animate-spin" /> : nameSaved ? <Check className="size-4" /> : <Save className="size-4" />}
              {nameSaved ? "Saved" : "Save name"}
            </button>
          </div>
        ) : null}
        <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-faint">
          <ShieldCheck className="size-3.5" />
          Signed in as {user.name} · {isAdmin ? "Superadmin" : isGuest ? "Guest" : "Invited member"} ·{" "}
          {isGuest ? "keywords are cached on this device only." : "your list is private to you."}
        </p>
      </section>

      {isGuest ? <GuestInviteRequest /> : null}

      {/* Notifications — superadmin only (invite requests + suggestions/tips) */}
      {isAdmin ? <PushNotifications /> : null}

      {/* Install */}
      <section aria-label="Install Piliin">
        <SectionTitle
          icon={Smartphone}
          title="Install Piliin"
          body="Add Piliin to your home screen and use it like an app — full screen, one tap to open, works on Android and iPhone."
        />
        <div className="mt-4">
          {installed ? (
            <p className="inline-flex items-center gap-2 rounded-lg bg-accent-soft px-3.5 py-2.5 text-sm font-semibold text-accent-strong">
              <Check className="size-4" /> Piliin is installed on this device.
            </p>
          ) : (
            <button type="button" className="btn btn-primary" onClick={installApp}>
              <Download className="size-4" />
              Install app
            </button>
          )}
          {showInstallHelp && !installed ? (
            <div className="mt-3 max-w-xl rounded-[12px] border border-line bg-card p-4 text-sm leading-relaxed text-muted">
              <p><strong className="text-ink">iPhone (Safari):</strong> tap Share, then “Add to Home Screen”.</p>
              <p className="mt-1.5"><strong className="text-ink">Android (Chrome):</strong> tap the ⋮ menu, then “Install app” / “Add to Home screen”. If you don't see it, this browser may have already offered it — check the address bar icon.</p>
              <p className="mt-1.5"><strong className="text-ink">Desktop (Chrome/Edge):</strong> click the install icon in the address bar.</p>
            </div>
          ) : null}
        </div>
      </section>

      {/* User Management — superadmin only */}
      {isAdmin ? <UserManagement currentUser={user} /> : null}
    </div>
  );
}
