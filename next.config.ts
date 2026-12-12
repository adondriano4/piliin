import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep the browser packages out of the server bundle. The Chromium pack is fetched at runtime.
  serverExternalPackages: ["puppeteer-core", "@sparticuz/chromium-min"],
  outputFileTracingIncludes: {
    "/api/scrape": ["./node_modules/@sparticuz/chromium-min/build/**/*"],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "1mb",
    },
  },
};

export default nextConfig;
