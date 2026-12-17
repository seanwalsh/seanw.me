"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { insertWithRandomSlug, normalizeDestination } from "@/features/links";
import { parseTags } from "@/lib/tags";

type Supabase = Awaited<ReturnType<typeof requireAdmin>>["supabase"];
export type FormState = { error?: string };

const refresh = () => revalidatePath("/tycho");
const fail = (error: { message: string } | null) => {
  if (error) throw new Error(error.message);
};

/** Write 0..n positions for `ids`, in that order. */
async function renumber(supabase: Supabase, table: "bookmarks" | "bookmark_groups", ids: string[]) {
  const results = await Promise.all(ids.map((id, position) => supabase.from(table).update({ position }).eq("id", id)));
  for (const r of results) fail(r.error);
}

// ---------- groups ----------

export async function createGroup(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase } = await requireAdmin();
  const name = String(form.get("name") ?? "").trim().slice(0, 100);
  if (!name) return { error: "Give the group a name." };
  const { data: last } = await supabase.from("bookmark_groups").select("position").order("position", { ascending: false }).limit(1);
  const { error } = await supabase.from("bookmark_groups").insert({ name, position: (last?.[0]?.position ?? -1) + 1 });
  if (error) return { error: error.code === "23505" ? `You already have a group called "${name}".` : error.message };
  refresh();
  return {};
}

export async function renameGroup(id: string, name: string): Promise<FormState> {
  const { supabase } = await requireAdmin();
  const clean = name.trim().slice(0, 100);
  if (!clean) return { error: "Give the group a name." };
  const { error } = await supabase.from("bookmark_groups").update({ name: clean }).eq("id", id);
  if (error) return { error: error.code === "23505" ? `You already have a group called "${clean}".` : error.message };
  refresh();
  return {};
}

/** Deleting a group keeps its bookmarks: they become ungrouped. */
export async function deleteGroup(id: string) {
  const { supabase } = await requireAdmin();
  fail((await supabase.from("bookmark_groups").delete().eq("id", id)).error);
  refresh();
}

export async function moveGroup(id: string, toIndex: number) {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.from("bookmark_groups").select("id").order("position").order("created_at");
  fail(error);
  const ids = (data ?? []).map((g) => g.id as string).filter((g) => g !== id);
  ids.splice(Math.max(0, Math.min(toIndex, ids.length)), 0, id);
  await renumber(supabase, "bookmark_groups", ids);
  refresh();
}

// ---------- bookmarks ----------

export async function addBookmark(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase } = await requireAdmin();
  const url = normalizeDestination(String(form.get("url") ?? ""));
  if (!url) return { error: "Enter a web address, like https://example.com." };
  const group = String(form.get("group_id") ?? "") || null;
  const { error } = await supabase.from("bookmarks").insert({
    url,
    title: String(form.get("title") ?? "").trim().slice(0, 300) || null,
    tags: parseTags(String(form.get("tags") ?? "")),
    group_id: group,
  });
  if (error) return { error: error.code === "23505" ? "That address is already bookmarked." : error.message };
  refresh();
  return {};
}

export async function updateBookmark(id: string, form: FormData): Promise<FormState> {
  const { supabase } = await requireAdmin();
  const url = normalizeDestination(String(form.get("url") ?? ""));
  if (!url) return { error: "Enter a web address, like https://example.com." };
  const { error } = await supabase
    .from("bookmarks")
    .update({
      url,
      title: String(form.get("title") ?? "").trim().slice(0, 300) || null,
      note: String(form.get("note") ?? "").trim().slice(0, 2000) || null,
      tags: parseTags(String(form.get("tags") ?? "")),
      group_id: String(form.get("group_id") ?? "") || null,
    })
    .eq("id", id);
  if (error) return { error: error.code === "23505" ? "That address is already bookmarked." : error.message };
  refresh();
  return {};
}

export async function setFavorite(id: string, favorite: boolean) {
  const { supabase } = await requireAdmin();
  fail((await supabase.from("bookmarks").update({ is_favorite: favorite }).eq("id", id)).error);
  refresh();
}

export async function deleteBookmark(id: string) {
  const { supabase } = await requireAdmin();
  fail((await supabase.from("bookmarks").delete().eq("id", id)).error);
  refresh();
}

/** Put a bookmark at `toIndex` in a group (null = ungrouped), renumbering that group. */
export async function moveBookmark(id: string, groupId: string | null, toIndex: number) {
  const { supabase } = await requireAdmin();
  fail((await supabase.from("bookmarks").update({ group_id: groupId }).eq("id", id)).error);
  let query = supabase.from("bookmarks").select("id").order("position").order("created_at", { ascending: false });
  query = groupId ? query.eq("group_id", groupId) : query.is("group_id", null);
  const { data, error } = await query;
  fail(error);
  const ids = (data ?? []).map((b) => b.id as string).filter((b) => b !== id);
  ids.splice(Math.max(0, Math.min(toIndex, ids.length)), 0, id);
  await renumber(supabase, "bookmarks", ids);
  refresh();
}

/** Make a short link for a bookmark that doesn't have one yet. */
export async function createShortLink(id: string) {
  const { supabase, user } = await requireAdmin();
  const { data: b, error } = await supabase.from("bookmarks").select("url, title, tags, link_id").eq("id", id).single();
  fail(error);
  if (b!.link_id) return;
  const made = await insertWithRandomSlug(supabase, { user_id: user.id, destination: b!.url, title: b!.title, tags: b!.tags });
  if (made.error || !made.data) throw new Error(made.error?.message ?? "Couldn't make a short link");
  fail((await supabase.from("bookmarks").update({ link_id: made.data.id }).eq("id", id)).error);
  refresh();
}
