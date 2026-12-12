import { iconPng } from "@/lib/icon-png";

export const runtime = "nodejs";

/** Serves the PWA/app PNG icons (rendered by lib/icon-png.ts). */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  const png = iconPng(name);
  if (!png) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(png), {
    headers: {
      "content-type": "image/png",
      "content-length": String(png.length),
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
}
