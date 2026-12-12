// Deployment shim for the Vercel connector flow used to publish this project:
// the connector mangles raw JSON file contents, so package.json / tsconfig.json
// / vercel.json are (re)written here from JS objects during `npm install`.
// On a normal deployment (Git import or `vercel` CLI) these files already exist
// with identical content, so this script is a harmless no-op overwrite.
// The project's Install Command is: node setup.mjs && npm install
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const pkg = {
  name: "piliin",
  version: "1.0.0",
  private: true,
  description: "A quiet job radar for OnlineJobs.ph.",
  scripts: {
    dev: "next dev",
    build: "next build",
    start: "next start",
    lint: "next lint",
    typecheck: "tsc --noEmit",
  },
  dependencies: {
    "@fontsource-variable/ibm-plex-sans": "^5.2.8",
    "@fontsource/ibm-plex-mono": "^5.2.8",
    "@sparticuz/chromium-min": "^153.0.0",
    "@supabase/supabase-js": "^2.109.0",
    "lucide-react": "^0.468.0",
    next: "^16.4.6",
    "puppeteer-core": "^25.18.1",
    qrcode: "^1.5.4",
    react: "^19.3.1",
    "react-dom": "^19.3.1",
    "web-push": "^3.6.7",
  },
  devDependencies: {
    "@tailwindcss/postcss": "^4.3.5",
    "@types/node": "^24.19.2",
    "@types/qrcode": "^1.5.6",
    "@types/web-push": "^3.6.4",
    "@types/react": "^19.3.0",
    "@types/react-dom": "^19.3.0",
    tailwindcss: "^4.3.5",
    typescript: "^5.9.3",
  },
  engines: { node: ">=20.9.0" },
};

const tsconfig = {
  compilerOptions: {
    target: "ES2022",
    lib: ["dom", "dom.iterable", "esnext"],
    allowJs: false,
    skipLibCheck: true,
    strict: true,
    noEmit: true,
    esModuleInterop: true,
    module: "esnext",
    moduleResolution: "bundler",
    resolveJsonModule: true,
    isolatedModules: true,
    jsx: "react-jsx",
    incremental: true,
    plugins: [{ name: "next" }],
    paths: { "@/*": ["./*"] },
  },
  include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts", ".next/dev/types/**/*.ts"],
  exclude: ["node_modules"],
};

const vercelConfig = {
  $schema: "https://openapi.vercel.sh/vercel.json",
  crons: [{ path: "/api/scrape", schedule: "0 8 * * *" }],
  functions: {
    "app/api/scrape/route.ts": { maxDuration: 60, memory: 1024 },
  },
};

writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
writeFileSync("tsconfig.json", JSON.stringify(tsconfig, null, 2) + "\n");
writeFileSync("vercel.json", JSON.stringify(vercelConfig, null, 2) + "\n");
console.log("setup.mjs: wrote package.json, tsconfig.json, vercel.json");

// lib/db.ts is large, so the connector deployment ships it as text chunks
// (lib/db.part1.txt … db.part4.txt, with part2 split in two) next to a
// placeholder lib/db.ts.
// Reassemble the real file before `next build` runs. Locally (Git/CLI
// deploys) the chunks are absent and the real lib/db.ts is left untouched.
const dbParts = [
  "lib/db.part1.txt",
  "lib/db.part2a.txt",
  "lib/db.part2b1.txt",
  "lib/db.part2b2.txt",
  "lib/db.part3.txt",
  "lib/db.part4.txt",
];
if (dbParts.every((part) => existsSync(part))) {
  const assembled = dbParts.map((part) => readFileSync(part, "utf8")).join("");
  if (!assembled.includes("upsertSuggestion") || !assembled.includes("SuggestionKind")) {
    throw new Error("setup.mjs: assembled lib/db.ts looks incomplete — refusing to build.");
  }
  // Byte-exactness guard: the connector transport has corrupted a chunk before
  // (a dropped trailing blank line), so refuse to build on any drift.
  const DB_SHA1 = "ebfaabdb041fb1b93647845c047ecc9d3b41079a";
  const actual = createHash("sha1").update(assembled).digest("hex");
  if (actual !== DB_SHA1) {
    throw new Error(`setup.mjs: assembled lib/db.ts sha mismatch (${actual} != ${DB_SHA1}) — refusing to build.`);
  }
  writeFileSync("lib/db.ts", assembled);
  console.log(`setup.mjs: assembled lib/db.ts from ${dbParts.length} chunks (${assembled.length} chars)`);
}
