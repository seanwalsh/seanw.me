import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { SITE_URL } from "@/lib/env";
import { AddBookmark, AddGroup, Board, type Bookmark, type Group } from "@/features/bookmarks";

export const metadata: Metadata = { title: "Bookmarks" };

type Search = { q?: string; tag?: string };

export default async function Bookmarks({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const { supabase } = await requireAdmin();

  let query = supabase
    .from("bookmarks")
    .select("*, link:links(slug)")
    .order("position")
    .order("created_at", { ascending: false });
  if (q) {
    const term = q.replace(/[%,()]/g, " ");
    query = query.or(`title.ilike.%${term}%,url.ilike.%${term}%,note.ilike.%${term}%`);
  }
  if (sp.tag) query = query.contains("tags", [sp.tag]);

  const [{ data, error }, groupRows, tagRows] = await Promise.all([
    query,
    supabase.from("bookmark_groups").select("id, name, position").order("position").order("created_at"),
    supabase.from("bookmarks").select("tags"),
  ]);
  const bookmarks = (data ?? []) as Bookmark[];
  const groups = (groupRows.data ?? []) as Group[];
  const allTags = [...new Set((tagRows.data ?? []).flatMap((r) => r.tags as string[]))].sort();
  const filtered = !!(q || sp.tag);
  const total = tagRows.data?.length ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Bookmarks</h1>
        <AddGroup />
      </div>

      <AddBookmark groups={groups} />

      <search>
        <form className="flex flex-wrap items-end gap-3" action="/tycho">
          <div className="min-w-56 flex-1">
            <label htmlFor="q" className="label">
              Search bookmarks
            </label>
            <input id="q" name="q" type="search" defaultValue={q} className="input" />
          </div>
          <div>
            <label htmlFor="tag" className="label">
              Tag
            </label>
            <select id="tag" name="tag" defaultValue={sp.tag ?? ""} className="input">
              <option value="">All tags</option>
              {allTags.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn-secondary">
            Search
          </button>
          {filtered && (
            <Link href="/tycho" className="btn-ghost">
              Clear
            </Link>
          )}
        </form>
      </search>

      {error && <p className="text-sm text-danger">{error.message}</p>}

      {total === 0 ? (
        <div className="card p-10 text-center text-sm text-muted">
          No bookmarks yet. Add one above, or save a page with the Chrome extension (see <code>extension/README.md</code>).
        </div>
      ) : bookmarks.length === 0 ? (
        <div className="card p-10 text-center text-sm text-muted">No bookmarks match. Try a different search.</div>
      ) : (
        <Board groups={groups} bookmarks={bookmarks} siteUrl={SITE_URL} filtered={filtered} />
      )}
    </div>
  );
}
