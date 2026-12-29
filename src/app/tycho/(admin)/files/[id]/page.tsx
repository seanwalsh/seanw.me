import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/primitives/action-button";
import { ClickToPreview } from "@/features/files";
import { ThumbnailButton } from "@/features/files";
import { TagField } from "@/features/files";
import { requireAdmin } from "@/lib/auth";
import { showHidden } from "@/features/files";
import { presignThumb, presignView } from "@/features/files";
import { canHaveThumbnail, formatBytes, hasThumbnail, isImage, originalKey, typeOfMime, type Collection, type FileRow } from "@/features/files";
import { formatDate } from "@/lib/format";
import { addToCollection, removeFromCollection, saveFile, setTrashed } from "@/features/files";

export const metadata: Metadata = { title: "File" };

export default async function FileDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireAdmin();
  const shown = await showHidden();

  const [{ data: file }, collectionRows, memberRows, tagRows] = await Promise.all([
    supabase.from("files").select("*").eq("id", id).maybeSingle<FileRow>(),
    supabase.from("collections").select("id, name").order("name"),
    supabase.from("collection_files").select("collection_id").eq("file_id", id),
    supabase.rpc("file_tags", { p_include_hidden: shown }),
  ]);
  if (!file) notFound();

  const collections = (collectionRows.data ?? []) as Collection[];
  const memberOf = new Set((memberRows.data ?? []).map((m) => m.collection_id as string));
  const key = originalKey(file.hash, file.original_filename);
  const category = typeOfMime(file.mime_type)?.category;
  // Only PDFs play in the browser's viewer; other documents show their thumbnail, if any.
  const playable = category === "audio" || category === "video" ? category : file.mime_type === "application/pdf" ? "pdf" : null;
  const [preview, view, download] = await Promise.all([
    hasThumbnail(file) ? presignThumb(file, "md") : null,
    presignView(key),
    presignView(key, file.original_filename),
  ]);
  // Browsers can't show TIFF, and an SVG opened directly can run scripts, so those download instead.
  const openable = file.mime_type !== "image/tiff" && file.mime_type !== "image/svg+xml";

  const details: [string, string][] = [
    ["Original filename", file.original_filename],
    ...((file.other_filenames ?? []).length ? [["Also uploaded as", file.other_filenames.join("\n")] as [string, string]] : []),
    ["Type", typeOfMime(file.mime_type)?.label ?? file.mime_type],
    ["Size", formatBytes(file.size_bytes)],
    ...(file.width ? [["Dimensions", `${file.width} × ${file.height}`] as [string, string]] : []),
    ["Added", formatDate(file.created_at, true)],
    ...Object.entries(file.metadata)
      .filter(([k]) => !k.startsWith("_"))
      .map(([k, v]): [string, string] => [k, String(v)]),
  ];

  return (
    <div className="space-y-6">
      <Link href={file.trashed_at ? "/tycho/files/trash" : "/tycho/files"} className="text-sm text-muted hover:text-fg">
        ← {file.trashed_at ? "Trash" : "Files"}
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="min-w-0 break-words text-2xl font-semibold">
          {file.title}
          {file.hidden && <span className="ml-3 rounded-full border border-border px-2 py-0.5 align-middle text-xs font-normal text-muted">Hidden</span>}
        </h1>
        <div className="flex gap-2">
          <ActionButton
            action={setTrashed.bind(null, [file.id], !file.trashed_at)}
            className={file.trashed_at ? "btn-secondary" : "btn-danger"}
          >
            {file.trashed_at ? "Restore" : "Move to trash"}
          </ActionButton>
        </div>
      </div>

      {file.trashed_at && (
        <p role="status" className="card px-4 py-3 text-sm">
          This file is in the trash.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="card flex flex-col items-center gap-3 self-start p-3">
          {isImage(file.mime_type) && preview ? (
            <a href={openable ? view : download} target={openable ? "_blank" : undefined} rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element -- presigned S3 URL, already a thumbnail */}
              <img src={preview} alt={file.title} className="max-h-[70vh] max-w-full rounded-md" />
            </a>
          ) : playable ? (
            <>
              <ClickToPreview
                kind={playable}
                src={view}
                title={file.title}
                poster={preview}
                size={formatBytes(file.size_bytes)}
              />
              {playable === "pdf" && (
                <a href={view} target="_blank" rel="noreferrer" className="text-sm text-accent hover:underline">
                  Open in a new tab
                </a>
              )}
            </>
          ) : (
            <>
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element -- presigned S3 URL, already a thumbnail
                <img src={preview} alt={file.title} className="max-h-[70vh] max-w-full rounded-md" />
              ) : (
                <p className="p-10 text-sm text-muted">No preview for this type. Download it to open it.</p>
              )}
            </>
          )}
          {canHaveThumbnail(file.mime_type) && <ThumbnailButton id={file.id} exists={hasThumbnail(file)} />}
          {(category === "audio" || category === "video") && (
            <p className="text-xs text-muted">If it won&apos;t play, your browser doesn&apos;t support the format. Download it instead.</p>
          )}
        </div>

        <div className="space-y-6">
          <form key={`${file.title}|${file.tags.join()}|${file.hidden}`} action={saveFile.bind(null, file.id)} className="card space-y-4 p-4">
            <div>
              <label htmlFor="title" className="label">
                Title
              </label>
              <input id="title" name="title" defaultValue={file.title} required maxLength={200} className="input" />
            </div>
            <div>
              <label htmlFor="tags" className="label">
                Tags
              </label>
              <TagField name="tags" defaultValue={file.tags} suggestions={(tagRows.data ?? []) as string[]} />
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="hidden" defaultChecked={file.hidden} className="mt-0.5" />
              <span>
                Hidden content
                <span className="hint block">Left out of lists, tags and counts unless hidden files are shown. OPDS feeds still include it.</span>
              </span>
            </label>
            <button type="submit" className="btn-primary">
              Save
            </button>
          </form>

          <section className="card p-4">
            <h2 className="mb-2 text-sm font-semibold">Details</h2>
            <dl className="space-y-1.5 text-sm">
              {details.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4">
                  <dt className="text-muted">{k}</dt>
                  <dd className="min-w-0 whitespace-pre-line break-words text-right">{v}</dd>
                </div>
              ))}
            </dl>
            <a href={download} className="btn-primary mt-4 w-full">
              Download
            </a>
          </section>

          <details className="card p-4">
            <summary className="cursor-pointer select-none text-sm font-semibold">
              Collections <span className="font-normal text-muted">({memberOf.size})</span>
            </summary>
            {collections.length === 0 && (
              <Link href="/tycho/files/collections" className="mt-3 block text-sm text-accent hover:underline">
                Create a collection
              </Link>
            )}
            <ul className="mt-3 flex flex-wrap gap-2">
              {collections.map((c) => {
                const on = memberOf.has(c.id);
                const toggle = on ? removeFromCollection : addToCollection;
                return (
                  <li key={c.id}>
                    <ActionButton action={toggle.bind(null, [file.id], c.id)} className={on ? "btn-primary" : "btn-secondary"}>
                      {on ? "✓" : "+"} {c.name}
                    </ActionButton>
                  </li>
                );
              })}
            </ul>
          </details>
        </div>
      </div>
    </div>
  );
}
