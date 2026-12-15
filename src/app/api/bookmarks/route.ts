import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { saveFromExtension } from "@/features/bookmarks";

export const dynamic = "force-dynamic";

// The extension calls from a chrome-extension:// origin, so answer preflights. The bearer token is the lock.
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-max-age": "86400",
};
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: CORS });

function authorized(request: NextRequest) {
  const secret = process.env.BOOKMARKS_TOKEN;
  const given = request.headers.get("authorization") ?? "";
  if (!secret) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

/** Lets the extension's options page check the URL and token. */
export function GET(request: NextRequest) {
  return authorized(request) ? json({ ok: true }) : json({ error: "unauthorized" }, 401);
}

export async function POST(request: NextRequest) {
  if (!authorized(request)) return json({ error: "unauthorized" }, 401);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return json({ error: "Send a JSON body" }, 400);
  try {
    const result = await saveFromExtension(body);
    return result.ok ? json(result, result.created ? 201 : 200) : json({ error: result.error }, result.status);
  } catch (e) {
    console.error("bookmarks", e);
    return json({ error: "Couldn't save the bookmark" }, 500);
  }
}
