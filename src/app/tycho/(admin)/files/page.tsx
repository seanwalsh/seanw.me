import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Pagination } from "@/components/composites/pagination";
import { FileList } from "@/features/files";
import { Uploader } from "@/features/files";
import { requireAdmin } from "@/lib/auth";
import { HiddenToggle } from "@/features/files";
import { TagFilter } from "@/features/files";
import { ViewToggle } from "@/features/files";
import { filesView } from "@/features/files";
import { showHidden } from "@/features/files";
import { toListItems } from "@/features/files";
import { CATEGORIES, TYPES, type Collection, type FileRow } from "@/features/files";
import { formatNumber } from "@/lib/format";

export const metadata: Metadata = { title: "Files" };

const PER_PAGE = [25, 50, 100, 200] as const;
const DEFAULT_PER_PAGE = 50;
const SORTS = {
  newest: { label: "Newest added", column: "created_at", ascending: false },
  oldest: { label: "Oldest added", column: "created_at", ascending: true },
  taken: { label: "Date taken", column: "taken_at", ascending: false },
  title: { label: "Title A–Z", column: "title", ascending: true },
  largest: { label: "Largest", column: "size_bytes", ascending: false },
  smallest: { label: "Smallest", column: "size_bytes", ascending: true },
} as const;
type SortKey = keyof typeof SORTS;

type Search = { q?: string; type?: string; tags?: string; collection?: string; sort?: string; page?: string; per?: string };

/**
 * A PostgREST filter matching `word` anywhere in the title or any filename, taken literally.
 * `filenames` is a computed column: the first filename and every other one it was uploaded under.
 */
function titleOrNameHas(word: string) {
  const like = `%${word.replace(/[\\%_]/g, "\\$&")}%`;
  const quoted = `"${like.replace(/[\\"]/g, "\\$&")}"`;
  return `title.ilike.${quoted},filenames.ilike.${quoted}`;
}

function hrefWith(sp: Search, patch: Partial<Search>) {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...sp, page: undefined, ...patch })) if (v) next.set(k, v);
  const s = next.toString();
  return `/tycho/files${s ? `?${s}` : ""}`;
}

