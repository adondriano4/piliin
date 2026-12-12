import type { Metadata, Viewport } from "next";
import "@fontsource-variable/ibm-plex-sans";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./globals.css";
import SiteHeader from "@/components/SiteHeader";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: {
    default: "Piliin — OnlineJobs.ph job radar",
    template: "%s · Piliin",
  },
  description:
    "Piliin scans OnlineJobs.ph for your preferred keywords, filters out excluded terms, and keeps direct apply links in one quiet list. Pure keyword matching, no AI.",
  manifest: "/manifest.webmanifest",
  applicationName: "Piliin",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Piliin" },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f7f5" },
    { media: "(prefers-color-scheme: dark)", color: "#121211" },
  ],
};

// Runs before first paint: saved choice wins, otherwise follow the OS.
const themeInitScript = `(function(){try{var t=localStorage.getItem("piliin-theme");if(t==="dark"||(!t&&window.matchMedia("(prefers-color-scheme: dark)").matches)){document.documentElement.classList.add("dark")}}catch(e){}})();`;

// Capture Android/Chrome's install prompt before React mounts so the
// Settings "Install app" button can trigger it later.
const installCaptureScript = `(function(){window.__piliinDeferredPrompt=null;window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__piliinDeferredPrompt=e;window.dispatchEvent(new Event("piliin:installready"))});})();`;

const serviceWorkerScript = `if("serviceWorker" in navigator){window.addEventListener("load",function(){navigator.serviceWorker.register("/sw.js").catch(function(){})})}`;

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await getCurrentUser();
  return (
    <html lang="en" data-type="software" data-radius="soft" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <script dangerouslySetInnerHTML={{ __html: installCaptureScript }} />
        <script dangerouslySetInnerHTML={{ __html: serviceWorkerScript }} />
      </head>
      <body className="flex min-h-dvh flex-col bg-paper font-sans text-ink">
        <SiteHeader user={user} />
        <main className="mx-auto w-full min-w-0 max-w-[1280px] flex-1 px-4 pb-16 pt-6 sm:px-6 sm:pb-20 sm:pt-14 lg:px-20">
          {children}
        </main>
        <footer className="border-t border-line">
          <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-8 text-sm text-muted sm:px-6 lg:px-20">
            <p>
              <span className="font-semibold text-ink">Piliin</span> — a quiet job radar for OnlineJobs.ph.
              Listings belong to their posters; always apply on OnlineJobs.ph. Made with ❤️ by{" "}
              <span className="font-semibold text-ink">Andrian Dabu</span>.
            </p>
            <p className="font-mono text-xs uppercase tracking-[0.08em]">Keyword matching only · No AI</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
