"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LogOut, Radar, Settings } from "lucide-react";
import ThemeToggle from "./ThemeToggle";

const links = [
  { href: "/", label: "Jobs" },
  { href: "/settings", label: "Settings" },
];

export default function SiteHeader({
  user,
}: {
  user?: { name: string; role: string } | null;
}) {
  const pathname = usePathname();
  const [signingOut, setSigningOut] = useState(false);
  const onLogin = pathname === "/login";

  async function signOut() {
    setSigningOut(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.href = "/login";
  }

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper/90 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-[1280px] items-center justify-between gap-2 px-3 sm:h-[72px] sm:gap-3 sm:px-6 lg:px-20">
        <Link href={user ? "/" : "/login"} className="flex min-w-0 items-center gap-3" aria-label="Piliin home">
          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-ink text-paper sm:size-10">
            <Radar className="size-5" strokeWidth={2.2} />
          </span>
          <span className="min-w-0 leading-none">
            <span className="block text-[17px] font-semibold tracking-[-0.02em] sm:text-[19px]">Piliin</span>
            <span className="mt-1 hidden truncate font-mono text-[11px] uppercase tracking-[0.08em] text-muted min-[420px]:block">
              OnlineJobs.ph radar
            </span>
          </span>
        </Link>

        {!onLogin && user ? (
          <div className="flex shrink-0 items-center gap-1">
            <nav className="flex items-center gap-1" aria-label="Primary">
              {links.map((link) => {
                const active = pathname === link.href;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={active ? "page" : undefined}
                    className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold transition-colors sm:min-h-11 sm:gap-2 sm:px-4 ${
                      active ? "bg-surface text-ink" : "text-muted hover:bg-surface hover:text-ink"
                    }`}
                  >
                    {link.href === "/settings" ? <Settings className="size-4" /> : null}
                    {link.href === "/settings" ? (
                      <span className="sr-only sm:not-sr-only">{link.label}</span>
                    ) : (
                      <span>{link.label}</span>
                    )}
                  </Link>
                );
              })}
            </nav>
            <span
              className="ml-1 hidden max-w-32 truncate rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-muted md:block"
              title={`${user.name} · ${user.role === "superadmin" ? "Superadmin" : user.role === "guest" ? "Guest" : "Member"}`}
            >
              {user.name}
            </span>
            <ThemeToggle />
            <button
              type="button"
              onClick={signOut}
              disabled={signingOut}
              className="btn btn-ghost btn-sm"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="size-4" />
              <span className="hidden sm:inline">{signingOut ? "Signing out…" : "Sign out"}</span>
            </button>
          </div>
        ) : (
          <ThemeToggle />
        )}
      </div>
    </header>
  );
}
