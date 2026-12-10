import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import type { FileRow } from "@/lib/files/shared";

export const PAGE_SIZE = 100;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type Feed = { id: string; name: string };

/** The feed behind a secret token, or null. Uses the secret-key client: readers have no session. */
export async function loadFeed(token: string): Promise<Feed | null> {
  if (!TOKEN_PATTERN.test(token)) return null;
  const { data } = await adminClient()
    .from("collections")
    .select("id, name")
    .eq("kind", "opds")
    .eq("feed_token", token)
    .maybeSingle<Feed>();
  return data;
}

export type FeedPage = { files: FileRow[]; total: number; page: number; pages: number };

/** One page of the feed's files, never including the trash, in title order. */
export async function loadFiles(feedId: string, requested: number): Promise<FeedPage> {
  const page = Math.max(1, Math.floor(requested) || 1);
  const { data, count } = await adminClient()
    .from("files")
    .select("*, collection_files!inner(collection_id)", { count: "exact" })
    .eq("collection_files.collection_id", feedId)
    .is("trashed_at", null)
    .order("title")
    .order("id")
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  const total = count ?? 0;
  return { files: (data ?? []) as unknown as FileRow[], total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

/** A file in this feed, or null: a feed's token never opens a file outside it. */
export async function loadFeedFile(feedId: string, fileId: string): Promise<FileRow | null> {
  if (!/^[0-9a-f-]{36}$/.test(fileId)) return null;
  const { data } = await adminClient()
    .from("files")
    .select("*, collection_files!inner(collection_id)")
    .eq("id", fileId)
    .eq("collection_files.collection_id", feedId)
    .is("trashed_at", null)
    .maybeSingle();
  return data as unknown as FileRow | null;
}
