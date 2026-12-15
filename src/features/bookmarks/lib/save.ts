import "server-only";
import { fetchPageTitle, insertWithRandomSlug, normalizeDestination } from "@/features/links";
import { shortUrl } from "@/lib/format";
import { parseTags } from "@/lib/tags";
import { adminClient } from "@/lib/supabase/admin";
import { ownerId } from "@/features/bookmarks/lib/owner";

export type SaveInput = {
  url?: unknown;
  title?: unknown;
  note?: unknown;
  tags?: unknown;
  favorite?: unknown;
  favicon?: unknown;
  shortLink?: unknown;
};

export type SaveResult =
  | { ok: true; created: boolean; id: string; url: string; title: string | null; shortUrl: string | null }
  | { ok: false; status: number; error: string };

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const httpsUrl = (v: unknown) => {
  const s = text(v, 2000);
  return s && /^https?:\/\//i.test(s) ? s : null;
};

/** Save a bookmark from the extension. A URL that's already saved is updated, never duplicated. */
export async function saveFromExtension(input: SaveInput): Promise<SaveResult> {
  const url = normalizeDestination(typeof input.url === "string" ? input.url : "");
  if (!url) return { ok: false, status: 400, error: "A valid http(s) URL is required" };

  const db = adminClient();
  const user_id = await ownerId();
  const { data: existing, error: readError } = await db
    .from("bookmarks")
    .select("id, link_id, title")
    .eq("user_id", user_id)
    .eq("url", url)
    .maybeSingle();
  if (readError) return { ok: false, status: 500, error: readError.message };

  // Only the fields the caller sent change on an update.
  const fields: Record<string, unknown> = {};
  const title = text(input.title, 300);
  if (title) fields.title = title;
  else if (!existing) fields.title = await fetchPageTitle(url);
  if ("note" in input) fields.note = text(input.note, 2000);
  if ("tags" in input) {
    fields.tags = parseTags(Array.isArray(input.tags) ? input.tags.join(",") : String(input.tags ?? ""));
  }
  if (typeof input.favorite === "boolean") fields.is_favorite = input.favorite;
  const favicon = httpsUrl(input.favicon);
  if (favicon) fields.favicon = favicon;

  let id = existing?.id as string | undefined;
  let linkId = (existing?.link_id as string | null) ?? null;
  if (existing) {
    if (Object.keys(fields).length) {
      const { error } = await db.from("bookmarks").update(fields).eq("id", existing.id);
      if (error) return { ok: false, status: 500, error: error.message };
    }
  } else {
    const { data, error } = await db.from("bookmarks").insert({ ...fields, user_id, url }).select("id").single();
    if (error) return { ok: false, status: 500, error: error.message };
    id = data.id;
  }

  let slug: string | null = null;
  if (linkId) {
    const { data } = await db.from("links").select("slug").eq("id", linkId).maybeSingle();
    slug = data?.slug ?? null;
  } else if (input.shortLink === true) {
    const made = await insertWithRandomSlug(db, {
      user_id,
      destination: url,
      title: (fields.title as string | null) ?? existing?.title ?? null,
      tags: (fields.tags as string[] | undefined) ?? [],
    });
    if (made.error || !made.data) return { ok: false, status: 500, error: made.error?.message ?? "Couldn't make a short link" };
    linkId = made.data.id as string;
    slug = made.data.slug as string;
    const { error } = await db.from("bookmarks").update({ link_id: linkId }).eq("id", id!);
    if (error) return { ok: false, status: 500, error: error.message };
  }

  return {
    ok: true,
    created: !existing,
    id: id!,
    url,
    title: (fields.title as string | null | undefined) ?? existing?.title ?? null,
    shortUrl: slug ? shortUrl(slug) : null,
  };
}