export default async function Files({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  const [shown, view] = await Promise.all([showHidden(), filesView()]);

  const sort = SORTS[sp.sort && Object.hasOwn(SORTS, sp.sort) ? (sp.sort as SortKey) : "newest"];
  // `type` is either a category ("audio") or one MIME type.
  const mimes = TYPES.filter((t) => t.category === sp.type || t.mime === sp.type).map((t) => t.mime);
  const type = mimes.length ? sp.type! : "";
  const activeTags = sp.tags?.split(",").filter(Boolean) ?? [];
  const q = sp.q?.trim() ?? "";
  // PostgREST reads `*` as a wildcard and offers no escape, so treat it as a space.
  const words = q.split(/[\s*]+/).filter(Boolean).slice(0, 8);
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const perPage = PER_PAGE.find((n) => n === Number(sp.per)) ?? DEFAULT_PER_PAGE;

  let query = supabase
    .from("files")
    .select(sp.collection ? "*, collection_files!inner(collection_id)" : "*", { count: "exact" })
    .is("trashed_at", null)
    .order(sort.column, { ascending: sort.ascending, nullsFirst: false })
    .order("id")
    .range((page - 1) * perPage, page * perPage - 1);
  for (const word of words) query = query.or(titleOrNameHas(word));
  if (!shown) query = query.eq("hidden", false);
  if (sp.collection) query = query.eq("collection_files.collection_id", sp.collection);
  if (type) query = query.in("mime_type", mimes);
  if (activeTags.length) query = query.contains("tags", activeTags);

  const [files, tagRows, collectionRows] = await Promise.all([
    query,
    supabase.rpc("file_tags", { p_include_hidden: shown }),
    supabase.from("collections").select("id, name").order("name"),
  ]);
  const rows = (files.data ?? []) as unknown as FileRow[];
  const count = files.count ?? 0;
  const pages = Math.max(1, Math.ceil(count / perPage));
  // A stale link or a shrunk filter can point past the end; land on the last page instead.
  if (page > pages && count > 0) redirect(hrefWith(sp, { page: String(pages) }));
  const collections = (collectionRows.data ?? []) as Collection[];
  const current = collections.find((c) => c.id === sp.collection);
  const allTags = [...new Set([...((tagRows.data ?? []) as string[]), ...activeTags])].sort();
  const filtered = !!(words.length || type || activeTags.length || sp.collection);

  const items = await toListItems(rows, (tag) => hrefWith(sp, { tags: tag }), view === "grid" ? "md" : "sm");
  const error = files.error ?? tagRows.error ?? collectionRows.error;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">{current ? current.name : "Files"}</h1>
        <div className="flex flex-wrap gap-2">
          <HiddenToggle shown={shown} />
          <Link href="/tycho/files/collections" className="btn-ghost">
            Collections
          </Link>
          <Link href="/tycho/files/trash" className="btn-ghost">
            Trash
          </Link>
        </div>
      </div>

      <Uploader collections={collections} collectionId={current?.id} allTags={allTags} />

      {/* Keyed on everything but tags, so picking tags doesn't remount (and close) the tag filter. */}
      {/* next/form navigates in place, so applying filters doesn't reload the page and end an upload. */}
      <Form key={hrefWith(sp, { tags: undefined })} className="flex flex-wrap items-end gap-3" action="/tycho/files">
        <div className="min-w-56 flex-1">
          <label htmlFor="q" className="label">
            Search
          </label>
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Title or filename" className="input" />
        </div>
        <div>
          <label htmlFor="type" className="label">
            Type
          </label>
          <select id="type" name="type" defaultValue={type} className="input">
            <option value="">All types</option>
            {Object.entries(CATEGORIES).map(([category, name]) => (
              <optgroup key={category} label={name}>
                <option value={category}>All {name.toLowerCase()}</option>
                {TYPES.filter((t) => t.category === category).map((t) => (
                  <option key={t.mime} value={t.mime}>
                    {t.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="collection" className="label">
            Collection
          </label>
          <select id="collection" name="collection" defaultValue={sp.collection ?? ""} className="input">
            <option value="">All files</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="sort" className="label">
            Sort by
          </label>
          <select id="sort" name="sort" defaultValue={sp.sort ?? "newest"} className="input">
            {Object.entries(SORTS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </div>
        {allTags.length > 0 && <TagFilter tags={allTags} active={activeTags} />}
        {sp.tags && <input type="hidden" name="tags" value={sp.tags} />}
        {sp.per && <input type="hidden" name="per" value={sp.per} />}
        <button type="submit" className="btn-secondary">
          Apply
        </button>
        {filtered && (
          <Link href="/tycho/files" className="btn-ghost">
            Clear filters
          </Link>
        )}
      </Form>

      {activeTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted">Tagged</span>
          <ul aria-label="Active tag filters" className="flex flex-wrap gap-2">
            {activeTags.map((t) => (
              <li key={t}>
                <Link
                  href={hrefWith(sp, { tags: activeTags.filter((a) => a !== t).join(",") || undefined })}
                  className="flex min-h-8 items-center gap-1.5 rounded-full border border-accent bg-accent/10 py-1 pr-2 pl-3 hover:bg-accent/20"
                >
                  #{t}
                  <span aria-hidden className="text-muted">
                    ✕
                  </span>
                  <span className="sr-only">(remove this tag filter)</span>
                </Link>
              </li>
            ))}
          </ul>
          {activeTags.length > 1 && (
            <Link href={hrefWith(sp, { tags: undefined })} className="btn-ghost px-2 py-1 text-xs">
              Clear tags
            </Link>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted">
          {formatNumber(count)} {count === 1 ? "file" : "files"}
          {pages > 1 && ` · page ${page} of ${pages}`}
        </p>
        <ViewToggle view={view} />
      </div>
      {error && <p className="text-sm text-danger">{error.message}</p>}
      {!error && rows.length === 0 && (
        <div className="card p-10 text-center text-sm text-muted">
          {filtered ? "No files match these filters." : "No files yet. Drop a file above to start."}
        </div>
      )}
      <FileList items={items} collections={collections} collectionId={current?.id} allTags={allTags} view={view} />

      <Pagination
        page={page}
        pages={pages}
        total={count}
        perPage={perPage}
        perPageOptions={PER_PAGE}
        href={(p) => hrefWith(sp, { page: p > 1 ? String(p) : undefined })}
        action="/tycho/files"
        params={{ ...sp, page: undefined, per: undefined }}
        noun={["file", "files"]}
      />
    </div>
  );
}
